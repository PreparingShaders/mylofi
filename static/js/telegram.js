/**
 * Telegram Mini App integration: SDK bootstrap, safe-area variables, Telegram
 * initData authentication and account-linking helpers.
 *
 * The module never touches the bot token: only the raw `initData` string from
 * `Telegram.WebApp` is sent to the backend, which verifies its signature. In a
 * regular browser `isTelegramMiniApp()` is false and nothing here runs.
 */
import { API } from './api.js';
import { Theme } from './theme.js';

const LINK_CODE_RE = /^[A-Za-z0-9_-]{4,64}$/;
const SDK_URL = '/static/js/telegram-web-app.js';

// Stable reason codes returned by the backend mapped to readable messages.
const ERROR_MESSAGES = {
    email_already_used: 'Этот email уже зарегистрирован в MyLofi',
    email_already_set: 'Email уже привязан к аккаунту',
    invalid_code: 'Неверный код подтверждения',
    code_expired: 'Код истёк. Запросите новый',
    code_not_found: 'Код не найден. Запросите новый',
    telegram_already_linked: 'Telegram уже привязан к аккаунту',
    telegram_already_linked_to_other_account: 'К этому аккаунту уже привязан другой Telegram',
    telegram_account_has_data: 'Этот Telegram уже использовался в MyLofi, а аккаунт содержит данные. Объединение аккаунтов пока не поддерживается — войдите в нужный аккаунт на сайте',
    cannot_unlink_only_login: 'Нельзя отвязать Telegram: это единственный способ входа. Сначала добавьте email и пароль',
    telegram_auth_not_configured: 'Вход через Telegram не настроен на сервере',
    invalid_init_data: 'Не удалось подтвердить вход через Telegram. Откройте приложение заново из бота',
    init_data_expired: 'Сессия Telegram устарела. Закройте и заново откройте приложение из бота',
    invalid_link_code: 'Код привязки недействителен. Сгенерируйте новый в профиле',
    expired_link_code: 'Код привязки истёк. Сгенерируйте новый в профиле',
    link_code_used: 'Код привязки уже был использован. Сгенерируйте новый',
    account_deactivated: 'Аккаунт деактивирован',
    telegram_auth_conflict: 'Не удалось войти через Telegram. Попробуйте ещё раз',
    could_not_create_link_code: 'Не удалось создать код. Попробуйте ещё раз',
};

function cleanLinkCode(raw) {
    let value = String(raw || '').trim();
    if (value.startsWith('link_')) value = value.slice(5);
    return LINK_CODE_RE.test(value) ? value : '';
}

function getWebApp() {
    return window.Telegram?.WebApp || null;
}

/** Telegram launch markers available before the SDK script itself loads. */
function looksLikeTelegramLaunch() {
    if (typeof window === 'undefined') return false;
    const location = window.location || {};
    return Boolean(
        window.Telegram?.WebApp
        || window.TelegramWebviewProxy
        || /tgWebApp/i.test(String(location.hash || ''))
        || /[?&]tgWebApp/i.test(String(location.search || ''))
    );
}

export const Telegram = {
    _initialized: false,
    _sdkPromise: null,

    getWebApp,

    /**
     * Load the self-hosted Telegram SDK only inside Telegram. Regular browser
     * and PWA visits never request the script, and the SW caches it lazily
     * instead of precaching it for every user. App.init() awaits this before
     * checking isTelegramMiniApp(), since initData appears only after load.
     */
    ensureSdk(timeoutMs = 5000) {
        if (getWebApp()) return Promise.resolve(true);
        if (!looksLikeTelegramLaunch()) return Promise.resolve(false);
        if (this._sdkPromise) return this._sdkPromise;
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
            return Promise.resolve(false);
        }

        const promise = new Promise((resolve) => {
            let settled = false;
            let timer = null;
            const finish = (loaded) => {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                resolve(Boolean(loaded && getWebApp()));
            };
            const parent = document.head || document.documentElement;
            if (!parent || typeof parent.appendChild !== 'function') {
                finish(false);
                return;
            }
            const script = document.createElement('script');
            script.src = SDK_URL;
            script.async = true;
            script.onload = () => finish(true);
            script.onerror = () => finish(false);
            timer = setTimeout(() => finish(Boolean(getWebApp())), timeoutMs);
            parent.appendChild(script);
        });
        this._sdkPromise = promise.then((ok) => {
            if (!ok) this._sdkPromise = null;
            return ok;
        });
        return this._sdkPromise;
    },

    isTelegramMiniApp() {
        return Boolean(getWebApp()?.initData);
    },

    getInitData() {
        return String(getWebApp()?.initData || '');
    },

    getStartParam() {
        const unsafe = getWebApp()?.initDataUnsafe;
        return String(unsafe?.start_param || '').trim();
    },

    /**
     * The link code comes from `?link_code=...` (the bot's web_app URL) or, as
     * a fallback, from Telegram's `start_param` (`link_<code>`).
     */
    getLinkCode() {
        try {
            const fromQuery = cleanLinkCode(new URLSearchParams(window.location.search).get('link_code'));
            if (fromQuery) return fromQuery;
        } catch (error) { /* ignore malformed URL */ }

        // Telegram appends launch params to the hash as well (startapp links).
        try {
            const hashParams = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
            const rawHashParam = hashParams.get('tgWebAppStartParam') || hashParams.get('startapp');
            if (rawHashParam && rawHashParam.trim().startsWith('link_')) {
                const fromHash = cleanLinkCode(rawHashParam);
                if (fromHash) return fromHash;
            }
        } catch (error) { /* ignore malformed hash */ }

        const startParam = this.getStartParam();
        if (startParam.startsWith('link_')) {
            const fromStartParam = cleanLinkCode(startParam);
            if (fromStartParam) return fromStartParam;
        }
        return '';
    },

    clearLinkCodeFromUrl() {
        try {
            const url = new URL(window.location.href);
            if (!url.searchParams.has('link_code')) return;
            url.searchParams.delete('link_code');
            window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        } catch (error) {
            console.warn('[Telegram] Could not clear link_code from URL:', error);
        }
    },

    init() {
        const tg = getWebApp();
        if (!tg) return;
        if (!this._initialized) {
            this._initialized = true;
            document.documentElement.classList.add('is-telegram-miniapp');
            try { tg.ready?.(); } catch (error) { console.warn('[Telegram] ready() failed:', error); }
            try { tg.expand?.(); } catch (error) { console.warn('[Telegram] expand() failed:', error); }
            try { tg.disableVerticalSwipes?.(); } catch (error) { /* older clients */ }

            this._applySafeArea(tg);
            const scheme = tg.colorScheme;
            if (scheme === 'dark' || scheme === 'light') Theme.setTelegramScheme(scheme);

            try {
                tg.onEvent?.('themeChanged', () => {
                    const next = getWebApp()?.colorScheme;
                    if (next === 'dark' || next === 'light') Theme.setTelegramScheme(next);
                });
                tg.onEvent?.('safeAreaChanged', () => this._applySafeArea(getWebApp()));
                tg.onEvent?.('contentSafeAreaChanged', () => this._applySafeArea(getWebApp()));
                tg.onEvent?.('fullscreenChanged', () => this._applySafeArea(getWebApp()));
                tg.onEvent?.('fullscreenFailed', (event) => {
                    console.warn('[Telegram] requestFullscreen failed:', event?.error || event);
                });
            } catch (error) {
                console.warn('[Telegram] Event subscription failed:', error);
            }

            this._requestFullscreen(tg);
        }
        // Existing service worker registrations can serve an outdated shell
        // inside the WebView; the Mini App uses the network instead.
        this.disableServiceWorker();
    },

    _requestFullscreen(tg) {
        const platform = String(tg?.platform || '').toLowerCase();
        const isMobile = platform === 'ios' || platform === 'android' || platform === 'android_x';
        if (!isMobile || typeof tg.requestFullscreen !== 'function') return;
        try {
            if (typeof tg.isVersionAtLeast !== 'function' || !tg.isVersionAtLeast('8.0')) return;
            if (tg.isFullscreen) return;
            tg.requestFullscreen();
        } catch (error) {
            console.warn('[Telegram] Could not request fullscreen:', error);
        }
    },

    _applySafeArea(tg) {
        if (!tg) return;
        const root = document.documentElement;
        const safe = tg.safeAreaInset || {};
        const content = tg.contentSafeAreaInset || {};
        // In standard (non-fullscreen) mode Telegram renders its opaque header
        // above the WebView, so the webview already starts below the notch and
        // header. Adding the top inset there leaves an empty strip; only in
        // fullscreen mode do the status bar and Telegram controls overlay our
        // content.
        const fullscreen = Boolean(tg.isFullscreen);
        const top = fullscreen
            ? Math.max(0, Number(safe.top) || 0) + Math.max(0, Number(content.top) || 0)
            : 0;
        const bottom = Math.max(0, Number(safe.bottom) || 0) + Math.max(0, Number(content.bottom) || 0);
        const left = Math.max(0, Number(safe.left) || 0) + Math.max(0, Number(content.left) || 0);
        const right = Math.max(0, Number(safe.right) || 0) + Math.max(0, Number(content.right) || 0);

        // Always write an explicit top value, including 0px, so the CSS does
        // not fall back to env(safe-area-inset-top) inside Telegram (the
        // WebView can report a device inset even when its top is already
        // below the native header).
        root.style.setProperty('--tg-safe-area-top', `${top}px`);

        const setInset = (name, value) => {
            if (value > 0) root.style.setProperty(name, `${value}px`);
            else root.style.removeProperty(name);
        };
        setInset('--tg-safe-area-bottom', bottom);
        setInset('--tg-safe-area-left', left);
        setInset('--tg-safe-area-right', right);
    },

    /**
     * Exchange verified `initData` (and optional link code) for a MyLofi
     * session. The server sets the HttpOnly auth cookies in the response.
     */
    async authenticate({ linkCode = '' } = {}) {
        const initData = this.getInitData();
        if (!initData) {
            const error = new Error('Telegram initData недоступна');
            error.code = 'no_init_data';
            throw error;
        }
        const body = { init_data: initData };
        const code = cleanLinkCode(linkCode);
        if (code) body.link_code = code;
        // Auth must never enter the offline sync queue: replaying initData
        // later would be useless and would persist a signed payload.
        return API.postImmediate('/auth/telegram', body, null);
    },

    async disableServiceWorker() {
        if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
        try {
            const registrations = await navigator.serviceWorker.getRegistrations();
            await Promise.all(registrations.map((registration) =>
                registration.unregister().catch(() => false)
            ));
        } catch (error) {
            console.warn('[Telegram] Failed to unregister service workers:', error);
        }
    },

    /**
     * Extract a stable `detail` code from an API error. The REST client puts
     * string details on `error.data.detail` and structured ones on `error.detail`.
     */
    errorCode(error) {
        const candidates = [
            error?.data?.detail,
            error?.detail?.code,
            error?.detail,
            error?.code,
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'string' && candidate) return candidate;
            if (candidate && typeof candidate === 'object' && typeof candidate.code === 'string') {
                return candidate.code;
            }
        }
        return '';
    },

    errorMessage(error, fallback = 'Что-то пошло не так') {
        const code = this.errorCode(error);
        if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
        if (error?.status === 429) {
            if (error?.retryAfter) {
                return `Слишком много запросов. Повторите через ${error.retryAfter} с.`;
            }
            return typeof error?.message === 'string' && error.message
                ? error.message
                : 'Слишком много запросов. Попробуйте позже.';
        }
        if (error?.isNetworkError || error?.status === 0 || !navigator.onLine) {
            return 'Нет соединения с сервером. Проверьте интернет и попробуйте снова.';
        }
        if (error?.status === 401) {
            return ERROR_MESSAGES.invalid_init_data;
        }
        if (error?.status >= 500) {
            return 'Сервер временно недоступен. Попробуйте позже.';
        }
        if (typeof error?.message === 'string' && error.message) return error.message;
        return fallback;
    },
};
