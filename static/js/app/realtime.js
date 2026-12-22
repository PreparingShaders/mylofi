/**
 * Live channel (WebSocket) lifecycle: opening it with a fresh access token,
 * the single-flight renewal, the status listener that drives the offline banner
 * and the queue flush, re-authentication on a refused handshake, and the
 * "wait until open" helper.
 *
 * Methods are mixed into the `App` singleton, so `this.state`, `this.realtime`
 * and the sibling helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { NetworkBanner } from '../network.js';

export const realtimeMethods = {
    /**
     * Open the live channel used for background-analysis updates.
     *
     * The handshake is authenticated with the access token, so the token is
     * renewed first when it is about to expire: the server checks the token
     * once, during the handshake, and refuses it with a close the socket
     * cannot recover from on its own.
     */
    connectRealtime() {
        // Only one renewal at a time: the server rotates the refresh token,
        // so two parallel renewals would spend the same one twice and the
        // loser would sign the user out.
        if (this._realtimeConnectPromise) return;
        this._realtimeConnectPromise = this.ensureRealtimeToken()
            .then((token) => {
                if (!token) return;
                this.openRealtime(token);
            })
            .catch((error) => {
                console.warn('[App] Live channel could not be opened:', error);
            })
            .finally(() => {
                this._realtimeConnectPromise = null;
            });
    },

    /**
     * The access token the live channel should authenticate with.
     *
     * Returns null when there is no session. A token that is expired or
     * about to expire is refreshed first; `forceRefresh` does it even when
     * the token still looks alive, which is what a refused handshake needs.
     */
    async ensureRealtimeToken(forceRefresh = false) {
        const token = this.state.tokens?.access;
        if (!token) return null;
        if (!forceRefresh && !API.isTokenExpiring(token)) return token;

        console.log('[App] Renewing the access token for the live channel');
        try {
            const refreshed = await this.refreshAccessToken({ clearOnFailure: false });
            if (!refreshed) return null;
        } catch (error) {
            console.warn('[App] Token renewal for the live channel failed:', error);
            return null;
        }
        return this.state.tokens?.access || null;
    },

    /**
     * Put the socket on the given token and open it.
     *
     * The socket instance is kept across token changes: it carries the
     * reconnect and the heartbeat, and only the token it hands to the
     * handshake has to be current.
     */
    openRealtime(token) {
        // The session can be gone by the time the renewal answers - a
        // logout, a 403 - and a socket opened for it would linger behind
        // for a session that no longer exists.
        if (this.state.tokens?.access !== token) return;

        if (!this.realtime) {
            this.realtime = API.createWebSocket(token);
            // Kept as a reference so disconnectRealtime() can remove it: the
            // listener outlives the socket otherwise and would keep reacting
            // to 'closed' on the landing/login screen after a logout.
            this._realtimeStatusHandler = (e) => {
                const status = e?.detail?.status;
                if (status === 'open') {
                    this._realtimeAuthRetries = 0;
                    this.state.isOnline = true;
                    NetworkBanner.hide();
                    // ONLY place that triggers queue flush on network restore
                    if (this.state.tokens?.access && this.state.currentScreen === 'main') {
                        this.flushOfflineQueue().catch(() => {});
                        // No view refresh here. The socket also opens on a cold
                        // start and on every reconnect, and re-rendering the
                        // page would throw away fresh DOM and repeat every read
                        // request. Queue replay dispatches `mylofi:offline-sync`
                        // only when it actually changed data, and that path
                        // refreshes the view.
                    }
                } else if (status === 'unauthorized') {
                    // Auth rejection is not a connectivity loss: leave the
                    // offline banner untouched.
                } else if (status === 'closed') {
                    // A socket drop only means offline when the browser itself
                    // is offline AND the signed-in shell is on screen. A live
                    // network with a dropped socket is not an outage.
                    if (navigator.onLine === false && this.state.currentScreen === 'main') {
                        this.state.isOnline = false;
                        NetworkBanner.showOffline();
                    }
                }
            };
            window.addEventListener('mylofi:realtime-status', this._realtimeStatusHandler);
            this.realtime.on('unauthorized', () => {
                // The server refused the token the handshake carried. A
                // renewed one is worth one more attempt; the same one would
                // be refused again.
                if (this._realtimeAuthRetries >= 1) {
                    console.warn('[App] Live channel refused the access token, giving up');
                    this._realtimeAuthRetries = 0;
                    return;
                }
                this._realtimeAuthRetries += 1;
                this.ensureRealtimeToken(true)
                    .then((fresh) => {
                        if (!fresh) return;
                        this.realtime?.setToken(fresh);
                        this.realtime?.connect();
                    })
                    .catch((error) => {
                        console.warn('[App] Live channel re-authentication failed:', error);
                    });
            });
        }

        this.realtime.setToken(token);
        this.realtime.connect();
    },

    disconnectRealtime() {
        // Drop the status listener with the socket so a post-logout 'closed'
        // can never leak the offline banner onto the landing/login screen.
        if (this._realtimeStatusHandler) {
            window.removeEventListener('mylofi:realtime-status', this._realtimeStatusHandler);
            this._realtimeStatusHandler = null;
        }
        this.realtime?.close();
        this.realtime = null;
    },

    /**
     * Wait for the live channel to be open before relying on it.
     *
     * Returns true once the socket reports an open connection; returns false
     * on timeout or if there is no socket at all, so callers can still register
     * a listener that will fire when the connection eventually establishes.
     */
    async waitForRealtimeConnected(timeout = 5000) {
        if (!this.realtime) return false;
        if (this.realtime.isConnected()) return true;

        return new Promise(resolve => {
            const timer = setTimeout(() => {
                this.realtime?.off('status', onStatus);
                resolve(false);
            }, timeout);

            const onStatus = (status) => {
                if (status === 'open') {
                    clearTimeout(timer);
                    this.realtime?.off('status', onStatus);
                    resolve(true);
                }
            };
            this.realtime.on('status', onStatus);
        });
    },
};
