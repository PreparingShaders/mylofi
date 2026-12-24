/**
 * Edit meal flow: the edit sheet and its submit handler.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state` and
 * `this.render` resolve exactly as before.
 */
import { API } from '../api.js';
import { DB } from '../db.js';
import { isTempMealId } from '../utils.js';
import { EditMealSheet } from '../baseSheet.js';
import { macroCalories, scaleMacrosToCalories } from './macros.js';

export const editMealMethods = {
/**
     * Edit meal modal: bottom sheet pre-filled with the current meal data,
     * following the same drum-sheet open/close lifecycle as the new-meal sheet.
     */
    openEditMealModal(mealId) {
        if (this._state.modals.editMeal || this._state.modals.editMealClosing) return;

        const meal = this._state.cache.meals.get(String(mealId));
        if (!meal) {
            this.app.showToast('Не удалось загрузить данные блюда', 'error');
            return;
        }

        this._state.modals.editMeal = new EditMealSheet(this, mealId);
        this._state.modals.editMeal.open();
        this._state.modals.editMealClosing = this._state.modals.editMeal.modalEl;
        this.bindEditMealFields(this._state.modals.editMeal.modalEl);
    },

    /**
     * Keep calories and macros linked while the user edits:
     * - changing protein/fat/carbs recalculates calories from 4/9/4;
     * - changing calories scales the macros proportionally (captured from the
     *   values at focus time, so typing digit by digit does not lose the ratio);
     * - on blur the calories field is normalised to the macro sum.
     */
    bindEditMealFields(modalEl) {
        if (!modalEl) return;
        const caloriesInput = modalEl.querySelector('#edit-meal-calories');
        const proteinInput = modalEl.querySelector('#edit-meal-protein');
        const fatInput = modalEl.querySelector('#edit-meal-fat');
        const carbsInput = modalEl.querySelector('#edit-meal-carbs');
        const energyEl = modalEl.querySelector('[data-edit-meal-energy]');
        const energyRow = modalEl.querySelector('[data-edit-meal-energy-row]');
        const macroInputs = [proteinInput, fatInput, carbsInput].filter(Boolean);
        if (!caloriesInput || macroInputs.length === 0) return;

        const readNum = (input) => {
            const raw = input?.value?.trim() ?? '';
            if (raw === '') return 0;
            const value = Number(raw);
            return Number.isFinite(value) && value > 0 ? value : 0;
        };
        const hasMacroValue = () => macroInputs.some((input) => input.value.trim() !== '');
        const formatMacro = (value) => {
            const rounded = Math.round(value * 10) / 10;
            return Number.isInteger(rounded) ? String(rounded) : String(rounded);
        };
        const updateEnergy = () => {
            const kcal = Math.round(macroCalories(
                readNum(proteinInput),
                readNum(fatInput),
                readNum(carbsInput),
            ));
            const entered = caloriesInput.value.trim() === ''
                ? null
                : Number(caloriesInput.value);
            if (energyEl) energyEl.textContent = `${kcal.toLocaleString('ru-RU')} ккал`;
            const matches = entered === null
                || !Number.isFinite(entered)
                || Math.abs(entered - kcal) <= 1;
            energyRow?.classList.toggle('edit-meal__energy--mismatch', !matches);
        };
        const syncCaloriesFromMacros = () => {
            if (!hasMacroValue()) {
                updateEnergy();
                return;
            }
            const kcal = Math.round(macroCalories(
                readNum(proteinInput),
                readNum(fatInput),
                readNum(carbsInput),
            ));
            caloriesInput.value = String(kcal);
            updateEnergy();
        };

        macroInputs.forEach((input) => {
            input.addEventListener('input', syncCaloriesFromMacros);
        });

        let calorieBase = null;
        caloriesInput.addEventListener('focus', () => {
            calorieBase = {
                protein: readNum(proteinInput),
                fat: readNum(fatInput),
                carbs: readNum(carbsInput),
                raw: {
                    protein: proteinInput?.value?.trim() ?? '',
                    fat: fatInput?.value?.trim() ?? '',
                    carbs: carbsInput?.value?.trim() ?? '',
                },
            };
        });
        caloriesInput.addEventListener('input', () => {
            if (!calorieBase) return;
            const target = Number(caloriesInput.value);
            if (caloriesInput.value.trim() === '' || !Number.isFinite(target) || target < 0) {
                updateEnergy();
                return;
            }
            const scaled = scaleMacrosToCalories(
                calorieBase.protein,
                calorieBase.fat,
                calorieBase.carbs,
                target,
            );
            if (!scaled) {
                updateEnergy();
                return;
            }
            if (proteinInput && calorieBase.raw.protein !== '') {
                proteinInput.value = formatMacro(scaled.protein);
            }
            if (fatInput && calorieBase.raw.fat !== '') {
                fatInput.value = formatMacro(scaled.fat);
            }
            if (carbsInput && calorieBase.raw.carbs !== '') {
                carbsInput.value = formatMacro(scaled.carbs);
            }
            updateEnergy();
        });
        caloriesInput.addEventListener('blur', () => {
            calorieBase = null;
            syncCaloriesFromMacros();
        });

        // Normalise an inherited inconsistent row (e.g. old edits) to the
        // linked 4/9/4 view as soon as the sheet opens.
        syncCaloriesFromMacros();
    },

    /** Read all edit-sheet fields, keeping calories consistent with the macros. */
    readEditMealFields(modalEl) {
        const toNumOrNull = (input) => {
            const raw = input?.value?.trim();
            if (raw === '' || raw === undefined) return null;
            const value = Number(raw);
            return Number.isFinite(value) ? value : null;
        };
        const toTextOrNull = (input) => {
            const val = input?.value?.trim();
            return val !== '' && val !== undefined ? val : null;
        };

        const dishNameInput = modalEl.querySelector('#edit-meal-dish-name');
        const caloriesInput = modalEl.querySelector('#edit-meal-calories');
        const proteinInput = modalEl.querySelector('#edit-meal-protein');
        const fatInput = modalEl.querySelector('#edit-meal-fat');
        const carbsInput = modalEl.querySelector('#edit-meal-carbs');
        const tagsInput = modalEl.querySelector('#edit-meal-tags');
        const notesInput = modalEl.querySelector('#edit-meal-notes');

        const protein = toNumOrNull(proteinInput);
        const fat = toNumOrNull(fatInput);
        const carbs = toNumOrNull(carbsInput);
        const hasMacros = protein !== null || fat !== null || carbs !== null;
        const calories = hasMacros
            ? Math.round(macroCalories(protein ?? 0, fat ?? 0, carbs ?? 0))
            : toNumOrNull(caloriesInput);

        const tagsRaw = tagsInput?.value?.trim() ?? '';
        const tags = tagsRaw ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean) : [];

        return {
            dish_name: toTextOrNull(dishNameInput),
            calories,
            protein_g: protein,
            fat_g: fat,
            carbs_g: carbs,
            tags: tags.length > 0 ? tags : null,
            notes: toTextOrNull(notesInput),
        };
    },

    closeEditMealModal() {
        if (this._state.modals.editMeal) {
            this._state.modals.editMeal.close();
            this._state.modals.editMeal = null;
        }
        if (this._state.modals.editMealClosing) {
            this._state.modals.editMealClosing = null;
        }
    },

    bindEditMealModalEvents(modalEl, state) {
        // Now handled by EditMealSheet class
    },

    /**
     * Gather edited fields, PATCH the meal, then re-render so the card and the
     * daily summary ring/totals both update in place without a page reload.
     * Fields are always sent (null when blank) so clearing one drops the stored
     * value instead of leaving a stale figure.
     */
    async handleEditMealSubmit(modalEl, state) {
        const mealId = state.mealId;
        const token = this.app.state.tokens.access;

        const updateData = this.readEditMealFields(modalEl);

        // NEW: Handle temp IDs - update locally only
        if (isTempMealId(mealId)) {
            console.log('[Nutrition] Updating local temp meal:', mealId);
            const meal = await DB.getMeal(mealId);
            if (!meal) {
                this.app.showToast('Блюдо не найдено', 'error');
                return;
            }

            const updatedMeal = {
                ...meal,
                ...updateData,
                updated_at: Date.now(),
            };

            await DB.saveMeal(updatedMeal);
            this._state.cache.meals.set(String(mealId), updatedMeal);
            this.closeEditMealModal();
            this.app.showToast('Блюдо обновлено локально', 'success');
            await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
            return;
        }

        const submitBtn = modalEl.querySelector('#edit-meal-submit');
        const originalHTML = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.innerHTML = `
            <svg class="animate-spin w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
            <span class="text-sm font-semibold">Сохранение...</span>
        `;

        try {
            const updated = await API.patch(this.withTimezone(`/nutrition/meals/${mealId}`), updateData, token);
            this._state.cache.meals.set(String(mealId), updated);
            this.clearCalendarCache();
            this.closeEditMealModal();
            this.app.showToast('Блюдо обновлено', 'success');
            await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
        } catch (error) {
            if (error?.offlineQueued) {
                // PATCH is already in the offline queue; treat it as saved
                // locally instead of showing an error and keeping the sheet.
                this.closeEditMealModal();
                this.app.showToast('Изменения сохранены локально и отправятся при появлении связи', 'info');
                await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
                return;
            }
            console.error('[Nutrition] Edit meal error:', error);
            this.app.showToast(error?.data?.detail || 'Ошибка сохранения', 'error');
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalHTML;
        }
    },
};
