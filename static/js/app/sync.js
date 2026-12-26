/**
 * Offline sync wiring: IndexedDB init, the sync engine hooks (queue replay,
 * per-item resolution, workout/meal completion) and the queue flush, plus the
 * listeners that funnel resumes, sync completions and auth failures into the
 * app (visibility/focus/pageshow, offline-sync, meal-synced, SW messages).
 *
 * Methods are mixed into the `App` singleton, so `this.state` and the sibling
 * helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Camera } from '../camera.js';
import { DB } from '../db.js';
import { SyncEngine } from '../sync.js';
import { Workouts } from '../workouts.js';

export const syncMethods = {
    async initDBAndSync() {
        try {
            console.log('[App] Initializing DB...');
            await DB.init();
            console.log('[App] DB initialized');
            await this.initSyncEngine();
        } catch (e) {
            console.warn('[App] DB/Sync init failed:', e);
            try {
                await this.initSyncEngine();
            } catch (syncErr) {
                console.error('[App] Failed to init sync engine:', syncErr);
            }
        }
    },

    async initSyncEngine() {
        const onItemSynced = async (item, response, meta) => {
            try { await Workouts.handleSyncedItem(item, response, meta); } catch (e) { console.error('[App] handleSyncedItem:', e); }
            try { await Camera.handleSyncedMeal(item, response, meta); } catch (e) { console.error('[App] handleSyncedMeal:', e); }
        };
        const onOnline = () => {
            this.state.isOnline = true;
            this.updateNetworkBanner(true);
        };
        SyncEngine.setReplayFn((item) => API.replayQueuedItem(item));
        SyncEngine.setHooks({
            itemResolver: (item) => Workouts.resolveQueuedItem(item),
            onItemSynced,
            onOnline,
        });
        SyncEngine.init({
            replayFn: (item) => API.replayQueuedItem(item),
            itemResolver: (item) => Workouts.resolveQueuedItem(item),
            onItemSynced,
            onOnline,
        });
    },

    setupOfflineSync() {
        // Network state is managed by WebSocket status events
        // NetworkBanner handles UI display only

        // The app comes back from the background in two different ways:
        // `visibilitychange` on mobile browsers and `focus` on desktop and
        // on iOS Safari PWAs, where the visibility event is unreliable.
        // Both funnel into the same handler, which is single flighted, so a
        // resume never re-renders the view that is already on top.
        this._visibilityChangeHandler = () => {
            if (document.visibilityState !== 'visible') return;
            this.handleAppResume('visibility');
        };
        document.addEventListener('visibilitychange', this._visibilityChangeHandler);

        this._focusHandler = () => {
            if (document.visibilityState !== 'visible') return;
            this.handleAppResume('focus');
        };
        window.addEventListener('focus', this._focusHandler);

        // bfcache restore: the DOM is intact but timers were suspended.
        // Only fire on persisted (cached) restores, not on normal loads.
        this._pageshowHandler = (event) => {
            if (event.persisted) {
                this.handleAppResume('pageshow');
            }
        };
        window.addEventListener('pageshow', this._pageshowHandler);

        // Lists rendered from the read cache are stale right after a sync
        this._offlineSyncHandler = () => {
            this.updateNetworkBanner(true);
            if (this.state.currentScreen !== 'main') return;
            if (['nutrition', 'workouts', 'history', 'statistics', 'templates'].includes(this.state.currentPage)) {
                this.refreshCurrentView();
            }
        };
        window.addEventListener('mylofi:offline-sync', this._offlineSyncHandler);

        // A background read-cache refresh landed: the page was already painted
        // from cache, so re-render it in place with the fresh payload unless
        // the user is in the middle of a sheet/modal or the app is hidden.
        this._cacheUpdatedHandler = (event) => {
            if (this.state.currentScreen !== 'main') return;
            if (document.visibilityState === 'hidden') return;
            if (document.getElementById('modals')?.childElementCount > 0) return;
            if (typeof Nutrition?.hasOpenOverlay === 'function' && Nutrition.hasOpenOverlay()) return;
            const endpoint = String(event?.detail?.endpoint || '');
            const page = this.state.currentPage;
            const relevant = (page === 'nutrition'
                    && (endpoint.startsWith('/nutrition/') || endpoint.startsWith('/ai/synergy')))
                || (page === 'workouts' && endpoint.startsWith('/workouts/'));
            if (!relevant) return;
            if (this._cacheRefreshTimer) clearTimeout(this._cacheRefreshTimer);
            this._cacheRefreshTimer = setTimeout(() => {
                this._cacheRefreshTimer = null;
                if (this.state.currentScreen !== 'main') return;
                if (document.visibilityState === 'hidden') return;
                if (document.getElementById('modals')?.childElementCount > 0) return;
                if (typeof Nutrition?.hasOpenOverlay === 'function' && Nutrition.hasOpenOverlay()) return;
                this.refreshCurrentView();
            }, 200);
        };
        window.addEventListener('mylofi:cache-updated', this._cacheUpdatedHandler);

        // Re-render nutrition instantly when a queued meal finishes syncing
        // (pending → synced) so the carousel updates without a manual refresh.
        this._mealSyncedHandler = () => {
            if (this.state.currentScreen !== 'main') return;
            if (this.state.currentPage === 'nutrition') {
                this.refreshCurrentView();
            }
        };
        window.addEventListener('mylofi:meal-synced', this._mealSyncedHandler);

        // Sync engine halts and dispatches this when a queued replay hits 401/403
        // after refresh failed. Sign out and go to the landing screen.
        this._authFailedHandler = () => {
            console.warn('[App] Received auth-failed from SyncEngine, signing out');
            this.clearTokens();
            this.showScreen('landing');
            this.renderLanding();
            this.showToast('Сессия истекла. Пожалуйста, войдите снова.', 'info');
        };
        window.addEventListener('mylofi:auth-failed', this._authFailedHandler);

        // Background sync from service worker
        if ('serviceWorker' in navigator) {
            this._swMessageHandler = (event) => {
                if (event.data?.type === 'FLUSH_OFFLINE_QUEUE') {
                    console.log('[App] SW requested queue flush');
                    this.flushOfflineQueue().catch(() => {});
                }
                if (event.data?.type === 'SYNC_COMPLETE') {
                    this.updateNetworkBanner(true);
                    if (this.state.currentScreen === 'main' && ['nutrition', 'workouts', 'history'].includes(this.state.currentPage)) {
                        this.refreshCurrentView();
                    }
                }
            };
            navigator.serviceWorker.addEventListener('message', this._swMessageHandler);
        }
    },

    async flushOfflineQueue() {
        // Guard: no tokens = nothing to sync
        if (!this.state.tokens.access) return;
        
        // Guard: auth failed = session invalid, don't retry
        if (SyncEngine.authFailed) {
            console.log('[App] Auth session invalid, skipping offline queue flush');
            return;
        }
        
        // Guard: SyncEngine not initialized yet
        if (!SyncEngine.isReady()) {
            console.log('[App] SyncEngine not ready, deferring queue flush');
            // Schedule ONE retry after init (not a loop)
            setTimeout(() => this.flushOfflineQueue(), 100);
            return;
        }
        
        // Mutex: prevent concurrent flushes with guaranteed release
        if (this.state._flushLock) {
            console.log('[App] Queue flush already in progress, skipping duplicate');
            return;
        }
        
        this.state._flushLock = true;
        console.log('[App] Starting offline queue flush');
        
        try {
            await SyncEngine.processQueue();
            console.log('[App] Offline queue flush completed');
        } catch (e) {
            console.error('[App] Offline queue processing failed:', e);
        } finally {
            this.state._flushLock = false;
            console.log('[App] Flush lock released');
        }
    },
};
