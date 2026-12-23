/**
 * Session layer: the access token in localStorage (the refresh token lives only
 * in the HttpOnly cookie), the persisted last page / active workout, the
 * refresh + validation calls and the quiet revalidation used by the resume path.
 *
 * Methods are mixed into the `App` singleton, so `this.state` and the sibling
 * screen helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { escapeHtml } from '../components.js';
import { DB } from '../db.js';
import { READ_CACHE_PREFIX } from '../api/constants.js';
import { Nutrition } from '../nutrition.js';
import { Telegram } from '../telegram.js';
import { Workouts } from '../workouts.js';

// Everything that stores one account's data on the device. Kept in one place
// because a logout (or a different user signing in) must remove all of it:
// otherwise the next account can read the previous one's cached meals,
// workouts and queued offline writes.
const USER_DATA_LOCAL_KEYS = new Set([
    'active_session_id',
    'active_workout',
    'last_closed_session_id',
    'last_active_page',
    'offline_local_session',
    'offline_closed_sessions',
    'offline_sync_queue',
    'restTimerMode',
    'restTimerLastPreset',
    'supersetTransitionSeconds',
    'workoutRestAutoStart_v1',
    'ai_template_disclaimer_ack_v1',
    'workout_program_wizard_draft_v1',
]);
const USER_DATA_LOCAL_PREFIXES = [
    READ_CACHE_PREFIX,
    'nutrition_summary_snapshot:',
    'synergy_snapshot:',
    'completed_session_',
    'session_',
    'workout_rest_timer_v1:',
    'workout_changes_v1:',
    'workout_active_exercise_v1:',
    'ai_plan_session_',
    'ai_analysis_session_',
];
const USER_DATA_DB_STORES = [
    'sync_queue',
    'meals',
    'workouts',
    'templates',
    'PRs',
    'exercise_catalog',
    'pendingPhotos',
];

// How long a confirmed session is trusted. A window focus and a visibility
// change report the same resume, and every request checks the token anyway.
const SESSION_REVALIDATE_INTERVAL_MS = 60000;

export const sessionMethods = {
    loadTokens() {
        const access = localStorage.getItem('access_token');
        // Older builds wrote the refresh token to localStorage. It now lives
        // only in the HttpOnly cookie; purge any stale copy on startup.
        localStorage.removeItem('refresh_token');
        const userRaw = localStorage.getItem('user');
        let user = null;
        if (userRaw) {
            try { user = JSON.parse(userRaw); } catch (e) { user = null; }
        }
        this.state.tokens.access = access;
        this.state.tokens.refresh = null;
        if (user) this.state.user = user;
    },
    
    saveTokens() {
        // If a different account is signing in on this device, every cached
        // read and queued mutation belongs to the previous account. Wipe them
        // before the new session starts making requests.
        const nextUserId = this.state.user?.id != null ? String(this.state.user.id) : null;
        const previousUserId = localStorage.getItem('mylofi_user_id');
        if (nextUserId && previousUserId && nextUserId !== previousUserId) {
            this.clearLocalUserData().catch((error) =>
                console.warn('[App] Failed to clear the previous account data:', error)
            );
        }
        if (nextUserId) localStorage.setItem('mylofi_user_id', nextUserId);

        if (this.state.tokens.access) {
            localStorage.setItem('access_token', this.state.tokens.access);
            // A live session means the user signed in again after a logout.
            localStorage.removeItem('logged_out');
        } else {
            localStorage.removeItem('access_token');
        }
        // The refresh token is HttpOnly-cookie only. Remove the legacy key so
        // an old install stops leaking it to page scripts.
        localStorage.removeItem('refresh_token');
        if (this.state.user) localStorage.setItem('user', JSON.stringify(this.state.user));
        else localStorage.removeItem('user');
    },

    /**
     * Remove every user-scoped cache and offline queue entry from this device.
     * Called on explicit logout and before a different account signs in.
     */
    clearLocalUserData() {
        try {
            const keys = [];
            for (let i = 0; i < localStorage.length; i += 1) {
                const key = localStorage.key(i);
                if (!key) continue;
                if (USER_DATA_LOCAL_KEYS.has(key)
                    || USER_DATA_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))) {
                    keys.push(key);
                }
            }
            keys.forEach((key) => localStorage.removeItem(key));
        } catch (error) {
            console.warn('[App] Failed to clear local storage user data:', error);
        }

        try {
            window.dispatchEvent(new CustomEvent('mylofi:clear-catalog-cache'));
        } catch (error) {
            // ignore: non-browser tests may not dispatch events
        }

        return Promise.all(
            USER_DATA_DB_STORES.map((store) =>
                DB.clear(store).catch((error) => {
                    console.warn(`[App] Failed to clear IndexedDB store ${store}:`, error);
                })
            )
        );
    },

    clearTokens() {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        this.state.tokens = { access: null, refresh: null };
        this.state.user = null;
        this.disconnectRealtime();
        
        // Clean up module-level listeners
        if (typeof Nutrition?.destroy === 'function') Nutrition.destroy();
        if (typeof Workouts?.destroy === 'function') Workouts.destroy();
    },

    saveState() {
        // Skip persisting active session/workout during completion flow to avoid
        // overwriting the cleared state from clearActiveSessionState().
        if (this.state.completingWorkout) {
            if (this.state.currentPage) {
                localStorage.setItem('last_active_page', this.state.currentPage);
            }
            return;
        }
        if (this.state.currentPage) {
            localStorage.setItem('last_active_page', this.state.currentPage);
        }
        // A workout that was started offline lives in the local storage
        // until the queue syncs it. Its marker has to survive a navigation:
        // without it a cold start would not find the session any more.
        const activeWorkout = this.state.activeWorkout || this.localWorkoutMarker();
        if (activeWorkout) {
            try {
                localStorage.setItem('active_workout', JSON.stringify(activeWorkout));
            } catch (e) {
                localStorage.removeItem('active_workout');
            }
        } else {
            localStorage.removeItem('active_workout');
        }
        if (this.state.currentSessionId) {
            localStorage.setItem('active_session_id', String(this.state.currentSessionId));
        } else {
            localStorage.removeItem('active_session_id');
        }
    },
    
    loadState() {
        const lastPage = localStorage.getItem('last_active_page');
        const activeWorkout = localStorage.getItem('active_workout');
        let activeSessionId = localStorage.getItem('active_session_id');
        let parsedWorkout = null;
        if (activeWorkout) {
            try {
                parsedWorkout = JSON.parse(activeWorkout);
            } catch (e) {
                parsedWorkout = null;
                localStorage.removeItem('active_workout');
            }
        }
        // A local workout lives only in `offline_local_session`. When that copy
        // is gone (finished, discarded or cleaned by the browser) the marker is
        // stale and must not hijack the next cold start.
        if (activeSessionId
            && String(activeSessionId).startsWith('local-')
            && !Workouts.getActiveLocalSession()) {
            localStorage.removeItem('active_session_id');
            activeSessionId = null;
        }
        // Same for a session that was completed/cancelled offline: the
        // tombstone means it cannot be resumed any more.
        const lastClosedId = localStorage.getItem('last_closed_session_id');
        if (activeSessionId && lastClosedId === String(activeSessionId)) {
            localStorage.removeItem('active_session_id');
            localStorage.removeItem('active_workout');
            activeSessionId = null;
            parsedWorkout = null;
        }
        return {
            page: lastPage || 'nutrition',
            workout: parsedWorkout,
            sessionId: activeSessionId || null
        };
    },
    
    async refreshAccessToken({ clearOnFailure = true } = {}) {
        try {
            // The refresh token is HttpOnly-cookie only, so there is nothing to
            // read from localStorage or send in the body. The browser attaches
            // the cookie because credentials are included.
            const response = await API.refreshFromCookie();
            this.state.tokens.access = response.access_token;
            this.saveTokens();
            // The live channel authenticates with the access token, so the
            // socket has to hand the renewed one to its next handshake.
            this.realtime?.setToken(response.access_token);
            // A successful refresh means the session is valid again: clear
            // any auth-failed flag the sync engine may have set.
            window.dispatchEvent(new Event('auth:logged-in'));
            return true;
        } catch (error) {
            console.error('[App] Token refresh failed:', error);
            // Only an explicit auth rejection (401/403) ends the session.
            // Offline, a timeout, 429 or a 5xx from the proxy is temporary:
            // wiping tokens there logs the user out and destroys the queue
            // over a server hiccup.
            const transient = error?.isNetworkError
                || !error?.status
                || error.status === 408
                || error.status === 429
                || error.status >= 500;
            if (transient) {
                throw error;
            }
            // The live channel asks for a renewal without owning the session:
            // a missing/expired refresh cookie must not sign out a user whose
            // access token is still valid. REST 401 handling keeps the default
            // and clears the dead session.
            if (clearOnFailure) {
                this.clearTokens();
            }
            return false;
        }
    },

    /**
     * Proactively refresh the access token shortly before it expires so
     * critical actions (starting or saving a workout) do not surface a 401
     * mid-flight. Reads the JWT `exp` claim without verifying the signature;
     * only the server can verify, but the expiry claim is enough to know a
     * refresh is due soon. A failed proactive refresh is non-fatal: the
     * action still proceeds with the current token and the standard 401
     * flow handles a genuinely expired token.
     */
    async ensureFreshToken() {
        const token = this.state.tokens?.access || null;
        if (!token || !API.isTokenExpiring(token)) return true;
        try {
            return await this.refreshAccessToken();
        } catch (error) {
            console.warn('[App] Proactive token refresh skipped:', error?.message);
            return false;
        }
    },

    async validateToken() {
        console.log('[App] validateToken() starting');
        try {
            const user = await API.get('/users/me', this.state.tokens.access);
            if (user) {
                this.state.user = user;
                this.saveTokens();
                console.log('[App] validateToken() success, user loaded');
            }
            return user;
        } catch (error) {
            console.error('[App] Token validation error:', error);
            if (error?.isNetworkError || !navigator.onLine) {
                // Temporary network drop: the cached session stays valid.
                console.warn('[App] Network error during token validation; retaining offline session.');
                if (!this.state.user) {
                    const cachedUser = localStorage.getItem('user');
                    if (cachedUser) {
                        try { this.state.user = JSON.parse(cachedUser); } catch(e) {}
                    }
                }
                // Don't throw — the caller (showMainAndValidate) treats network
                // errors as recoverable and keeps the session alive.
                return null;
            }
            // Auth failure (401) or other HTTP error — let the caller decide.
            throw error;
        }
    },
    
    /**
     * Attempt to recover the session via the HttpOnly refresh_token cookie.
     *
     * iOS standalone PWAs evict localStorage on process kill, so on cold start
     * there is no access_token to read. The refresh_token HttpOnly cookie,
     * however, survives — it is managed by the browser, not the page's storage.
     * This calls /auth/refresh with credentials: 'include' so the browser
     * attaches the cookie; the server reads it, issues a fresh access token,
     * and returns it in the response body.
     */
    async attemptCookieRefresh() {
        try {
            // An explicit logout leaves the HttpOnly cookie behind when the
            // logout request could not reach the server (offline). The flag
            // keeps a reload from silently signing the user back in; a fresh
            // login clears it.
            if (localStorage.getItem('logged_out') === '1') {
                this.showLanding();
                return;
            }
            console.log('[App] Attempting cookie-based silent refresh...');
            const tokens = await API.refreshFromCookie();
            this.state.tokens.access = tokens.access_token;
            this.saveTokens();
            this.showMainAndValidate();
        } catch (e) {
            // Silent failure: no console.error for 401/403, just log at warn level
            if (e?.status === 401 || e?.status === 403) {
                console.warn('[App] Cookie refresh failed (no session):', e.message);
            } else {
                console.log('[App] Cookie refresh failed, falling back to landing:', e);
            }
            this.showLanding();
        }
    },

    /**
     * Check that the session is still alive without touching the view.
     *
     * `validateToken()` re-renders the page it validates, which is exactly
     * what a resume must not do, so the resume path asks this quiet check
     * instead. Returns false when the session is gone for good.
     */
    async revalidateSession() {
        try {
            const user = await API.getFresh('/users/me', this.state.tokens.access);
            if (user) this.state.user = user;
            return true;
        } catch (error) {
            if (error?.isNetworkError || !navigator.onLine) {
                // The network is down: the cached session stays valid.
                return true;
            }
            console.warn('[App] Session revalidation failed:', error);
            // A failed renewal has already signed the user out.
            if (!this.state.tokens?.access) return false;
            this.clearTokens();
            this.showScreen('landing');
            this.renderLanding();
            return false;
        }
    },

    /**
     * Make sure the session is still alive, but not on every single event.
     *
     * A window focus and a visibility change report the same resume, and
     * every request the app makes checks the token anyway, so a session
     * that was confirmed a moment ago does not have to be confirmed again.
     */
    async ensureSessionAlive() {
        if (Date.now() - this._lastValidatedAt < SESSION_REVALIDATE_INTERVAL_MS) return true;
        const alive = await this.revalidateSession();
        if (alive) this._lastValidatedAt = Date.now();
        return alive;
    },

    /**
     * Show the main screen immediately and validate the token in the background.
     *
     * Unlike a blocking validation, a network hiccup does NOT drop the user to
     * the landing screen — the cached session stays valid. Only a hard 401
     * (token truly invalid) triggers a final cookie-refresh attempt before
     * signing out.
     */
    async showMainAndValidate() {
        this.showScreen('main');
        this.loadStateAndShowPage();
        this.validateToken().then(() => this.initSyncEngine()).catch((e) => {
            console.error('[App] Token validation failed:', e);
            if (e?.isNetworkError || !navigator.onLine) {
                console.warn('[App] Network error during token validation; retaining offline session');
            } else if (e?.status === 401) {
                // Token rejected but a cookie session may still be alive (iOS PWA)
                this.attemptCookieRefresh().catch(() => this.showLanding());
            } else {
                this.showLanding();
            }
        });
    },

    /**
     * Sign in from verified Telegram initData (and optionally attach the
     * current Telegram account to an email account via a link code).
     */
    async authenticateWithTelegram(linkCode = '') {
        const response = await Telegram.authenticate({ linkCode });
        if (!response?.access_token) {
            const error = new Error('Не удалось войти через Telegram');
            error.status = 502;
            throw error;
        }
        this.state.tokens.access = response.access_token;
        this.state.tokens.refresh = null;
        const user = await API.getFresh('/users/me', response.access_token);
        this.state.user = user;
        this.saveTokens();
        return user;
    },

    async enterTelegramMain() {
        try {
            await this.initSyncEngine();
        } catch (error) {
            console.warn('[App] SyncEngine init after Telegram auth failed:', error);
        }
        this.showScreen('main');
        this.loadStateAndShowPage();
        window.dispatchEvent(new Event('auth:logged-in'));
    },

    async initTelegramSession() {
        Telegram.init();
        const linkCode = Telegram.getLinkCode();
        const hasLocalAccess = !!this.state.tokens.access;
        const tokenUsable = hasLocalAccess && !API.isTokenExpiring(this.state.tokens.access, 0);
        let linkError = null;

        const notifyLinkError = () => {
            if (!linkError) return;
            this.showToast(`Не удалось привязать Telegram: ${Telegram.errorMessage(linkError)}`, 'error');
        };

        // 1. A link code from the bot deep-link always goes through the
        //    server link flow first, even when a local session exists.
        if (linkCode) {
            try {
                await this.authenticateWithTelegram(linkCode);
                Telegram.clearLinkCodeFromUrl();
                this.showToast('Telegram привязан к аккаунту', 'success');
                await this.enterTelegramMain();
                return;
            } catch (error) {
                if (error?.isNetworkError || !navigator.onLine) {
                    // Keep link_code in the URL so "Повторить" can retry it.
                    this.showTelegramAuthError(error);
                    return;
                }
                Telegram.clearLinkCodeFromUrl();
                linkError = error;
            }
        }

        // 2. Existing access token: reuse the session without hitting the
        //    auth endpoint, so a stale initData does not lock the user out.
        if (tokenUsable) {
            try {
                const user = await API.getFresh('/users/me', this.state.tokens.access);
                if (user) {
                    this.state.user = user;
                    this.saveTokens();
                }
                await this.enterTelegramMain();
                notifyLinkError();
                return;
            } catch (error) {
                if (error?.isNetworkError || !navigator.onLine) {
                    // Offline inside Telegram: keep the last confirmed session.
                    await this.enterTelegramMain();
                    notifyLinkError();
                    return;
                }
                // 401 or other error: try the refresh cookie below.
            }
        }

        // 3. Cookie refresh covers an expired access token or evicted localStorage.
        try {
            const tokens = await API.refreshFromCookie();
            if (tokens?.access_token) {
                this.state.tokens.access = tokens.access_token;
                this.saveTokens();
                const user = await API.getFresh('/users/me', tokens.access_token);
                if (user) {
                    this.state.user = user;
                    this.saveTokens();
                }
                await this.enterTelegramMain();
                notifyLinkError();
                return;
            }
        } catch (error) {
            if (error?.isNetworkError || !navigator.onLine) {
                if (hasLocalAccess) {
                    await this.enterTelegramMain();
                    notifyLinkError();
                } else {
                    this.showTelegramAuthError(error);
                }
                return;
            }
            // No valid cookie session: fall back to Telegram initData.
        }

        // 4. Authenticate with the signed initData payload.
        try {
            await this.authenticateWithTelegram('');
            await this.enterTelegramMain();
            notifyLinkError();
        } catch (error) {
            if ((error?.isNetworkError || !navigator.onLine) && hasLocalAccess) {
                await this.enterTelegramMain();
                notifyLinkError();
                return;
            }
            this.showTelegramAuthError(error);
        }
    },

    showTelegramAuthError(error) {
        Telegram.init();
        const message = Telegram.errorMessage(error, 'Не удалось войти через Telegram');
        this.showScreen('landing');
        const landing = this.elements.screens.landing;
        if (!landing) return;
        landing.innerHTML = `
            <div class="flex-1 flex items-center justify-center p-6">
                <div class="w-full max-w-sm glass rounded-2xl p-5 text-center">
                    <h2 class="text-lg font-bold mb-2">Не удалось войти через Telegram</h2>
                    <p class="text-sm text-surface-500 dark:text-surface-400 mb-4">${escapeHtml(message)}</p>
                    <button type="button" data-action="telegram-retry"
                            class="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-500 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 font-semibold transition-all btn-press">
                        Повторить
                    </button>
                    <button type="button" data-action="show-auth"
                            class="w-full mt-2 py-2.5 rounded-xl border border-surface-200 dark:border-white/10 text-sm font-medium text-surface-700 dark:text-zinc-200 hover:bg-surface-100 dark:hover:bg-white/5 transition-all">
                        Войти по email
                    </button>
                </div>
            </div>
        `;
    },

    async retryTelegramAuth() {
        const button = this.elements.screens?.landing?.querySelector('[data-action="telegram-retry"]');
        if (button) button.disabled = true;
        try {
            await this.initTelegramSession();
        } finally {
            if (button) button.disabled = false;
        }
    },

    showLanding() {
        this.clearTokens();
        this.showScreen('landing');
        this.renderLanding();
    },
};
