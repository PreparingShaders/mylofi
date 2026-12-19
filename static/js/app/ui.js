/**
 * App shell and navigation: the landing delegates, screen/page switching, the
 * element cache, the network banner, the bottom-nav highlight and the toast, plus
 * the theme controls and the tier-limit upgrade prompt.
 *
 * Methods are mixed into the `App` singleton, so `this.state`, `this.elements`
 * and the sibling helpers resolve exactly as before.
 */
import { Camera } from '../camera.js';
import { Components } from '../components.js';
import { Landing } from '../landing.js';
import { NetworkBanner } from '../network.js';
import { Nutrition } from '../nutrition.js';
import { Profile, THEME_OPTION_BASE, THEME_OPTION_ACTIVE, THEME_OPTION_IDLE } from '../profile.js';
import { Workouts } from '../workouts.js';

// Several "data changed" signals describe the same sync: a queue flush emits
// `mylofi:offline-sync`, a synced photo also emits `mylofi:meal-synced`, and
// the service worker can post `SYNC_COMPLETE`. They arrive as a burst, so a
// refresh request that follows another one within this window is dropped
// instead of re-rendering the page and repeating every read request.
const REFRESH_COALESCE_MS = 500;

export const uiMethods = {
    // The landing view lives in `landing.js`; these delegates keep the
    // historical `App.renderLanding()` entry point working for the global
    // action router and for `api.js` after a hard 401.
    renderLanding() {
        Landing.render(this);
    },

    applyLandingTheme() {
        Landing.applyTheme(this);
    },

    updateLandingThemeControls(mode) {
        Landing.updateControls(mode);
    },

    toggleLandingMenu(force) {
        Landing.toggleMenu(this, force);
    },

    showScreen(screenName) {
        console.log(`[App] Showing screen: ${screenName}`);
        if (!this.elements.screens[screenName]) {
            console.error(`[App] Screen ${screenName} not found!`);
            return;
        }

        Object.values(this.elements.screens).forEach(screen => {
            if (screen) screen.classList.add('hidden');
        });

        this.elements.screens[screenName].classList.remove('hidden');
        this.state.currentScreen = screenName;

        // The live channel is authenticated with the access token, so it
        // lives exactly as long as the signed-in shell does.
        if (screenName === 'main') {
            this.connectRealtime();
        } else if (screenName === 'landing') {
            this.disconnectRealtime();
        }

        if (this.elements.bottomNav) {
            this.elements.bottomNav.style.display = (screenName === 'main') ? 'block' : 'none';
        }
    },

    hideSplash() {
        const splash = this.elements.splash;
        if (splash) {
            splash.style.opacity = '0';
            splash.style.pointerEvents = 'none';
            setTimeout(() => splash.remove(), 200);
        }
    },
    
    showPage(pageName) {
        console.log(`[App] Showing page: ${pageName}`);
        // The bottom nav and "back" always land on the diary; the nested workout
        // routes go through openWorkoutRoute() instead and must not be reset.
        if (pageName === 'workouts' && !this._keepWorkoutRoute) {
            Workouts.setRoute({ tab: 'diary' });
        }
        this.markPageActive(pageName);
        this.saveState();
        this.updateHash(pageName);
        this.renderPage(pageName);
    },

    /**
     * Open one of the nested workout routes (`workouts/templates`,
     * `workouts/progress`, `workouts/progress/history`).
     *
     * It renders directly instead of going through showPage() so the tab is not
     * reset to the diary, and it writes the hash first so a refresh/deep link
     * lands on the same tab.
     */
    openWorkoutRoute(route = {}) {
        Workouts.setRoute(route);
        this.state.currentPage = 'workouts';
        this.markPageActive('workouts');
        this.saveState();
        this.updateHash('workouts');
        return this.renderPage('workouts');
    },

    workoutHashForRoute(route = {}) {
        const tab = route.tab || 'diary';
        if (tab === 'templates') {
            return route.id != null && route.id !== '' ? `workouts/templates/${route.id}` : 'workouts/templates';
        }
        if (tab === 'progress') {
            if (route.sub === 'history') {
                return route.id != null && route.id !== '' ? `workouts/progress/history/${route.id}` : 'workouts/progress/history';
            }
            if (route.sub === 'muscles') {
                return 'workouts/progress/muscles';
            }
            return 'workouts/progress';
        }
        return 'workouts';
    },

    parseWorkoutHash(segments = []) {
        const [section, a, b] = segments;
        if (section === 'session' && a != null) {
            return { sessionId: a };
        }
        if (section === 'templates') {
            return { route: { tab: 'templates', id: a != null ? a : null } };
        }
        if (section === 'progress') {
            if (a === 'history') {
                return { route: { tab: 'progress', sub: 'history', id: b != null ? b : null } };
            }
            if (a === 'muscles') {
                return { route: { tab: 'progress', sub: 'muscles' } };
            }
            return { route: { tab: 'progress', sub: 'overview' } };
        }
        return { route: { tab: 'diary' } };
    },
    
    async renderPage(pageName) {
        const container = this.elements.pageContent;
        if (!container) return;
        // Do not blank the current page right away: a fast render swaps content
        // in place, and a slow one gets a spinner after a short delay instead of
        // a blink on every tab switch.
        const cancelLoading = Components.deferredLoading(container);
        try {
            if (pageName === 'nutrition') await Nutrition.render(container, this);
            else if (pageName === 'workouts') await Workouts.render(container, this);
            else if (pageName === 'camera') await Camera.render(container, this);
            else if (pageName === 'profile') await Profile.render(container, this);
            else if (pageName === 'history') await Workouts.renderHistory(container, this);
            else if (pageName === 'statistics') await Workouts.renderStatisticsScreen(container, this);
            else if (pageName === 'templates') await Workouts.renderTemplatesScreen(container, this);
            else if (pageName === 'admin') {
                // The admin panel is ~90 KB that a normal user never opens.
                // Import it on first visit; the service worker still precaches
                // it so the panel keeps working offline.
                const { Admin } = await import('../admin.js');
                await Admin.render(container, this);
            }
        } catch (error) {
            console.error('[App] Render error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки');
        } finally {
            cancelLoading();
        }
    },

    cacheElements() {
        this.elements = {
            screens: {
                landing: document.getElementById('screen-landing'),
                auth: document.getElementById('screen-auth'),
                main: document.getElementById('screen-main'),
            },
            pageContent: document.getElementById('page-content'),
            bottomNav: document.getElementById('bottom-nav'),
            navItems: document.querySelectorAll('.nav-item'),
            toastContainer: document.getElementById('toast-container'),
            modals: document.getElementById('modals'),
            splash: document.getElementById('app-splash'),
        };
        console.log('[App] Cache elements:', this.elements);
    },

    setupNetworkBanner() {
        this.state.isOnline = navigator.onLine;
        NetworkBanner.init();

        // The offline banner follows real connectivity, not the live socket.
        // The socket 'open'/'closed' statuses are filtered in the realtime
        // listener; these are the authoritative connectivity signals.
        this._offlineHandler = () => {
            this.state.isOnline = false;
            NetworkBanner.showOffline();
        };
        window.addEventListener('offline', this._offlineHandler);

        this._onlineHandler = () => {
            this.state.isOnline = true;
            this.updateNetworkBanner(true);
        };
        window.addEventListener('online', this._onlineHandler);
    },

    updateNetworkBanner(skipHostCheck = false) {
        NetworkBanner.refresh(skipHostCheck);
    },

    isAIOnline() {
        return this.state.isOnline;
    },

    /**
     * Highlight a page in the bottom navigation without rendering it.
     */
    markPageActive(pageName) {
        this.state.currentPage = pageName;
        this.elements.navItems?.forEach(item => item.classList.toggle('active', item.dataset.page === pageName));
    },

    /**
     * Re-render the current page after a data change.
     *
     * The workout tracking screen is skipped on purpose: a re-render there
     * would throw away the values the user typed and the position of the
     * exercise carousel.
     */
    refreshCurrentView() {
        if (this.state.currentScreen !== 'main') return;
        if (this.isWorkoutScreenOpen()) return;

        const now = Date.now();
        if (this._lastViewRefreshAt && now - this._lastViewRefreshAt < REFRESH_COALESCE_MS) {
            return;
        }
        this._lastViewRefreshAt = now;

        this.renderPage(this.state.currentPage).catch((error) => {
            console.error('[App] View refresh failed:', error);
        });
    },

    updateThemeControls(mode) {
        document.querySelectorAll('[data-action="set-theme"]').forEach(btn => {
            // The landing header has its own compact theme switcher; let
            // updateLandingThemeControls own its highlight instead of
            // flattening these buttons into the profile toggle classes.
            if (btn.hasAttribute('data-landing-theme-btn')) return;
            const isActive = btn.dataset.theme === mode;
            btn.className = THEME_OPTION_BASE + ' ' + (isActive ? THEME_OPTION_ACTIVE : THEME_OPTION_IDLE);
            btn.setAttribute('aria-pressed', String(isActive));
        });
        this.updateLandingThemeControls(mode);
    },

    /**
     * A spent Free quota or a PRO-only feature is not a dead session. The API
     * dispatches this event from its 403 branch; the app answers with one
     * upgrade prompt whose primary action is the support form (the temporary
     * stand-in for checkout).
     */
    setupTierLimitHandling() {
        if (this._tierLimitHandler) return;
        this._tierLimitHandler = (event) => this.handleTierLimit(event.detail || {});
        window.addEventListener('tier:limit', this._tierLimitHandler);
    },

    async handleTierLimit(detail = {}) {
        if (this._tierLimitModalOpen) return;
        this._tierLimitModalOpen = true;
        try {
            const premiumOnly = detail.code === 'premium_required';
            const message = detail.message || (premiumOnly
                ? 'Эта функция доступна только по подписке PRO.'
                : 'Лимит Free исчерпан.');
            const openSupport = await Components.confirmModal({
                title: premiumOnly ? 'Только в PRO' : 'Лимит Free',
                message: `${message}\n\nОформите PRO или напишите в поддержку — подключим вручную.`,
                confirmText: 'Написать в поддержку',
                cancelText: 'Позже',
                confirmClass: 'bg-lime-500 hover:bg-lime-400 text-zinc-950 shadow-md',
            });
            if (openSupport) {
                Profile.openFeedbackModal({ category: 'pro_request' });
            }
        } finally {
            this._tierLimitModalOpen = false;
        }
    },

    // Hash-based routing for deep linking and browser history
    setupHashRouting() {
        // The initial hash is applied by loadStateAndShowPage() once the app is
        // authenticated; listening only here avoids rendering the diary behind
        // the landing screen on a cold start.
        window.addEventListener('hashchange', () => this.handleHashChange());
    },

    handleHashChange() {
        if (this.state.currentScreen !== 'main') return;
        const hash = window.location.hash.slice(1); // Remove #
        if (!hash) return;

        const [page, ...params] = hash.split('/');

        if (page === 'workouts') {
            const parsed = this.parseWorkoutHash(params);
            if (parsed.sessionId != null) {
                this.state.currentPage = 'workouts';
                this.markPageActive('workouts');
                this.saveState();
                const raw = parsed.sessionId;
                const sessionId = raw.startsWith('local-') ? raw : parseInt(raw, 10);
                Workouts.renderWorkoutScreen(this.elements.pageContent, this, sessionId);
                return;
            }
            if (this.applyWorkoutRoute(parsed.route)) {
                this.renderPage('workouts');
            }
            return;
        }

        // The old bottom-level pages are now sub-modes of the workout tabs.
        const legacy = {
            history: { tab: 'progress', sub: 'history' },
            statistics: { tab: 'progress', sub: 'overview' },
            templates: { tab: 'templates' },
        }[page];
        if (legacy) {
            Workouts.setRoute(legacy);
            this.state.currentPage = 'workouts';
            this.markPageActive('workouts');
            this.saveState();
            this.updateHash('workouts');
            this.renderPage('workouts');
            return;
        }

        const routeMap = {
            'workouts': 'workouts',
            'nutrition': 'nutrition',
            'camera': 'camera',
            'profile': 'profile',
            'admin': 'admin',
        };

        const pageName = routeMap[page];
        if (pageName && pageName !== this.state.currentPage) {
            console.log('[App] Hash route:', pageName);
            this.showPage(pageName);
        }
    },

    /**
     * Point the Workouts singleton at a route. Returns true when the visible
     * tab/sub-tab changed and the page needs a re-render.
     */
    applyWorkoutRoute(route = {}) {
        const current = Workouts.route || {};
        const changed = (route.tab || 'diary') !== (current.tab || 'diary')
            || (route.sub || null) !== (current.sub || null)
            || String(route.id ?? '') !== String(current.id ?? '');
        Workouts.setRoute(route);
        this.state.currentPage = 'workouts';
        this.markPageActive('workouts');
        this.saveState();
        return changed;
    },

    updateHash(pageName) {
        const reverseMap = {
            'workouts': 'workouts',
            'history': 'history',
            'statistics': 'statistics',
            'templates': 'templates',
            'nutrition': 'nutrition',
            'camera': 'camera',
            'profile': 'profile',
            'admin': 'admin',
        };
        let hash = reverseMap[pageName] || pageName;
        if (pageName === 'workouts') {
            hash = this.workoutHashForRoute(Workouts.route);
        }
        if (window.location.hash.slice(1) !== hash) {
            window.location.hash = hash;
        }
    },

    showToast(message, type = 'info') {
        console.log(`[Toast] ${type}: ${message}`);
        const container = this.elements.toastContainer;
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast toast-enter px-4 py-2 rounded-xl text-sm font-medium shadow-lg pointer-events-auto
            ${type === 'error' ? 'bg-red-500 text-white' : ''}
            ${type === 'success' ? 'bg-primary-600 text-white dark:bg-zinc-100 dark:text-zinc-950' : ''}
            ${type === 'info' ? 'bg-primary-600 text-white dark:bg-zinc-100 dark:text-zinc-950' : ''}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => {
            toast.classList.remove('toast-enter');
            toast.classList.add('toast-exit');
            setTimeout(() => container.removeChild(toast), 200);
        }, 3000);
    },
};
