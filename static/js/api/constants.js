/**
 * Shared API constants: the REST base, the websocket path, the timeouts, the
 * offline queue keys and the read-cache budget/relationships.
 */

export const API_BASE = `${window.location.origin}/api/v1`;

// The live channel sits next to the REST API, but it is NOT the API prefix:
// the websocket route is /api/v1/ws, and a handshake to /api/v1 matches no
// websocket route at all - the server answers it with a close before the
// handshake, which the browser reports as "403 Forbidden".
export const WS_PATH = '/api/v1/ws';

// How long before the expiry the access token is renewed for the handshake.
// The server checks the token once, at the handshake, so a token that dies
// a second later would leave the channel dead without a word.
export const TOKEN_EXPIRY_SKEW_MS = 30000;

export const OFFLINE_QUEUE_KEY = 'offline_sync_queue';
export const OFFLINE_MESSAGE = 'Сеть недоступна. Изменения сохранены локально и будут отправлены при появлении связи';
export const QUEUEABLE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const HOST_CHECK_TIMEOUT_MS = 3000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 10000;
export const UPLOAD_TIMEOUT_MS = 30000;
// The AI preview endpoint runs a background generation that the server allows
// up to ~45s, so give the frontend a roomier budget than the default 10s.
export const AI_PREVIEW_TIMEOUT_MS = 60000;
// Workout summary runs the full model cascade on the server (up to 90s).
// The default 10s request timeout aborted the POST while the coach was still
// answering, which surfaced as a fake "network unavailable" error.
export const AI_SUMMARY_TIMEOUT_MS = 100000;

export const READ_CACHE_PREFIX = 'offline_read_cache:';
export const READ_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const READ_CACHE_MAX_ENTRY_BYTES = 300 * 1024;
export const READ_CACHE_TOTAL_BYTES = 2 * 1024 * 1024;

// The live socket pings often enough that no middlebox in the path can drop
// the connection as idle, and it gives up on a link that stopped answering
// long before the TCP stack would notice.
export const REALTIME_PING_INTERVAL_MS = 25000;
export const REALTIME_PONG_TIMEOUT_MS = 10000;
export const REALTIME_RECONNECT_BASE_MS = 1000;
export const REALTIME_RECONNECT_MAX_MS = 30000;

// Close code the server sends when the handshake carried an invalid or
// expired token. Reconnecting with the same token cannot succeed.
export const REALTIME_CLOSE_UNAUTHORIZED = 4001;

// Every nutrition read the dashboard can be showing: the day log, the period
// summaries, the custom-range endpoints and the daily recap.
export const NUTRITION_READS = [
    'nutrition/logs',
    'nutrition/summary',
    'nutrition/week',
    'nutrition/month',
    'nutrition/range',
    'nutrition/daily-summary',
];

// Cache entries invalidated together when a mutation touches a resource.
// The coach's verdict is keyed to a session, so completing or editing a session
// moves the stored verdict with it - otherwise the history card would keep
// rendering a verdict for a session the user has since changed.
export const READ_CACHE_RELATIONSHIPS = {
    'workouts/sets': ['workouts/sessions', 'workouts/statistics', 'workouts/history', 'ai/workout-summary', 'workouts/muscle-map', 'workouts/programs'],
    'workouts/sessions': ['workouts/sessions', 'workouts/statistics', 'workouts/history', 'ai/workout-summary', 'workouts/muscle-map', 'workouts/programs'],
    'workouts/muscle-map': ['workouts/muscle-map'],
    'workouts/templates': ['workouts/templates', 'workouts/programs'],
    'workouts/programs': ['workouts/programs', 'workouts/templates', 'users/me/usage'],
    'workouts/preferences': ['workouts/preferences'],
    'ai/workout-summary': ['ai/workout-summary'],
    'nutrition/meals': NUTRITION_READS,
    'nutrition/photos': NUTRITION_READS,
    // Targets live on the user profile, so a profile change moves every
    // nutrition readout the dashboard renders.
    'users/me': ['users/me', 'users/me/usage', ...NUTRITION_READS],
};

/**
 * A managed WebSocket connection to the live channel.
 *
 * The channel is a notification bus, not a data source: it tells the app
 * that a background analysis landed, and everything else is still read over
 * REST. That is what makes the lifecycle below safe - a socket that never
 * opens, dies or is refused only removes the instant update, and the
 * polling fallback covers the rest.
 *
 * Responsibilities:
 *  - reconnect with backoff after a drop, so a backgrounded tab or a
 *    cellular handover recovers on its own;
 *  - ping the server and give up on a link that stopped answering, which
 *    detects an L3 block long before the TCP timeout would;
 *  - re-broadcast incoming messages as window events, so the views can
 *    subscribe without holding a reference to the socket.
 */
