/**
 * New meal flow: the add-meal sheet, the photo picker, the submit state and the
 * "sent" confirmation (camera capture and offline queueing). The analysis runs
 * in the background; the day view's card watches it.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.render` and the date helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { Camera } from '../camera.js';
import { NewMealSheet } from '../baseSheet.js';

export const newMealMethods = {
    bindAddMealModal() {
        const container = this.app.elements.pageContent;

        // The action tile lives inside the carousel, so bind every match.
        container.querySelectorAll('[data-action="open-add-meal-modal"]').forEach((btn) => {
            btn.onclick = () => this.openNewMealModal();
        });
    },

openNewMealModal(dateISO = null) {
        if (this._state.modals.newMeal || this._state.modals.newMealClosing) return;

        this._state.modals.newMeal = new NewMealSheet(this, { selectedDate: dateISO });
        this._state.modals.newMeal.open();
        this._state.modals.newMealClosing = this._state.modals.newMeal.modalEl;
    },

    closeNewMealModal() {
        if (this._state.modals.newMeal) {
            this._state.modals.newMeal.close();
            this._state.modals.newMeal = null;
        }
        if (this._state.modals.newMealClosing) {
            this._state.modals.newMealClosing = null;
        }
    },

bindNewMealModalEvents(modalEl) {
        // Now handled by NewMealSheet class
    },

    handleNewMealFileSelect(file, modalEl, state) {
        // Validate file type
        if (!file.type.startsWith('image/')) {
            this.app.showToast('Выберите изображение', 'error');
            return;
        }

        state.selectedFile = file;

        const previewContainer = modalEl.querySelector('#new-meal-preview-container');
        const preview = modalEl.querySelector('#new-meal-img');
        const sourceBtns = modalEl.querySelector('#new-meal-source-btns');

        // Revoke the previous preview so re-picking a photo does not leak.
        if (state.previewUrl) {
            URL.revokeObjectURL(state.previewUrl);
        }
        state.previewUrl = URL.createObjectURL(file);

        preview.src = state.previewUrl;
        previewContainer.classList.remove('hidden');
        sourceBtns.classList.add('hidden');

        this.updateNewMealSubmitState(modalEl, state);
    },

    clearNewMealImage(modalEl, state) {
        const previewContainer = modalEl.querySelector('#new-meal-preview-container');
        const preview = modalEl.querySelector('#new-meal-img');
        const sourceBtns = modalEl.querySelector('#new-meal-source-btns');
        const photoInput = modalEl.querySelector('#new-meal-photo-input');

        if (state.previewUrl) {
            URL.revokeObjectURL(state.previewUrl);
            state.previewUrl = null;
        }
        preview.removeAttribute('src');
        previewContainer.classList.add('hidden');
        sourceBtns.classList.remove('hidden');
        photoInput.value = '';
        state.selectedFile = null;

        this.updateNewMealSubmitState(modalEl, state);
    },

    updateNewMealSubmitState(modalEl, state) {
        const submitBtn = modalEl.querySelector('#new-meal-submit');
        if (submitBtn) {
            const hasFile = !!state.selectedFile;
            const hasMealType = !!state.selectedMealType;
            submitBtn.disabled = !(hasFile && hasMealType);
        }
    },

    async handleNewMealSubmit(modalEl, state) {
        // Prevent double-submit
        if (this._state.flags.mealSubmitInFlight) return;
        this._state.flags.mealSubmitInFlight = true;

        try {
            if (!state.selectedFile || !state.selectedMealType) return;
            const today = this.todayISO();
            let selectedDate = modalEl.querySelector('#new-meal-date')?.value
                || state.selectedDate
                || today;
            if (selectedDate > today) selectedDate = today;

            // Disable submit button immediately - before any async work
            const submitBtn = modalEl.querySelector('#new-meal-submit');
            submitBtn.disabled = true;
            submitBtn.innerHTML = `
                <svg class="animate-spin w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                <span class="text-sm font-semibold">Подготовка...</span>
            `;

            const isOffline = !window.App?.state?.isOnline || !navigator.onLine;
            if (isOffline) {
                const notesInput = modalEl.querySelector('#new-meal-notes');
                const notes = notesInput ? notesInput.value.trim() || null : null;
                await Camera.queueOfflineMeal(
                    state.selectedFile, notes, state.selectedMealType, null, selectedDate
                );
                this.closeNewMealModal();
                this._state.flags.scrollTargetMealId = null;
                const sent = Camera.showSentOverlay({ title: 'Сохранено', hint: 'Отправим, когда появится связь' });
                if (selectedDate !== today) this._state.ui.selectedDate = selectedDate;
                await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
                await sent;
                return;
            }

            // Validate file before sending
            if (!state.selectedFile.type.startsWith('image/')) {
                this.app.showToast('Выберите изображение', 'error');
                return;
            }

            const notesInput = modalEl.querySelector('#new-meal-notes');
            const notes = notesInput ? notesInput.value.trim() || null : null;
            const token = this.app.state.tokens.access;

            // Compress to WebP before sending when the browser can decode the
            // source. On failure (e.g. HEIC in Chrome) fall back to the raw
            // file; the server now decodes HEIC/HEIF and normalizes to WebP.
            let uploadFile = state.selectedFile;
            let uploadName = state.selectedFile.name || 'photo.webp';
            try {
                const blob = await Utils.compressImage(state.selectedFile);
                if (blob && blob !== state.selectedFile) {
                    uploadFile = blob;
                    uploadName = 'photo.webp';
                }
            } catch (compressError) {
                console.warn('[Nutrition] compressImage failed, sending original:', compressError);
            }

            const formData = new FormData();
            formData.append('file', uploadFile, uploadName);
            formData.append('meal_type', state.selectedMealType);
            if (notes) formData.append('notes', notes);
            // Idempotency key: if this upload times out after the server already
            // accepted it, the queued retry sends the same key and gets the
            // existing meal instead of a duplicate.
            const clientRequestId = (window.crypto?.randomUUID?.()
                || `meal_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
            formData.append('client_request_id', clientRequestId);
            // The instant of the shot plus the device's offset: the server buckets
            // meals into the user's local days, and it can only do that if it is
            // told where local midnight is.
            for (const [key, value] of Object.entries(Camera.mealTimeFields(selectedDate))) {
                formData.append(key, value);
            }

            // The analysis takes tens of seconds, so the carousel gets its slot
            // before the request leaves; the id it scrolls to is only known once
            // the server (or the local queue) has answered.
            let newMealId = null;
            // Whether there is anything to show the user afterwards: an accepted
            // upload, or a photo parked in the offline queue. A refused upload
            // has nothing to confirm and the toast already said why.
            let delivered = false;
            let queuedOffline = false;
            this.showAnalyzingSkeleton();

            try {
                const response = await API.post('/nutrition/photos', formData, token, true);
                newMealId = response?.meal_id ?? null;
                delivered = Boolean(newMealId);
                // The 201 only means the background analysis started. The meal
                // card on the day view watches it from here, so the sheet does
                // not wait for it.
            } catch (error) {
                if (error?.isNetworkError || error?.offlineQueued) {
                    try {
                        newMealId = await Camera.queueOfflineMeal(
                            state.selectedFile, notes, state.selectedMealType, clientRequestId, selectedDate
                        );
                        delivered = true;
                        queuedOffline = true;
                    } catch (qerr) {
                        console.error('[Nutrition] Offline queue failed:', qerr);
                        this.app.showToast(qerr?.message || 'Не удалось сохранить оффлайн', 'error');
                        newMealId = null;
                        delivered = false;
                    }
                } else if (error?.isTierLimit) {
                    // The global tier handler already opened the upgrade
                    // prompt; a second toast would cover the same message.
                    console.warn('[Nutrition] Upload stopped by tier limit:', error.detail);
                } else {
                    console.error('[Nutrition] Upload error:', error);
                    this.app.showToast(error.data?.detail || error.message || 'Ошибка загрузки', 'error');
                }
            } finally {
                this.removeAnalyzingSkeleton();
                submitBtn.disabled = false;
                submitBtn.innerHTML = `
                    <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                    <span class="text-sm font-semibold">Отправить</span>
                `;
            }

            if (!delivered) return;

            // The photo is away: the sheet closes and the user gets a short
            // confirmation instead of a stopwatch over the analysis. The reload
            // brings the real card (pending, then analysed); the carousel only
            // knows its id once the render that produced it is done, so the
            // target is handed over instead of scrolled to here.
            const sent = queuedOffline
                ? Camera.showSentOverlay({ title: 'Сохранено', hint: 'Отправим, когда появится связь' })
                : Camera.showSentOverlay();
            this.closeNewMealModal();
            this._state.flags.scrollTargetMealId = newMealId;
            this.clearCalendarCache();
            if (selectedDate !== today) this._state.ui.selectedDate = selectedDate;
            await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
            await sent;
        } catch (err) {
            console.error('[Nutrition] handleNewMealSubmit error:', err);
            try { this.removeAnalyzingSkeleton(); } catch (_) {}
            const submitBtn = modalEl && modalEl.querySelector('#new-meal-submit');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = '<span class="text-sm font-semibold">Отправить</span>';
            }
            this.app.showToast(err?.message || 'Не удалось сохранить блюдо', 'error');
        } finally {
            this._state.flags.mealSubmitInFlight = false;
        }
    },

    /**
     * Claim a carousel slot for the meal being uploaded. The tile is inserted
     * after the add tile and scrolled to, so the wait happens on a card instead
     * of on a screen that does not react.
     */
    showAnalyzingSkeleton() {
        const carousel = this.app.elements.pageContent.querySelector('#meal-carousel');
        if (!carousel || carousel.querySelector('[data-meal-skeleton]')) return;

        const holder = document.createElement('div');
        holder.innerHTML = Components.mealCardAnalyzingSkeleton();
        const slot = holder.firstElementChild;
        if (!slot) return;

        // The add-meal action column (Zone 2) is always present; the new meal
        // lands immediately after it so it never appears between the recap and
        // the action button.
        const actionTile = carousel.querySelector('.meal-action-stack-slot');
        carousel.insertBefore(slot, actionTile ? actionTile.nextElementSibling : (carousel.firstElementChild || null));
        this.scrollCarouselToSlot(slot);
    },

    /**
     * Drop the optimistic tile. It only lives until the next render, which
     * replaces the whole carousel, but an upload that failed without a reload
     * would otherwise leave a spinner behind forever.
     */
    removeAnalyzingSkeleton() {
        this.app.elements.pageContent.querySelector('#meal-carousel [data-meal-skeleton]')?.remove();
    },
};
