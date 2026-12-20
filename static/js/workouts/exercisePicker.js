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
        const baseTitle = title;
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
        // On phones the selected muscle keeps a compact map + context panel at
        // the top while the exercise list scrolls in its own area below it.
        const isNarrowViewport = () =>
            typeof window !== 'undefined'
            && typeof window.matchMedia === 'function'
            && window.matchMedia('(max-width: 639px)').matches;
        let mapInstance = null;
        let muscleMapData = null;
        let muscleMapRequested = false;
        let searchFocused = false;
        let searchOpen = false;
        let searchBlurTimer = null;
        let syncVisualViewport = null;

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

        const exerciseTileHtml = (ex, showGroup, matchedTarget = null, options = {}) => {
            const isSelected = this.selected.has(String(ex.id));
            const matchedRole = matchedTarget?.role || null;
            const regionText = matchedTarget?.region && !options.hideRegion
                ? (meta.muscle_regions?.[matchedTarget.region]?.label || '')
                : '';
            // One quiet meta line instead of a row of competing pills: role is
            // the only accent, everything else is muted secondary context.
            const metaParts = [];
            if (matchedRole && !options.hideRole) {
                metaParts.push(`<span class="ep-meta-role ep-meta-role--${matchedRole}">${roleLabel(matchedRole)}</span>`);
            }
            if (showGroup) metaParts.push(`<span>${groupLabel(ex.muscle_group)}</span>`);
            metaParts.push(`<span>${this.escapeHtml(meta.equipment?.[ex.equipment] || ex.equipment)}</span>`);
            if (regionText) metaParts.push(`<span>${this.escapeHtml(regionText)}</span>`);
            const metaHtml = metaParts.join('<span class="ep-meta-sep" aria-hidden="true">·</span>');
            return `
                <button type="button"
                        data-ex-id="${ex.id}"
                        aria-pressed="${isSelected}"
                        class="ep-exercise-card glass rounded-xl p-3 text-left btn-press transition-all hover:scale-[1.01] ${isSelected ? 'ring-2 ring-lime-500 bg-lime-50 dark:bg-lime-900/20' : ''}">
                    <div class="flex items-center gap-2">
                        <div class="flex-1 min-w-0">
                            <div class="ep-exercise-title font-semibold text-sm leading-snug text-surface-900 dark:text-surface-50">${this.escapeHtml(ex.name)}</div>
                            ${metaHtml ? `<div class="ep-exercise-meta">${metaHtml}</div>` : ''}
                        </div>
                        ${multi ? `
                            <svg class="w-5 h-5 flex-shrink-0 ${isSelected ? 'text-lime-600 dark:text-lime-300' : 'text-surface-300 dark:text-surface-600'}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                ${isSelected
                                    ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>'
                                    : '<circle cx="12" cy="12" r="8" stroke-width="1.5"/><path stroke-linecap="round" stroke-width="1.5" d="M12 8v8M8 12h8"/>'}
                            </svg>
                        ` : `
                            <span class="text-surface-400 dark:text-surface-500 flex-shrink-0" aria-hidden="true">⇢</span>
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

        const gridHtml = (items, showGroup, targetOptions = null, options = {}) => `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${items.map((ex) => exerciseTileHtml(
                    ex,
                    showGroup,
                    targetOptions ? getMatchedTarget(ex, targetOptions) : null,
                    options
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
            renderMapSide();
            render();
            resetListScroll();
        };

        const resetListScroll = () => {
            const listEl = root?.querySelector('#ep-list');
            if (listEl) listEl.scrollTop = 0;
        };

        const compactBaseTitle = baseTitle.startsWith('Упражнения:') ? 'Упражнения' : baseTitle;
        const syncHeaderTitle = () => {
            const titleEl = root?.querySelector('#ep-title');
            if (!titleEl) return;
            // The selected group/region is shown in the pipeline below, so the
            // header stays a short single line and never truncates.
            titleEl.textContent = compactBaseTitle;
        };

        const renderMapSide = (focusSelector = null) => {
            const sideEl = root?.querySelector('#ep-map-side');
            if (!sideEl) return;
            if (root?.querySelector('#ep-map-pane')?.classList.contains('hidden')) {
                sideEl.innerHTML = '';
                return;
            }
            const targetActive = mapHasTarget();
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
            // A small pipeline of dropdowns: each step replaces the previous
            // row of chips, cascading group -> region -> role without taking
            // vertical room away from the map and results.
            const stepHtml = (label, control) => `
                <label class="ep-pipeline-step">
                    <span class="ep-pipeline-label">${label}</span>
                    <span class="ep-select-wrap">${control}</span>
                </label>
            `;
            const groupSelect = `
                <select class="ep-select" data-ep-map-group-select aria-label="Группа мышц">
                    <option value="" disabled ${!mapTarget.group ? 'selected' : ''}>Выберите группу</option>
                    ${bodyGroupKeys().map((key) => `
                        <option value="${this.escapeHtml(key)}" ${mapTarget.group === key ? 'selected' : ''}>${groupLabel(key)}</option>
                    `).join('')}
                </select>
            `;
            const regionSelect = regions.length ? `
                <select class="ep-select" data-ep-map-region-select aria-label="Регион мышцы">
                    <option value="" ${!mapTarget.region ? 'selected' : ''}>Вся группа</option>
                    ${regions.map(([key, entry]) => `
                        <option value="${this.escapeHtml(key)}" ${mapTarget.region === key ? 'selected' : ''}>${this.escapeHtml(entry?.label || key)}</option>
                    `).join('')}
                </select>
            ` : '';
            const roleSelect = mapTarget.group ? `
                <select class="ep-select" data-ep-role-select aria-label="Роль цели">
                    ${roleOptions.map(([key, label]) => `
                        <option value="${key}" ${mapRole === key ? 'selected' : ''}>${label}</option>
                    `).join('')}
                </select>
            ` : '';
            const groupData = muscleMapData?.groups?.[mapTarget.group] || null;
            const recoveryText = {
                ready: 'Восстановлена',
                recovering: 'Восстанавливается',
                fatigued: 'Утомлена',
                high_fatigue: 'Высокая усталость',
            }[groupData?.recovery_status] || '';
            const fmtNum = (value) => {
                const num = Number(value);
                if (!Number.isFinite(num)) return '0';
                return Number.isInteger(num) ? String(num) : num.toFixed(1).replace('.', ',');
            };
            let targetCard = '';
            if (targetActive) {
                const matching = filterExercisesByTarget(exercises, { ...mapTarget, role: mapRole });
                const allForTarget = filterExercisesByTarget(exercises, { ...mapTarget, role: 'any' });
                const primaryCount = filterExercisesByTarget(allForTarget, { ...mapTarget, role: 'primary' }).length;
                const secondaryCount = Math.max(0, allForTarget.length - primaryCount);
                const countWord = countLabel(matching.length).replace(/^\d+\s*/, '');
                targetCard = `
                    <div class="ep-target-card">
                        <div class="ep-target-count">
                            <strong>${matching.length}</strong>
                            <span>${countWord}</span>
                        </div>
                        <div class="ep-target-split">
                            <span><b>${primaryCount}</b> основных</span>
                            <span><b>${secondaryCount}</b> вспомогательных</span>
                        </div>
                        ${groupData ? `
                            <div class="ep-target-stats">
                                <div><span>Стимул за 7 дней</span><b>${fmtNum(groupData.stimulus_sets_7d)} подх.</b></div>
                                ${recoveryText ? `<div><span>Восстановление</span><b>${recoveryText}</b></div>` : ''}
                            </div>
                        ` : ''}
                    </div>
                `;
            }
            sideEl.innerHTML = `
                <div class="ep-pipeline">
                    ${stepHtml('Группа', groupSelect)}
                    ${regionSelect ? stepHtml('Регион', regionSelect) : ''}
                    ${roleSelect ? stepHtml('Роль', roleSelect) : ''}
                </div>
                ${fatigueWarning ? `
                    <div class="ep-fatigue-note">⚠ Группа недавно нагружена — берегите восстановление</div>
                ` : ''}
                ${targetCard}
                ${!targetActive ? '<div class="ep-pipeline-hint">Нажмите на мышцу или выберите группу</div>' : ''}
            `;
            syncHeaderTitle();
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
                    })
                    .catch(() => {
                        // The picker must remain fully usable without analytics.
                    });
            }
        };

        const mapSplitHeaderHtml = (count) => `
            <div class="flex items-center justify-between gap-2">
                <div class="text-[11px] font-semibold uppercase tracking-wider text-surface-400">Упражнения</div>
                <div class="text-[11px] font-medium text-surface-400 dark:text-surface-500">${countLabel(count)}</div>
            </div>
        `;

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
            const targetActive = mapHasTarget();
            const mapActive = mode === 'map';
            const searchExpanded = narrow && searchFocused;
            const showMapPane = mapActive && (!narrow || (!needle && !searchExpanded));
            const splitResults = narrow && mapActive && targetActive && !needle && !searchExpanded;
            const contentEl = root.querySelector('#ep-content');
            contentEl?.classList.toggle('ep-split-results', splitResults);
            const mapPane = root.querySelector('#ep-map-pane');
            mapPane?.classList.toggle('hidden', !showMapPane);
            const listEl = root.querySelector('#ep-list');
            const hideList = narrow && mapActive && !targetActive && !needle && !searchExpanded;
            listEl?.classList.toggle('hidden', hideList);
            if (panel) {
                panel.classList.toggle('sm:max-w-3xl', mapActive);
                panel.classList.toggle('sm:max-w-md', !mapActive);
                panel.classList.toggle('ep-panel--map', mapActive);
            }
            const resetBtn = root.querySelector('#ep-map-reset');
            resetBtn?.classList.toggle('hidden', !targetActive);
            const mapHint = root.querySelector('#ep-map-hint');
            if (mapHint) {
                mapHint.style.display = (!mapActive || targetActive || narrow) ? 'none' : '';
            }
            const searchRow = root.querySelector('#ep-search-row');
            searchRow?.classList.toggle('hidden', !searchOpen);
            const searchToggleBtn = root.querySelector('#ep-search-toggle');
            if (searchToggleBtn) {
                searchToggleBtn.classList.toggle('is-active', searchOpen || Boolean(needle));
                searchToggleBtn.setAttribute('aria-expanded', String(searchOpen));
            }
            syncHeaderTitle();
            if (mapActive) {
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
                const narrow = isNarrowViewport();
                const searchExpanded = narrow && searchFocused;
                const tileMetaOpts = {
                    hideRegion: Boolean(mapTarget.region),
                    hideRole: mapRole !== 'any',
                };
                if (needle) {
                    const baseItems = targetActive
                        ? filterExercisesByTarget(exercises, { ...mapTarget, role: mapRole })
                        : exercises;
                    const matches = baseItems.filter((ex) =>
                        String(ex.name || '').toLowerCase().includes(needle)
                    );
                    const targetOptions = targetActive ? { ...mapTarget, role: mapRole } : null;
                    html = matches.length
                        ? `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, matches.length)}${gridHtml(matches, !targetActive, targetOptions, tileMetaOpts)}`
                        : `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, 0)}${emptyHtml('Ничего не найдено')}`;
                } else if (searchExpanded) {
                    const items = targetActive
                        ? filterExercisesByTarget(exercises, { ...mapTarget, role: mapRole })
                        : exercises;
                    const targetOptions = targetActive ? { ...mapTarget, role: mapRole } : null;
                    html = items.length
                        ? `${mapSplitHeaderHtml(items.length)}${gridHtml(items, !targetActive, targetOptions, tileMetaOpts)}`
                        : `${mapSplitHeaderHtml(0)}${emptyHtml('Ничего не найдено')}`;
                } else if (!targetActive) {
                    html = emptyHtml('Нажмите на мышцу на карте или выберите группу в списке');
                } else {
                    const items = filterExercisesByTarget(exercises, { ...mapTarget, role: mapRole });
                    const header = mapSplitHeaderHtml(items.length);
                    const emptyHeader = mapSplitHeaderHtml(0);
                    html = items.length
                        ? `${header}${gridHtml(items, false, { ...mapTarget, role: mapRole }, tileMetaOpts)}`
                        : `${emptyHeader}${emptyHtml('Для этой цели пока нет упражнений')}`;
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
            clearTimeout(searchBlurTimer);
            searchBlurTimer = null;
            if (syncVisualViewport && window.visualViewport) {
                window.visualViewport.removeEventListener('resize', syncVisualViewport);
                window.visualViewport.removeEventListener('scroll', syncVisualViewport);
            }
            syncVisualViewport = null;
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
            <div id="ep-footer" class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center gap-2 flex-shrink-0 drum-sheet-safe">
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
                <div role="dialog" aria-modal="true" aria-label="${this.escapeHtml(title)}" class="w-full sm:max-w-md bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden transform transition-all duration-200 scale-95 opacity-0">
                    <div id="ep-grabber" class="w-12 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2 mb-1 flex-shrink-0"></div>
                    <div id="ep-header" class="px-4 pb-2 flex-shrink-0 flex items-center gap-2">
                        <div class="min-w-0 flex-1">
                            <h3 id="ep-title" class="text-base font-bold truncate">${this.escapeHtml(compactBaseTitle)}</h3>
                        </div>
                        <button type="button" id="ep-search-toggle"
                                aria-label="Поиск упражнений" aria-expanded="false"
                                class="ep-header-icon flex-shrink-0">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <circle cx="11" cy="11" r="7" stroke-width="1.8"/>
                                <path stroke-linecap="round" stroke-width="1.8" d="M16.5 16.5L21 21"/>
                            </svg>
                        </button>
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
                    <div id="ep-search-row" class="px-4 pb-2 flex-shrink-0 hidden">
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
                                <span id="ep-map-hint" class="hidden text-[11px] text-surface-400 dark:text-surface-500 sm:inline">Нажмите на мышцу</span>
                                <button type="button" id="ep-map-reset" data-ep-target-reset
                                        class="ep-map-reset flex-shrink-0 rounded-lg px-2 py-1 text-[10.5px] font-semibold text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-white/10 ${mapHasTarget() ? '' : 'hidden'}">
                                    Сбросить
                                </button>
                            </div>
                            <div id="ep-map-grid" class="grid gap-2 sm:gap-3">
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

        if (window.visualViewport) {
            syncVisualViewport = () => {
                if (!root) return;
                const viewport = window.visualViewport;
                root.style.setProperty('--ep-vv-top', `${Math.max(0, Math.round(viewport.offsetTop))}px`);
                root.style.setProperty('--ep-vh', `${Math.round(viewport.height)}px`);
            };
            window.visualViewport.addEventListener('resize', syncVisualViewport);
            window.visualViewport.addEventListener('scroll', syncVisualViewport);
            syncVisualViewport();
        }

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
            const searchEl = root.querySelector('#ep-search');
            if (searchEl) searchEl.value = '';
            root.querySelector('#ep-search-clear')?.classList.add('hidden');
            searchOpen = false;
            searchFocused = false;
            mapInstance?.select({ group: null, region: null }).catch(() => {});
            render();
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
            const resetBtn = e.target.closest('[data-ep-target-reset]');
            if (resetBtn) {
                mapTarget = { group: null, region: null };
                updateMapSelection();
                render();
                resetListScroll();
            }
        });

        root.addEventListener('change', (e) => {
            const groupSelect = e.target.closest('[data-ep-map-group-select]');
            if (groupSelect) {
                const group = groupSelect.value || null;
                mapTarget = { group, region: null };
                mapRole = 'any';
                updateMapSelection('[data-ep-map-group-select]');
                render();
                resetListScroll();
                return;
            }
            const regionSelect = e.target.closest('[data-ep-map-region-select]');
            if (regionSelect) {
                const region = regionSelect.value || null;
                const group = region
                    ? (meta.muscle_regions?.[region]?.group || mapTarget.group)
                    : mapTarget.group;
                mapTarget = { group, region };
                updateMapSelection('[data-ep-map-region-select]');
                render();
                resetListScroll();
                return;
            }
            const roleSelect = e.target.closest('[data-ep-role-select]');
            if (roleSelect) {
                mapRole = roleSelect.value || 'any';
                renderMapSide('[data-ep-role-select]');
                render();
                resetListScroll();
            }
        });

        const listEl = root.querySelector('#ep-list');
        const searchEl = root.querySelector('#ep-search');
        const clearBtn = root.querySelector('#ep-search-clear');
        const searchToggle = root.querySelector('#ep-search-toggle');

        const clearSearch = () => {
            search = '';
            if (searchEl) searchEl.value = '';
            clearBtn?.classList.add('hidden');
        };

        const setSearchOpen = (open) => {
            if (!open) {
                clearTimeout(searchTimer);
                clearSearch();
                searchOpen = false;
                searchFocused = false;
                render();
                return;
            }
            searchOpen = true;
            render();
            requestAnimationFrame(() => searchEl?.focus());
        };
        searchToggle?.addEventListener('click', () => setSearchOpen(!searchOpen));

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
            searchEl.addEventListener('focus', () => {
                if (!isNarrowViewport()) return;
                clearTimeout(searchBlurTimer);
                searchBlurTimer = null;
                if (!searchFocused) {
                    searchFocused = true;
                    render();
                }
                setTimeout(() => syncVisualViewport?.(), 120);
            });
            searchEl.addEventListener('blur', () => {
                if (!searchFocused) return;
                clearTimeout(searchBlurTimer);
                searchBlurTimer = setTimeout(() => {
                    searchFocused = false;
                    if (!this._closed) render();
                }, 180);
            });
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
