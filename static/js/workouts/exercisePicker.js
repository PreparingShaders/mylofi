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
import { resolveBodyMapGender } from './bodyMapGender.js';
import { filterExercisesByTarget, getMatchedTarget } from './exerciseTargets.js';
import { exerciseZonePreviewHtml, fitZonePreviewSvgs, preloadMuscleZoneSvgs } from './muscleIcon.js';

const ALL_GROUPS = '__all__';
const SEARCH_DEBOUNCE_MS = 300;

let heartSvgPromise = null;
function loadHeartSvg() {
    if (!heartSvgPromise) {
        heartSvgPromise = fetch('/static/images/body-map/heart.svg')
            .then((response) => {
                if (!response.ok) throw new Error(`Heart SVG failed: ${response.status}`);
                return response.text();
            })
            .catch((error) => {
                heartSvgPromise = null;
                throw error;
            });
    }
    return heartSvgPromise;
}

const formatCardioMinutes = (value) => {
    const number = Math.max(0, Number(value) || 0);
    if (Math.abs(number - Math.round(number)) < 0.05) return String(Math.round(number));
    return number.toFixed(1).replace('.', ',');
};

export const ExercisePicker = {
    /**
     * Open the exercise picker modal.
     * @param {Object} options
     * @param {Object} options.app - App instance
     * @param {string} options.token - Auth token
     * @param {boolean} options.multi - Allow multiple selection (builder mode)
     * @param {Array} options.preSelected - Pre-selected exercise IDs (for builder)
     * @param {Object} options.initialTarget - { group, region, role } to open in map mode
     * @param {string} options.initialGroup - catalog group slug to open directly in groups mode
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
        initialGroup = null,
        onSelect,
        onClose,
        title = 'Выбрать упражнение',
        selectButtonText = 'Далее',
        allowedEquipment = null,
        replaceContext = null,
    }) {
        const existing = document.getElementById('exercise-picker-modal');
        if (existing) existing.remove();

        this.app = app;
        this.multi = multi;
        const mapGender = resolveBodyMapGender(app);
        const replaceExercise = replaceContext?.exercise || null;
        const replaceMode = Boolean(replaceExercise);
        let showAllReplace = false;
        const baseTitle = title;
        this._closed = false;
        // id -> chosen load type (null for ordinary single-mode rows).
        this.selected = new Map(preSelected.map((e) => [String(e?.id ?? e), e?.selected_exercise_type || null]));
        this.onSelect = onSelect;
        this.onClose = onClose;

        let meta = {
            muscle_groups: {},
            muscle_group_order: [],
            equipment: {},
            muscle_regions: {},
            svg_region_bindings: {},
            muscle_icons: { groups: {}, regions: {} },
            body_muscle_groups: [],
        };
        let exercises = [];
        let allCatalogExercises = [];
        let zonePreloadPromise = null;
        let search = '';
        let searchTimer = null;
        let settle = null;
        let loadError = false;
        // null - group tiles, ALL_GROUPS - whole catalogue, otherwise a slug.
        let activeGroup = initialGroup || null;

        let mode = initialTarget ? 'map' : 'groups';
        let mapTarget = initialTarget
            ? { group: initialTarget.group || null, region: initialTarget.region || null }
            : { group: null, region: null };
        let mapRole = initialTarget?.role || 'any';
        let mapView = 'front';
        // The map pane and the exercise list are shown together in map mode:
        // picking a muscle updates the list in place with no apply step.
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
            allCatalogExercises = Array.isArray(result.exercises) ? result.exercises : [];
            exercises = [...allCatalogExercises];
            if (result.fromCache) {
                app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
            }
        } catch (err) {
            loadError = true;
            console.error('[ExercisePicker] Failed to load catalog:', err);
            app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
        }

        // Optional equipment filter (used by the program wizard preferences
        // step and the programme-day builder): show only exercises whose
        // equipment is available to this user.
        if (Array.isArray(allowedEquipment) && allowedEquipment.length) {
            const allowedSet = new Set(allowedEquipment.map((item) => String(item)));
            exercises = exercises.filter((ex) => allowedSet.has(String(ex?.equipment || '')));
        }

        // Replacement mode: prefilter by compatible type + primary target
        // groups of the source exercise, excluding the current exercise.
        const CATEGORY = (type) => (
            ['duration_only', 'duration_distance'].includes(type || 'weight_reps') ? 'cardio' : 'strength'
        );
        const CARDIO_TYPES = new Set(['duration_only', 'duration_distance']);
        const normalizeName = (name) => String(name || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
        const typesOf = (exercise) => {
            const raw = Array.isArray(exercise?.exercise_types) && exercise.exercise_types.length
                ? exercise.exercise_types
                : [exercise?.exercise_type || 'weight_reps'];
            return [...new Set(raw.map((type) => String(type || 'weight_reps')))];
        };
        const categoriesOf = (exercise) => new Set(typesOf(exercise).map(CATEGORY));
        const modeTargetsOf = (exercise, type) => {
            const modes = Array.isArray(exercise?.load_modes) ? exercise.load_modes : [];
            const wanted = type || exercise?.exercise_type || 'weight_reps';
            const mode = modes.find((entry) => (entry?.exercise_type || 'weight_reps') === wanted);
            if (mode && Array.isArray(mode.muscle_targets)) return mode.muscle_targets;
            if (!modes.length || wanted === (exercise?.exercise_type || 'weight_reps')) {
                return targetsOfExercise(exercise);
            }
            return [];
        };
        // A picker result carries its chosen load type as the plain
        // `exercise_type` + `muscle_targets` pair, so builders / active workout
        // and offline helpers consume it exactly like an ordinary catalog row.
        const withSelectedMode = (exercise, type) => {
            const wanted = type || preferredTypeFor(exercise);
            const modes = Array.isArray(exercise?.exercise_types) && exercise.exercise_types.length > 1;
            if (!modes) return exercise;
            return {
                ...exercise,
                exercise_type: wanted,
                selected_exercise_type: wanted,
                muscle_targets: modeTargetsOf(exercise, wanted),
            };
        };
        const targetsOfExercise = (exercise) => {
            if (Array.isArray(exercise?.muscle_targets) && exercise.muscle_targets.length) {
                return exercise.muscle_targets;
            }
            if (exercise?.muscle_targets_json) {
                try {
                    const parsed = JSON.parse(exercise.muscle_targets_json);
                    const list = Array.isArray(parsed) ? parsed : parsed?.targets;
                    if (Array.isArray(list) && list.length) return list;
                } catch (error) {}
            }
            return [];
        };
        const targetsForCategory = (exercise, category) => {
            const type = typesOf(exercise).find((entry) => CATEGORY(entry) === category);
            return type ? modeTargetsOf(exercise, type) : targetsOfExercise(exercise);
        };
        const sourceById = replaceMode && replaceExercise.catalog_id != null
            ? allCatalogExercises.find((ex) => Number(ex.id) === Number(replaceExercise.catalog_id)) || null
            : null;
        const sourceCatalogRow = replaceMode ? (
            sourceById
            || allCatalogExercises.find((ex) => normalizeName(ex.name) === normalizeName(replaceExercise.name))
            || null
        ) : null;
        const sourceTargets = replaceMode
            ? (targetsOfExercise(replaceExercise).length
                ? targetsOfExercise(replaceExercise)
                : targetsOfExercise(sourceCatalogRow))
            : [];
        const sourcePrimaryGroups = replaceMode
            ? [...new Set(sourceTargets
                .filter((t) => (t?.role || 'primary') === 'primary')
                .map((t) => t?.muscle_group)
                .filter(Boolean))]
            : [];
        const replaceSourceCategory = replaceMode
            ? CATEGORY(replaceExercise.exercise_type || sourceCatalogRow?.exercise_type)
            : null;
        const isRecommendedReplace = (ex) => {
            if (!replaceMode) return true;
            if (replaceSourceCategory && !categoriesOf(ex).has(replaceSourceCategory)) return false;
            if (!sourcePrimaryGroups.length) return false;
            const primaryGroups = targetsForCategory(ex, replaceSourceCategory)
                .filter((t) => (t?.role || 'primary') === 'primary')
                .map((t) => t?.muscle_group)
                .filter(Boolean);
            if (!primaryGroups.length && ex?.muscle_group && ex.muscle_group !== 'cardio') {
                primaryGroups.push(ex.muscle_group);
            }
            return primaryGroups.some((g) => sourcePrimaryGroups.includes(g));
        };
        const selectedGroupsLabel = (list) => list
            .map((g) => meta.muscle_groups?.[g] || g)
            .join(' / ');
        if (replaceMode) {
            const excluded = new Set(
                [replaceExercise.catalog_id, sourceById?.id]
                    .filter((id) => id != null)
                    .map((id) => String(id))
            );
            exercises = exercises.filter((ex) => !excluded.has(String(ex.id)));
            if (!sourcePrimaryGroups.length) showAllReplace = true;
        }
        const visibleExercises = (list = exercises) => (
            replaceMode && !showAllReplace ? list.filter(isRecommendedReplace) : list
        );
        const matchesReplaceQuery = (ex) => {
            if (!replaceMode) return true;
            if (replaceSourceCategory && !categoriesOf(ex).has(replaceSourceCategory)) return false;
            return true;
        };
        // Which load mode a hybrid row should use by default in this picker
        // context: replacement keeps the source category, body-map filtering
        // targets strength muscles, otherwise the catalog's primary mode.
        const preferredTypeFor = (ex) => {
            const types = typesOf(ex);
            if (types.length <= 1) return types[0] || 'weight_reps';
            if (replaceMode && replaceSourceCategory) {
                const compatible = types.find((type) => CATEGORY(type) === replaceSourceCategory);
                if (compatible) return compatible;
            }
            if (mode === 'map' && mapHasTarget() && mapTarget.group !== 'cardio') {
                const strength = types.find((type) => !CARDIO_TYPES.has(type));
                if (strength) return strength;
            }
            return types.includes(ex?.exercise_type) ? ex.exercise_type : types[0];
        };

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

        const mapGroupKeys = () => {
            const keys = bodyGroupKeys();
            const hasCardio = Boolean(meta.muscle_groups?.cardio)
                || exercises.some(ex => ex?.muscle_group === 'cardio');
            return hasCardio && !keys.includes('cardio') ? [...keys, 'cardio'] : keys;
        };

        const isCardioMapTarget = () => mapTarget.group === 'cardio';
        const filterMapExercises = (list, role = 'any') => {
            const source = Array.isArray(list) ? list : [];
            if (isCardioMapTarget()) {
                return source.filter(ex => ex?.muscle_group === 'cardio');
            }
            return filterExercisesByTarget(source, { ...mapTarget, role });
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
            if (role === 'primary') return 'Основная';
            if (role === 'secondary') return 'Вспомогательная';
            return '';
        };
        const roleHint = (role) => {
            if (role === 'primary') return 'Основная целевая зона упражнения';
            if (role === 'secondary') return 'Вспомогательная зона (синергист)';
            return '';
        };

        const exerciseTileHtml = (ex, showGroup, targetOptions = null, options = {}) => {
            const id = String(ex.id);
            const types = typesOf(ex);
            const isHybrid = types.length > 1;
            const isSelected = this.selected.has(id);
            const storedType = isSelected ? this.selected.get(id) : null;
            const activeType = types.includes(storedType) ? storedType : preferredTypeFor(ex);
            const displayEx = withSelectedMode(ex, activeType);
            const modeTargets = Array.isArray(displayEx.muscle_targets) ? displayEx.muscle_targets : [];
            const matchProbe = modeTargets.length ? displayEx : { ...displayEx, load_modes: [] };
            const matchedTarget = targetOptions ? getMatchedTarget(matchProbe, targetOptions) : null;
            const matchedRole = matchedTarget?.role || null;
            const regionText = matchedTarget?.region && !options.hideRegion
                ? (meta.muscle_regions?.[matchedTarget.region]?.label || '')
                : '';
            // One quiet meta line instead of a row of competing pills: role is
            // the only accent, everything else is muted secondary context.
            const metaParts = [];
            if (matchedRole && !options.hideRole) {
                metaParts.push(`<span class="ep-meta-role ep-meta-role--${matchedRole}" title="${roleHint(matchedRole)}">${roleLabel(matchedRole)}</span>`);
            }
            if (showGroup && !isHybrid) metaParts.push(`<span>${groupLabel(ex.muscle_group)}</span>`);
            metaParts.push(`<span>${this.escapeHtml(meta.equipment?.[ex.equipment] || ex.equipment)}</span>`);
            if (regionText) metaParts.push(`<span>${this.escapeHtml(regionText)}</span>`);
            const metaHtml = metaParts.join('<span class="ep-meta-sep" aria-hidden="true">·</span>');
            const zonePreview = exerciseZonePreviewHtml(displayEx, meta, {
                matchedTarget,
                className: 'ep-exercise-zone',
                gender: mapGender,
            });
            const hasSecondary = modeTargets.some((target) => target?.role === 'secondary');
            const legendHtml = zonePreview ? `
                <div class="ep-zone-legend" aria-hidden="true">
                    <span class="ep-zone-legend__item"><span class="ep-zone-legend__dot ep-zone-legend__dot--primary"></span>Основные</span>
                    ${hasSecondary ? '<span class="ep-zone-legend__item"><span class="ep-zone-legend__dot ep-zone-legend__dot--secondary"></span>Синергисты</span>' : ''}
                </div>
            ` : '';
            let replaceWarning = '';
            if (replaceMode && !isRecommendedReplace(ex)) {
                const exPrimaryTargets = targetsForCategory(ex, replaceSourceCategory);
                const exGroups = [...new Set((exPrimaryTargets.length
                    ? exPrimaryTargets.filter((t) => (t?.role || 'primary') === 'primary').map((t) => t?.muscle_group)
                    : (ex.muscle_group && ex.muscle_group !== 'cardio' ? [ex.muscle_group] : [])).filter(Boolean))];
                if (exGroups.length) {
                    replaceWarning = `<div class="ep-replace-warning">Цель изменится: ${this.escapeHtml(selectedGroupsLabel(sourcePrimaryGroups) || '—')} → ${this.escapeHtml(selectedGroupsLabel(exGroups))}</div>`;
                }
            }
            const modesHtml = isHybrid ? `
                <div class="ep-exercise-modes" role="group" aria-label="Тип нагрузки: ${this.escapeHtml(ex.name)}">
                    <span class="ep-exercise-modes__label">Тип нагрузки</span>
                    ${types.map((type) => {
                        const active = type === activeType;
                        const incompatible = replaceMode && replaceSourceCategory && CATEGORY(type) !== replaceSourceCategory;
                        return `
                            <button type="button"
                                    class="ep-mode-chip${active ? ' is-active' : ''}"
                                    data-ep-mode-choice="${this.escapeHtml(type)}"
                                    data-ex-id="${ex.id}"
                                    aria-pressed="${active}"
                                    ${incompatible ? `disabled title="Недоступно при замене упражнения этого типа"` : ''}>
                                ${CARDIO_TYPES.has(type) ? 'Кардио' : 'Сила'}
                            </button>
                        `;
                    }).join('')}
                </div>
            ` : '';
            return `
                <div class="ep-exercise-card glass rounded-2xl p-3.5 transition-all hover:scale-[1.01] ${isSelected ? 'ring-2 ring-lime-500 bg-lime-50 dark:bg-lime-900/20' : ''}"
                     data-ex-id="${ex.id}">
                    <button type="button"
                            class="ep-exercise-card__main"
                            aria-pressed="${isSelected}">
                        ${zonePreview}
                        <span class="ep-exercise-body flex-1 min-w-0">
                            <span class="block ep-exercise-title font-semibold text-[15px] leading-snug text-surface-900 dark:text-surface-50">${this.escapeHtml(ex.name)}</span>
                            ${metaHtml ? `<span class="ep-exercise-meta">${metaHtml}</span>` : ''}
                            ${legendHtml}
                            ${replaceWarning}
                        </span>
                        ${multi ? `
                            <svg class="w-5 h-5 flex-shrink-0 ${isSelected ? 'text-lime-600 dark:text-lime-300' : 'text-surface-300 dark:text-surface-600'}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                ${isSelected
                                    ? '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>'
                                    : '<circle cx="12" cy="12" r="8" stroke-width="1.5"/><path stroke-linecap="round" stroke-width="1.5" d="M12 8v8M8 12h8"/>'}
                            </svg>
                        ` : `
                            <span class="text-base text-surface-400 dark:text-surface-500 flex-shrink-0" aria-hidden="true">⇢</span>
                        `}
                    </button>
                    ${modesHtml}
                </div>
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
                    targetOptions,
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
                button.classList.toggle('is-active', active);
            });
        };

        const updateMapSelection = (focusSelector = null) => {
            updateMapCardioHeart();
            if (!mapInstance) {
                renderMapSide(focusSelector);
                return;
            }
            const bodyGroup = mapTarget.group === 'cardio' ? null : mapTarget.group;
            const bodyRegion = bodyGroup ? mapTarget.region : null;
            Promise.resolve(mapInstance.select({ group: bodyGroup, region: bodyRegion }))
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
                // Clicking a concrete region selects it directly; the region
                // select still offers "Вся группа" for group-wide filtering.
                region: payload.region || null,
            };
            mapRole = 'any';
            renderMapSide();
            render();
            resetListScroll();
        };

        const resetListScroll = () => {
            const scrollEl = root?.querySelector('#ep-content') || root?.querySelector('#ep-list');
            if (scrollEl) scrollEl.scrollTop = 0;
        };

        const replacementTitle = replaceMode
            ? `Замена: ${selectedGroupsLabel(sourcePrimaryGroups) || 'Все упражнения'}`
            : baseTitle;
        const compactBaseTitle = replacementTitle.startsWith('Упражнения:') ? 'Упражнения' : replacementTitle;
        const syncHeaderTitle = () => {
            const titleEl = root?.querySelector('#ep-title');
            if (!titleEl) return;
            // The selected group/region is shown in the pipeline below, so the
            // header stays a short single line and never truncates.
            titleEl.textContent = compactBaseTitle;
        };

        const updateMapCardioHeart = () => {
            const btn = root?.querySelector('[data-ep-map-cardio]');
            if (!btn) return;
            const cardio = muscleMapData?.cardio || {};
            const minutes = Math.max(0, Number(cardio.minutes_7d) || 0);
            const level = Math.max(0, Math.min(4, Number(cardio.load_level) || 0));
            const selected = mapTarget.group === 'cardio';
            btn.dataset.mode = 'load';
            btn.dataset.level = String(level);
            btn.dataset.selected = selected ? 'true' : 'false';
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
            const valueEl = btn.querySelector('[data-ep-cardio-value]');
            if (valueEl) valueEl.textContent = `${formatCardioMinutes(minutes)} мин`;
            btn.setAttribute(
                'aria-label',
                `Кардио: ${formatCardioMinutes(minutes)} мин за 7 дней, уровень ${level} из 4`,
            );
        };

        const mountMapHeartSvg = () => {
            const icon = root?.querySelector('[data-ep-cardio-icon]');
            if (!icon) return;
            loadHeartSvg().then((svgText) => {
                if (this._closed || !icon.isConnected) return;
                icon.innerHTML = svgText;
                const svg = icon.querySelector('svg');
                if (svg) {
                    // Attribute fallback keeps the icon compact even if the
                    // stylesheet arrives late or from an old SW cache.
                    svg.setAttribute('aria-hidden', 'true');
                    svg.setAttribute('width', '48');
                    svg.setAttribute('height', '68');
                }
                updateMapCardioHeart();
            }).catch((error) => {
                console.error('[ExercisePicker] Heart SVG load failed:', error);
            });
        };

        const renderMapSide = (focusSelector = null) => {
            const sideEl = root?.querySelector('#ep-map-side');
            if (!sideEl) return;
            updateMapCardioHeart();
            if (root?.querySelector('#ep-map-pane')?.classList.contains('hidden')) {
                sideEl.innerHTML = '';
                return;
            }
            const targetActive = mapHasTarget();
            const regions = mapTarget.group && mapTarget.group !== 'cardio'
                ? Object.entries(meta.muscle_regions || {})
                    .filter(([, entry]) => entry?.group === mapTarget.group)
                : [];
            // The picker is an exercise chooser, not the recovery dashboard:
            // do not surface recent fatigue/load warnings here.
            // Cascading pipeline for the map chooser: group then region on a
            // single compact row. Accessible labels stay screen-reader only.
            const stepHtml = (label, control) => `
                <label class="ep-pipeline-step">
                    <span class="ep-pipeline-label sr-only">${label}</span>
                    <span class="ep-select-wrap">${control}</span>
                </label>
            `;
            const groupSelect = `
                <select class="ep-select" data-ep-map-group-select aria-label="Группа мышц">
                    <option value="" disabled ${!mapTarget.group ? 'selected' : ''}>Группа мышц</option>
                    ${mapGroupKeys().map((key) => `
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
            sideEl.innerHTML = `
                <div class="ep-pipeline">
                    ${stepHtml('Группа', groupSelect)}
                    ${regionSelect ? stepHtml('Регион', regionSelect) : ''}
                </div>
                ${!targetActive ? '<div class="ep-pipeline-hint">Нажмите на мышцу, сердце или выберите группу</div>' : ''}
            `;
            syncHeaderTitle();
            if (focusSelector) sideEl.querySelector(focusSelector)?.focus();
        };

        const renderMapCompact = () => {
            const el = root?.querySelector('#ep-map-compact');
            if (!el) return;
            if (mode !== 'map' || !mapHasTarget()) {
                el.innerHTML = '';
                return;
            }
            if (isCardioMapTarget()) {
                const count = filterMapExercises(exercises, 'any').length;
                el.innerHTML = `
                    <div class="ep-role-tabs ep-role-tabs--single" role="group" aria-label="Подбор кардио">
                        <button type="button" data-ep-role-tab="any" aria-pressed="true"
                                class="ep-role-tab is-active">
                            <span>Всё кардио</span><b>${count}</b>
                        </button>
                    </div>
                `;
                return;
            }
            const allForTarget = filterExercisesByTarget(exercises, { ...mapTarget, role: 'any' });
            const primaryCount = filterExercisesByTarget(allForTarget, { ...mapTarget, role: 'primary' }).length;
            const secondaryCount = Math.max(0, allForTarget.length - primaryCount);
            const roles = [
                ['any', 'Все', allForTarget.length, 'Все упражнения для выбранной зоны'],
                ['primary', 'Основные', primaryCount, 'Зона — основная цель упражнения'],
                ['secondary', 'Вспомогательные', secondaryCount, 'Зона работает как вспомогательная'],
            ];
            el.innerHTML = `
                <div class="ep-role-tabs" role="group" aria-label="Роль цели">
                    ${roles.map(([key, label, count, title]) => `
                        <button type="button" data-ep-role-tab="${key}" aria-pressed="${mapRole === key}"
                                title="${title}"
                                class="ep-role-tab ${mapRole === key ? 'is-active' : ''}">
                            <span>${label}</span><b>${count}</b>
                        </button>
                    `).join('')}
                </div>
            `;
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
                gender: mapGender,
                onSelect: handleMapSelect,
            });
            if (mapHasTarget()) {
                const bodyGroup = mapTarget.group === 'cardio' ? null : mapTarget.group;
                Promise.resolve(mapInstance.select({
                    group: bodyGroup,
                    region: bodyGroup ? mapTarget.region : null,
                }))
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
                            // Picker map stays neutral: do not paint strength
                            // load/recovery analytics from the dashboard. Only
                            // the separate soft cardio layer is useful here.
                            mapInstance.setMetrics({}, {}, data.cardio || {});
                        }
                        updateMapCardioHeart();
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
            const searching = Boolean(needle) || searchExpanded;
            const showMap = mapActive && !searching;
            const showCompact = mapActive && targetActive && !searching;
            const mapPane = root.querySelector('#ep-map-pane');
            mapPane?.classList.toggle('hidden', !showMap);
            const mapCompact = root.querySelector('#ep-map-compact');
            mapCompact?.classList.toggle('hidden', !showCompact);
            const listEl = root.querySelector('#ep-list');
            // In map mode the list sits right under the map and updates as soon
            // as a muscle target exists; with no target there is nothing to list.
            listEl?.classList.toggle('hidden', mapActive && !searching && !targetActive);
            if (panel) {
                panel.classList.toggle('sm:max-w-3xl', mapActive);
                panel.classList.toggle('sm:max-w-md', !mapActive);
                panel.classList.toggle('ep-panel--map', mapActive);
            }
            const resetBtn = root.querySelector('#ep-map-reset');
            resetBtn?.classList.toggle('hidden', !targetActive);
            const searchRow = root.querySelector('#ep-search-row');
            searchRow?.classList.toggle('hidden', !searchOpen);
            const searchToggleBtn = root.querySelector('#ep-search-toggle');
            if (searchToggleBtn) {
                searchToggleBtn.classList.toggle('is-active', searchOpen || Boolean(needle));
                searchToggleBtn.setAttribute('aria-expanded', String(searchOpen));
            }
            renderMapCompact();
            syncHeaderTitle();
            if (mapActive) {
                ensureMap();
                if (showMap) {
                    renderMapSide();
                } else {
                    const sideEl = root.querySelector('#ep-map-side');
                    if (sideEl) sideEl.innerHTML = '';
                }
            }
        };

        // The whole body is re-rendered on every state change. Tiles, group
        // headers and the back button are handled by one delegated listener.
        const replaceToggleHtml = () => {
            if (!replaceMode) return '';
            const count = visibleExercises().length;
            return `
                <div class="ep-replace-bar">
                    <span class="ep-replace-bar__title">Замена: ${this.escapeHtml(selectedGroupsLabel(sourcePrimaryGroups) || 'Все упражнения')}</span>
                    <button type="button" class="ep-replace-toggle" data-ep-show-all aria-pressed="${showAllReplace}">
                        ${showAllReplace ? 'Только подходящие' : 'Показать все упражнения'}
                    </button>
                    <span class="ep-replace-bar__count">${countLabel(count)}</span>
                </div>
            `;
        };
        const replaceTargetOptions = (targetOptions = null) => (
            replaceMode
                ? { role: targetOptions?.role && targetOptions.role !== 'any' ? targetOptions.role : 'primary', ...(targetOptions || {}) }
                : targetOptions
        );

        const render = (focusSelector) => {
            const listEl = document.getElementById('ep-list');
            if (!listEl) return;
            const scrollEl = document.getElementById('ep-content') || listEl;

            const needle = search.trim().toLowerCase();
            const baseExercises = visibleExercises(exercises);
            let html;
            const replaceBar = replaceToggleHtml();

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
                        ? filterMapExercises(baseExercises, mapRole)
                        : baseExercises;
                    const matches = baseItems.filter((ex) =>
                        String(ex.name || '').toLowerCase().includes(needle)
                    );
                    const targetOptions = replaceTargetOptions(targetActive ? { ...mapTarget, role: mapRole } : null);
                    html = `${replaceBar}${matches.length
                        ? `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, matches.length)}${gridHtml(matches, !targetActive, targetOptions, tileMetaOpts)}`
                        : `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, 0)}${emptyHtml('Ничего не найдено')}`}`;
                } else if (searchExpanded) {
                    const items = targetActive
                        ? filterMapExercises(baseExercises, mapRole)
                        : baseExercises;
                    const targetOptions = replaceTargetOptions(targetActive ? { ...mapTarget, role: mapRole } : null);
                    html = `${replaceBar}${items.length
                        ? `${mapSplitHeaderHtml(items.length)}${gridHtml(items, !targetActive, targetOptions, tileMetaOpts)}`
                        : `${mapSplitHeaderHtml(0)}${emptyHtml('Ничего не найдено')}`}`;
                } else if (!targetActive) {
                    html = `${replaceBar}${emptyHtml('Нажмите на мышцу или сердце на карте, либо выберите группу в списке')}`;
                } else {
                    const items = filterMapExercises(baseExercises, mapRole);
                    html = `${replaceBar}${items.length
                        ? gridHtml(items, false, replaceTargetOptions({ ...mapTarget, role: mapRole }), tileMetaOpts)
                        : emptyHtml('Для этой цели пока нет упражнений')}`;
                }
            } else if (needle) {
                const matches = baseExercises.filter(ex =>
                    String(ex.name || '').toLowerCase().includes(needle)
                );
                const targetOptions = replaceTargetOptions({ role: 'primary' });
                html = `${replaceBar}${matches.length
                    ? `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, matches.length)}${gridHtml(matches, true, targetOptions)}`
                    : `${viewHeaderHtml(`Результаты: «${this.escapeHtml(search)}»`, 0)}${emptyHtml('Ничего не найдено')}`}`;
            } else if (replaceMode) {
                const items = baseExercises;
                const targetOptions = replaceTargetOptions({ role: 'primary' });
                html = `${replaceBar}${items.length
                    ? `${viewHeaderHtml(showAllReplace ? 'Все упражнения' : `Замена: ${selectedGroupsLabel(sourcePrimaryGroups)}`, items.length)}${gridHtml(items, true, targetOptions)}`
                    : `${viewHeaderHtml('Замена', 0)}${emptyHtml('Нет подходящих упражнений — нажмите «Показать все упражнения»')}`}`;
            } else if (activeGroup === null) {
                html = homeHtml();
            } else if (activeGroup === ALL_GROUPS) {
                html = `${viewHeaderHtml('Все упражнения', exercises.length)}${gridHtml(exercises, true)}`;
            } else {
                const items = groupedExercises().get(activeGroup) || [];
                html = `${viewHeaderHtml(groupLabel(activeGroup), items.length)}${items.length ? gridHtml(items, false) : emptyHtml('В этой группе пока нет упражнений')}`;
            }

            listEl.innerHTML = html;
            fitZonePreviewSvgs(listEl);
            updateFooter();
            renderModeChrome();

            if (focusSelector) {
                listEl.querySelector(focusSelector)?.focus();
            } else if (needle) {
                // Keep the caret in the search field after a debounced render.
                document.getElementById('ep-search')?.focus();
            }
        };

        const handleModeChoice = (ex, type) => {
            const types = typesOf(ex);
            if (!ex || !types.includes(type)) return;
            const id = String(ex.id);
            if (this.multi) {
                this.selected.set(id, type);
                render();
            } else {
                close([withSelectedMode(ex, type)]);
            }
        };

        const handleSelect = (ex) => {
            const id = String(ex.id);
            if (this.multi) {
                if (this.selected.has(id)) {
                    this.selected.delete(id);
                } else {
                    this.selected.set(id, preferredTypeFor(ex));
                }
                render();
            } else {
                // Single select - close immediately with the picked exercise
                // and its resolved load mode.
                close([withSelectedMode(ex, preferredTypeFor(ex))]);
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
            const resetBtn = document.getElementById('ep-reset');
            if (!selectBtn) return;
            selectBtn.disabled = this.selected.size === 0;
            selectBtn.textContent = `${selectButtonText} (выбрано: ${this.selected.size})`;
            // The footer reset only clears picked exercises; keep it out of the
            // way until there is something to clear.
            resetBtn?.classList.toggle('hidden', this.selected.size === 0);
        };

        const footerHtml = multi ? `
            <div id="ep-footer" class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center gap-2 flex-shrink-0 drum-sheet-safe">
                <button type="button" id="ep-reset"
                        class="hidden flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить выбор</button>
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
                        <div id="ep-map-pane" class="hidden">
                            <div class="ep-chooser-head">
                                <div class="ep-view-switch" role="group" aria-label="Вид тела">
                                    <button type="button" data-ep-map-view="front" aria-pressed="${mapView === 'front'}"
                                            class="${mapView === 'front' ? 'is-active' : ''}">
                                        Спереди
                                    </button>
                                    <button type="button" data-ep-map-view="back" aria-pressed="${mapView === 'back'}"
                                            class="${mapView === 'back' ? 'is-active' : ''}">
                                        Сзади
                                    </button>
                                </div>
                                <button type="button" id="ep-map-reset" data-ep-target-reset
                                        class="ep-map-reset ${mapHasTarget() ? '' : 'hidden'}">
                                    Сбросить
                                </button>
                            </div>
                            <button type="button" class="ep-map-cardio" data-ep-map-cardio
                                    data-mode="load" data-level="0" data-selected="false"
                                    aria-pressed="false" aria-label="Кардио: 0 мин за 7 дней">
                                <span class="ep-map-cardio-icon" data-ep-cardio-icon aria-hidden="true"></span>
                                <span class="ep-map-cardio-value" data-ep-cardio-value>0 мин</span>
                            </button>
                            <div id="ep-map-grid">
                                <div id="ep-map-svg" class="min-w-0"></div>
                                <div id="ep-map-side" class="min-w-0" aria-live="polite"></div>
                            </div>
                        </div>
                        <div id="ep-map-compact" class="hidden"></div>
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
            render();
        });

        root.querySelector('#ep-select-btn')?.addEventListener('click', () => {
            if (this.selected.size === 0) return;
            const selectedExercises = exercises
                .filter(ex => this.selected.has(String(ex.id)))
                .map(ex => withSelectedMode(
                    ex,
                    this.selected.get(String(ex.id)) || preferredTypeFor(ex),
                ));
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
            const cardioBtn = e.target.closest('[data-ep-map-cardio]');
            if (cardioBtn) {
                if (mapTarget.group === 'cardio') {
                    mapTarget = { group: null, region: null };
                    mapRole = 'any';
                } else {
                    mapTarget = { group: 'cardio', region: null };
                    mapRole = 'any';
                }
                updateMapSelection();
                render();
                resetListScroll();
                return;
            }
            const viewBtn = e.target.closest('[data-ep-map-view]');
            if (viewBtn) {
                mapView = viewBtn.dataset.epMapView === 'back' ? 'back' : 'front';
                mapInstance?.setView(mapView);
                syncMapViewButtons();
                return;
            }
            const roleTab = e.target.closest('[data-ep-role-tab]');
            if (roleTab) {
                mapRole = isCardioMapTarget() ? 'any' : (roleTab.dataset.epRoleTab || 'any');
                render();
                resetListScroll();
                return;
            }
            const resetBtn = e.target.closest('[data-ep-target-reset]');
            if (resetBtn) {
                mapTarget = { group: null, region: null };
                mapRole = 'any';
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
            const showAllBtn = e.target.closest('[data-ep-show-all]');
            if (showAllBtn) {
                showAllReplace = !showAllReplace;
                render();
                const contentEl = root.querySelector('#ep-content');
                if (contentEl) contentEl.scrollTop = 0;
                return;
            }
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
            const modeBtn = e.target.closest('[data-ep-mode-choice]');
            const ex = exercises.find(item => String(item.id) === String(row.dataset.exId));
            if (!ex) return;
            if (modeBtn) {
                e.preventDefault();
                e.stopPropagation();
                handleModeChoice(ex, modeBtn.dataset.epModeChoice);
                return;
            }
            if (replaceMode && !isRecommendedReplace(ex)) {
                const exTargets = targetsForCategory(ex, replaceSourceCategory);
                const exGroups = [...new Set((exTargets.length
                    ? exTargets.filter((t) => (t?.role || 'primary') === 'primary').map((t) => t?.muscle_group)
                    : (ex.muscle_group && ex.muscle_group !== 'cardio' ? [ex.muscle_group] : [])).filter(Boolean))];
                const message = `Цель изменится: ${selectedGroupsLabel(sourcePrimaryGroups) || '—'} → ${selectedGroupsLabel(exGroups) || '—'}`;
                if (typeof this.app?.showToast === 'function') this.app.showToast(message, 'info');
            }
            handleSelect(ex);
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

        mountMapHeartSvg();
        render();
        const zoneProbes = [];
        for (const ex of exercises) {
            for (const type of typesOf(ex)) {
                zoneProbes.push({ ...ex, muscle_targets: modeTargetsOf(ex, type) });
            }
        }
        zonePreloadPromise = preloadMuscleZoneSvgs(zoneProbes, meta, mapGender);
        zonePreloadPromise
            .then(() => { if (!this._closed) render(); })
            .catch(() => {});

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
