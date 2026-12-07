
import { API } from './api.js';
import { Auth } from './auth.js';
import { Components } from './components.js';
import { Landing } from './landing.js';
import { Nutrition } from './nutrition.js';
import { SyncEngine } from './sync.js';
import { Theme } from './theme.js';
import { Workouts } from './workouts.js';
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
        } else {
            this.showPage(initialPage || 'nutrition');
        }
    },

    async init() {
        console.log('[App] Initializing...');
        Theme.init();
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

            // COLD-START AUTH DECISION
            if (hasLocalAccess) {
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
                // first visit). Ask the server once: the HttpOnly refresh
                // cookie is the only session proof and cannot be read here.
                // A visitor without a cookie gets one 401 and sees the landing.
                await this.attemptCookieRefresh();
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
        
        // Remove service worker message listener
        if (navigator.serviceWorker) {
            navigator.serviceWorker.removeEventListener('message', this._swMessageHandler);
        }
        
        // Landing theme/carousel listeners are owned by the landing module
        Landing.destroy(this);
        
        // Disconnect realtime
        this.disconnectRealtime();
        
        // Clean up modules
        if (window.Nutrition?.destroy) Nutrition.destroy();
        if (window.Workouts?.destroy) Workouts.destroy();
        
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

document.addEventListener('DOMContentLoaded', () => App.init());
window.App = App;
export { App };