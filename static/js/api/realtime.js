/**
 * The managed WebSocket connection to the live channel: reconnect with backoff,
 * heartbeat with pong timeout, re-auth on a refused handshake and re-broadcast
 * of incoming messages as window events.
 */
import {
    WS_PATH,
    TOKEN_EXPIRY_SKEW_MS,
    REALTIME_PING_INTERVAL_MS,
    REALTIME_PONG_TIMEOUT_MS,
    REALTIME_RECONNECT_BASE_MS,
    REALTIME_RECONNECT_MAX_MS,
    REALTIME_CLOSE_UNAUTHORIZED,
} from './constants.js';

export class RealtimeSocket {
    constructor(token) {
        this.token = token;
        this.socket = null;
        this.status = 'idle';
        this.listeners = new Map();
        this.reconnectAttempt = 0;
        this.reconnectTimer = null;
        this.pingTimer = null;
        this.pongTimer = null;
        this.closedByUser = false;
        this.waitingForOnline = false;

        // Debounce timers for status stability
        this._statusDebounceTimer = null;
        this._pendingStatus = null;
        this._stableStatus = 'idle';

        // Debounce delays (ms)
        this._debounceDelays = {
            open: 1500,        // Wait 1.5s stable before confirming online
            closed: 3000,      // Wait 3s stable before confirming offline
            unauthorized: 0,   // Auth rejection is immediate, never debounced
            connecting: 0      // No debounce for connecting
        };

        // An outage stops the reconnect loop until the browser says the
        // network is back; without this the socket would hammer a link that
        // is known to be down.
        this.onlineHandler = () => {
            if (!this.waitingForOnline) return;
            this.resume();
        };
        window.addEventListener('online', this.onlineHandler);
    }

    isConnected() {
        return this.status === 'open';
    }

    on(type, handler) {
        if (!this.listeners.has(type)) {
            this.listeners.set(type, new Set());
        }
        this.listeners.get(type).add(handler);
        return () => this.off(type, handler);
    }

    off(type, handler) {
        this.listeners.get(type)?.delete(handler);
    }

    emit(type, payload) {
        this.listeners.get(type)?.forEach((handler) => {
            try {
                handler(payload);
            } catch (error) {
                console.error('[Realtime] handler failed:', error);
            }
        });
    }

    setStatus(status) {
        // Clear any pending debounce
        if (this._statusDebounceTimer) {
            clearTimeout(this._statusDebounceTimer);
            this._statusDebounceTimer = null;
        }

        // If status hasn't actually changed (stable), no need to debounce
        if (this._stableStatus === status) {
            this._pendingStatus = null;
            return;
        }

        const delay = this._debounceDelays[status] ?? 0;
        
        if (delay === 0) {
            // No debounce needed (e.g., 'connecting')
            this._doSetStatus(status);
            return;
        }

        // Debounce: wait for stable status
        this._pendingStatus = status;
        this._statusDebounceTimer = setTimeout(() => {
            this._statusDebounceTimer = null;
            // Only commit if status hasn't flipped again during wait
            if (this._pendingStatus === status) {
                this._doSetStatus(status);
            }
            this._pendingStatus = null;
        }, delay);
    }

    // Internal method that actually emits the status
    _doSetStatus(status) {
        if (this.status === status) return;
        this.status = status;
        this._stableStatus = status;
        this.emit('status', status);
        window.dispatchEvent(new CustomEvent('mylofi:realtime-status', { detail: { status } }));
    }

    buildSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        // Auth travels in the HttpOnly access_token cookie attached by the
        // browser to this same-origin handshake; the token is never put in the
        // URL (logs/history/proxies).
        const url = `${protocol}//${window.location.host}${WS_PATH}`;
        return new WebSocket(url);
    }

    /**
     * Point the socket at a newer access token.
     *
     * The token is only checked during the handshake, so the one the next
     * reconnect would use has to be the current one - otherwise the socket
     * would come back with a token the server no longer accepts.
     */
    setToken(token) {
        if (!token || token === this.token) return;
        this.token = token;
    }

    connect() {
        if (!this.token) return;
        if (this.socket) {
            const readyState = this.socket.readyState;
            if (readyState === WebSocket.OPEN || readyState === WebSocket.CONNECTING) return;
        }

        this.closedByUser = false;
        this.setStatus('connecting');

        let socket;
        try {
            socket = this.buildSocket();
        } catch (error) {
            console.warn('[Realtime] Could not open the socket:', error);
            this.scheduleReconnect();
            return;
        }
        this.socket = socket;

        socket.onopen = () => {
            // A newer socket may have taken over while this one was
            // connecting; the stale one must not touch the shared state.
            if (this.socket !== socket) return;
            this.reconnectAttempt = 0;
            this.setStatus('open');
            this.startHeartbeat();
        };

        socket.onmessage = (event) => {
            if (this.socket !== socket) return;
            this.handleMessage(event);
        };

        socket.onerror = () => {
            // onclose always follows, and that is where the reconnect lives.
        };

        socket.onclose = (event) => {
            if (this.socket !== socket) return;
            this.stopHeartbeat();
            this.socket = null;

            // A refused handshake (4001) is an auth failure, not a network
            // drop: report it as its own status so the app never mistakes it
            // for lost connectivity, and never retry with the same token.
            if (event?.code === REALTIME_CLOSE_UNAUTHORIZED) {
                this.closedByUser = true;
                this.setStatus('unauthorized');
                this.emit('unauthorized', event);
                return;
            }

            // Genuine close (network drop or client close): the app decides
            // whether it means offline based on real connectivity.
            this.setStatus('closed');

            if (!this.closedByUser) {
                this.scheduleReconnect();
            }
        };
    }

    handleMessage(event) {
        let message = null;
        try {
            message = JSON.parse(event?.data);
        } catch (error) {
            return;
        }
        if (!message || typeof message !== 'object') return;

        const type = message.type;
        if (type === 'pong') {
            this.clearPongTimer();
            return;
        }
        if (type === 'ping') {
            this.send({ type: 'pong' });
            return;
        }

        this.emit(type, message.payload);
        // The window event follows the naming the rest of the app uses
        // ("mylofi:meal-update"), so the underscore of the wire type becomes
        // a hyphen here.
        window.dispatchEvent(new CustomEvent(`mylofi:${String(type).replace(/_/g, '-')}`, { detail: message.payload }));
    }

    send(data) {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
        try {
            this.socket.send(JSON.stringify(data));
            return true;
        } catch (error) {
            console.warn('[Realtime] Send failed:', error);
            return false;
        }
    }

    startHeartbeat() {
        this.stopHeartbeat();
        this.pingTimer = setInterval(() => {
            if (!this.send({ type: 'ping' })) return;
            // A ping that is never answered means the link is gone even
            // though the socket still believes it is open.
            this.clearPongTimer();
            this.pongTimer = setTimeout(() => {
                console.warn('[Realtime] Heartbeat timed out, dropping the socket');
                this.dropSocket();
            }, REALTIME_PONG_TIMEOUT_MS);
        }, REALTIME_PING_INTERVAL_MS);
    }

    clearPongTimer() {
        if (this.pongTimer) {
            clearTimeout(this.pongTimer);
            this.pongTimer = null;
        }
    }

    stopHeartbeat() {
        if (this.pingTimer) {
            clearInterval(this.pingTimer);
            this.pingTimer = null;
        }
        this.clearPongTimer();
    }

    dropSocket() {
        if (!this.socket) return;
        try {
            this.socket.close(4000, 'heartbeat timeout');
        } catch (error) {
            // The socket is already gone; onclose still runs the reconnect.
        }
    }

    scheduleReconnect() {
        if (this.closedByUser) return;
        if (this.reconnectTimer) return;

        // Under a real outage every attempt would fail the same way, so the
        // reconnect waits for the browser to report the network back instead.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            this.waitingForOnline = true;
            return;
        }

        const delay = Math.min(
            REALTIME_RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempt),
            REALTIME_RECONNECT_MAX_MS
        );
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, delay);
    }

    /** Reconnect as soon as the browser reports the network is back. */
    resume() {
        this.waitingForOnline = false;
        if (this.reconnectAttempt > 0) {
            this.reconnectAttempt = 0;
        }
        this.connect();
    }

    close() {
        this.closedByUser = true;
        this.waitingForOnline = false;
        this.stopHeartbeat();
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        if (this.onlineHandler) {
            window.removeEventListener('online', this.onlineHandler);
            this.onlineHandler = null;
        }
        if (this.socket) {
            try {
                this.socket.close(1000, 'client closed');
            } catch (error) {
                // Already closing.
            }
            this.socket = null;
        }
        this.setStatus('closed');
    }
}
