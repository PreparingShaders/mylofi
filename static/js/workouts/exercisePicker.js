/**
 * ExercisePicker - shared component for picking exercises from the catalog.
 * Used by:
 *   - Build Workout modal (showBuildWorkout)
 *   - Add Exercise to Session modal (showAddExerciseModal)
 *   - Quick Start exercise selection (if needed)
 *
 * Features:
 *   - Search with debounce
 *   - Filter chips by muscle group
 *   - Keyboard navigation (Escape to close)
 *   - Multi-select (for builder) or single-select (for add to session)
 *   - Virtual scrolling for large catalogs
 */
import { API } from '../api.js';
import { Components } from '../components.js';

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
        // Cleanup any existing picker
        const existing = document.getElementById('exercise-picker-modal');
        if (existing) existing.remove();

        this.app = app;
        this.multi = multi;
        this._closed = false;
        this.selected = new Set(preSelected.map(e => String(e.id || e)));
        this.onSelect = onSelect;
        this.onClose = onClose;

        let meta = { muscle_groups: {}, equipment: {} };
        let exercises = [];
        let search = '';
        let filterGroup = '';
        let searchTimer = null;
        let settle = null;
        let loadError = false;

        // Fetch catalog: the meta endpoint only returns the muscle-group and
        // equipment references, so the exercise list has to be requested too.
        try {
            const { meta: resMeta, exercises: resExercises } = await this.fetchCatalog(token);
            meta = resMeta || { muscle_groups: {}, equipment: {} };
            exercises = Array.isArray(resExercises) ? resExercises : [];
        } catch (err) {
            loadError = true;
            console.error('[ExercisePicker] Failed to load catalog:', err);
            app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
        }

        const render = () => {
            const listEl = document.getElementById('ep-list');
            if (!listEl) return;

            const rows = (exercises || []).filter(ex => {
                const g = !filterGroup || ex.muscle_group === filterGroup;
                const s = !search || ex.name.toLowerCase().includes(search.toLowerCase());
                return g && s;
            });

            listEl.innerHTML = rows.length === 0
                ? `<div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">${loadError ? 'Не удалось загрузить каталог' : 'Ничего не найдено'}</div>`
                : rows.map(ex => {
                    const isSelected = this.selected.has(String(ex.id));
                    return `
                        <div class="glass rounded-xl p-3 flex items-center justify-between btn-press cursor-pointer transition-all hover:scale-[1.01] ${isSelected ? 'ring-2 ring-primary-500 bg-primary-50 dark:bg-primary-900/20' : ''}" data-ex-id="${ex.id}">
                            <div class="flex-1 min-w-0">
                                <div class="font-semibold text-sm text-surface-900 dark:text-surface-50 truncate">${this.escapeHtml(ex.name)}</div>
                                <div class="mt-1 flex flex-wrap items-center gap-1">
                                    <span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${this.escapeHtml(meta.muscle_groups?.[ex.muscle_group] || ex.muscle_group)}</span>
                                    <span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-lime-500/15 text-lime-600 dark:text-lime-300">${this.escapeHtml(meta.equipment?.[ex.equipment] || ex.equipment)}</span>
                                </div>
                            </div>
                            ${multi ? `
                                <svg class="w-5 h-5 flex-shrink-0 ml-2 ${isSelected ? 'text-primary-600' : 'text-surface-400 dark:text-surface-500'}" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${isSelected ? 'M5 13l4 4L19 7' : 'M12 4v16m8-8H4'}"/>
                                </svg>
                            ` : `
                                <span class="text-surface-400 dark:text-surface-500 flex-shrink-0 ml-2">⇢</span>
                            `}
                        </div>
                    `;
                }).join('');

            listEl.querySelectorAll('[data-ex-id]').forEach(item => {
                item.addEventListener('click', () => {
                    const ex = exercises.find(e => String(e.id) === String(item.dataset.exId));
                    if (ex) this.handleSelect(ex, item);
                });
            });

            // Update select button state
            const selectBtn = document.getElementById('ep-select-btn');
            if (selectBtn) {
                selectBtn.disabled = this.selected.size === 0;
                selectBtn.textContent = multi ? `${selectButtonText} (выбрано: ${this.selected.size})` : selectButtonText;
            }
        };

        const handleSelect = (ex, itemEl) => {
            const id = String(ex.id);
            if (this.multi) {
                if (this.selected.has(id)) {
                    this.selected.delete(id);
                } else {
                    this.selected.add(id);
                }
                render();
            } else {
                // Single select - close immediately with the picked exercise
                this.close([ex]);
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

        // Build modal HTML
        const groupOptions = Object.entries(meta.muscle_groups || {}).map(([v, l]) =>
            `<button type="button" data-group="${v}" class="px-3 py-1.5 text-xs rounded-xl glass transition-all ${filterGroup === v ? 'bg-primary-600 text-white' : ''}">${this.escapeHtml(l)}</button>`
        ).join('');

        const modalHtml = `
            <div id="exercise-picker-modal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center min-h-screen p-0 sm:p-4 modal-backdrop pointer-events-auto opacity-0 transition-opacity duration-200">
                <div class="w-full sm:max-w-md bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden transform transition-all duration-200 scale-95 opacity-0 drum-sheet-safe">
                    <div class="w-12 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2 mb-1 flex-shrink-0"></div>
                    <div class="px-4 pb-3 flex-shrink-0 flex items-center justify-between gap-3">
                        <div class="min-w-0">
                            <h3 class="text-lg font-bold truncate">${this.escapeHtml(title)}</h3>
                        </div>
                        <button type="button" id="ep-close"
                                class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 hover:bg-zinc-200 dark:hover:bg-white/10 transition-colors">✕</button>
                    </div>
                    <input id="ep-search" type="text" placeholder="Поиск упражнения..."
                           class="w-full mt-0 px-3 py-2.5 text-sm glass-input rounded-xl mx-4 mb-2" autocomplete="off" style="width: calc(100% - 2rem);">
                    <div class="px-4 pb-2 flex-shrink-0 overflow-x-auto">
                        <div class="flex gap-1.5 items-center whitespace-nowrap">
                            <button type="button" data-group="" class="px-3 py-1.5 text-xs rounded-xl glass transition-all ${filterGroup === '' ? 'bg-primary-600 text-white' : ''}">Все</button>
                            ${groupOptions}
                        </div>
                    </div>
                    <div id="ep-list" class="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-2">
                        <div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">Загрузка...</div>
                    </div>
                    <div class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center gap-2 flex-shrink-0 drum-sheet-safe">
                        <button type="button" id="ep-reset"
                                class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                        <button id="ep-select-btn"
                                class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none" disabled>
                            ${selectButtonText}
                        </button>
                    </div>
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

        // Wire up events
        root.querySelector('#ep-close')?.addEventListener('click', close);
        root.querySelector('#ep-reset')?.addEventListener('click', () => {
            this.selected.clear();
            render();
        });

        root.querySelector('#ep-select-btn')?.addEventListener('click', () => {
            if (this.selected.size === 0) return;
            const selectedExercises = exercises.filter(ex => this.selected.has(String(ex.id)));
            this.close(selectedExercises);
        });

        // Search with debounce
        const searchEl = root.querySelector('#ep-search');
        if (searchEl) {
            searchEl.addEventListener('input', () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => {
                    search = searchEl.value.trim();
                    render();
                }, 300);
            });
        }

        // Filter chips
        root.querySelectorAll('button[data-group]').forEach(chip => {
            chip.addEventListener('click', () => {
                filterGroup = chip.dataset.group;
                root.querySelectorAll('button[data-group]').forEach(c => {
                    c.classList.toggle('bg-primary-600', c === chip);
                    c.classList.toggle('text-white', c === chip);
                });
                render();
            });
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

        // Initial render
        render();

        // Store methods for internal use
        this.handleSelect = handleSelect;
        this.close = close;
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
        if (!text) return '';
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
};