/**
 * Seasonal New Year layer: global falling snow plus the garland and Santa hat
 * shown on the workouts hero map. The whole layer is controlled by the global
 * `new_year_enabled` flag (admin panel) and is intentionally dependency-light:
 * snow is one fixed canvas, decorations are pure CSS/HTML toggled by the
 * `ny-enabled` class on <html>.
 */

const CACHE_KEY = 'mylofi:new_year_enabled';
const REFRESH_THROTTLE_MS = 30_000;
const SNOW_COLOR_DARK = '248, 250, 252';
const SNOW_COLOR_LIGHT = '100, 116, 139';

/** Storage values are plain strings so a cached flag works on cold start. */
export function parseStoredFlag(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    return raw === '1' || raw === 'true';
}

/**
 * Garland draped across the top edge of the workouts hero map. Bulbs get
 * `--ny-i` so their twinkle runs out of phase instead of blinking in unison.
 */
export const NEW_YEAR_GARLAND_HTML = `
    <div class="ny-garland" aria-hidden="true">
        <svg class="ny-garland__wire" viewBox="0 0 400 24" preserveAspectRatio="none" focusable="false">
            <path d="M0 2 Q25 24 50 2 Q75 24 100 2 Q125 24 150 2 Q175 24 200 2 Q225 24 250 2 Q275 24 300 2 Q325 24 350 2 Q375 24 400 2"
                  fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
        <span class="ny-bulb ny-bulb--1" style="left: 6.25%; --ny-i: 0"></span>
        <span class="ny-bulb ny-bulb--2" style="left: 18.75%; --ny-i: 1"></span>
        <span class="ny-bulb ny-bulb--3" style="left: 31.25%; --ny-i: 2"></span>
        <span class="ny-bulb ny-bulb--4" style="left: 43.75%; --ny-i: 3"></span>
        <span class="ny-bulb ny-bulb--5" style="left: 56.25%; --ny-i: 4"></span>
        <span class="ny-bulb ny-bulb--6" style="left: 68.75%; --ny-i: 5"></span>
        <span class="ny-bulb ny-bulb--2" style="left: 81.25%; --ny-i: 6"></span>
        <span class="ny-bulb ny-bulb--1" style="left: 93.75%; --ny-i: 7"></span>
    </div>
`;

/**
 * Classic floppy Santa hat perched on the body-map figure: fluffy fur trim
 * across the hairline, red crown rising above the head and a tail drooping to
 * the right with a fur pompom beside the cheek.
 */
export const NEW_YEAR_SANTA_HAT_HTML = `
    <div class="ny-santa-hat" aria-hidden="true">
        <svg viewBox="0 0 124 102" fill="none" focusable="false">
            <defs>
                <linearGradient id="ny-hat-red" x1="28" y1="66" x2="92" y2="8" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#9f1239"/>
                    <stop offset="0.45" stop-color="#dc2626"/>
                    <stop offset="0.8" stop-color="#e11d48"/>
                    <stop offset="1" stop-color="#fb7185"/>
                </linearGradient>
                <linearGradient id="ny-hat-fur" x1="22" y1="38" x2="88" y2="76" gradientUnits="userSpaceOnUse">
                    <stop offset="0" stop-color="#ffffff"/>
                    <stop offset="0.6" stop-color="#fffaf2"/>
                    <stop offset="1" stop-color="#ece7df"/>
                </linearGradient>
            </defs>

            <!-- red crown and drooping tail -->
            <path d="M24 52C22 37 30 18 48 8C62 0 78 4 88 18C95 28 99 40 104 52C108 60 113 67 113 74C112 81 105 84 98 80C90 76 84 66 78 58C70 48 60 43 51 46C42 49 34 54 24 52Z"
                  fill="url(#ny-hat-red)" stroke="#881337" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M37 17C47 8 61 7 73 14" stroke="#fecdd3" stroke-width="2.2" stroke-linecap="round" opacity="0.38"/>
            <path d="M69 21C79 27 87 38 92 50" stroke="#7f1d1d" stroke-width="2" stroke-linecap="round" opacity="0.38"/>
            <path d="M95 56C100 62 104 68 107 74" stroke="#7f1d1d" stroke-width="2" stroke-linecap="round" opacity="0.42"/>
            <path d="M84 40C88 47 91 53 95 58" stroke="#7f1d1d" stroke-width="1.5" stroke-linecap="round" opacity="0.28"/>

            <!-- fur pompom at the end of the tail -->
            <g fill="url(#ny-hat-fur)" stroke="#e7e5e4" stroke-width="1">
                <circle cx="110" cy="77" r="11"/>
                <circle cx="101" cy="70" r="4.5"/>
                <circle cx="108" cy="66" r="4.2"/>
                <circle cx="117" cy="69" r="4.4"/>
                <circle cx="120" cy="78" r="4.2"/>
                <circle cx="116" cy="86" r="4.5"/>
                <circle cx="106" cy="86" r="4.3"/>
                <circle cx="100" cy="80" r="4.2"/>
            </g>
            <path d="M105 72C108 71 111 72 113 74M104 81C107 83 111 83 114 82" stroke="#e7e5e4" stroke-width="1.1" stroke-linecap="round" opacity="0.8"/>

            <!-- fluffy fur cuff across the hairline -->
            <g fill="url(#ny-hat-fur)" stroke="#e7e5e4" stroke-width="1">
                <path d="M15 54C17 46 29 41 44 41C60 40 76 43 87 49C93 52 96 57 94 63C91 69 79 72 65 72C48 72 31 69 21 64C16 61 14 58 15 54Z"/>
                <circle cx="21" cy="47" r="6.8"/>
                <circle cx="33" cy="42" r="7.8"/>
                <circle cx="46" cy="40" r="8.2"/>
                <circle cx="60" cy="40.5" r="7.8"/>
                <circle cx="73" cy="43" r="7.8"/>
                <circle cx="85" cy="48" r="7.2"/>
                <circle cx="92" cy="55" r="5.8"/>
                <circle cx="20" cy="62" r="6.8"/>
                <circle cx="31" cy="67" r="7.4"/>
                <circle cx="44" cy="70" r="7.8"/>
                <circle cx="58" cy="71" r="7.8"/>
                <circle cx="72" cy="70" r="7.6"/>
                <circle cx="83" cy="66" r="7.2"/>
                <circle cx="91" cy="61" r="5.8"/>
            </g>
            <path d="M29 52C31 50 34 50 36 52M43 48C46 46 49 46 52 48M59 49C62 47 65 47 68 49M75 51C78 50 80 51 82 53"
                  stroke="#d6d0c6" stroke-width="1.2" stroke-linecap="round" opacity="0.75"/>
            <path d="M35 62C38 64 42 64 45 62M54 65C57 67 61 67 64 65M73 64C76 65 79 64 81 62"
                  stroke="#d6d0c6" stroke-width="1.1" stroke-linecap="round" opacity="0.65"/>
        </svg>
    </div>
`;

export const NewYear = {
    STORAGE_KEY: CACHE_KEY,
    enabled: false,
    _initialized: false,
    _applied: null,
    _refreshPromise: null,
    _lastRefreshAt: 0,
    _canvas: null,
    _ctx: null,
    _flakes: [],
    _raf: 0,
    _width: 0,
    _height: 0,
    _dpr: 1,
    _time: 0,
    _lastFrame: 0,
    _resizeHandler: null,
    _visibilityHandler: null,
    _storageHandler: null,
    _mediaHandler: null,
    _motionQuery: null,

    _readCache() {
        try {
            return parseStoredFlag(localStorage.getItem(CACHE_KEY));
        } catch (error) {
            return null;
        }
    },

    _writeCache(enabled) {
        try {
            localStorage.setItem(CACHE_KEY, enabled ? '1' : '0');
        } catch (error) {
            /* storage can be unavailable in private mode; the flag still works in memory */
        }
    },

    _reducedMotion() {
        if (typeof window === 'undefined' || !window.matchMedia) return false;
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    },

    /** Load the cached flag immediately, then refresh it from the server. */
    init() {
        if (this._initialized) return this.refresh();
        this._initialized = true;
        const cached = this._readCache();
        if (cached !== null) this.setEnabled(cached);
        this._bindGlobalListeners();
        return this.refresh();
    },

    _bindGlobalListeners() {
        if (typeof document === 'undefined' || typeof window === 'undefined') return;

        this._visibilityHandler = () => {
            if (document.hidden) return;
            this.refresh();
        };
        document.addEventListener('visibilitychange', this._visibilityHandler);

        // Same-browser admin tabs: changing the switch updates other open tabs.
        this._storageHandler = (event) => {
            if (event.key !== CACHE_KEY) return;
            const next = parseStoredFlag(event.newValue);
            if (next !== null) this.setEnabled(next);
        };
        window.addEventListener('storage', this._storageHandler);

        if (window.matchMedia) {
            this._motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
            this._mediaHandler = () => {
                if (!this.enabled) return;
                if (this._reducedMotion()) this._stopSnow();
                else this._startSnow();
            };
            if (this._motionQuery.addEventListener) {
                this._motionQuery.addEventListener('change', this._mediaHandler);
            } else if (this._motionQuery.addListener) {
                this._motionQuery.addListener(this._mediaHandler);
            }
        }
    },

    /** Fetch the global flag. Throttled because resume events arrive in bursts. */
    refresh() {
        if (this._refreshPromise) return this._refreshPromise;
        const now = Date.now();
        if (now - this._lastRefreshAt < REFRESH_THROTTLE_MS) return Promise.resolve(null);
        this._lastRefreshAt = now;

        this._refreshPromise = (async () => {
            try {
                const { API } = await import('./api.js');
                const flags = await API.getFresh('/features');
                if (flags && typeof flags.new_year_enabled === 'boolean') {
                    this._writeCache(flags.new_year_enabled);
                    this.setEnabled(flags.new_year_enabled);
                    return flags;
                }
            } catch (error) {
                console.warn('[NewYear] Feature flag load failed:', error?.message || error);
                if (this._readCache() === null) this.setEnabled(true);
            } finally {
                this._refreshPromise = null;
            }
            return null;
        })();
        return this._refreshPromise;
    },

    setEnabled(enabled, { persist = false } = {}) {
        const next = Boolean(enabled);
        if (persist) this._writeCache(next);
        this.enabled = next;
        if (typeof document === 'undefined') return next;

        document.documentElement.classList.toggle('ny-enabled', next);
        if (next) this._startSnow();
        else this._stopSnow();

        if (this._applied !== next) {
            this._applied = next;
            document.dispatchEvent(new CustomEvent('mylofi:newyear-change', {
                detail: { enabled: next },
            }));
        }
        return next;
    },

    /* ============ Snow canvas ============ */

    _startSnow() {
        if (typeof document === 'undefined' || !document.body) return;
        if (this._reducedMotion()) {
            this._stopSnow();
            return;
        }
        if (this._canvas) return;

        const canvas = document.createElement('canvas');
        canvas.id = 'ny-snow';
        canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(canvas);
        this._canvas = canvas;
        this._ctx = canvas.getContext('2d');
        if (!this._ctx) {
            this._stopSnow();
            return;
        }

        this._resizeHandler = () => this._resize();
        window.addEventListener('resize', this._resizeHandler, { passive: true });
        this._resize();
        this._lastFrame = 0;
        this._raf = requestAnimationFrame((timestamp) => this._tick(timestamp));
    },

    _stopSnow() {
        if (this._raf) {
            cancelAnimationFrame(this._raf);
            this._raf = 0;
        }
        if (this._resizeHandler && typeof window !== 'undefined') {
            window.removeEventListener('resize', this._resizeHandler);
            this._resizeHandler = null;
        }
        this._canvas?.remove();
        this._canvas = null;
        this._ctx = null;
        this._flakes = [];
        this._lastFrame = 0;
        this._time = 0;
    },

    _resize() {
        if (!this._canvas || typeof window === 'undefined') return;
        const width = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
        const height = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this._width = width;
        this._height = height;
        this._dpr = dpr;
        this._canvas.width = Math.round(width * dpr);
        this._canvas.height = Math.round(height * dpr);
        this._canvas.style.width = `${width}px`;
        this._canvas.style.height = `${height}px`;
        this._ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
        this._seedFlakes();
    },

    _seedFlakes() {
        const area = this._width * this._height;
        const count = Math.max(22, Math.min(64, Math.round(area / 15000)));
        this._flakes = Array.from({ length: count }, () => this._makeFlake(true));
    },

    _makeFlake(anywhere) {
        const depth = 0.55 + Math.random() * 0.85;
        return {
            x: Math.random() * this._width,
            y: anywhere ? Math.random() * this._height : -6,
            radius: (0.8 + Math.random() * 1.7) * depth,
            depth,
            vy: (16 + Math.random() * 32) * depth,
            swayAmp: 5 + Math.random() * 13,
            swaySpeed: 0.45 + Math.random() * 0.8,
            phase: Math.random() * Math.PI * 2,
            alpha: 0.34 + Math.random() * 0.48,
        };
    },

    _tick(timestamp) {
        if (!this._canvas || !this._ctx) return;
        if (!this._lastFrame) this._lastFrame = timestamp;
        const dt = Math.min(0.05, (timestamp - this._lastFrame) / 1000 || 0.016);
        this._lastFrame = timestamp;
        this._time += dt;
        this._drawSnow(dt);
        this._raf = requestAnimationFrame((next) => this._tick(next));
    },

    _drawSnow(dt) {
        const ctx = this._ctx;
        const width = this._width;
        const height = this._height;
        ctx.clearRect(0, 0, width, height);

        const dark = document.documentElement.classList.contains('dark');
        const rgb = dark ? SNOW_COLOR_DARK : SNOW_COLOR_LIGHT;
        const time = this._time;

        for (const flake of this._flakes) {
            flake.y += flake.vy * dt;
            flake.x += Math.sin(time * flake.swaySpeed + flake.phase) * flake.swayAmp * dt;

            if (flake.y > height + 5) {
                flake.y = -5;
                flake.x = Math.random() * width;
            }
            if (flake.x < -6) flake.x = width + 6;
            else if (flake.x > width + 6) flake.x = -6;

            ctx.beginPath();
            ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${rgb}, ${flake.alpha})`;
            ctx.fill();

            if (flake.radius > 2) {
                ctx.beginPath();
                ctx.arc(flake.x, flake.y, flake.radius * 1.8, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(${rgb}, ${flake.alpha * 0.16})`;
                ctx.fill();
            }
        }
    },

    destroy() {
        this._stopSnow();
        if (typeof document !== 'undefined') {
            if (this._visibilityHandler) {
                document.removeEventListener('visibilitychange', this._visibilityHandler);
                this._visibilityHandler = null;
            }
            document.documentElement.classList.remove('ny-enabled');
        }
        if (typeof window !== 'undefined') {
            if (this._storageHandler) {
                window.removeEventListener('storage', this._storageHandler);
                this._storageHandler = null;
            }
        }
        if (this._motionQuery && this._mediaHandler) {
            if (this._motionQuery.removeEventListener) {
                this._motionQuery.removeEventListener('change', this._mediaHandler);
            } else if (this._motionQuery.removeListener) {
                this._motionQuery.removeListener(this._mediaHandler);
            }
        }
        this._motionQuery = null;
        this._mediaHandler = null;
        this._initialized = false;
        this._applied = null;
        this.enabled = false;
    },
};
