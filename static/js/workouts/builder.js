/**
 * Workout builder: the exercise picker, the configuration sheet, template
 * creation/editing and the "add exercise to session" modal.
 *
 * The collapsible-sheet helper lives here too because every builder sheet uses
 * it. Methods are mixed into `Workouts`, so `this` and shared state resolve as
 * before.
 */
import { API } from '../api.js';
import { DB } from '../db.js';
import { TEMP_EXERCISE_ID_BASE, TEMP_SET_ID_BASE } from './constants.js';

export const builderMethods = {
    // Fullscreen builder sheet: the name/muscle-group block collapses out of the way
    // once the exercise catalog is scrolled, leaving the search bar, list and footer
    // pinned. Hysteresis (20px to collapse, 5px to expand) avoids flicker on rubber-band.
    bindCollapsibleHeader(sheet) {
        const header = sheet?.querySelector('#bw-collapsible-header');
        const list = sheet?.querySelector('#bw-exercise-list');
        if (!header || !list) return;

        const COLLAPSE_AT = 20;
        const EXPAND_AT = 5;
        const HIDE = ['max-h-0', 'opacity-0', 'pointer-events-none', 'mb-0'];
        const SHOW = ['max-h-96', 'opacity-100', 'mb-3'];

        let collapsed = false;
        const setCollapsed = (next) => {
            if (next === collapsed) return;
            collapsed = next;
            HIDE.forEach(c => header.classList.toggle(c, next));
            SHOW.forEach(c => header.classList.toggle(c, !next));
        };

        list.addEventListener('scroll', () => {
            // Keep the block pinned while one of its inputs is focused, otherwise the
            // on-screen keyboard scroll would collapse it out from under the caret.
            if (header.contains(document.activeElement)) return;
            const y = list.scrollTop;
            if (!collapsed && y > COLLAPSE_AT) setCollapsed(true);
            else if (collapsed && y <= EXPAND_AT) setCollapsed(false);
        }, { passive: true });

        header.addEventListener('focusin', () => setCollapsed(false));
    },

    closeBuildModal() {
        const m = document.getElementById('build-modal');
        if (m) m.remove();
        const cm = document.getElementById('create-ex-modal');
        if (cm) cm.remove();
        const tm = document.getElementById('template-modal');
        if (tm) tm.remove();
    },

    async showBuildWorkout(app) {
        this.app = app;
        const token = app.state.tokens.access;
        let meta = { muscle_groups: {}, equipment: {} };
        let exercises = [];
        let selected = [];
        let filterGroup = '';
        let search = '';

        const buildHtml = () => `
            <div id="build-modal" class="fixed inset-0 z-50 flex items-end justify-center min-h-screen p-0 sm:p-4 modal-backdrop pointer-events-auto">
                <div id="bw-sheet" class="w-full max-w-lg h-[100dvh] sm:h-[90vh] flex flex-col rounded-t-2xl sm:rounded-3xl bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-white/10 shadow-2xl pt-safe-top" role="dialog" aria-modal="true" aria-labelledby="bw-title">
                    <div class="w-12 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-2 mb-1 flex-shrink-0"></div>

                    <div class="px-4 pb-2 flex justify-between items-start gap-3 flex-shrink-0">
                        <div class="min-w-0">
                            <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">Шаблон</div>
                            <h3 id="bw-title" class="text-base font-bold">Собрать тренировку</h3>
                        </div>
                        <button type="button" data-action="close-build-workout" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
                    </div>

                    <div id="bw-collapsible-header"
                         class="px-4 pb-1 flex-shrink-0 space-y-2.5 max-h-96 opacity-100 mb-3 overflow-hidden transition-all duration-300 ease-in-out origin-top">
                        <div>
                            <label class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1" for="bw-name">Название тренировки</label>
                            <input id="bw-name" type="text" placeholder="Название тренировки" value="Моя тренировка"
                                   class="w-full px-3 py-2.5 text-sm glass-input rounded-xl font-medium">
                        </div>

                        <div>
                            <label class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1" for="bw-group">Группа мышц</label>
                            <select id="bw-group" class="w-full px-3 py-2.5 text-sm glass-input rounded-xl"></select>
                        </div>
                    </div>

                    <div class="px-4 pb-2 flex-shrink-0 z-10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md">
                        <div>
                            <label class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1" for="bw-search">Поиск и добавление</label>
                            <div class="flex items-center gap-2">
                                <input id="bw-search" type="text" placeholder="Поиск упражнения..."
                                       class="flex-1 min-w-0 px-3 py-2.5 text-sm glass-input rounded-xl">
                                <button id="bw-add-own" type="button" title="Добавить своё упражнение"
                                        class="w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-xl bg-lime-500 text-zinc-950 font-bold text-xl shadow-md btn-press">+</button>
                            </div>
                        </div>
                    </div>

                    <div id="bw-exercise-list" class="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-2">
                        <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">Доступные упражнения</div>
                        <div id="bw-list" class="space-y-2"></div>
                    </div>

                    <div class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center gap-2 flex-shrink-0 drum-sheet-safe">
                        <button type="button" id="bw-reset"
                                class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                        <button id="bw-next"
                                class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none" disabled>
                            Далее (выбрано: 0)
                        </button>
                    </div>
                </div>
            </div>
        `;

        app.elements.modals.innerHTML = buildHtml();
        const groupEl = document.getElementById('bw-group');
        const searchEl = document.getElementById('bw-search');
        const listEl = document.getElementById('bw-list');
        const nextBtn = document.getElementById('bw-next');
        const resetBtn = document.getElementById('bw-reset');
        const ownBtn = document.getElementById('bw-add-own');
        this.bindCollapsibleHeader(document.getElementById('bw-sheet'));

        const renderGroupOptions = () => {
            groupEl.innerHTML = '';
            const allOpt = document.createElement('option');
            allOpt.value = '';
            allOpt.textContent = 'Любая';
            groupEl.appendChild(allOpt);
            Object.entries(meta.muscle_groups || {}).forEach(([slug, label]) => {
                const opt = document.createElement('option');
                opt.value = slug;
                opt.textContent = label;
                groupEl.appendChild(opt);
            });
            groupEl.value = filterGroup;
        };

        const updateCreateLabel = () => {
            nextBtn.disabled = selected.length === 0;
            nextBtn.textContent = `Далее (выбрано: ${selected.length})`;
        };

        const renderList = () => {
            const rows = exercises.filter(ex => {
                const g = !filterGroup || ex.muscle_group === filterGroup;
                const s = !search || ex.name.toLowerCase().includes(search.toLowerCase());
                return g && s;
            });
            listEl.innerHTML = rows.map(ex => {
                const isSelected = selected.includes(ex.id);
                const groupLabel = meta.muscle_groups?.[ex.muscle_group] || ex.muscle_group;
                const equipmentLabel = meta.equipment?.[ex.equipment] || ex.equipment;
                return `
                <label class="flex items-center gap-3 p-3.5 cursor-pointer rounded-2xl border transition-all ${isSelected ? 'border-lime-500 bg-lime-500/10 dark:bg-lime-900/20' : 'glass hover:border-zinc-300 dark:hover:border-white/20'}">
                    <div class="flex-1 min-w-0 text-left">
                        <div class="font-semibold text-sm text-left text-zinc-900 dark:text-zinc-100 truncate">${this.escapeHtml(ex.name)}</div>
                        <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-left">
                            <span class="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-lg bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${groupLabel}</span>
                            <span class="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-lg bg-lime-500/15 text-lime-600 dark:text-lime-300">${equipmentLabel}</span>
                        </div>
                    </div>
                    <span class="flex-shrink-0 w-6 h-6 rounded-lg border flex items-center justify-center text-[11px] font-bold transition-all ${isSelected ? 'bg-lime-500 border-lime-500 text-zinc-950' : 'border-zinc-300 dark:border-white/15 text-transparent'}">✓</span>
                    <input type="checkbox" data-id="${ex.id}" class="sr-only"
                           ${isSelected ? 'checked' : ''}>
                </label>`;
            }).join('') || '<div class="text-sm text-zinc-400 dark:text-zinc-500 text-center py-6">Ничего не найдено</div>';

            listEl.querySelectorAll('input[data-id]').forEach(cb => {
                cb.addEventListener('change', (e) => {
                    const id = parseInt(e.target.dataset.id);
                    if (e.target.checked) { selected.push(id); }
                    else { selected = selected.filter(i => i !== id); }
                    updateCreateLabel();
                    renderList();
                });
            });
        };

        groupEl.addEventListener('change', () => {
            filterGroup = groupEl.value;
            renderList();
        });
        resetBtn.addEventListener('click', () => {
            selected = [];
            renderList();
            updateCreateLabel();
        });
        searchEl.addEventListener('input', () => {
            search = searchEl.value.trim();
            renderList();
        });
        ownBtn.addEventListener('click', () => {
            this.showCreateExerciseModal(app, (newEx) => {
                exercises.push(newEx);
                selected.push(newEx.id);
                renderList();
                updateCreateLabel();
            });
        });
        nextBtn.addEventListener('click', () => {
            const selectedExercises = selected.map(id => exercises.find(ex => ex.id === id)).filter(Boolean);
            const templateName = document.getElementById('bw-name')?.value.trim() || 'Мой шаблон';
            this.renderConfigurationScreen(app, selectedExercises, async (configuredExercises) => {
                const saveBtn = document.getElementById('bw-save-final');
                if (saveBtn) {
                    saveBtn.disabled = true;
                    saveBtn.textContent = 'Сохраняем...';
                }
                const payload = {
                    name: templateName,
                    exercises: configuredExercises
                };
                try {
                    await API.post('/workouts/templates', payload, token);
                    this.closeBuildModal();
                    await this.render(app.elements.pageContent, app);
                    app.showToast('Шаблон тренировки сохранен!', 'success');
                } catch (err) {
                    app.showToast(err.message || 'Ошибка сохранения шаблона', 'error');
                    if (saveBtn) {
                        saveBtn.disabled = false;
                        saveBtn.textContent = 'Сохранить';
                    }
                }
            }, null);
        });

        try {
            const { meta: resMeta, exercises: resExercises } = await this.fetchExerciseCatalog(token);
            meta = resMeta;
            exercises = resExercises;
            renderGroupOptions();
            renderList();
        } catch (err) {
            // Only show an error toast if there is genuinely no cached catalog to fall back to
            try {
                const cachedCount = await DB.getExerciseCatalogCount();
                if (cachedCount > 0) {
                    app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
                    return;
                }
            } catch (cacheError) {
                // ignore
            }
            app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
        }
    },

    renderConfigurationScreen(app, selectedExercises, onSave, template = null) {
        const modal = document.getElementById('build-modal');
        const content = document.getElementById('bw-sheet') || modal.querySelector('.flex.flex-col');
        
        const findTemplateEx = (exName) => template?.exercises.find(te => te.name === exName);

        content.innerHTML = `
            <div class="w-12 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-2 mb-1 flex-shrink-0"></div>
            <div class="px-4 pb-2 flex justify-between items-start gap-3 flex-shrink-0">
                <h3 class="text-base font-bold">Настройка упражнений и порядка</h3>
                <button type="button" data-action="close-build-workout" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
            </div>
            <div class="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-2" id="config-list">
                ${selectedExercises.map((ex, i) => {
                    const te = findTemplateEx(ex.name);
                    return `
                    <div class="glass p-3.5 rounded-2xl flex items-center justify-between gap-3" data-ex-id="${ex.id}" data-index="${i}">
                        <div class="flex-1 min-w-0">
                            <h4 class="font-bold mb-2 truncate text-sm">${this.escapeHtml(ex.name)}</h4>
                            <div class="grid grid-cols-2 gap-2">
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Подходы</label>
                                    <input type="number" inputmode="numeric" value="${te?.target_sets || 3}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-sets">
                                </div>
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Повт.</label>
                                    <input type="number" inputmode="numeric" value="${te?.target_reps || 10}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-reps">
                                </div>
                            </div>
                        </div>
                        <div class="flex flex-col gap-1.5 flex-shrink-0">
                            <button type="button" data-action="cfg-move-up" aria-label="Выше" class="px-3 py-2 glass rounded-xl text-sm font-bold hover:bg-surface-300 dark:hover:bg-white/10 transition-colors">▲</button>
                            <button type="button" data-action="cfg-move-down" aria-label="Ниже" class="px-3 py-2 glass rounded-xl text-sm font-bold hover:bg-surface-300 dark:hover:bg-white/10 transition-colors">▼</button>
                        </div>
                    </div>
                `}).join('')}
            </div>
            <div class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex-shrink-0 drum-sheet-safe">
                <button id="bw-save-final" class="w-full py-3 bg-lime-500 text-zinc-950 font-bold text-sm rounded-2xl shadow-md btn-press">Сохранить</button>
            </div>
        `;

        content.querySelectorAll('[data-action="cfg-move-up"], [data-action="cfg-move-down"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const card = e.currentTarget.closest('[data-ex-id]');
                const isUp = e.currentTarget.dataset.action === 'cfg-move-up';
                const cards = Array.from(content.querySelectorAll('[data-ex-id]'));
                const idx = cards.indexOf(card);
                const targetIdx = isUp ? idx - 1 : idx + 1;
                if (targetIdx < 0 || targetIdx >= cards.length) return;

                const targetCard = cards[targetIdx];

                card.classList.add('scale-[1.02]', 'bg-primary-50', 'dark:bg-primary-900/40', 'transition-all', 'duration-300');
                targetCard.classList.add('transition-all', 'duration-300');

                if (isUp) {
                    targetCard.before(card);
                } else {
                    targetCard.after(card);
                }

                setTimeout(() => {
                    card.classList.remove('scale-[1.02]', 'bg-primary-50', 'dark:bg-primary-900/40');
                }, 400);
            });
        });

        document.getElementById('bw-save-final').addEventListener('click', () => {
            const items = content.querySelectorAll('[data-ex-id]');
            const configured = Array.from(items).map((item, i) => ({
                name: item.querySelector('h4').textContent,
                order: i,
                target_sets: parseInt(item.querySelector('.cfg-sets').value),
                target_reps: parseInt(item.querySelector('.cfg-reps').value),
                target_weight_kg: null,
                rest_seconds: 90
            }));
            onSave(configured);
        });
    },

    async showEditTemplateModal(app, template) {
        this.app = app;
        const token = app.state.tokens.access;
        let meta = { muscle_groups: {}, equipment: {} };
        let exercises = [];
        let selected = [];
        let filterGroup = '';
        let search = '';

        const buildHtml = () => `
            <div id="build-modal" class="fixed inset-0 z-50 flex items-end justify-center min-h-screen p-0 sm:p-4 modal-backdrop pointer-events-auto">
                <div id="bw-sheet" class="w-full max-w-lg h-[100dvh] sm:h-[90vh] flex flex-col rounded-t-2xl sm:rounded-3xl bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-white/10 shadow-2xl pt-safe-top" role="dialog" aria-modal="true" aria-labelledby="bw-title">
                    <div class="w-12 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-2 mb-1 flex-shrink-0"></div>

                    <div class="px-4 pb-2 flex justify-between items-start gap-3 flex-shrink-0">
                        <div class="min-w-0">
                            <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">Шаблон</div>
                            <h3 id="bw-title" class="text-base font-bold">Редактировать шаблон</h3>
                        </div>
                        <button type="button" data-action="close-build-workout" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
                    </div>

                    <div id="bw-collapsible-header"
                         class="px-4 pb-1 flex-shrink-0 space-y-2.5 max-h-96 opacity-100 mb-3 overflow-hidden transition-all duration-300 ease-in-out origin-top">
                        <div>
                            <label class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1" for="bw-name">Название тренировки</label>
                            <input id="bw-name" type="text" placeholder="Название тренировки" value="${this.escapeHtml(template.name || '')}"
                                   class="w-full px-3 py-2.5 text-sm glass-input rounded-xl font-medium">
                        </div>

                        <div>
                            <label class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1" for="bw-group">Группа мышц</label>
                            <select id="bw-group" class="w-full px-3 py-2.5 text-sm glass-input rounded-xl"></select>
                        </div>
                    </div>

                    <div class="px-4 pb-2 flex-shrink-0 z-10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md">
                        <div>
                            <label class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1" for="bw-search">Поиск и добавление</label>
                            <div class="flex items-center gap-2">
                                <input id="bw-search" type="text" placeholder="Поиск упражнения..."
                                       class="flex-1 min-w-0 px-3 py-2.5 text-sm glass-input rounded-xl">
                                <button id="bw-add-own" type="button" title="Добавить своё упражнение"
                                        class="w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-xl bg-lime-500 text-zinc-950 font-bold text-xl shadow-md btn-press">+</button>
                            </div>
                        </div>
                    </div>

                    <div id="bw-exercise-list" class="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-2">
                        <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">Доступные упражнения</div>
                        <div id="bw-list" class="space-y-2"></div>
                    </div>

                    <div class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex items-center gap-2 flex-shrink-0 drum-sheet-safe">
                        <button type="button" id="bw-reset"
                                class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                        <button id="bw-next"
                                class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none" disabled>
                            Далее (выбрано: 0)
                        </button>
                    </div>
                </div>
            </div>
        `;

        app.elements.modals.innerHTML = buildHtml();
        const groupEl = document.getElementById('bw-group');
        const searchEl = document.getElementById('bw-search');
        const listEl = document.getElementById('bw-list');
        const nextBtn = document.getElementById('bw-next');
        const resetBtn = document.getElementById('bw-reset');
        const ownBtn = document.getElementById('bw-add-own');
        this.bindCollapsibleHeader(document.getElementById('bw-sheet'));

        const renderGroupOptions = () => {
            groupEl.innerHTML = '';
            const allOpt = document.createElement('option');
            allOpt.value = '';
            allOpt.textContent = 'Любая';
            groupEl.appendChild(allOpt);
            Object.entries(meta.muscle_groups || {}).forEach(([slug, label]) => {
                const opt = document.createElement('option');
                opt.value = slug;
                opt.textContent = label;
                groupEl.appendChild(opt);
            });
            groupEl.value = filterGroup;
        };

        const updateCreateLabel = () => {
            if (nextBtn) {
                nextBtn.disabled = selected.length === 0;
                nextBtn.textContent = `Далее (выбрано: ${selected.length})`;
            }
        };

        const renderList = () => {
            const rows = exercises.filter(ex => {
                const g = !filterGroup || ex.muscle_group === filterGroup;
                const s = !search || ex.name.toLowerCase().includes(search.toLowerCase());
                return g && s;
            });
            listEl.innerHTML = rows.map(ex => {
                const isSelected = selected.includes(ex.id);
                const groupLabel = meta.muscle_groups?.[ex.muscle_group] || ex.muscle_group;
                const equipmentLabel = meta.equipment?.[ex.equipment] || ex.equipment;
                return `
                <label class="flex items-center gap-3 p-3.5 cursor-pointer rounded-2xl border transition-all ${isSelected ? 'border-lime-500 bg-lime-500/10 dark:bg-lime-900/20' : 'glass hover:border-zinc-300 dark:hover:border-white/20'}">
                    <div class="flex-1 min-w-0 text-left">
                        <div class="font-semibold text-sm text-left text-zinc-900 dark:text-zinc-100 truncate">${this.escapeHtml(ex.name)}</div>
                        <div class="mt-1.5 flex flex-wrap items-center gap-1.5 text-left">
                            <span class="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-lg bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${groupLabel}</span>
                            <span class="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-lg bg-lime-500/15 text-lime-600 dark:text-lime-300">${equipmentLabel}</span>
                        </div>
                    </div>
                    <span class="flex-shrink-0 w-6 h-6 rounded-lg border flex items-center justify-center text-[11px] font-bold transition-all ${isSelected ? 'bg-lime-500 border-lime-500 text-zinc-950' : 'border-zinc-300 dark:border-white/15 text-transparent'}">✓</span>
                    <input type="checkbox" data-id="${ex.id}" class="sr-only"
                           ${isSelected ? 'checked' : ''}>
                </label>`;
            }).join('') || '<div class="text-sm text-zinc-400 dark:text-zinc-500 text-center py-6">Ничего не найдено</div>';

            listEl.querySelectorAll('input[data-id]').forEach(cb => {
                cb.addEventListener('change', (e) => {
                    const id = parseInt(e.target.dataset.id);
                    if (e.target.checked) { selected.push(id); }
                    else { selected = selected.filter(i => i !== id); }
                    updateCreateLabel();
                    renderList();
                });
            });
        };

        groupEl.addEventListener('change', () => {
            filterGroup = groupEl.value;
            renderList();
        });
        resetBtn.addEventListener('click', () => {
            selected = [];
            renderList();
            updateCreateLabel();
        });
        searchEl.addEventListener('input', () => {
            search = searchEl.value.trim();
            renderList();
        });
        ownBtn.addEventListener('click', () => {
            this.showCreateExerciseModal(app, (newEx) => {
                exercises.push(newEx);
                selected.push(newEx.id);
                renderList();
                updateCreateLabel();
            });
        });

        nextBtn.addEventListener('click', () => {
            const selectedExercises = exercises.filter(ex => selected.includes(ex.id));
            const templateName = document.getElementById('bw-name')?.value.trim() || template.name || 'Мой шаблон';
            
            // Fix sorting: match original template exercise order
            selectedExercises.sort((a, b) => {
                const idxA = template.exercises.findIndex(te => te.name === a.name);
                const idxB = template.exercises.findIndex(te => te.name === b.name);
                if (idxA === -1 && idxB === -1) return 0;
                if (idxA === -1) return 1;
                if (idxB === -1) return -1;
                return idxA - idxB;
            });

            this.renderConfigurationScreen(app, selectedExercises, async (configuredExercises) => {
                const saveBtn = document.getElementById('bw-save-final');
                if (saveBtn) {
                    saveBtn.disabled = true;
                    saveBtn.textContent = 'Сохраняем...';
                }
                const payload = {
                    name: templateName,
                    exercises: configuredExercises
                };
                try {
                    await API.patch(`/workouts/templates/${template.id}`, payload, token);
                    this.closeBuildModal();
                    await this.render(app.elements.pageContent, app);
                    app.showToast('Шаблон обновлен!', 'success');
                } catch (err) {
                    app.showToast(err.message || 'Ошибка обновления', 'error');
                    if (saveBtn) {
                        saveBtn.disabled = false;
                        saveBtn.textContent = 'Сохранить';
                    }
                }
            }, template);
        });

        try {
            const { meta: resMeta, exercises: resExercises } = await this.fetchExerciseCatalog(token);
            meta = resMeta;
            exercises = resExercises;
            selected = (template.exercises || []).map(te => {
                const found = exercises.find(ex => ex.name === te.name);
                return found ? found.id : null;
            }).filter(Boolean);
            renderGroupOptions();
            renderList();
            updateCreateLabel();
        } catch (err) {
            try {
                const cachedCount = await DB.getExerciseCatalogCount();
                if (cachedCount > 0) {
                    app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
                    return;
                }
            } catch (cacheError) {
                // ignore
            }
            app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
        }
    },

    showCreateExerciseModal(app, onCreated) {
        this.app = app;
        const token = app.state.tokens.access;
        let meta = { muscle_groups: {}, equipment: {} };

        const html = `
            <div id="create-ex-modal" class="fixed inset-0 z-50 flex items-center justify-center modal-backdrop pointer-events-auto">
                <div class="glass-strong rounded-2xl p-6 mx-4 max-w-sm w-full">
                    <div class="flex justify-between items-center mb-4">
                        <h3 class="text-lg font-bold">Новое упражнение</h3>
                        <button data-action="close-build-workout" class="text-surface-500 hover:text-surface-900 dark:text-surface-400">✕</button>
                    </div>
                    <div class="space-y-3">
                        <input id="ce-name" type="text" placeholder="Название"
                                class="w-full px-3 py-2 text-sm glass-input rounded">
                        <select id="ce-group"
                                class="w-full px-3 py-2 text-sm glass-input rounded"></select>
                        <select id="ce-equipment"
                                class="w-full px-3 py-2 text-sm glass-input rounded"></select>
                        <label class="flex items-center gap-2 text-sm">
                            <input id="ce-compound" type="checkbox" checked> Компаундное
                        </label>
                        <textarea id="ce-desc" placeholder="Описание (необязательно)"
                                  class="w-full px-3 py-2 text-sm glass-input rounded"></textarea>
                    </div>
                    <div class="flex gap-2 mt-5">
                        <button data-action="close-build-workout"
                                class="flex-1 py-2 border border-surface-300 dark:border-white/10 rounded-xl text-sm font-medium">Отмена</button>
                        <button id="ce-save"
                                class="flex-1 py-2 bg-primary-600 text-white dark:bg-white dark:text-zinc-950 rounded-xl text-sm font-medium">Сохранить</button>
                    </div>
                </div>
            </div>
        `;

        app.elements.modals.innerHTML += html;
        const groupEl = document.getElementById('ce-group');
        const equipEl = document.getElementById('ce-equipment');
        const saveBtn = document.getElementById('ce-save');

        const renderOptions = () => {
            groupEl.innerHTML = '';
            Object.entries(meta.muscle_groups).forEach(([slug, label]) => {
                const opt = document.createElement('option');
                opt.value = slug;
                opt.textContent = label;
                groupEl.appendChild(opt);
            });
            equipEl.innerHTML = '';
            Object.entries(meta.equipment).forEach(([slug, label]) => {
                const opt = document.createElement('option');
                opt.value = slug;
                opt.textContent = label;
                equipEl.appendChild(opt);
            });
        };

        saveBtn.addEventListener('click', async () => {
            const payload = {
                name: document.getElementById('ce-name').value.trim(),
                muscle_group: groupEl.value,
                equipment: equipEl.value,
                is_compound: document.getElementById('ce-compound').checked,
                description: document.getElementById('ce-desc').value.trim() || undefined,
            };
            if (!payload.name || !payload.muscle_group || !payload.equipment) {
                app.showToast('Заполните название, группу мышц и снаряжение', 'error');
                return;
            }
            saveBtn.disabled = true;
            saveBtn.textContent = 'Сохраняю...';
            try {
                const created = await API.post('/workouts/exercises', payload, token);
                const m = document.getElementById('create-ex-modal');
                if (m) m.remove();
                onCreated(created);
            } catch (err) {
                app.showToast(err.message || 'Ошибка сохранения', 'error');
                saveBtn.disabled = false;
                saveBtn.textContent = 'Сохранить';
            }
        });

        (async () => {
            try {
                meta = await API.get('/workouts/exercises/meta', token);
                renderOptions();
            } catch (err) {
                app.showToast(err.message || 'Ошибка загрузки справочника', 'error');
            }
        })();
    },

    async showCreateTemplateModal(app) {
        this.app = app;
        const token = app.state.tokens.access;
        let meta = { muscle_groups: {}, equipment: {} };
        let exercises = [];
        let selected = [];
        let filterGroup = '';
        let search = '';

        const renderGroupOptions = () => {
            groupEl.innerHTML = '<option value="">Все группы мышц</option>';
            Object.entries(meta.muscle_groups).forEach(([slug, label]) => {
                const opt = document.createElement('option');
                opt.value = slug;
                opt.textContent = label;
                if (slug === filterGroup) opt.selected = true;
                groupEl.appendChild(opt);
            });
        };

        const renderList = () => {
            const rows = exercises.filter(ex => {
                const g = !filterGroup || ex.muscle_group === filterGroup;
                const s = !search || ex.name.toLowerCase().includes(search.toLowerCase());
                return g && s;
            });
            listEl.innerHTML = rows.map(ex => `
                <label class="flex items-center gap-2 p-2 cursor-pointer hover:bg-surface-100 dark:hover:bg-white/10 rounded">
                    <input type="checkbox" data-id="${ex.id}"
                           ${selected.includes(ex.id) ? 'checked' : ''}>
                    <div class="flex-1 min-w-0">
                        <div class="font-medium">${this.escapeHtml(ex.name)}</div>
                        <div class="text-xs text-surface-500 dark:text-surface-400">
                            ${meta.muscle_groups[ex.muscle_group] || ex.muscle_group} · ${meta.equipment[ex.equipment] || ex.equipment} · ${ex.is_compound ? 'компаунд' : 'изоляция'}
                        </div>
                    </div>
                </label>
            `).join('') || '<div class="text-sm text-surface-400">Ничего не найдено</div>';
            listEl.querySelectorAll('input[data-id]').forEach(cb => {
                cb.addEventListener('change', (e) => {
                    const id = parseInt(e.target.dataset.id);
                    if (e.target.checked) { selected.push(id); }
                    else { selected = selected.filter(i => i !== id); }
                    createBtn.disabled = selected.length === 0;
                });
            });
        };

        const html = `
            <div id="template-modal" class="fixed inset-0 z-50 flex items-center justify-center modal-backdrop pointer-events-auto">
                <div class="glass-strong rounded-2xl mx-4 max-w-2xl w-full max-h-[85vh] flex flex-col">
                    <div class="p-5 border-b ">
                        <div class="flex justify-between items-center">
                            <h3 class="text-lg font-bold">Создать шаблон тренировки</h3>
                            <button data-action="close-template-modal" class="text-surface-500 hover:text-surface-900 dark:text-surface-400">✕</button>
                        </div>
                        <div class="grid grid-cols-2 gap-3 mt-3">
                            <input id="tmpl-name" type="text" placeholder="Название шаблона" value="Мой шаблон"
                                   class="px-3 py-2 text-sm glass-input rounded">
                            <input id="tmpl-desc" type="text" placeholder="Описание (необязательно)"
                                   class="px-3 py-2 text-sm glass-input rounded">
                        </div>
                    </div>
                    <div class="p-4 border-b ">
                        <div class="flex items-center gap-2 mb-2 flex-wrap">
                            <select id="tmpl-group"
                                    class="px-2 py-1 text-sm glass-input rounded">
                                <option value="">Все группы мышц</option>
                            </select>
                            <input id="tmpl-search" type="text" placeholder="Поиск упражнения"
                                   class="flex-1 px-2 py-1 text-sm glass-input rounded">
                            <button id="tmpl-add-own" type="button" title="Добавить своё упражнение"
                                    class="px-2 py-1 border border-surface-300 dark:border-white/10 rounded text-surface-500 hover:text-surface-900">+</button>
                        </div>
                        <div id="tmpl-list" class="space-y-1 overflow-y-auto max-h-72"></div>
                    </div>
                    <div class="p-4 border-t  flex gap-2">
                        <button id="tmpl-create"
                                class="flex-1 py-2 bg-primary-600 text-white dark:bg-white dark:text-zinc-950 rounded-xl text-sm font-medium" disabled>
                            Создать шаблон
                        </button>
                    </div>
                </div>
            </div>
        `;

        app.elements.modals.innerHTML = html;
        const groupEl = document.getElementById('tmpl-group');
        const searchEl = document.getElementById('tmpl-search');
        const listEl = document.getElementById('tmpl-list');
        const createBtn = document.getElementById('tmpl-create');
        const ownBtn = document.getElementById('tmpl-add-own');

        groupEl.addEventListener('change', () => {
            filterGroup = groupEl.value;
            renderList();
        });
        searchEl.addEventListener('input', () => {
            search = searchEl.value.trim();
            renderList();
        });
        ownBtn.addEventListener('click', () => {
            this.showCreateExerciseModal(app, (newEx) => {
                exercises.push(newEx);
                selected.push(newEx.id);
                renderList();
                createBtn.disabled = selected.length === 0;
            });
        });
        createBtn.addEventListener('click', async () => {
            if (selected.length === 0) return;
            createBtn.disabled = true;
            createBtn.textContent = 'Создаём...';
            // For template creation, we need to fetch full exercise details
            const selectedExercises = exercises.filter(ex => selected.includes(ex.id));
            const payload = {
                name: document.getElementById('tmpl-name').value.trim() || 'Мой шаблон',
                description: document.getElementById('tmpl-desc').value.trim() || undefined,
                exercises: selectedExercises.map((ex, i) => ({
                    name: ex.name,
                    order: i,
                    target_sets: 3,
                    target_reps: 10,
                    target_weight_kg: null,
                    rest_seconds: 90,
                    notes: `${ex.muscle_group} / ${ex.equipment}`,
                })),
            };
            try {
                await API.post('/workouts/templates', payload, token);
                const m = document.getElementById('template-modal');
                if (m) m.remove();
                app.showToast('Шаблон создан!', 'success');
                await this.renderTemplatesScreen(app.elements.pageContent, app);
            } catch (err) {
                app.showToast(err.message || 'Ошибка создания шаблона', 'error');
                createBtn.disabled = false;
                createBtn.textContent = 'Создать шаблон';
            }
        });
        document.querySelector('[data-action="close-template-modal"]')?.addEventListener('click', () => {
            const m = document.getElementById('template-modal');
            if (m) m.remove();
        });

        try {
            const { meta: resMeta, exercises: resExercises } = await this.fetchExerciseCatalog(token);
            meta = resMeta;
            exercises = resExercises;
            renderGroupOptions();
            renderList();
        } catch (err) {
            try {
                const cachedCount = await DB.getExerciseCatalogCount();
                if (cachedCount > 0) {
                    app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
                    return;
                }
            } catch (cacheError) {
                // ignore
            }
            app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
        }
    },

    async showAddExerciseModal(app, session, sessionId) {
        // Force cleanup of any existing modal
        const existing = document.getElementById('add-exercise-modal');
        if (existing) existing.remove();
        this.addExerciseModalOpen = false;
        if (this.addExerciseModalOpen) return;
        this.addExerciseModalOpen = true;
        this.app = app;
        const token = app.state.tokens.access;
        const isLocal = this.isLocalSession(session);
        const sessionKey = session.isLocal ? session.key : session.id;

        let meta = { muscle_groups: {}, equipment: {} };
        let exercises = [];
        let search = '';
        let filterGroup = '';
        let searchTimer = null;

        const listExercies = () => {
            const listEl = document.getElementById('ae-list');
            if (!listEl) return;
            const rows = exercises.filter(ex => {
                const g = !filterGroup || ex.muscle_group === filterGroup;
                const s = !search || ex.name.toLowerCase().includes(search.toLowerCase());
                return g && s;
            });
            listEl.innerHTML = rows.length === 0
                ? '<div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">Ничего не найдено</div>'
                : rows.map(ex => `
                    <div class="glass rounded-xl p-3 flex items-center justify-between btn-press cursor-pointer transition-all hover:scale-[1.01]" data-ex-id="${ex.id}">
                        <div class="flex-1 min-w-0">
                            <div class="font-semibold text-sm text-surface-900 dark:text-surface-50 truncate">${this.escapeHtml(ex.name)}</div>
                            <div class="mt-1 flex flex-wrap items-center gap-1">
                                <span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-zinc-500/10 dark:bg-white/5 text-zinc-500 dark:text-zinc-400">${this.escapeHtml(meta.muscle_groups?.[ex.muscle_group] || ex.muscle_group)}</span>
                                <span class="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-lime-500/15 text-lime-600 dark:text-lime-300">${this.escapeHtml(meta.equipment?.[ex.equipment] || ex.equipment)}</span>
                            </div>
                        </div>
                        <span class="text-surface-400 dark:text-surface-500 flex-shrink-0 ml-2">⇢</span>
                    </div>
                `).join('');

            listEl.querySelectorAll('[data-ex-id]').forEach(item => {
                item.addEventListener('click', () => {
                    const ex = exercises.find(e => String(e.id) === String(item.dataset.exId));
                    if (ex) selectExercise(ex);
                });
            });
        };

        const closeModal = () => {
            if (!this.addExerciseModalOpen) return;
            this.addExerciseModalOpen = false;
            clearTimeout(searchTimer);
            searchTimer = null;
            document.removeEventListener('keydown', onKeydown);
            const m = document.getElementById('add-exercise-modal');
            if (m) m.remove();
            document.body.style.overflow = '';
            document.body.style.pointerEvents = '';
        };

        const onKeydown = (e) => {
            if (e.key === 'Escape') closeModal();
        };

        const selectExercise = async (ex) => {
            closeModal();
            if (isLocal) {
                const newExerciseId = TEMP_EXERCISE_ID_BASE - Math.floor(Math.random() * 10000);
                const maxOrder = Math.max(0, ...session.exercises.map(e => e.order || 0));
                // FORCE 1 set for free-form additions, ignore catalog default
                const targetSets = 1;
                let setCounter = 0;
                const newLocalEx = {
                    id: newExerciseId,
                    name: ex.name,
                    order: maxOrder + 1,
                    notes: ex.muscle_group ? `${ex.muscle_group} / ${ex.equipment}` : null,
                    sets: Array.from({ length: targetSets }, (_, i) => {
                        setCounter += 1;
                        return {
                            id: TEMP_SET_ID_BASE - setCounter,
                            exercise_id: newExerciseId,
                            set_number: i + 1,
                            weight_kg: 0,
                            reps: 10,
                            rest_seconds: 90,
                            is_completed: false,
                        };
                    }),
                };
                session.exercises = [...(session.exercises || []), newLocalEx];
                this.exercisesModified = true;
                this.persistLocalSession(session);
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionKey);
                return;
            }

            // For server sessions: optimistically add to currentSession
            const optimisticEx = {
                id: `temp-${Date.now()}`,
                name: ex.name,
                order: Math.max(0, ...(session.exercises?.map(e => e.order || 0) || [0])) + 1,
                sets: Array.from({ length: 1 }, (_, i) => ({
                    id: `temp-set-${Date.now()}-${i}`,
                    exercise_id: `temp-${Date.now()}`,
                    set_number: i + 1,
                    weight_kg: 0,
                    reps: 10,
                    rest_seconds: 90,
                    is_completed: false,
                })),
                exercise_type: ex.exercise_type || 'weight_reps',
            };

            session.exercises = [...(session.exercises || []), optimisticEx];
            this.exercisesModified = true;
            this.persistLocalSession(session); // Save optimistically

            const panel = document.querySelector('#add-exercise-modal > div');
            if (panel) {
                panel.classList.add('opacity-70', 'cursor-wait');
            }
            try {
                await app.ensureFreshToken();
                const resp = await API.post(`/workouts/sessions/${sessionId}/exercises`, {
                    exercise_id: ex.id,
                }, token);
                app.showToast('Упражнение добавлено!', 'success');
                // Re-render will fetch fresh session from server
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
            } catch (err) {
                if (!err?.offlineQueued) {
                    app.showToast(err.message || 'Ошибка добавления упражнения', 'error');
                    // Rollback optimistic add on non-network error
                    session.exercises = session.exercises.filter(e => e.id !== optimisticEx.id);
                    this.persistLocalSession(session);
                } else {
                    // Offline: keep optimistic add, will sync when online
                    await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
                }
            } finally {
                if (panel) {
                    panel.classList.remove('opacity-70', 'cursor-wait');
                }
            }
        };

        const groupOptions = Object.entries(meta.muscle_groups || {}).map(([v, l]) =>
            `<button type="button" data-group="${v}" class="px-3 py-1.5 text-xs rounded-xl glass transition-all ${filterGroup === v ? 'bg-primary-600 text-white' : ''}">${this.escapeHtml(l)}</button>`
        ).join('');

        const modalHtml = `
            <div id="add-exercise-modal" class="fixed inset-0 z-50 flex items-end sm:items-center justify-center min-h-screen p-0 sm:p-4 modal-backdrop pointer-events-auto opacity-0 transition-opacity duration-200">
                <div class="w-full sm:max-w-md bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden transform transition-all duration-200 scale-95 opacity-0 drum-sheet-safe">
                    <div class="w-12 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2 mb-1 flex-shrink-0"></div>
                     <div class="px-4 pb-3 flex-shrink-0 flex items-center justify-between gap-3">
                         <div class="min-w-0">
                             <h3 class="text-lg font-bold truncate">Добавить упражнение</h3>
                         </div>
                         <button type="button" data-action="close-add-exercise"
                                 class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 hover:bg-zinc-200 dark:hover:bg-white/10 transition-colors">✕</button>
                     </div>
                    <input id="ae-search" type="text" placeholder="Поиск упражнения..."
                           class="w-full mt-0 px-3 py-2.5 text-sm glass-input rounded-xl mx-4 mb-2" autocomplete="off" style="width: calc(100% - 2rem);">
                    <div class="px-4 pb-2 flex-shrink-0 overflow-x-auto">
                        <div class="flex gap-1.5 items-center whitespace-nowrap">
                            <button type="button" data-group="" class="px-3 py-1.5 text-xs rounded-xl glass transition-all ${filterGroup === '' ? 'bg-primary-600 text-white' : ''}">Все</button>
                            ${groupOptions}
                        </div>
                    </div>
                    <div id="ae-list" class="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-2">
                        <div class="text-sm text-surface-400 dark:text-surface-500 text-center py-8">Загрузка...</div>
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
            if (e.target === root) closeModal();
        });

        root.querySelector('[data-action="close-add-exercise"]')?.addEventListener('click', closeModal);

        // Wire up search input with debounce
        const searchEl = root.querySelector('#ae-search');
        if (searchEl) {
            searchEl.addEventListener('input', () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => {
                    search = searchEl.value.trim();
                    listExercies();
                }, 300);
            });
        }

        // Wire up filter chips
        root.querySelectorAll('button[data-group]').forEach(chip => {
            chip.addEventListener('click', () => {
                filterGroup = chip.dataset.group;
                root.querySelectorAll('button[data-group]').forEach(c => {
                    c.classList.toggle('bg-primary-600', c === chip);
                    c.classList.toggle('text-white', c === chip);
                });
                listExercies();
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

        // Fetch exercises
        try {
            const { meta: resMeta, exercises: resExercises } = await this.fetchExerciseCatalog(token);
            meta = resMeta || { muscle_groups: {}, equipment: {} };
            exercises = resExercises;
            // Re-render filter chips with the updated meta
            const chipsContainer = root.querySelector('.px-4.pb-2.overflow-x-auto');
            if (chipsContainer) {
                chipsContainer.innerHTML = `
                    <div class="flex gap-1.5 items-center whitespace-nowrap">
                        <button type="button" data-group="" class="px-3 py-1.5 text-xs rounded-xl glass transition-all ${filterGroup === '' ? 'bg-primary-600 text-white' : ''}">Все</button>
                        ${Object.entries(meta.muscle_groups || {}).map(([v, l]) =>
                            `<button type="button" data-group="${v}" class="px-3 py-1.5 text-xs rounded-xl glass transition-all ${filterGroup === v ? 'bg-primary-600 text-white' : ''}">${this.escapeHtml(l)}</button>`
                        ).join('')}
                    </div>
                `;
                root.querySelectorAll('button[data-group]').forEach(chip => {
                    chip.addEventListener('click', () => {
                        filterGroup = chip.dataset.group;
                        root.querySelectorAll('button[data-group]').forEach(c => {
                            c.classList.toggle('bg-primary-600', c === chip);
                            c.classList.toggle('text-white', c === chip);
                        });
                        listExercies();
                    });
                });
            }
            listExercies();
        } catch (err) {
            try {
                const [cachedExercises, cachedMeta] = await Promise.all([
                    DB.getExerciseCatalog(),
                    DB.getExerciseCatalogMeta(),
                ]);
                if (cachedExercises && cachedExercises.length > 0) {
                    meta = cachedMeta || { muscle_groups: {}, equipment: {} };
                    exercises = cachedExercises;
                    listExercies();
                    app.showToast('Каталог загружен из кэша (оффлайн)', 'info');
                } else {
                    app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
                }
            } catch (cacheError) {
                app.showToast(err.message || 'Ошибка загрузки каталога', 'error');
            }
        }
    }
};
