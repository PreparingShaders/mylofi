/**
 * ExercisePicker - shared component for picking exercises from the catalog.
 * Used by:
 *   - Build Workout modal (showBuildWorkout, multi-select)
 *   - Add Exercise to Session modal (showAddExerciseModal, single-select)
 *
 * Layout:
 *   - The first screen is a tile grid of muscle groups ("Все упражнения" plus
 *     one tile per non-empty group), so nothing has to be collapsed first.
 *   - Opening a group shows its exercises as tiles; "Все упражнения" shows the
 *     whole catalogue.
 *   - A non-empty search switches to a flat cross-group result list.
 *   - Multi-select keeps the selection while groups/search change.
 */
import { API } from '../api.js';
import { DB } from '../db.js';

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
     * @param {Function} options.onSelect - Callback when exercise(s) selected: (exercises) => void
     * @param {Function} options.onClose - Callback when modal closes
     * @param {string} options.title - Modal title
     * @param {string} options.selectButtonText - Text for confirm button (multi mode)
     */
    async open({ app, token, multi = false, preSelected = [], onSelect, onClose, title = 'Выбрать упражнение', selectButtonText = 'Далее' }) {
        const existing = document.getElementById('exercise-picker-modal');
        if (existing) existing.remove();

        this.app = app;
        this.multi = multi;
        this._closed = false;
        this.selected = new Set(preSelected.map(e => String(e.id || e)));
        this.onSelect = onSelect;
        this.onClose = onClose;

        let meta = { muscle_groups: {}, muscle_group_order: [], equipment: {} };
        let exercises = [];
        let search = '';
        let searchTimer = null;
        let settle = null;
        let loadError = false;
        // null - group tiles, ALL_GROUPS - whole catalogue, otherwise a slug.
        let activeGroup = null;

        // Prefer the live catalog; fall back to the IndexedDB cache when the
        // network is unavailable (the old add-exercise modal supported this).
        try {
            const { meta: resMeta, exercises: resExercises } = await this.fetchCatalog(token);
            meta = resMeta || meta;
            exercises = Array.isArray(resExercises) ? resExercises : [];
        } catch (err) {
            try {
                const [cachedExercises, cachedMeta] = await Promise.all([
                    DB.getExerciseCatalog(),
                    DB.getExerciseCatalogMeta(),
                ]);
                if (!cachedExercises?.length) throw err;
                meta = cachedMeta || meta;
                exercises = cachedExercises;
                app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
            } catch (cacheError) {
                loadError = true;
                console.error('[ExercisePicker] Failed to load catalog:', err);
                app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
            }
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

        const exerciseTileHtml = (ex, showGroup) => {
            const isSelected = this.selected.has(String(ex.id));
            return `
                <button type="button"
                        data-ex-id="${ex.id}"
                        aria-pressed="${isSelected}"
                        class="glass rounded-xl p-3 text-left btn-press transition-all hover:scale-[1.01] ${isSelected ? 'ring-2 ring-lime-500 bg-lime-50 dark:bg-lime-900/20' : ''}">
                    <div class="flex items-start gap-2">
                        <div class="flex-1 min-w-0">
                            <div class="font-semibold text-sm leading-snug text-surface-900 dark:text-surface-50">${this.escapeHtml(ex.name)}</div>
                            <div class="mt-1 flex flex-wrap items-center gap-1">
                                ${showGroup ? `<span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${groupLabel(ex.muscle_group)}</span>` : ''}
                                <span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-lime-500/15 text-lime-600 dark:text-lime-300">${this.escapeHtml(meta.equipment?.[ex.equipment] || ex.equipment)}</span>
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

        const gridHtml = (items, showGroup) => `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${items.map(ex => exerciseTileHtml(ex, showGroup)).join('')}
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

        // The whole body is re-rendered on every state change. Tiles, group
        // headers and the back button are handled by one delegated listener.
        const render = (focusSelector) => {
            const listEl = document.getElementById('ep-list');
            if (!listEl) return;

            const needle = search.trim().toLowerCase();
            let html;

            if (loadError && exercises.length === 0) {
                html = emptyHtml('Не удалось загрузить каталог');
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
                <div class="w-full sm:max-w-md bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden transform transition-all duration-200 scale-95 opacity-0 drum-sheet-safe">
                    <div class="w-12 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2 mb-1 flex-shrink-0"></div>
                    <div class="px-4 pb-3 flex-shrink-0 flex items-center justify-between gap-3">
                        <div class="min-w-0">
                            <h3 class="text-lg font-bold truncate">${this.escapeHtml(title)}</h3>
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
                    <div id="ep-list" class="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-3">
                        <div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">Загрузка...</div>
                    </div>
                    ${footerHtml}
                </div>
            </div>
        `;

        const modal = document.createElement('div');
        modal.innerHTML = modalHtml;
        const root = modal.firstElementChild;
        (document.getElementById('modals') || document.body).appendChild(root);
        const panel = root.querySelector(':scope > div');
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
            const searchEl = root.querySelector('#ep-search');
            if (searchEl) searchEl.value = '';
            root.querySelector('#ep-search-clear')?.classList.add('hidden');
            render();
            searchEl?.focus();
        });

        root.querySelector('#ep-select-btn')?.addEventListener('click', () => {
            if (this.selected.size === 0) return;
            const selectedExercises = exercises.filter(ex => this.selected.has(String(ex.id)));
            close(selectedExercises);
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
                listEl.scrollTop = 0;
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
        const [meta, exercises] = await Promise.all([
            API.get('/workouts/exercises/meta', token),
            API.get('/workouts/exercises', token),
        ]);
        return { meta, exercises };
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
