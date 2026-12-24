/**
 * Modal and form components: the confirm dialog, the period sheet, the
 * new/edit meal forms and the anthropometrics editor.
 *
 * Methods are mixed into the `Components` singleton, so `this`-based sibling
 * calls keep resolving exactly as before.
 */
import { escapeHtml } from '../html.js';
import { macroCalories } from '../nutrition/macros.js';

export const formComponents = {
    confirmModal({
        title = 'Подтвердите действие',
        message = '',
        confirmText = 'Подтвердить',
        confirmClass = 'bg-primary-600 hover:bg-primary-700 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 shadow-md',
        cancelText = 'Отмена',
        cancelClass = 'bg-surface-100 dark:bg-white/5 text-surface-700 dark:text-surface-200 hover:bg-surface-200 dark:hover:bg-white/10 border border-surface-200 dark:border-white/10',
        instantClose = false
    } = {}) {
        return new Promise((resolve) => {
            const host = document.getElementById('modals') || document.body;
            const backdrop = document.createElement('div');
            backdrop.className = 'fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto opacity-0 transition-opacity duration-200';
            backdrop.innerHTML = `
                <div class="glass-strong rounded-2xl p-6 max-w-sm w-full mx-4 transform transition-all duration-200 scale-95 opacity-0 flex flex-col">
                    <h3 class="text-lg font-bold text-surface-900 dark:text-surface-50 mb-2">${escapeHtml(title)}</h3>
                    <p class="text-sm text-surface-600 dark:text-surface-300 mb-6 leading-relaxed">${escapeHtml(message)}</p>
                    <div class="flex flex-col-reverse sm:flex-row gap-3">
                        <button type="button" data-modal-cancel class="flex-1 py-3 px-4 rounded-xl text-sm font-semibold transition-colors ${cancelClass}">${escapeHtml(cancelText)}</button>
                        <button type="button" data-modal-confirm class="flex-1 py-3 px-4 rounded-xl text-sm font-semibold transition-colors ${confirmClass}">${escapeHtml(confirmText)}</button>
                    </div>
                </div>
            `;

            const card = backdrop.firstElementChild;
            const confirmBtn = backdrop.querySelector('[data-modal-confirm]');
            const cancelBtn = backdrop.querySelector('[data-modal-cancel]');

             let settled = false;
             const close = (result) => {
                if (settled) return;
                settled = true;
                document.removeEventListener('keydown', onKeydown);
                if (instantClose) {
                    // Instant close — remove the backdrop immediately so state
                    // updates and DOM animations start without delay. Used for
                    // destructive actions (set deletion) where the 200ms exit
                    // animation felt like freezing.
                    backdrop.remove();
                } else {
                    // Animated exit: fade out then remove from DOM.
                    backdrop.classList.remove('opacity-100');
                    card.classList.remove('scale-100', 'opacity-100');
                    card.classList.add('scale-95', 'opacity-0');
                    setTimeout(() => backdrop.remove(), 200);
                }
                resolve(result);
            };

            function onKeydown(e) {
                if (e.key === 'Escape') close(false);
            }

            confirmBtn.addEventListener('click', () => close(true));
            cancelBtn.addEventListener('click', () => close(false));
            backdrop.addEventListener('click', (e) => {
                if (e.target === backdrop) close(false);
            });
            document.addEventListener('keydown', onKeydown);

            host.appendChild(backdrop);
            requestAnimationFrame(() => {
                backdrop.classList.add('opacity-100');
                card.classList.remove('scale-95', 'opacity-0');
                card.classList.add('scale-100', 'opacity-100');
            });
            cancelBtn.focus();
        });
    },

    /**
     * Period picker sheet.
     *
     * Every period except the single day edits a range (two inputs plus quick
     * presets); the day keeps one input, since it only moves the anchor. The
     * caller owns the state and reads the values back from the
     * [data-period-field] inputs on apply.
     */
    periodSheet({ today, start, end, isRange }) {
        const presets = [
            { value: 'today', label: 'Сегодня' },
            { value: 'week', label: 'Текущая неделя' },
            { value: '30', label: 'Последние 30 дней' },
        ];

        const fieldClass = 'w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm focus:border-lime-500 focus:outline-none';
        const labelClass = 'block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5';

        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-period-sheet"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="period-sheet-title">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-1">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">ПИТАНИЕ</div>
                                <h3 id="period-sheet-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100 truncate">${isRange ? 'Выбор периода' : 'Выбор даты'}</h3>
                            </div>
                            <button type="button" data-action="close-period-sheet" aria-label="Закрыть" class="sheet-close-btn w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-50 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        ${isRange
                            ? `
                            <div>
                                <div class="${labelClass} mb-0">Период (даты)</div>
                                <div class="period-sheet__date-grid grid grid-cols-2 gap-3 mt-1.5">
                                    <input type="date" id="period-start" data-period-field="start" aria-label="Дата начала" value="${escapeHtml(start)}" max="${escapeHtml(today)}" class="${fieldClass} period-sheet__date-input text-center">
                                    <input type="date" id="period-end" data-period-field="end" aria-label="Дата окончания" value="${escapeHtml(end)}" min="${escapeHtml(start)}" max="${escapeHtml(today)}" class="${fieldClass} period-sheet__date-input text-center">
                                </div>
                            </div>

                            <div>
                                <div class="${labelClass}">Быстрый выбор</div>
                                <div class="flex flex-wrap gap-1.5" role="group" aria-label="Готовые диапазоны">
                                    ${presets.map((preset) => `
                                        <button type="button" data-action="period-preset" data-range="${preset.value}"
                                                class="flex-auto px-2 py-2.5 rounded-xl bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 transition-all hover:border-lime-500/50 whitespace-nowrap">
                                            ${escapeHtml(preset.label)}
                                        </button>
                                    `).join('')}
                                </div>
                            </div>
                            `
                            : `
                            <div>
                                <label for="period-single" class="${labelClass}">Дата</label>
                                <input type="date" id="period-single" data-period-field="start" value="${escapeHtml(start)}" max="${escapeHtml(today)}" class="${fieldClass} period-sheet__date-input">
                            </div>
                            <p class="text-[11px] text-zinc-500">Отчёт за один день. Для диапазона переключитесь на «7 дней», «Месяц» или ⇆.</p>
                            `}

                        <div class="flex gap-2 pt-1">
                            <button type="button" data-action="reset-period-sheet" class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                            <button type="button" data-action="apply-period-sheet" class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">Применить</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * New Meal Modal with photo preview, meal type selection, notes, and explicit submit.
     * Returns HTML string for the modal content.
     */
    newMealModal({ selectedDate = '', todayISO = '' } = {}) {
        const mealTypes = [
            { value: 'breakfast', label: 'Завтрак' },
            { value: 'lunch', label: 'Обед' },
            { value: 'dinner', label: 'Ужин' },
            { value: 'snack', label: 'Перекус' },
        ];

        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-new-meal-modal"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="new-meal-title">
                    <div class="flex flex-col gap-3 px-4 pt-0 pb-2">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold truncate">ДОБАВЛЕНИЕ ПИТАНИЯ</div>
                                <h3 id="new-meal-title" class="text-[17px] font-bold leading-tight text-zinc-900 dark:text-zinc-100 truncate">Новый приём пищи</h3>
                            </div>
                            <button type="button" data-action="close-new-meal-modal" aria-label="Закрыть" class="sheet-close-btn w-8 h-8 rounded-lg bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-50 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        <!-- Photo preview, revealed only once a file is picked -->
                        <div id="new-meal-preview-container" class="hidden relative rounded-xl overflow-hidden bg-zinc-800 aspect-[4/3] flex-shrink-0">
                            <img id="new-meal-img" src="" alt="Предпросмотр блюда" class="absolute inset-0 w-full h-full object-cover">
                            <button type="button" id="new-meal-remove-img" data-action="remove-new-meal-img" class="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/75 transition-colors" aria-label="Удалить фото">
                                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
                            </button>
                        </div>

                        <!-- Photo source buttons, hidden while a preview is shown -->
                        <div id="new-meal-source-btns" class="grid grid-cols-2 gap-2">
                            <button type="button" data-action="new-meal-camera" class="flex items-center justify-center gap-2 bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 rounded-lg p-2.5 cursor-pointer hover:border-violet-500/50 transition">
                                <svg class="w-4 h-4 shrink-0 text-zinc-500 dark:text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 13a3 3 0 100-6 3 3 0 010 6z"/></svg>
                                <span class="text-xs font-semibold text-zinc-700 dark:text-zinc-200">Камера</span>
                            </button>
                            <button type="button" data-action="new-meal-gallery" class="flex items-center justify-center gap-2 bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 rounded-lg p-2.5 cursor-pointer hover:border-violet-500/50 transition">
                                <svg class="w-4 h-4 shrink-0 text-zinc-500 dark:text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                                <span class="text-xs font-semibold text-zinc-700 dark:text-zinc-200">Галерея</span>
                            </button>
                        </div>

                        <input type="file" id="new-meal-photo-input" accept="image/*" class="hidden" capture="environment">

                        <div>
                            <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">Тип приёма пищи</div>
                            <div class="grid grid-cols-4 gap-1.5" role="group" aria-label="Выберите тип приёма пищи">
                                ${mealTypes.map((t) => `
                                    <button type="button" data-action="set-new-meal-type" data-type="${t.value}" aria-pressed="false"
                                            class="new-meal-type-chip px-1 py-2 rounded-lg bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 transition-all hover:border-violet-500/50 whitespace-nowrap text-center">
                                        ${t.label}
                                    </button>
                                `).join('')}
                            </div>
                        </div>

                        <div>
                            <label for="new-meal-date" class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">Дата приёма пищи</label>
                            <input type="date" id="new-meal-date" value="${escapeHtml(selectedDate || todayISO)}" max="${escapeHtml(todayISO)}"
                                   class="ai-synergy__date-input block w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm text-center focus:border-violet-500 focus:outline-none"/>
                            <p class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">Добавить можно только с фото — так ИИ посчитает КБЖУ.</p>
                        </div>

                        <div>
                            <label for="new-meal-notes" class="block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5">Комментарий к блюду</label>
                            <textarea id="new-meal-notes" placeholder="Например: Творог 1%, без сахара" rows="2" class="w-full px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm resize-none focus:border-violet-500 focus:outline-none"></textarea>
                        </div>

                        <button type="button" id="new-meal-submit" data-action="submit-new-meal" class="meal-add-pill btn-press w-full" disabled>
                            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                            <span>Отправить</span>
                        </button>
                        </div>
                </div>
            </div>
`;
    },

    /**
     * Edit Meal Modal: a drum-sheet bottom sheet pre-filled with the current
     * meal values. Fields are nullable so clearing one sends null and the
     * server drops it instead of leaving a stale figure behind.
     */
    editMealModal(meal = {}) {
        const safeText = (v) => escapeHtml(v ?? '');
        const safeNum = (v) => (v === null || v === undefined || v === '') ? '' : escapeHtml(String(v));
        const tags = Array.isArray(meal.tags) ? meal.tags.filter(Boolean).join(', ') : '';
        const initialEnergy = Math.round(macroCalories(meal.protein_g, meal.fat_g, meal.carbs_g))
            .toLocaleString('ru-RU');
        const unitField = (id, label, value, unit, extraClass = '') => `
            <div class="edit-meal__field ${extraClass}">
                <label for="${id}" class="edit-meal__label">${label}</label>
                <div class="edit-meal__unit-field">
                    <input type="number" inputmode="decimal" min="0" step="any" id="${id}"
                           placeholder="0" value="${safeNum(value)}"
                           class="edit-meal__input edit-meal__input--unit">
                    <span class="edit-meal__unit">${unit}</span>
                </div>
            </div>
        `;

        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 edit-meal__backdrop" data-action="close-edit-meal-modal"></div>
                <div class="drum-sheet-panel edit-meal-panel absolute bottom-0 left-0 right-0 flex flex-col"
                     role="dialog" aria-modal="true" aria-labelledby="edit-meal-title">
                    <div class="edit-meal__body">
                        <div class="edit-meal__handle" aria-hidden="true"></div>

                        <div class="edit-meal__head">
                            <div class="min-w-0">
                                <div class="edit-meal__eyebrow">Питание</div>
                                <h3 id="edit-meal-title" class="edit-meal__title">Редактировать блюдо</h3>
                            </div>
                            <button type="button" data-action="close-edit-meal-modal" aria-label="Закрыть"
                                    class="edit-meal__close sheet-close-btn">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        <div class="edit-meal__field">
                            <label for="edit-meal-dish-name" class="edit-meal__label">Название блюда</label>
                            <input type="text" id="edit-meal-dish-name" placeholder="Например: Салат с курицей"
                                   value="${safeText(meal.dish_name)}" class="edit-meal__input">
                        </div>

                        <div class="edit-meal__metrics">
                            ${unitField('edit-meal-calories', 'Калории', meal.calories, 'ккал', 'edit-meal__metric--kcal')}
                            ${unitField('edit-meal-protein', 'Белки', meal.protein_g, 'г')}
                            ${unitField('edit-meal-fat', 'Жиры', meal.fat_g, 'г')}
                            ${unitField('edit-meal-carbs', 'Углеводы', meal.carbs_g, 'г')}
                        </div>

                        <div class="edit-meal__energy" data-edit-meal-energy-row>
                            <span class="edit-meal__energy-label">Энергия по БЖУ</span>
                            <span class="edit-meal__energy-value" data-edit-meal-energy>${initialEnergy} ккал</span>
                        </div>
                        <p class="edit-meal__hint">Калории и БЖУ связаны: 4 × белки + 9 × жиры + 4 × углеводы. Меняешь БЖУ — пересчитываются калории, меняешь калории — БЖУ масштабируются пропорционально.</p>

                        <div class="edit-meal__field">
                            <label for="edit-meal-tags" class="edit-meal__label">Теги <span class="edit-meal__optional">через запятую</span></label>
                            <input type="text" id="edit-meal-tags" placeholder="например: завтрак, белковый"
                                   value="${escapeHtml(tags)}" class="edit-meal__input">
                        </div>

                        <div class="edit-meal__field">
                            <label for="edit-meal-notes" class="edit-meal__label">Комментарий <span class="edit-meal__optional">необязательно</span></label>
                            <textarea id="edit-meal-notes" rows="2" placeholder="Например: без сахара"
                                      class="edit-meal__input edit-meal__textarea">${safeText(meal.notes)}</textarea>
                        </div>

                        <button type="button" id="edit-meal-submit" data-action="submit-edit-meal"
                                class="edit-meal__submit btn-press">
                            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                            <span>Сохранить</span>
                        </button>
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * Anthropometrics & target KBZhU bottom sheet. Two modes share one sheet:
     * «По формуле» derives the targets from the body inputs, «Своя норма» lets
     * the user type them directly (with a plain-language disclaimer that the
     * numbers are theirs, not ours). Returns HTML string for the modal content.
     */
    anthropometricsModal(user = {}) {
        const genders = [
            { value: 'male', label: 'Мужской' },
            { value: 'female', label: 'Женский' },
        ];
        const activities = [
            { value: 'sedentary', label: 'Минимальная (сидячий образ)' },
            { value: 'light', label: 'Низкая (1-2 тренировки)' },
            { value: 'moderate', label: 'Средняя (3-4 тренировки)' },
            { value: 'active', label: 'Высокая (5-6 тренировок)' },
            { value: 'athlete', label: 'Очень высокая (7+)' },
        ];
        const goals = [
            { value: 'lose', label: 'Снизить' },
            { value: 'maintain', label: 'Поддерживать' },
            { value: 'gain', label: 'Набрать' },
        ];

        const currentGender = genders.some((g) => g.value === user.gender) ? user.gender : 'male';
        const currentActivity = activities.some((a) => a.value === user.activity_level) ? user.activity_level : 'moderate';
        const currentGoal = goals.some((g) => g.value === user.goal) ? user.goal : 'maintain';
        const currentMode = user.targets_manual ? 'manual' : 'formula';

        const genderChips = genders.map(({ value, label }) => `
            <button type="button" data-action="set-anthro-gender" data-value="${value}" aria-pressed="${value === currentGender}"
                    class="anthro-chip px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-xs font-semibold text-zinc-600 dark:text-zinc-400 transition-all hover:border-lime-500/50 whitespace-nowrap">
                ${label}
            </button>
        `).join('');

        const goalChips = goals.map(({ value, label }) => `
            <button type="button" data-action="set-anthro-goal" data-value="${value}" aria-pressed="${value === currentGoal}"
                    class="anthro-chip px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-white/5 border border-zinc-200 dark:border-white/10 text-xs font-semibold text-zinc-600 dark:text-zinc-400 transition-all hover:border-lime-500/50 whitespace-nowrap">
                ${label}
            </button>
        `).join('');

        const activityOptions = activities.map(({ value, label }) => `
            <option value="${value}" ${value === currentActivity ? 'selected' : ''}>${label}</option>
        `).join('');

        const modeButtons = [
            { value: 'formula', label: 'По формуле', hint: 'Миффлина — Сан Жеора' },
            { value: 'manual', label: 'Своя норма', hint: 'Ввести КБЖУ самому' },
        ].map(({ value, label, hint }) => `
            <button type="button" data-action="set-anthro-mode" data-mode="${value}" aria-pressed="${value === currentMode}"
                    class="anthro-mode-btn">
                <span class="anthro-mode-btn__label">${label}</span>
                <span class="anthro-mode-btn__hint">${hint}</span>
            </button>
        `).join('');

        const fieldClass = 'w-full px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-zinc-100 text-sm focus:border-lime-500 focus:outline-none';
        const labelClass = 'block text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold mb-1.5';

        // The manual inputs are pre-filled from the stored targets. The saved
        // numeric fields are target_calories / target_protein_g / … so map the
        // data-field key onto the user record with that suffix.
        const stored = (key) => {
            const byKey = {
                manual_calories: user.target_calories,
                manual_protein: user.target_protein_g,
                manual_fat: user.target_fat_g,
                manual_carbs: user.target_carbs_g,
            };
            return escapeHtml(byKey[key] ?? '');
        };
        const manualInput = (id, key, label, unit, placeholder, { min = 0, max = 1000, step = 1 } = {}) => `
            <div>
                <label for="${id}" class="${labelClass}">${label}</label>
                <div class="anthro-unit">
                    <input type="number" inputmode="decimal" id="${id}" data-field="${key}" min="${min}" max="${max}" step="${step}"
                           placeholder="${placeholder}" value="${stored(key)}" class="${fieldClass}">
                    <span class="anthro-unit__suffix">${unit}</span>
                </div>
            </div>
        `;

        return `
            <div class="drum-sheet fixed inset-0 z-50 pointer-events-auto">
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="close-anthropometrics-modal"></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="anthro-title">
                    <div class="flex flex-col gap-3.5 px-4 pt-0 pb-1">
                        <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>

                        <div class="flex items-start justify-between gap-3">
                            <div class="min-w-0">
                                <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500 font-semibold truncate">АНТРОПОМЕТРИКА</div>
                                <h3 id="anthro-title" class="text-base font-bold text-zinc-900 dark:text-zinc-100">Целевая норма КБЖУ</h3>
                            </div>
                            <button type="button" data-action="close-anthropometrics-modal" aria-label="Закрыть" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0 flex items-center justify-center hover:text-zinc-900 dark:hover:text-zinc-50 transition-colors">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                            </button>
                        </div>

                        <div class="anthro-mode" role="group" aria-label="Способ расчёта нормы">
                            ${modeButtons}
                        </div>

                        <div id="anthro-formula-fields" class="flex flex-col gap-3">
                            <section class="anthro-group">
                                <div class="anthro-group__head">
                                    <span class="anthro-group__label">Параметры тела</span>
                                </div>
                                <div class="grid grid-cols-2 gap-1.5" role="group" aria-label="Пол">
                                    ${genderChips}
                                </div>
                                <div class="grid grid-cols-2 gap-2.5 mt-2.5">
                                    <div>
                                        <label for="anthro-age" class="${labelClass}">Возраст</label>
                                        <input type="number" inputmode="numeric" id="anthro-age" data-field="age" min="18" max="100" placeholder="30"
                                               value="${escapeHtml(user.age ?? '')}" class="${fieldClass}">
                                    </div>
                                    <div>
                                        <label for="anthro-height" class="${labelClass}">Рост, см</label>
                                        <input type="number" inputmode="decimal" id="anthro-height" data-field="height" min="100" max="250" step="0.5" placeholder="175"
                                               value="${escapeHtml(user.height_cm ?? '')}" class="${fieldClass}">
                                    </div>
                                </div>
                                <div class="grid grid-cols-2 gap-2.5 mt-2.5">
                                    <div>
                                        <label for="anthro-weight" class="${labelClass}">Вес, кг</label>
                                        <input type="number" inputmode="decimal" id="anthro-weight" data-field="weight" min="30" max="300" step="0.1" placeholder="70"
                                               value="${escapeHtml(user.weight_kg ?? '')}" class="${fieldClass}">
                                    </div>
                                    <div>
                                        <label for="anthro-target-weight" class="${labelClass}">Целевой вес, кг</label>
                                        <input type="number" inputmode="decimal" id="anthro-target-weight" data-field="target_weight" min="30" max="300" step="0.1" placeholder="необязательно"
                                               value="${escapeHtml(user.target_weight_kg ?? '')}" class="${fieldClass}">
                                    </div>
                                </div>
                            </section>

                            <section class="anthro-group">
                                <div class="anthro-group__head">
                                    <span class="anthro-group__label">Активность и цель</span>
                                </div>
                                <div>
                                    <label for="anthro-activity" class="${labelClass}">Активность</label>
                                    <select id="anthro-activity" data-field="activity" class="${fieldClass}">
                                        ${activityOptions}
                                    </select>
                                </div>
                                <div class="mt-2.5">
                                    <div class="${labelClass}">Цель</div>
                                    <div class="grid grid-cols-3 gap-1.5" role="group" aria-label="Цель">
                                        ${goalChips}
                                    </div>
                                </div>
                            </section>
                        </div>

                        <div id="anthro-manual-fields" class="hidden flex flex-col gap-3">
                            <div class="anthro-notice" role="note">
                                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 9v4m0 4h.01M10.3 3.9L2.7 17a2 2 0 001.7 3h15.2a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/></svg>
                                <div>
                                    <div class="font-semibold">Норму задаёте вы</div>
                                    <div class="mt-0.5">Приложение не рассчитывает и не проверяет эти значения и не отвечает за результат. Это ваш выбор — при сомнениях сверьтесь с врачом или нутрициологом.</div>
                                </div>
                            </div>

                            <section class="anthro-group">
                                <div class="anthro-group__head">
                                    <span class="anthro-group__label">Своя норма в день</span>
                                </div>
                                ${manualInput('anthro-target-calories', 'manual_calories', 'Калории', 'ккал', '2400', { min: 500, max: 10000, step: 10 })}
                                <div class="grid grid-cols-3 gap-2 mt-2.5">
                                    ${manualInput('anthro-target-protein', 'manual_protein', 'Белки', 'г', '150', { step: 0.1 })}
                                    ${manualInput('anthro-target-fat', 'manual_fat', 'Жиры', 'г', '80', { step: 0.1 })}
                                    ${manualInput('anthro-target-carbs', 'manual_carbs', 'Углеводы', 'г', '250', { step: 0.1 })}
                                </div>
                            </section>
                            <p class="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                                Подсказка: 1 г белка и углеводов — около 4 ккал, 1 г жира — 9 ккал. Сумма БЖУ может отличаться от указанных калорий.
                            </p>
                        </div>

                        <div id="anthro-preview" class="anthro-preview rounded-xl p-3"></div>

                        <button type="button" id="anthro-submit" data-action="save-anthropometrics"
                                class="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-lime-500 hover:bg-lime-400 text-zinc-950 font-semibold text-base shadow-lg shadow-lime-500/10 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-lime-500 disabled:shadow-none" disabled>
                            <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                            <span id="anthro-submit-label">Сохранить и пересчитать</span>
                        </button>
                    </div>
                </div>
            </div>
        `;
    },

    /**
      * AI Synergy widget, rendered in the first carousel slot directly
      * under the Daily Summary block. It hosts the period selector
      * (14 / 30 / custom), the optional-sleep launch trigger, and - once
      * analysis completes - the score and a short verdict snippet plus a
      * «Посмотреть отчёт» button that opens a full-screen modal.
      *
      * The tile is a full-width stack of three zones: a header (title
      * plus the score badge), a body (period controls and the verdict
      * display) and a footer (one full-width action button). No long
      * report text or scrolling sheet lives here; the full breakdown
      * (findings, metrics, adjustments) is rendered into a modal via
      * `aiSynergyModal`.
      *
      * The whole shell is a pure function of its options: the Nutrition
      * module re-renders it in place whenever the period changes or a
      * result lands, so there is no separate "idle" vs "result" markup
      * to keep in sync.
      */
};
