/**
 * Feedback modal: opening it, the image attachments, the counter and the submit.
 *
 * Methods are mixed into the `Profile` singleton, so `this._feedbackModalState`,
 * `this.user` and `this.app` resolve exactly as before.
 */
import { API } from '../api.js';
import {
    FEEDBACK_CATEGORY_ACTIVE,
    FEEDBACK_CATEGORY_BASE,
    FEEDBACK_CATEGORY_IDLE,
    MAX_FEEDBACK_IMAGES,
    MAX_FEEDBACK_IMAGE_SIZE,
    renderFeedbackModal,
} from './helpers.js';

export const feedbackMethods = {
    openFeedbackModal({ category = 'question', isGuest = false } = {}) {
        if (this._feedbackModalState) return;

        const modalHtml = renderFeedbackModal({
            category,
            isGuest,
            userEmail: this.user?.email || '',
        });
        const modalContainer = document.createElement('div');
        modalContainer.innerHTML = modalHtml;
        const modalEl = modalContainer.firstElementChild;
        document.body.appendChild(modalEl);

        // Add initial opacity-0 to backdrop for fade-in animation
        const backdropEl = modalEl.querySelector('#feedback-modal-backdrop');
        if (backdropEl) {
            backdropEl.classList.add('opacity-0');
        }

        this._feedbackModalState = {
            modalEl,
            panelEl: modalEl.querySelector('#feedback-modal-panel'),
            selectedCategory: category,
            selectedImages: [],
            bodyWasLocked: document.body.classList.contains('overflow-hidden'),
        };
        document.body.classList.add('overflow-hidden');

        this.bindFeedbackModalEvents(modalEl);

        // Animate in
        setTimeout(() => {
            backdropEl?.classList.remove('opacity-0');
            this._feedbackModalState.panelEl?.classList.remove('translate-y-full');
        }, 10);
    },

    closeFeedbackModal() {
        if (!this._feedbackModalState) return;

        const { modalEl, panelEl, onKeydown, bodyWasLocked } = this._feedbackModalState;
        this._feedbackModalState = null;
        if (onKeydown) {
            document.removeEventListener('keydown', onKeydown);
        }
        if (!bodyWasLocked) {
            document.body.classList.remove('overflow-hidden');
        }

        const backdropEl = modalEl.querySelector('#feedback-modal-backdrop');
        backdropEl?.classList.add('opacity-0');
        panelEl?.classList.add('translate-y-full');

        setTimeout(() => {
            modalEl.remove();
        }, 220);
    },

    bindFeedbackModalEvents(modalEl) {
        const state = this._feedbackModalState;

        // Backdrop click to close
        modalEl.querySelector('#feedback-modal-backdrop')?.addEventListener('click', (e) => {
            if (e.target === modalEl.querySelector('#feedback-modal-backdrop')) {
                this.closeFeedbackModal();
            }
        });

        // Close button
        modalEl.querySelector('[data-action="close-feedback-modal"]')?.addEventListener('click', () => {
            this.closeFeedbackModal();
        });

        // Escape key
        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeFeedbackModal();
        };
        state.onKeydown = onKeydown;
        document.addEventListener('keydown', onKeydown);

        // Category selection
        modalEl.querySelectorAll('[data-action="set-feedback-category"]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const value = btn.dataset.value;
                state.selectedCategory = value;
                modalEl.querySelectorAll('[data-action="set-feedback-category"]').forEach((other) => {
                    const active = other === btn;
                    other.setAttribute('aria-pressed', String(active));
                    other.className = FEEDBACK_CATEGORY_BASE + ' ' + (active ? FEEDBACK_CATEGORY_ACTIVE : FEEDBACK_CATEGORY_IDLE);
                });
            });
        });

        // Message character counter and submit affordance. The button starts
        // disabled and only lights up once there is something to send: either a
        // message body or at least one attached image. Without this the button
        // would sit greyed out on a guest who only pasted text.
        const messageTextarea = modalEl.querySelector('#feedback-message');
        const messageCounter = modalEl.querySelector('#feedback-message-count');
        const submitBtn = modalEl.querySelector('[data-action="submit-feedback"]');
        const enableSubmit = () => {
            if (!submitBtn) return;
            submitBtn.disabled = !(messageTextarea?.value?.trim() || state.selectedImages.length > 0);
        };
        if (messageTextarea && messageCounter) {
            messageTextarea.addEventListener('input', () => {
                messageCounter.textContent = `${messageTextarea.value.length}/5000`;
                enableSubmit();
            });
        }
        enableSubmit();

        // Image picker
        const fileInput = modalEl.querySelector('#feedback-images');
        const pickButton = modalEl.querySelector('[data-action="pick-feedback-images"]');
        if (pickButton && fileInput) {
            pickButton.addEventListener('click', () => fileInput.click());
        }
        if (fileInput) {
            fileInput.addEventListener('change', (e) => {
                this.handleFeedbackImages(e.target.files, modalEl, state);
                e.target.value = ''; // Allow re-selecting same file
            });
        }

        // Submit button. Clicks are routed through the document-level data-action
        // listener (handleAction in app.js), so there is no need to re-bind here -
        // doing so would double-fire the submit.
    },

    handleFeedbackImages(files, modalEl, state) {
        const previewsContainer = modalEl.querySelector('#feedback-image-previews');
        const submitBtn = modalEl.querySelector('[data-action="submit-feedback"]');
        if (!state.imageIds) state.imageIds = new WeakMap();
        if (!state.nextImageId) state.nextImageId = 1;

        for (const file of Array.from(files)) {
            if (state.selectedImages.length >= MAX_FEEDBACK_IMAGES) break;
            if (!file.type.startsWith('image/')) continue;
            if (file.size > MAX_FEEDBACK_IMAGE_SIZE) {
                this.app.showToast(`Файл ${file.name} слишком большой (макс. 10 МБ)`, 'error');
                continue;
            }

            state.selectedImages.push(file);
            const imageId = state.nextImageId++;
            state.imageIds.set(file, imageId);
            const reader = new FileReader();
            reader.onload = (e) => {
                // The modal may have been closed or the file removed while
                // the reader was still working.
                if (!previewsContainer?.isConnected) return;
                if (!state.selectedImages.includes(file)) return;
                const preview = document.createElement('div');
                preview.className = 'relative w-20 h-20 rounded-xl overflow-hidden flex-shrink-0';
                preview.innerHTML = `
                    <img src="${e.target.result}" alt="Preview" class="w-full h-full object-cover">
                    <button type="button" class="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/50 text-white flex items-center justify-center text-xs" data-action="remove-feedback-image" data-image-id="${imageId}" aria-label="Удалить изображение">
                        ×
                    </button>
                `;
                previewsContainer.appendChild(preview);
                this.updateFeedbackImageCounter(modalEl, state);
            };
            reader.readAsDataURL(file);
        }

        if (submitBtn) {
            submitBtn.disabled = state.selectedImages.length === 0 && !modalEl.querySelector('#feedback-message')?.value?.trim();
        }
    },

    updateFeedbackImageCounter(modalEl, state) {
        const counter = modalEl.querySelector('#feedback-image-count');
        const previewsContainer = modalEl.querySelector('#feedback-image-previews');
        if (counter) {
            counter.textContent = `${state.selectedImages.length} / ${MAX_FEEDBACK_IMAGES}`;
        }

        // Bind remove buttons by stable image id, not by array index: indices
        // shift after the first removal and are not known yet when FileReader
        // finishes for a multi-file selection.
        previewsContainer?.querySelectorAll('[data-action="remove-feedback-image"]').forEach((btn) => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const imageId = Number(btn.dataset.imageId);
                const index = state.selectedImages.findIndex(
                    (file) => state.imageIds?.get(file) === imageId
                );
                if (index >= 0) state.selectedImages.splice(index, 1);
                btn.closest('.relative')?.remove();
                this.updateFeedbackImageCounter(modalEl, state);
                const submitBtn = modalEl.querySelector('[data-action="submit-feedback"]');
                const message = modalEl.querySelector('#feedback-message')?.value?.trim();
                if (submitBtn) {
                    submitBtn.disabled = state.selectedImages.length === 0 && !message;
                }
            };
        });
    },

    async submitFeedback() {
        // Clicks on the submit button are routed through the global data-action
        // router (handleAction in app.js), which calls this with no arguments.
        // The modal element and its per-instance state live on this._feedbackModalState,
        // so the router does not need to know anything about the form.
        const state = this._feedbackModalState;
        if (!state) return;
        const modalEl = state.modalEl;

        const message = modalEl.querySelector('#feedback-message')?.value?.trim();
        const email = modalEl.querySelector('#feedback-email')?.value?.trim();
        const submitBtn = modalEl.querySelector('[data-action="submit-feedback"]');

        if (!message) {
            this.app?.showToast?.('Введите сообщение', 'error') || window.App?.showToast?.('Введите сообщение', 'error');
            return;
        }

        const appRef = this.app || window.App;
        const isGuest = !appRef?.state?.tokens?.access;
        if (isGuest && !email) {
            appRef?.showToast?.('Укажите email для ответа', 'error');
            return;
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = `
                <div class="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                <span>Отправка...</span>
            `;
        }

        try {
            const formData = new FormData();
            formData.append('category', state.selectedCategory);
            formData.append('message', message);
            if (isGuest) {
                formData.append('email', email);
            }
            for (const file of state.selectedImages) {
                formData.append('images', file);
            }

            await API.post('/feedback', formData, appRef?.state?.tokens?.access || null, true);

            appRef?.showToast?.('Сообщение отправлено! Мы ответим в ближайшее время.', 'success');
            this.closeFeedbackModal();
        } catch (error) {
            if (error?.offlineQueued) {
                appRef?.showToast?.('Нет связи. Сообщение будет отправлено при появлении сети', 'info');
            } else {
                console.error('[Profile] Feedback submit error:', error);
                appRef?.showToast?.(error?.data?.detail || error?.message || 'Не удалось отправить сообщение', 'error');
            }
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = `
                    <svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"/></svg>
                    <span>Отправить</span>
                `;
            }
        }
    },
};
