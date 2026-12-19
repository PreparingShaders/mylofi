/**
 * ExercisePicker - shared component for picking exercises from the catalog.
 * Used by:
 *   - Build Workout modal (showBuildWorkout, multi-select)
 *   - Add Exercise to Session modal (showAddExerciseModal, single-select)
 *   - Progress -> Muscles "Найти упражнения" (map target, multi-select)
 *
 * The picker has two views in the same modal instance: group tiles and the
 * SVG body map. Switching never recreates the modal, so search and selection
 * survive it. Map filtering is pure JS over the cached catalog, so it works
 * offline too.
 */
import { API } from '../api.js';
import { ExerciseCatalogStore } from './exerciseCatalogStore.js';
import { createBodyMap } from './bodyMap.js';
import { filterExercisesByTarget, getMatchedTarget } from './exerciseTargets.js';

const ALL_GROUPS = '__all__';
const SEARCH_DEBOUNCE_MS = 300;

export const ExercisePicker = {
    /**
     * Open the exercise picker modal.
     * @param {Object} options
     * @param {Object} options.app - App instance
     * @param {string} options.token - Auth token
     * @param {boolean} options.multi - Allow multiple selection (builder mode)
     * @param {Array} options.preSelected - Pre-selected exercise IDs (for builder)
     * @param {Object} options.initialTarget - { group, region, role } to open in map mode
     * @param {Function} options.onSelect - Callback when exercise(s) selected: (exercises) => void
     * @param {Function} options.onClose - Callback when modal closes
     * @param {string} options.title - Modal title
     * @param {string} options.selectButtonText - Text for confirm button (multi mode)
     */
    async open({
        app,
        token,
        multi = false,
        preSelected = [],
        initialTarget = null,
        onSelect,
        onClose,
        title = 'Выбрать упражнение',
        selectButtonText = 'Далее',
    }) {
        const existing = document.getElementById('exercise-picker-modal');
        if (existing) existing.remove();

        this.app = app;
        this.multi = multi;
        this._closed = false;
        this.selected = new Set(preSelected.map(e => String(e.id || e)));
        this.onSelect = onSelect;
        this.onClose = onClose;

        let meta = {
            muscle_groups: {},
            muscle_group_order: [],
            equipment: {},
            muscle_regions: {},
            svg_region_bindings: {},
            body_muscle_groups: [],
        };
        let exercises = [];
        let search = '';
        let searchTimer = null;
        let settle = null;
        let loadError = false;
        // null - group tiles, ALL_GROUPS - whole catalogue, otherwise a slug.
        let activeGroup = null;

        let mode = initialTarget ? 'map' : 'groups';
        let mapTarget = initialTarget
            ? { group: initialTarget.group || null, region: initialTarget.region || null }
            : { group: null, region: null };
        let mapRole = initialTarget?.role || 'any';
        let mapView = 'front';
        // On phones the map picker is a two-step flow: first choose a muscle,
        // then the map collapses and the exercise list fills the sheet. On
        // desktop map and results stay visible side by side.
        const isNarrowViewport = () =>
            typeof window !== 'undefined'
            && typeof window.matchMedia === 'function'
            && window.matchMedia('(max-width: 639px)').matches;
        let mapStep = initialTarget ? 'results' : 'map';
        let mapInstance = null;
        let muscleMapData = null;
        let muscleMapRequested = false;

        // Prefer the live catalog; the shared store falls back to IndexedDB.
        try {
            const result = await ExerciseCatalogStore.load(token);
            meta = { ...meta, ...(result.meta || {}) };
            exercises = Array.isArray(result.exercises) ? result.exercises : [];
            if (result.fromCache) {
                app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
            }
        } catch (err) {
            loadError = true;
            console.error('[ExercisePicker] Failed to load catalog:', err);
            app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
        }

        if (mapTarget.region && !mapTarget.group) {
            mapTarget.group = meta.muscle_regions?.[mapTarget.region]?.group || null;
        }

        // Ordered list of muscle groups that actually exist in the meta payload.
        const groupKeys = () => {
            const groups = meta.muscle_groups || {};
            const order = Array.isArray(meta.muscle_group_order)
                ? meta.muscle_group_order
                : [];
            const keys = [];
            const seen = new Set();
            for (const key of order) {
                if (groups[key] && !seen.has(key)) {
                    keys.push(key);
                    seen.add(key);
                }
            }
            for (const key of Object.keys(groups)) {
                if (!seen.has(key)) {
                    keys.push(key);
                    seen.add(key);
                }
            }
            return keys;
        };

        const bodyGroupKeys = () => {
            const declared = Array.isArray(meta.body_muscle_groups)
                ? meta.body_muscle_groups
                : [];
            if (declared.length) {
                return declared.filter(key => meta.muscle_groups?.[key] || true);
            }
            return groupKeys().filter(key => key !== 'full_body' && key !== 'cardio');
        };

        const groupedExercises = () => {
            const buckets = new Map(groupKeys().map(key => [key, []]));
            for (const ex of exercises) {
                if (!buckets.has(ex.muscle_group)) buckets.set(ex.muscle_group, []);
                buckets.get(ex.muscle_group).push(ex);
            }
            return buckets;
        };

        const groupLabel = (key) =>
            this.escapeHtml(meta.muscle_groups?.[key] || key);

        const regionLabel = (key) => {
            const label = meta.muscle_regions?.[key]?.label || key;
            return this.escapeHtml(label);
        };

        const countLabel = (count) => {
            const mod10 = count % 10;
            const mod100 = count % 100;
            if (mod10 === 1 && mod100 !== 11) return `${count} упражнение`;
            if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
                return `${count} упражнения`;
            }
            return `${count} упражнений`;
        };

        const groupTileHtml = (key, label, count, wide = false) => `
            <button type="button"
                    data-ep-group="${this.escapeHtml(key)}"
                    class="glass rounded-2xl p-4 text-left btn-press transition-all hover:scale-[1.02] flex flex-col justify-between min-h-[86px] ${wide ? 'col-span-2' : ''}">
                <span class="text-sm font-bold text-surface-900 dark:text-surface-50">${label}</span>
                <span class="mt-2 text-[11px] font-medium text-surface-400 dark:text-surface-500">${countLabel(count)}</span>
            </button>
        `;

        const roleLabel = (role) => {
            if (role === 'primary') return 'Основное';
            if (role === 'secondary') return 'Вспомогательное';
            return '';
        };

        const exerciseTileHtml = (ex, showGroup, matchedTarget = null) => {
            const isSelected = this.selected.has(String(ex.id));
            const matchedRole = matchedTarget?.role || null;
            const regionText = matchedTarget?.region
                ? (meta.muscle_regions?.[matchedTarget.region]?.label || '')
                : '';
            const roleClass = matchedRole === 'primary'
                ? 'bg-lime-500/15 text-lime-700 dark:text-lime-300'
                : 'bg-sky-500/10 text-sky-600 dark:text-sky-300';
            return `
                <button type="button"
                        data-ex-id="${ex.id}"
                        aria-pressed="${isSelected}"
                        class="glass rounded-xl p-3 text-left btn-press transition-all hover:scale-[1.01] ${isSelected ? 'ring-2 ring-lime-500 bg-lime-50 dark:bg-lime-900/20' : ''}">
                    <div class="flex items-start gap-2">
                        <div class="flex-1 min-w-0">
                            <div class="font-semibold text-sm leading-snug text-surface-900 dark:text-surface-50">${this.escapeHtml(ex.name)}</div>
                            <div class="mt-1 flex flex-wrap items-center gap-1">
                                ${matchedRole ? `<span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded ${roleClass}">${roleLabel(matchedRole)}</span>` : ''}
                                ${showGroup ? `<span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${groupLabel(ex.muscle_group)}</span>` : ''}
                                <span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-lime-500/15 text-lime-600 dark:text-lime-300">${this.escapeHtml(meta.equipment?.[ex.equipment] || ex.equipment)}</span>
                                ${regionText ? `<span class="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${this.escapeHtml(regionText)}</span>` : ''}
                            </div>
                        </div>
                        ${multi ? `
                            <svg class="w-5 h-5 flex-shrink-0 mt-0.5 ${isSelected ? 'text-lime-600 dark:text-lime-300' : 'text-surface-300 dark:text-surface-600'}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                ${isSelected
                                    ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>'
                                    : '<circle cx="12" cy="12" r="8" stroke-width="1.5"/><path stroke-linecap="round" stroke-width="1.5" d="M12 8v8M8 12h8"/>'}
                            </svg>
                        ` : `
                            <span class="text-surface-400 dark:text-surface-500 flex-shrink-0 mt-0.5" aria-hidden="true">⇢</span>
                        `}
                    </div>
                </button>
            `;
        };

        const viewHeaderHtml = (label, count) => `
            <div class="flex items-center gap-2">
                <button type="button" data-ep-back aria-label="Назад"
                        class="w-9 h-9 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 flex-shrink-0 hover:bg-zinc-200 dark:hover:bg-white/10 transition-colors">←</button>
                <div class="min-w-0 flex-1">
                    <div class="text-sm font-bold truncate text-surface-900 dark:text-surface-50">${label}</div>
                    <div class="text-[11px] font-medium text-surface-400 dark:text-surface-500">${countLabel(count)}</div>
                </div>
            </div>
        `;

        const gridHtml = (items, showGroup, targetOptions = null) => `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${items.map((ex) => exerciseTileHtml(
                    ex,
                    showGroup,
                    targetOptions ? getMatchedTarget(ex, targetOptions) : null
                )).join('')}
            </div>
        `;

        const emptyHtml = (text) =>
            `<div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">${this.escapeHtml(text)}</div>`;

        const homeHtml = () => {
            const groups = [...groupedExercises().entries()].filter(([, items]) => items.length);
            return `
                <div class="grid grid-cols-2 gap-2">
                    ${groupTileHtml(ALL_GROUPS, 'Все упражнения', exercises.length, true)}
                    ${groups.map(([key, items]) => groupTileHtml(key, groupLabel(key), items.length)).join('')}
                </div>
            `;
        };

        let root = null;
        let panel = null;

        const mapHasTarget = () => Boolean(mapTarget.group || mapTarget.region);

        const syncMapViewButtons = () => {
            root?.querySelectorAll('[data-ep-map-view]').forEach((button) => {
                const active = button.dataset.epMapView === mapView;
                button.setAttribute('aria-pressed', String(active));
                button.classList.toggle('bg-lime-500', active);
                button.classList.toggle('text-zinc-950', active);
                button.classList.toggle('bg-zinc-100', !active);
                button.classList.toggle('text-surface-600', !active);
                button.classList.toggle('dark:bg-white/5', !active);
                button.classList.toggle('dark:text-surface-300', !active);
            });
        };

        const updateMapSelection = (focusSelector = null) => {
            if (!mapInstance) return;
            Promise.resolve(mapInstance.select({ group: mapTarget.group, region: mapTarget.region }))
                .then(() => {
                    if (!mapInstance) return;
                    const nextView = mapInstance.getView();
                    if (nextView && nextView !== mapView) {
                        mapView = nextView;
                        syncMapViewButtons();
                    }
                })
                .catch(() => {});
            renderMapSide(focusSelector);
        };

        const handleMapSelect = (payload) => {
            if (!payload) return;
            mapTarget = {
                group: payload.group || null,
                // In pick intent bodyMap sends region:null so the first tap opens
                // the whole group; region chips narrow it afterwards.
                region: payload.region || null,
            };
            if (isNarrowViewport()) mapStep = 'results';
            renderMapSide();
            render();
        };

        const renderMapSide = (focusSelector = null) => {
            const sideEl = root?.querySelector('#ep-map-side');
            if (!sideEl) return;
            if (root?.querySelector('#ep-map-pane')?.classList.contains('hidden')) {
                sideEl.innerHTML = '';
                return;
            }
            const narrow = isNarrowViewport();
            const targetActive = mapHasTarget();
            const summary = mapTarget.region
                ? `${groupLabel(mapTarget.group)} · ${regionLabel(mapTarget.region)}`
                : mapTarget.group
                    ? groupLabel(mapTarget.group)
                    : 'Выберите мышцу';
            const regions = mapTarget.group
                ? Object.entries(meta.muscle_regions || {})
                    .filter(([, entry]) => entry?.group === mapTarget.group)
                : [];
            const recoveryStatus = muscleMapData?.groups?.[mapTarget.group]?.recovery_status;
            const fatigueWarning = mapTarget.group && ['fatigued', 'high_fatigue'].includes(recoveryStatus);
            const roleOptions = [
                ['any', 'Все'],
                ['primary', 'Основные'],
                ['secondary', 'Вспомогательные'],
            ];
            sideEl.innerHTML = `
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <div class="text-[10px] uppercase tracking-wider font-semibold text-surface-400">Выбрано</div>
                        <div class="text-sm font-bold leading-snug">${summary}</div>
                    </div>
                    ${targetActive ? `
                        <button type="button" data-ep-target-reset
                                class="flex-shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-white/10">
                            Сбросить
                        </button>
                    ` : ''}
                </div>
                ${fatigueWarning ? `
                    <div class="rounded-xl border border-amber-500/20 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-700 dark:text-amber-300">
                        Эта группа недавно получала нагрузку — ориентируйтесь на самочувствие.
                    </div>
                ` : ''}
                <div class="space-y-1">
                    <div class="text-[10px] uppercase tracking-wider font-semibold text-surface-400">Группы</div>
                    <div class="ep-chip-row">
                        ${bodyGroupKeys().map((key) => `
                            <button type="button" data-ep-map-group="${this.escapeHtml(key)}"
                                    aria-pressed="${mapTarget.group === key}"
                                    class="min-h-[36px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${mapTarget.group === key ? 'bg-lime-500 text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                ${groupLabel(key)}
                            </button>
                        `).join('')}
                    </div>
                </div>
                ${regions.length ? `
                    <div class="space-y-1">
                        <div class="text-[10px] uppercase tracking-wider font-semibold text-surface-400">Регионы</div>
                        <div class="ep-chip-row">
                            <button type="button" data-ep-map-region=""
                                    aria-pressed="${!mapTarget.region}"
                                    class="min-h-[36px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${!mapTarget.region ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                Вся группа
                            </button>
                            ${regions.map(([key, entry]) => `
                                <button type="button" data-ep-map-region="${this.escapeHtml(key)}"
                                        aria-pressed="${mapTarget.region === key}"
                                        class="min-h-[36px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${mapTarget.region === key ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                    ${this.escapeHtml(entry?.label || key)}
                                </button>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
                ${mapTarget.group && !narrow ? `
                    <div class="space-y-1">
                        <div class="text-[10px] uppercase tracking-wider font-semibold text-surface-400">Роль цели</div>
                        <div class="ep-chip-row">
                            ${roleOptions.map(([key, label]) => `
                                <button type="button" data-ep-role="${key}"
                                        aria-pressed="${mapRole === key}"
                                        class="min-h-[36px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${mapRole === key ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                    ${label}
                                </button>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
            `;
            if (focusSelector) sideEl.querySelector(focusSelector)?.focus();
        };

        const ensureMap = () => {
            if (mapInstance) return;
            const host = root?.querySelector('#ep-map-svg');
            if (!host) return;
            mapInstance = createBodyMap(host, {
                meta,
                view: mapView,
                mode: 'load',
                intent: 'pick',
                onSelect: handleMapSelect,
            });
            if (mapHasTarget()) {
                Promise.resolve(mapInstance.select({ group: mapTarget.group, region: mapTarget.region }))
                    .then(() => {
                        if (!mapInstance) return;
                        const nextView = mapInstance.getView();
                        if (nextView && nextView !== mapView) {
                            mapView = nextView;
                            syncMapViewButtons();
                        }
                    })
                    .catch(() => {});
            }
            if (!muscleMapRequested) {
                muscleMapRequested = true;
                API.get('/workouts/muscle-map', token)
                    .then((data) => {
                        if (this._closed || !data) return;
                        muscleMapData = data;
                        if (mapInstance) {
                            mapInstance.setMetrics(data.groups || {}, data.regions || {});
                        }
                        renderMapSide();
                        if (mode === 'map' && isNarrowViewport() && mapStep === 'results') {
                            render();
                        }
                    })
                    .catch(() => {
                        // The picker must remain fully usable without analytics.
                    });
            }
        };

        const mapResultsHeaderHtml = (summary, count) => {
            const narrow = isNarrowViewport();
            const regions = mapTarget.group
                ? Object.entries(meta.muscle_regions || {})
                    .filter(([, entry]) => entry?.group === mapTarget.group)
                : [];
            const recoveryStatus = muscleMapData?.groups?.[mapTarget.group]?.recovery_status;
            const fatigueWarning = narrow && mapTarget.group
                && ['fatigued', 'high_fatigue'].includes(recoveryStatus);
            const roleOptions = [
                ['any', 'Все'],
                ['primary', 'Основные'],
                ['secondary', 'Вспомогательные'],
            ];
            return `
                <div class="space-y-1.5">
                    <div class="flex items-center gap-2">
                        <button type="button" data-ep-map-back aria-label="Назад к карте"
                                class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400">←</button>
                        <div class="min-w-0 flex-1">
                            <div class="truncate text-sm font-bold text-surface-900 dark:text-surface-50">${summary}</div>
                            <div class="text-[11px] font-medium text-surface-400 dark:text-surface-500">${countLabel(count)}</div>
                        </div>
                        <button type="button" data-ep-target-reset
                                class="flex-shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-white/10">
                            Сбросить
                        </button>
                    </div>
                    ${fatigueWarning ? `
                        <div class="rounded-xl border border-amber-500/20 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-700 dark:text-amber-300">
                            Эта группа недавно получала нагрузку — ориентируйтесь на самочувствие.
                        </div>
                    ` : ''}
                    ${regions.length ? `
                        <div class="ep-chip-row">
                            <button type="button" data-ep-map-region=""
                                    aria-pressed="${!mapTarget.region}"
                                    class="min-h-[34px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${!mapTarget.region ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                Вся группа
                            </button>
                            ${regions.map(([key, entry]) => `
                                <button type="button" data-ep-map-region="${this.escapeHtml(key)}"
                                        aria-pressed="${mapTarget.region === key}"
                                        class="min-h-[34px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${mapTarget.region === key ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                    ${this.escapeHtml(entry?.label || key)}
                                </button>
                            `).join('')}
                        </div>
                    ` : ''}
                    <div class="ep-chip-row">
                        ${roleOptions.map(([key, label]) => `
                            <button type="button" data-ep-role="${key}"
                                    aria-pressed="${mapRole === key}"
                                    class="min-h-[34px] rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${mapRole === key ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                ${label}
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        };

        const renderModeChrome = () => {
            if (!root) return;
            root.querySelectorAll('[data-ep-mode]').forEach((btn) => {
                const active = btn.dataset.epMode === mode;
                btn.setAttribute('aria-pressed', String(active));
                btn.classList.toggle('bg-white', active);
                btn.classList.toggle('dark:bg-zinc-800', active);
                btn.classList.toggle('shadow-sm', active);
                btn.classList.toggle('text-surface-900', active);
                btn.classList.toggle('dark:text-surface-50', active);
                btn.classList.toggle('text-surface-500', !active);
                btn.classList.toggle('dark:text-surface-400', !active);
            });
            const narrow = isNarrowViewport();
            const needle = search.trim();
            const showMapPane = mode === 'map'
                && (!narrow || (mapStep === 'map' && !needle));
            const mapPane = root.querySelector('#ep-map-pane');
            mapPane?.classList.toggle('hidden', !showMapPane);
            const listEl = root.querySelector('#ep-list');
            const hideList = narrow && mode === 'map' && mapStep === 'map' && !needle;
            listEl?.classList.toggle('hidden', hideList);
            if (panel) {
                panel.classList.toggle('sm:max-w-3xl', mode === 'map');
                panel.classList.toggle('sm:max-w-md', mode !== 'map');
            }
            if (mode === 'map') {
                ensureMap();
                if (showMapPane) {
                    renderMapSide();
                } else {
                    const sideEl = root.querySelector('#ep-map-side');
                    if (sideEl) sideEl.innerHTML = '';
                }
            }
        };

        // The whole body is re-rendered on every state change. Tiles, group
        // headers and the back button are handled by one delegated listener.
        const render = (focusSelector) => {
            const listEl = document.getElementById('ep-list');
            if (!listEl) return;
            const scrollEl = document.getElementById('ep-content') || listEl;

            const needle = search.trim().toLowerCase();
            let html;

            if (loadError && exercises.length === 0) {
                html = emptyHtml('Не удалось загрузить каталог');
            } else if (mode === 'map') {
                const targetActive = mapHasTarget();
                const resultsOnly = isNarrowViewport() && mapStep === 'results';
                if (resultsOnly && !targetActive) {
                    mapStep = 'map';
                }
                if (needle) {
                    const baseItems = targetActive
                        ? filterExercisesByTarget(exercises, { ...mapTarget, role: mapRole })
                        : exercises;
                    const matches = baseItems.filter((ex) =>
                        String(ex.name || '').toLowerCase().includes(needle)
                    );
                    const targetOptions = targetActive ? { ...mapTarget, role: mapRole } : null;
                    html = matches.length
                        ? `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, matches.length)}${gridHtml(matches, true, targetOptions)}`
                        : `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, 0)}${emptyHtml('Ничего не найдено')}`;
                } else if (!targetActive) {
                    html = emptyHtml('Нажмите на мышцу на карте или выберите группу в списке');
                } else {
                    const items = filterExercisesByTarget(exercises, { ...mapTarget, role: mapRole });
                    const summary = mapTarget.region
                        ? `${groupLabel(mapTarget.group)} · ${regionLabel(mapTarget.region)}`
                        : groupLabel(mapTarget.group);
                    const header = resultsOnly
                        ? mapResultsHeaderHtml(summary, items.length)
                        : viewHeaderHtml(summary, items.length);
                    html = items.length
                        ? `${header}${gridHtml(items, true, { ...mapTarget, role: mapRole })}`
                        : `${resultsOnly ? mapResultsHeaderHtml(summary, 0) : viewHeaderHtml(summary, 0)}${emptyHtml('Для этой цели пока нет упражнений')}`;
                }
            } else if (needle) {
                const matches = exercises.filter(ex =>
                    String(ex.name || '').toLowerCase().includes(needle)
                );
                html = matches.length
                    ? `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, matches.length)}${gridHtml(matches, true)}`
                    : `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, 0)}${emptyHtml('Ничего не найдено')}`;
            } else if (activeGroup === null) {
                html = homeHtml();
            } else if (activeGroup === ALL_GROUPS) {
                html = `${viewHeaderHtml('Все упражнения', exercises.length)}${gridHtml(exercises, true)}`;
            } else {
                const items = groupedExercises().get(activeGroup) || [];
                html = `${viewHeaderHtml(groupLabel(activeGroup), items.length)}${items.length ? gridHtml(items, false) : emptyHtml('В этой группе пока нет упражнений')}`;
            }

            listEl.innerHTML = html;
            updateFooter();
            renderModeChrome();

            if (focusSelector) {
                listEl.querySelector(focusSelector)?.focus();
            } else if (needle) {
                // Keep the caret in the search field after a debounced render.
                document.getElementById('ep-search')?.focus();
            }
        };

        const handleSelect = (ex) => {
            const id = String(ex.id);
            if (this.multi) {
                if (this.selected.has(id)) this.selected.delete(id);
                else this.selected.add(id);
                render();
            } else {
                // Single select - close immediately with the picked exercise.
                close([ex]);
            }
        };

        const close = (value = null) => {
            if (this._closed) return;
            this._closed = true;
            clearTimeout(searchTimer);
            searchTimer = null;
            document.removeEventListener('keydown', onKeydown);
            mapInstance?.destroy?.();
            mapInstance = null;
            const m = document.getElementById('exercise-picker-modal');
            if (m) m.remove();
            document.body.style.overflow = '';
            document.body.style.pointerEvents = '';
            this.onClose?.();
            // Resolve the promise returned by open(): the picked exercises, or
            // null when the user cancels.
            settle?.(value);
            if (value) this.onSelect?.(value);
        };

        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };

        const updateFooter = () => {
            const selectBtn = document.getElementById('ep-select-btn');
            if (!selectBtn) return;
            selectBtn.disabled = this.selected.size === 0;
            selectBtn.textContent = `${selectButtonText} (выбрано: ${this.selected.size})`;
        };

        const footerHtml = multi ? `
            <div class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center gap-2 flex-shrink-0 drum-sheet-safe">
                <button type="button" id="ep-reset"
                        class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                <button type="button" id="ep-select-btn"
                        class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none" disabled>
                    ${this.escapeHtml(selectButtonText)}
                </button>
            </div>
        ` : '';

        const modalHtml = `
            <div id="exercise-picker-modal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center min-h-screen p-0 sm:p-4 modal-backdrop pointer-events-auto opacity-0 transition-opacity duration-200">
                <div role="dialog" aria-modal="true" aria-label="${this.escapeHtml(title)}" class="w-full sm:max-w-md bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden transform transition-all duration-200 scale-95 opacity-0 drum-sheet-safe">
                    <div class="w-12 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2 mb-1 flex-shrink-0"></div>
                    <div class="px-4 pb-2 flex-shrink-0 flex items-center gap-2">
                        <div class="min-w-0 flex-1">
                            <h3 class="text-base font-bold truncate">${this.escapeHtml(title)}</h3>
                        </div>
                        <div class="workouts-subtabs flex-shrink-0" role="tablist" aria-label="Режим выбора">
                            <button type="button" role="tab" data-ep-mode="groups" aria-pressed="${mode === 'groups'}"
                                    class="workouts-subtab ep-mode-tab ${mode === 'groups' ? 'is-active' : ''}">Группы</button>
                            <button type="button" role="tab" data-ep-mode="map" aria-pressed="${mode === 'map'}"
                                    class="workouts-subtab ep-mode-tab ${mode === 'map' ? 'is-active' : ''}">Карта</button>
                        </div>
                        <button type="button" id="ep-close"
                                aria-label="Закрыть"
                                class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 hover:bg-zinc-200 dark:hover:bg-white/10 transition-colors">✕</button>
                    </div>
                    <div class="px-4 pb-2 flex-shrink-0">
                        <div class="relative">
                            <input id="ep-search" type="text" inputmode="search" enterkeyhint="search" placeholder="Поиск по всем упражнениям..."
                                   aria-label="Поиск упражнения"
                                   class="w-full px-3 py-2.5 pr-9 text-sm glass-input rounded-xl" autocomplete="off">
                            <button type="button" id="ep-search-clear" aria-label="Очистить поиск"
                                    class="hidden absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg bg-zinc-200/70 text-zinc-500 dark:bg-white/10 dark:text-zinc-300 text-xs hover:bg-zinc-300 dark:hover:bg-white/20 transition-colors">✕</button>
                        </div>
                    </div>
                    <div id="ep-content" class="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-3">
                        <div id="ep-map-pane" class="hidden space-y-2 sm:space-y-3">
                            <div class="flex items-center justify-between gap-2">
                                <div class="flex items-center gap-1.5" role="group" aria-label="Вид тела">
                                    <button type="button" data-ep-map-view="front" aria-pressed="${mapView === 'front'}"
                                            class="min-h-[34px] rounded-xl px-2.5 py-1 text-[11px] font-semibold ${mapView === 'front' ? 'bg-lime-500 text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                        Спереди
                                    </button>
                                    <button type="button" data-ep-map-view="back" aria-pressed="${mapView === 'back'}"
                                            class="min-h-[34px] rounded-xl px-2.5 py-1 text-[11px] font-semibold ${mapView === 'back' ? 'bg-lime-500 text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                                        Сзади
                                    </button>
                                </div>
                                <span class="hidden text-[11px] text-surface-400 dark:text-surface-500 sm:inline">Нажмите на мышцу — откроется вся группа</span>
                            </div>
                            <div class="grid gap-2 sm:gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
                                <div id="ep-map-svg" class="min-w-0"></div>
                                <div id="ep-map-side" class="min-w-0 space-y-2 sm:space-y-3" aria-live="polite"></div>
                            </div>
                        </div>
                        <div id="ep-list" class="space-y-3">
                            <div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">Загрузка...</div>
                        </div>
                    </div>
                    ${footerHtml}
                </div>
            </div>
        `;

        const modal = document.createElement('div');
        modal.innerHTML = modalHtml;
        root = modal.firstElementChild;
        (document.getElementById('modals') || document.body).appendChild(root);
        panel = root.querySelector(':scope > div');
        document.body.style.overflow = 'hidden';

        document.addEventListener('keydown', onKeydown);
        root.addEventListener('click', (e) => {
            if (e.target === root) close();
        });

        root.querySelector('#ep-close')?.addEventListener('click', () => close());
        root.querySelector('#ep-reset')?.addEventListener('click', () => {
            this.selected.clear();
            search = '';
            activeGroup = null;
            mapTarget = { group: null, region: null };
            mapRole = 'any';
            mapStep = 'map';
            const searchEl = root.querySelector('#ep-search');
            if (searchEl) searchEl.value = '';
            root.querySelector('#ep-search-clear')?.classList.add('hidden');
            mapInstance?.select({ group: null, region: null }).catch(() => {});
            render();
            searchEl?.focus();
        });

        root.querySelector('#ep-select-btn')?.addEventListener('click', () => {
            if (this.selected.size === 0) return;
            const selectedExercises = exercises.filter(ex => this.selected.has(String(ex.id)));
            close(selectedExercises);
        });

        // Groups / Map switch mutates the same modal instance.
        root.querySelectorAll('[data-ep-mode]').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const nextMode = btn.dataset.epMode === 'map' ? 'map' : 'groups';
                if (nextMode === mode) return;
                mode = nextMode;
                render();
            });
        });

        // Map controls (delegated on the modal root because both the map side
        // panel and the compact mobile results header re-render).
        root.addEventListener('click', (e) => {
            const viewBtn = e.target.closest('[data-ep-map-view]');
            if (viewBtn) {
                mapView = viewBtn.dataset.epMapView === 'back' ? 'back' : 'front';
                mapInstance?.setView(mapView);
                syncMapViewButtons();
                return;
            }
            const mapBackBtn = e.target.closest('[data-ep-map-back]');
            if (mapBackBtn) {
                mapStep = 'map';
                render();
                return;
            }
            const groupBtn = e.target.closest('[data-ep-map-group]');
            if (groupBtn) {
                const group = groupBtn.dataset.epMapGroup;
                mapTarget = { group, region: null };
                if (isNarrowViewport()) mapStep = 'results';
                updateMapSelection(`[data-ep-map-group="${group}"]`);
                render();
                return;
            }
            const regionBtn = e.target.closest('[data-ep-map-region]');
            if (regionBtn) {
                const region = regionBtn.dataset.epMapRegion || null;
                const group = region
                    ? (meta.muscle_regions?.[region]?.group || mapTarget.group)
                    : mapTarget.group;
                mapTarget = { group, region };
                if (isNarrowViewport()) mapStep = 'results';
                updateMapSelection(region ? `[data-ep-map-region="${region}"]` : '[data-ep-map-region=""]');
                render();
                return;
            }
            const roleBtn = e.target.closest('[data-ep-role]');
            if (roleBtn) {
                mapRole = roleBtn.dataset.epRole || 'any';
                renderMapSide(`[data-ep-role="${mapRole}"]`);
                render();
                return;
            }
            const resetBtn = e.target.closest('[data-ep-target-reset]');
            if (resetBtn) {
                mapTarget = { group: null, region: null };
                if (isNarrowViewport()) mapStep = 'map';
                updateMapSelection();
                render();
            }
        });

        const listEl = root.querySelector('#ep-list');
        const searchEl = root.querySelector('#ep-search');
        const clearBtn = root.querySelector('#ep-search-clear');

        const clearSearch = () => {
            search = '';
            if (searchEl) searchEl.value = '';
            clearBtn?.classList.add('hidden');
        };

        listEl?.addEventListener('click', (e) => {
            const backBtn = e.target.closest('[data-ep-back]');
            if (backBtn) {
                if (search) {
                    clearSearch();
                    render();
                    searchEl?.focus();
                    return;
                }
                const previous = activeGroup;
                activeGroup = null;
                render(
                    previous && previous !== ALL_GROUPS
                        ? `[data-ep-group="${previous}"]`
                        : null
                );
                return;
            }

            const groupBtn = e.target.closest('[data-ep-group]');
            if (groupBtn) {
                activeGroup = groupBtn.dataset.epGroup;
                const scrollEl = document.getElementById('ep-content') || listEl;
                scrollEl.scrollTop = 0;
                render();
                return;
            }

            const row = e.target.closest('[data-ex-id]');
            if (!row) return;
            const ex = exercises.find(item => String(item.id) === String(row.dataset.exId));
            if (ex) handleSelect(ex);
        });

        if (searchEl) {
            searchEl.addEventListener('input', () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => {
                    search = searchEl.value.trim();
                    clearBtn?.classList.toggle('hidden', !searchEl.value);
                    render();
                }, SEARCH_DEBOUNCE_MS);
            });
        }
        clearBtn?.addEventListener('click', () => {
            clearSearch();
            render();
            searchEl?.focus();
        });

        // Entrance animation
        requestAnimationFrame(() => {
            root.classList.add('opacity-100');
            if (panel) {
                panel.classList.remove('scale-95', 'opacity-0');
                panel.classList.add('scale-100', 'opacity-100');
            }
            if (searchEl) searchEl.focus();
        });

        render();

        this.render = render;

        // Callers can await open() to receive the confirmed selection.
        return new Promise(resolve => {
            settle = resolve;
        });
    },

    async fetchCatalog(token) {
        const result = await ExerciseCatalogStore.load(token);
        return { meta: result.meta, exercises: result.exercises };
    },

    escapeHtml(text) {
        if (text === null || text === undefined) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },
};
