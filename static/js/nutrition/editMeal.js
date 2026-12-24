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

        // NEW: Handle temp IDs - update locally only
        if (isTempMealId(mealId)) {
            console.log('[Nutrition] Updating local temp meal:', mealId);
            const meal = await DB.getMeal(mealId);
            if (!meal) {
                this.app.showToast('Блюдо не найдено', 'error');
                return;
            }

            const dishNameInput = modalEl.querySelector('#edit-meal-dish-name');
            const caloriesInput = modalEl.querySelector('#edit-meal-calories');
            const proteinInput = modalEl.querySelector('#edit-meal-protein');
            const fatInput = modalEl.querySelector('#edit-meal-fat');
            const carbsInput = modalEl.querySelector('#edit-meal-carbs');
            const tagsInput = modalEl.querySelector('#edit-meal-tags');
            const notesInput = modalEl.querySelector('#edit-meal-notes');

            const toNumOrNull = (input) => {
                const val = input?.value?.trim();
                return val !== '' ? Number(val) : null;
            };
            const toTextOrNull = (input) => {
                const val = input?.value?.trim();
                return val !== '' ? val : null;
            };

            const tagsRaw = tagsInput?.value?.trim() ?? '';
            const tags = tagsRaw ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean) : [];

            const updatedMeal = {
                ...meal,
                dish_name: toTextOrNull(dishNameInput),
                calories: toNumOrNull(caloriesInput),
                protein_g: toNumOrNull(proteinInput),
                fat_g: toNumOrNull(fatInput),
                carbs_g: toNumOrNull(carbsInput),
                tags: tags.length > 0 ? tags : null,
                notes: toTextOrNull(notesInput),
                updated_at: Date.now(),
            };

            await DB.saveMeal(updatedMeal);
            this._state.cache.meals.set(String(mealId), updatedMeal);
            this.closeEditMealModal();
            this.app.showToast('Блюдо обновлено локально', 'success');
            await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
            return;
        }

        // Real ID - send to backend (existing code)
        const dishNameInput = modalEl.querySelector('#edit-meal-dish-name');
        const caloriesInput = modalEl.querySelector('#edit-meal-calories');
        const proteinInput = modalEl.querySelector('#edit-meal-protein');
        const fatInput = modalEl.querySelector('#edit-meal-fat');
        const carbsInput = modalEl.querySelector('#edit-meal-carbs');
        const tagsInput = modalEl.querySelector('#edit-meal-tags');
        const notesInput = modalEl.querySelector('#edit-meal-notes');

        const toNumOrNull = (input) => {
            const val = input?.value?.trim();
            return val !== '' ? Number(val) : null;
        };
        const toTextOrNull = (input) => {
            const val = input?.value?.trim();
            return val !== '' ? val : null;
        };

        const tagsRaw = tagsInput?.value?.trim() ?? '';
        const tags = tagsRaw ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean) : [];

        const updateData = {
            dish_name: toTextOrNull(dishNameInput),
            calories: toNumOrNull(caloriesInput),
            protein_g: toNumOrNull(proteinInput),
            fat_g: toNumOrNull(fatInput),
            carbs_g: toNumOrNull(carbsInput),
            tags: tags.length > 0 ? tags : null,
            notes: toTextOrNull(notesInput),
        };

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
