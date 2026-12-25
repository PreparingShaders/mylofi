/**
 * Public API surface: the REST client singleton plus the websocket factory.
 *
 * The implementation lives in ./api/*.js; this file only wires them together so
 * existing `import { API } from './api.js'` call sites keep working.
 */
import { APIClient } from './api/client.js';

export const API = new APIClient();
export { AI_PREVIEW_TIMEOUT_MS, AI_SUMMARY_TIMEOUT_MS } from './api/constants.js';
