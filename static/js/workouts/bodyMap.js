/**
 * Low-level SVG body map component.
 *
 * It knows nothing about the API or workout session flow: the caller supplies
 * the registry metadata, metrics, mode and selection intent, and receives
 * canonical selection events through `onSelect`.
 */

import { normalizeBodyMapGender } from './bodyMapGender.js';

const svgPromises = new Map();

function loadSvg(view, gender = 'male') {
    const key = view === 'back' ? 'back' : 'front';
    const model = normalizeBodyMapGender(gender);
    const cacheKey = `${model}:${key}`;
    if (!svgPromises.has(cacheKey)) {
        const suffix = model === 'female' ? '-female' : '';
        const request = fetch(`/static/images/body-map/body-${key}${suffix}.svg`)
            .then((response) => {
                if (!response.ok) throw new Error(`Body map SVG failed: ${response.status}`);
                return response.text();
            })
            .catch((error) => {
                svgPromises.delete(cacheKey);
                throw error;
            });
        svgPromises.set(cacheKey, request);
    }
    return svgPromises.get(cacheKey);
}

export function createBodyMap(container, {
    meta = {},
    view = 'front',
    mode = 'load',
    intent = 'explore',
    gender = 'male',
    onSelect = null,
} = {}) {
    if (!container) {
        throw new Error('createBodyMap requires a container element');
    }

    const state = {
        meta: meta || {},
        gender: normalizeBodyMapGender(gender),
        view: view === 'back' ? 'back' : 'front',
        mode: ['load', 'recovery', 'balance'].includes(mode) ? mode : 'load',
        intent: intent === 'pick' ? 'pick' : 'explore',
        groups: {},
        regions: {},
        cardio: {},
        selection: { group: null, region: null },
        destroyed: false,
        loaded: false,
        renderToken: 0,
    };

    container.classList.add('body-map-svg-host');
    container.dataset.bodyMapGender = state.gender;
    container.innerHTML = '<div class="body-map--loading flex min-h-[280px] items-center justify-center text-xs text-surface-400">Загрузка карты…</div>';

    let root = null;
    let clickHandler = null;
    let keydownHandler = null;
    let markReady;
    const readyPromise = new Promise((resolve) => {
        markReady = resolve;
    });

    const bindings = () => state.meta?.svg_region_bindings || {};

    // Small muscle segments (e.g. fibularis, sternocleidomastoid) are only a
    // few CSS pixels wide at phone sizes. Duplicate every region path into a
    // transparent hit layer with a wide stroke halo so taps land reliably
    // without changing the visual silhouette.
    const addHitAreas = (svg) => {
        if (!svg || svg.querySelector('.body-map__hits')) return;
        const hitLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        hitLayer.setAttribute('class', 'body-map__hits');
        hitLayer.setAttribute('aria-hidden', 'true');
        svg.querySelectorAll('path[data-region]').forEach((pathEl) => {
            const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            hit.setAttribute('d', pathEl.getAttribute('d') || '');
            const transform = pathEl.getAttribute('transform');
            if (transform) hit.setAttribute('transform', transform);
            hit.setAttribute('data-region', pathEl.dataset.region);
            if (pathEl.dataset.side) hit.setAttribute('data-side', pathEl.dataset.side);
            hit.setAttribute('data-hit', 'true');
            hit.setAttribute('class', 'body-map__hit');
            hitLayer.appendChild(hit);
        });
        svg.appendChild(hitLayer);
    };

    const isRegionSelected = (binding) => {
        if (!binding) return false;
        const { group, region } = state.selection;
        if (region) return binding.region === region;
        if (group) return binding.group === group;
        return false;
    };

    const applySelection = () => {
        if (!root) return false;
        let foundSelection = false;
        const selectionGroup = state.selection.group;
        const selectionRegion = state.selection.region;
        root.querySelectorAll('g[data-muscle]').forEach((groupEl) => {
            const group = groupEl.dataset.muscle;
            let groupHasSelection = false;
            groupEl.querySelectorAll('path[data-region]').forEach((pathEl) => {
                const binding = bindings()[pathEl.dataset.region];
                const selected = isRegionSelected(binding);
                if (selected) {
                    groupHasSelection = true;
                    foundSelection = true;
                }
                pathEl.classList.toggle('is-selected', selected);
                if (selected) pathEl.setAttribute('data-selected', 'true');
                else pathEl.removeAttribute('data-selected');
            });
            if (groupHasSelection) groupEl.setAttribute('data-selected', 'true');
            else groupEl.removeAttribute('data-selected');
            if (selectionGroup === group && !selectionRegion) {
                groupEl.setAttribute('aria-pressed', 'true');
            } else {
                groupEl.removeAttribute('aria-pressed');
            }
        });
        return foundSelection;
    };

    const applyMetrics = () => {
        if (!root) return;
        const mapBindings = bindings();
        const groups = state.groups || {};
        const regions = state.regions || {};
        const cardioMuscles = state.cardio?.muscles || {};
        const mode = state.mode;

        root.querySelectorAll('g[data-muscle]').forEach((groupEl) => {
            const groupKey = groupEl.dataset.muscle;
            const groupMetric = groups[groupKey] || {};
            const groupCardioLevel = Math.max(
                0,
                Math.min(4, Number(cardioMuscles[groupKey]?.load_level) || 0),
            );
            if (mode === 'load') {
                groupEl.setAttribute('data-level', String(Number(groupMetric.load_level) || 0));
                groupEl.setAttribute('data-cardio-level', String(groupCardioLevel));
                groupEl.removeAttribute('data-state');
            } else {
                groupEl.removeAttribute('data-level');
                groupEl.removeAttribute('data-cardio-level');
                if (mode === 'recovery') {
                    groupEl.setAttribute('data-state', groupMetric.recovery_status || 'no_data');
                } else {
                    groupEl.setAttribute('data-state', groupMetric.volume_status || 'no_data');
                }
            }
            groupEl.querySelectorAll('path[data-region]').forEach((pathEl) => {
                const binding = mapBindings[pathEl.dataset.region] || null;
                const group = binding?.group || groupKey;
                const canonicalRegion = binding?.region || null;
                const pathCardioLevel = Math.max(
                    0,
                    Math.min(4, Number(cardioMuscles[group]?.load_level) || 0),
                );
                pathEl.classList.remove('body-map-path--level', 'body-map-path--state');
                if (mode === 'load') {
                    const regionMetric = canonicalRegion ? regions[canonicalRegion] : null;
                    const level = regionMetric && regionMetric.load_level !== null && regionMetric.load_level !== undefined
                        ? Number(regionMetric.load_level) || 0
                        : Number(groups[group]?.load_level) || 0;
                    pathEl.setAttribute('data-level', String(level));
                    pathEl.setAttribute('data-cardio-level', String(pathCardioLevel));
                    pathEl.removeAttribute('data-state');
                } else if (mode === 'recovery') {
                    pathEl.removeAttribute('data-level');
                    pathEl.removeAttribute('data-cardio-level');
                    pathEl.setAttribute('data-state', groups[group]?.recovery_status || 'no_data');
                } else {
                    pathEl.removeAttribute('data-level');
                    pathEl.removeAttribute('data-cardio-level');
                    let status = null;
                    if (canonicalRegion) {
                        const regionMeta = state.meta?.muscle_regions?.[canonicalRegion];
                        const regionMetric = regions[canonicalRegion];
                        if (regionMeta?.balance_tracked && regionMetric) {
                            // Tracked regions keep their own balance conclusion
                            // (including insufficient_data) so the map matches the
                            // region tooltip instead of borrowing the group status.
                            status = regionMetric.balance_status || 'insufficient_data';
                        }
                    }
                    if (!status) {
                        // Untracked regions inherit the parent group's weekly balance.
                        status = groups[group]?.volume_status || 'insufficient_data';
                    }
                    pathEl.setAttribute('data-state', status || 'insufficient_data');
                }
            });
        });
    };

    const handlePathOrGroup = (event) => {
        const pathEl = event.target.closest?.('path[data-region]');
        const groupEl = event.target.closest?.('g[data-muscle]');
        if (pathEl) {
            const geometryRegion = pathEl.dataset.region;
            const binding = bindings()[geometryRegion];
            if (!binding) return;
            const side = pathEl.dataset.side || null;
            const group = binding.group;
            const canonical = binding.region || null;
            // Tapping a concrete anatomical region selects that region; segments
            // without a canonical binding (e.g. scapula landmarks) still fall
            // back to the whole group.
            state.selection = { group, region: canonical };
            applySelection();
            onSelect?.({
                view: state.view,
                group,
                region: canonical,
                geometryRegion,
                side,
            });
            return;
        }
        if (groupEl && !pathEl) {
            const group = groupEl.dataset.muscle;
            const firstPath = groupEl.querySelector('path[data-region]');
            state.selection = { group, region: null };
            applySelection();
            onSelect?.({
                view: state.view,
                group,
                region: null,
                geometryRegion: firstPath?.dataset.region || null,
                side: null,
            });
        }
    };

    const handleKeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const groupEl = event.target.closest?.('g[data-muscle]');
        if (!groupEl) return;
        event.preventDefault();
        handlePathOrGroup({ target: groupEl });
    };

    const render = async () => {
        if (state.destroyed) return;
        const token = ++state.renderToken;
        const requestedView = state.view;
        try {
            const svgText = await loadSvg(requestedView, state.gender);
            if (state.destroyed || token !== state.renderToken) return;
            container.innerHTML = svgText;
            root = container.querySelector('svg');
            if (root) {
                // Inline <title> elements become native hover tooltips that cover
                // the map; groups already expose aria-label for accessibility.
                root.querySelectorAll('title').forEach((titleEl) => titleEl.remove());
                root.removeAttribute('aria-labelledby');
                root.setAttribute('aria-label', 'Карта нагрузки мышц');
            }
            addHitAreas(root);
            state.loaded = true;
            if (root) {
                clickHandler = (event) => handlePathOrGroup(event);
                keydownHandler = (event) => handleKeydown(event);
                root.addEventListener('click', clickHandler);
                root.addEventListener('keydown', keydownHandler);
                const currentView = requestedView;
                if (root.dataset) {
                    root.dataset.view = currentView;
                    root.dataset.gender = state.gender;
                }
                applyMetrics();
                applySelection();
            }
        } catch (error) {
            if (state.destroyed || token !== state.renderToken) return;
            console.error('[BodyMap] Failed to load SVG:', error);
            container.innerHTML = '<div class="body-map--loading flex min-h-[220px] items-center justify-center text-xs text-surface-400">Не удалось загрузить карту</div>';
        } finally {
            markReady?.();
        }
    };

    render();

    return {
        element() {
            return root;
        },

        async setView(nextView) {
            const normalized = nextView === 'back' ? 'back' : 'front';
            if (state.view === normalized && state.loaded) {
                applyMetrics();
                applySelection();
                return;
            }
            state.view = normalized;
            await render();
        },

        getView() {
            return state.view;
        },

        async setGender(nextGender) {
            const model = normalizeBodyMapGender(nextGender);
            if (state.gender === model && state.loaded) return;
            state.gender = model;
            container.dataset.bodyMapGender = model;
            if (container.classList.contains('body-map-svg-host')) {
                await render();
            }
        },

        getGender() {
            return state.gender;
        },

        setMode(nextMode) {
            if (!['load', 'recovery', 'balance'].includes(nextMode)) return;
            state.mode = nextMode;
            applyMetrics();
        },

        setMetrics(groups = {}, regions = {}, cardio = null) {
            state.groups = groups || {};
            state.regions = regions || {};
            state.cardio = cardio || {};
            applyMetrics();
        },

        async select({ group = null, region = null } = {}) {
            state.selection = { group: group || null, region: region || null };
            if (!state.loaded) {
                await readyPromise;
            }
            if (state.destroyed) return false;
            const found = applySelection();
            const hasTarget = Boolean(region || group);
            if (state.loaded && !found && hasTarget) {
                // A canonical region (or group) may live on the other body view
                // (e.g. the posterior deltoid). Switch once if it is missing here.
                const otherView = state.view === 'front' ? 'back' : 'front';
                await loadSvg(otherView, state.gender)
                    .then((text) => {
                        const present = region
                            ? text.includes(`data-region="${region}"`) || text.includes(`"${region}"`)
                            : text.includes(`data-muscle="${group}"`);
                        if (present) return this.setView(otherView);
                        return null;
                    })
                    .catch(() => null);
                applySelection();
            }
            return found;
        },

        getSelection() {
            return { ...state.selection };
        },

        hasRegionInSvg(viewName, region) {
            if (!region) return false;
            if (!root || viewName !== state.view) return false;
            return Array.from(root.querySelectorAll('path[data-region]')).some((pathEl) => {
                const binding = bindings()[pathEl.dataset.region];
                return binding?.region === region;
            });
        },

        setTheme(theme) {
            if (theme) container.dataset.theme = theme;
            else delete container.dataset.theme;
        },

        destroy() {
            state.destroyed = true;
            if (root) {
                if (clickHandler) root.removeEventListener('click', clickHandler);
                if (keydownHandler) root.removeEventListener('keydown', keydownHandler);
            }
            root = null;
            container.innerHTML = '';
            container.classList.remove('body-map-svg-host');
        },
    };
}

export default createBodyMap;
