
import { API } from './api.js';
import { Auth } from './auth.js';
import { Components } from './components.js';
import { Landing } from './landing.js';
import { Nutrition } from './nutrition.js';
import { Profile } from './profile.js';
import { SyncEngine } from './sync.js';
import { Telegram } from './telegram.js';
import { Theme } from './theme.js';
import { NewYear } from './newyear.js';
import { Workouts } from './workouts.js';
import { initErrorReporter } from './errorReporter.js';
import { realtimeMethods } from './app/realtime.js';
import { sessionMethods } from './app/session.js';
import { workoutMethods } from './app/workout.js';
import { syncMethods } from './app/sync.js';
import { uiMethods } from './app/ui.js';
import { actionMethods } from './app/actions.js';

const App = {
    state: {
        user: null,
        tokens: { access: null, refresh: null },
        currentPage: 'nutrition',
        currentScreen: 'landing',
        isOnline: navigator.onLine,
        pendingPhotos: [],
        activeWorkout: null,
        currentSessionId: null,
        // Set when the user leaves the workout tracking screen on purpose
        // (the back arrow). The resume handler honours it and does not pull
        // the user back into the workout they just closed.
        workoutScreenDismissed: false,
        // Set during workout completion to prevent saveState from
        // overwriting cleared active_session_id/active_workout.
        completingWorkout: false,
        _pendingToggleSetIds: new Set(),
        _flushLock: false,
    },
    
    elements: {},

    /**
     * The live channel to the backend (see RealtimeSocket).
     *
     * It only carries notifications - "this analysis is done" - and never
     * data the REST endpoints do not also serve, so a socket that is down
     * costs the app an instant update and nothing else.
     */
    realtime: null,

    // How often the live channel may renew its token after a refused
    // handshake. One is enough: a second refusal with a fresh token means
    // the session itself is gone.
    _realtimeAuthRetries: 0,

    // The renewal that is currently running, so two callers cannot spend
    // the same refresh token twice.
    _realtimeConnectPromise: null,

    // The resume sequence that is currently running. A resume is seen
    // through several events (`visibilitychange` and `focus`), and all of
    // them have to end up in a single sequence, not in one sequence each.
    _resumePromise: null,

    // When the last resume was handled. A second event within the debounce
    // window is the same resume seen twice and is ignored.
    _lastResumeAt: 0,

    // When the session was last confirmed with the server.
    _lastValidatedAt: 0,
    
    /**
     * Load persisted state (last page, active workout session) and render the
     * appropriate view. Shared across cold start, validation success, and the
     * network-error fallback so the workout auto-resume logic lives in one place.
     */
    loadStateAndShowPage() {
        const { page: initialPage, workout: initialWorkout, sessionId: initialSessionId } = this.loadState();
        const hashRoute = this.initialHashRoute();

        // An explicit session link is the destination the user asked for, even
        // when another workout is still stored as active.
        if (hashRoute?.sessionId != null) {
            this.applyInitialHashRoute(hashRoute);
            return;
        }

        // A real active session is the most important screen to come back to.
        // A plain `#workouts` (the diary) therefore does not override it; only
        // the nested tabs and the legacy links are explicit destinations.
        if (initialWorkout || initialSessionId) {
            this.state.activeWorkout = initialWorkout || this.state.activeWorkout;
            if (initialSessionId && !this.state.currentSessionId) {
                this.state.currentSessionId = initialSessionId;
            }
            this.showPage('workouts');
            const sessionId = initialSessionId || this.state.currentSessionId;
            if (sessionId) {
                this.renderWorkoutScreenSafe(sessionId);
            }
            return;
        }

        if (hashRoute) {
            this.applyInitialHashRoute(hashRoute);
            return;
        }

        this.showPage(initialPage || 'nutrition');
    },

    /**
     * Parse the cold-start hash into a destination without touching the UI.
     *
     * Returns `null` when the hash does not name a destination that should win
     * over the saved page - notably a plain `#workouts`: that is the diary and
     * a stored active session has to be resumed instead.
     */
    initialHashRoute() {
        const hash = window.location.hash.slice(1);
        if (!hash) return null;
        const [page, ...params] = hash.split('/');

        if (page === 'workouts') {
            const parsed = this.parseWorkoutHash(params);
            if (parsed.sessionId != null) {
                return { kind: 'session', sessionId: parsed.sessionId };
            }
            if (parsed.redirect) this.replaceHash(`#${parsed.redirect}`);
            const route = { ...(parsed.route || { view: 'home' }) };
            if (parsed.scrollTo && !route.scrollTo) route.scrollTo = parsed.scrollTo;
            // Every explicit `#workouts...` link is a destination; a stored
            // active session is handled earlier in loadStateAndShowPage() and
            // still wins over a plain `#workouts`.
            return { kind: 'route', route };
        }

        // Legacy bottom-level pages redirect into the new workout views.
        const legacy = {
            history: { route: { view: 'history' }, hash: 'workouts/history' },
            statistics: { route: { view: 'home', scrollTo: '#workouts-progress' }, hash: 'workouts' },
            templates: { route: { view: 'templates' }, hash: 'workouts/templates' },
        }[page];
        if (legacy) {
            this.replaceHash(`#${legacy.hash}`);
            return { kind: 'route', route: legacy.route };
        }

        if (['nutrition', 'camera', 'profile', 'admin'].includes(page)) {
            return { kind: 'page', page };
        }
        return null;
    },

    /**
     * Honour `#workouts/templates`, `#workouts/progress/history` and friends on
     * a cold start. Returns true when the hash decided the initial screen.
     */
    applyInitialHashRoute(route = this.initialHashRoute()) {
        if (!route) return false;

        if (route.kind === 'session') {
            this.showPage('workouts');
            const raw = route.sessionId;
            const desiredHash = `workouts/session/${raw}`;
            if (window.location.hash.slice(1) !== desiredHash) {
                // showPage() rewrote the hash to the diary; put the explicit
                // session link back without firing another hashchange.
                window.history.replaceState(null, '', `#${desiredHash}`);
            }
            const sessionId = raw.startsWith('local-') ? raw : parseInt(raw, 10);
            this.renderWorkoutScreenSafe(sessionId);
            return true;
        }

        if (route.kind === 'route') {
            this.applyWorkoutRoute(route.route);
            this._keepWorkoutRoute = true;
            Promise.resolve(this.showPage('workouts')).then(() => this.applyPendingWorkoutScroll());
            this._keepWorkoutRoute = false;
            return true;
        }

        if (route.kind === 'page') {
            this.showPage(route.page);
            return true;
        }
        return false;
    },

    async init() {
        console.log('[App] Initializing...');
        // The Telegram SDK is self-hosted and fetched only when launch markers
        // show we are inside Telegram; regular PWA visits skip it entirely.
        await Telegram.ensureSdk();
        const isTelegramMiniApp = Telegram.isTelegramMiniApp();
        if (isTelegramMiniApp) Telegram.init();
        Theme.init();
        NewYear.init();
        this.cacheElements();
        this.Components = Components; // Expose Components for auth modal handling
        this.Auth = Auth; // Expose Auth for components

        try {
            // Проверка элементов перед продолжением
            if (!this.elements.screens.landing) {
                console.error('[App] Critical error: Landing screen element not found!');
                this.hideSplash();
                return;
            }

            this.setupEventListeners();
            this.setupTierLimitHandling();
            this.setupOfflineSync();
            this.setupNetworkBanner();
            this.setupHashRouting();
            Nutrition.init(this);

            // Load tokens from localStorage (instant, may be empty on iOS PWA cold start).
            // The localStorage read is synchronous so the cold-start auth decision
            // does not depend on async IndexedDB.
            this.loadTokens();
            console.log('[App] Tokens loaded:', {
                hasAccess: !!this.state.tokens.access,
                hasUser: !!this.state.user
            });

            // Initialize DB and SyncEngine - BLOCKING
            try {
                await this.initDBAndSync();  // NOW AWAITED
                console.log('[App] DB and SyncEngine initialized');
            } catch (e) {
                console.warn('[App] DB/Sync init failed:', e);
                // Still try to init SyncEngine for online case
                await this.initSyncEngine();
            }

            const hasLocalAccess = !!this.state.tokens.access;
            const isOffline = !navigator.onLine || this.state.isOnline === false;

            // Inside Telegram the Mini App authenticates with initData instead
            // of showing the landing; PWA/browser behavior is unchanged.
            if (isTelegramMiniApp) {
                await this.initTelegramSession();
            } else if (hasLocalAccess) {
                if (isOffline) {
                    // Offline: check JWT exp from localStorage
                    try {
                        const tokenExpiring = API.isTokenExpiring(this.state.tokens.access, 0);
                        console.log('[App] Offline cold start, token expiring:', tokenExpiring);
                        if (!tokenExpiring) {
                            console.log('[App] Unexpired token found offline, retaining session');
                            this.showScreen('main');
                            this.loadStateAndShowPage();
                        } else {
                            console.log('[App] Token expired offline, showing landing');
                            this.showScreen('landing');
                            this.renderLanding();
                        }
                    } catch (e) {
                        console.error('[App] Offline token check failed:', e);
                        this.showScreen('main');
                        const { page: initialPage } = this.loadState();
                        this.showPage(initialPage || 'nutrition');
                    }
                } else {
                    // Online with access token: validate in background
                    console.log('[App] Online, validating token...');
                    this.showMainAndValidate();
                }
            } else if (navigator.onLine) {
                // No access token in localStorage (iOS PWA eviction, or a
                // first visit). The HttpOnly refresh cookie is the only
                // session proof and cannot be read from JS, so ask the server
                // - but do not hold the splash on /auth/refresh. Reveal the
                // shell and any cached page right away; the refresh resolves
                // the destination (fresh main or landing) in the background.
                const hasCachedUi = Boolean(this.state.user) || API.listReadCacheKeys().length > 0;
                this.showScreen('main');
                if (hasCachedUi) {
                    this.loadStateAndShowPage();
                } else {
                    if (this.elements.bottomNav) this.elements.bottomNav.style.display = 'none';
                    if (this.elements.pageContent) {
                        this.elements.pageContent.innerHTML = Components.loadingSpinner();
                    }
                }
                this.attemptCookieRefresh();
            } else {
                // Offline and no tokens at all
                console.log('[App] No tokens found and offline, showing landing');
                this.showScreen('landing');
                this.renderLanding();
            }
        } finally {
            // Hide splash screen after auth determination — always, even if
            // rendering or auth check threw an error. Otherwise a UI exception
            // leaves the spinner visible forever.
            this.hideSplash();
        }

        console.log('[App] Initialized');
    },

    /**
     * Full cleanup for the App module. Call on page unload or when completely
     * tearing down the application.
     */
    destroy() {
        // Remove global event listeners
        document.removeEventListener('visibilitychange', this._visibilityChangeHandler);
        window.removeEventListener('focus', this._focusHandler);
        window.removeEventListener('pageshow', this._pageshowHandler);

        // Remove connectivity listeners
        if (this._offlineHandler) window.removeEventListener('offline', this._offlineHandler);
        if (this._onlineHandler) window.removeEventListener('online', this._onlineHandler);
        
        // Remove custom event listeners
        window.removeEventListener('mylofi:offline-sync', this._offlineSyncHandler);
        window.removeEventListener('mylofi:meal-synced', this._mealSyncedHandler);
        window.removeEventListener('mylofi:auth-failed', this._authFailedHandler);
        window.removeEventListener('mylofi:cache-updated', this._cacheUpdatedHandler);
        if (this._cacheRefreshTimer) {
            clearTimeout(this._cacheRefreshTimer);
            this._cacheRefreshTimer = null;
        }
        
        // Remove service worker message listener
        if (navigator.serviceWorker) {
            navigator.serviceWorker.removeEventListener('message', this._swMessageHandler);
        }
        
        // Landing theme/carousel listeners are owned by the landing module
        Landing.destroy(this);
        
        // Disconnect realtime
        this.disconnectRealtime();
        
        // Clean up modules
        NewYear.destroy();
        if (typeof Nutrition?.destroy === 'function') Nutrition.destroy();
        if (typeof Workouts?.destroy === 'function') Workouts.destroy();
        
        // Clear state
        this.state.tokens = { access: null, refresh: null };
        this.state.user = null;
    },

    setupEventListeners() {
        document.addEventListener('submit', (e) => {
            if (e.defaultPrevented) return;
            if (e.target.id === 'login-form') Auth.handleLogin(e, this);
            if (e.target.id === 'register-form') Auth.handleRegister(e, this);
            if (e.target.id === 'forgot-password-form') Auth.handleForgotPassword(e, this, document.querySelector('.auth-modal'));
            if (e.target.id === 'verify-code-form') Auth.handleVerifyCode(e, this, document.querySelector('.auth-modal'));
            if (e.target.id === 'new-password-form') Auth.handleResetPassword(e, this, document.querySelector('.auth-modal'));
            if (e.target.id === 'telegram-email-form') Profile.handleTelegramEmailRequest(e, this);
            if (e.target.id === 'telegram-email-confirm-form') Profile.handleTelegramEmailConfirm(e, this);
        });

        document.addEventListener('click', (e) => {
            const action = e.target.closest('[data-action]')?.dataset.action;
            if (action) {
                console.log('[App] Global click handler: action=', action, 'target:', e.target);
                this.handleAction(action, e);
            }

            const navItem = e.target.closest('.nav-item');
            if (navItem && navItem.dataset.page) {
                console.log('[App] Nav click:', navItem.dataset.page);
                this.showPage(navItem.dataset.page);
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.toggleLandingMenu(false);
        });
    },
};

Object.assign(App, realtimeMethods, sessionMethods, workoutMethods, syncMethods, uiMethods, actionMethods);

// Install window.onerror / unhandledrejection hooks as early as possible so
// boot-time errors reach the admin error log too.
initErrorReporter();

document.addEventListener('DOMContentLoaded', () => App.init());
window.App = App;
export { App };