/**
 * Admin feedback tab: the list, the detail sheet and the actions
 * (status/category update, reply, grant PRO from a request).
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * loaders resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';
import { AdminIcons } from './icons.js';

const CATEGORY_LABELS = {
    pro_request: 'PRO запрос',
    bug: 'Баг',
    question: 'Вопрос',
};

const STATUS_LABELS = {
    new: 'Новый',
    resolved: 'Решён',
};

const categoryLabel = (value) => CATEGORY_LABELS[value] || value;
const statusLabel = (value) => STATUS_LABELS[value] || value;

const statusBadge = (status) => status === 'resolved'
    ? `<span class="admin-badge admin-badge--muted">Решён</span>`
    : `<span class="admin-badge admin-badge--ok">Новый</span>`;

/**
 * Feedback images are stored as filesystem-ish paths (``./uploads/x.webp``),
 * while older clients expected an object with `url`/`thumbnail_url`. Normalize
 * both shapes here so the list, the sheet and the lightbox always receive a
 * usable URL and never request ``/undefined``.
 */
const normalizeImages = (images = []) => (Array.isArray(images) ? images : []).map((image) => {
    if (image && typeof image === 'object') {
        const url = image.url || image.thumbnail_url;
        return { url, thumbnail_url: image.thumbnail_url || url };
    }
    if (typeof image !== 'string' || !image.trim()) return null;
    const raw = image.trim();
    if (/^https?:\/\//i.test(raw)) return { url: raw, thumbnail_url: raw };
    const path = raw.replace(/^\.\//, '').replace(/^\/+/, '');
    const url = `/${path}`;
    return { url, thumbnail_url: url };
}).filter(Boolean);

const fullDate = (value) => value ? new Date(value).toLocaleString('ru-RU') : '—';

const emailLabel = (feedback) => feedback.email?.trim() || feedback.user_email?.trim() || 'Email не указан';
const guestLabel = (feedback) => feedback.email?.trim() ? `Гость · ${feedback.email}` : 'Гость';

const messagePreview = (message, limit = 90) => {
    const text = String(message || '').replace(/\s+/g, ' ').trim();
    return text.length > limit ? `${text.slice(0, limit)}…` : text;
};

export const feedbackMethods = {
    async loadFeedback() {
        const listEl = this.container.querySelector('#admin-feedback-list');
        if (!listEl) return;
        listEl.innerHTML = '<div class="admin-surface"><div class="admin-empty"><span class="admin-skeleton" style="width:180px;height:12px"></span></div></div>';

        try {
            const query = this.buildFeedbackQuery();
            const data = await API.get(`/admin/feedback${query ? `?${query}` : ''}`, this.app.state.tokens.access);

            this.syncFilterUI();
            this.state.feedback_total = data.total;
            this.state.feedback_total_pages = Math.ceil(data.total / data.page_size) || 1;

            if (!data.items || data.items.length === 0) {
                listEl.innerHTML = `
                    <div class="admin-surface">
                        <div class="admin-empty">
                            ${AdminIcons.feedback}
                            <p>Обращений не найдено</p>
                            <span>Измените поиск или сбросьте фильтры.</span>
                        </div>
                    </div>
                `;
                this.renderFeedbackPagination();
                return;
            }

            const rows = data.items.map((feedback) => this.renderFeedbackRow(feedback)).join('');
            const cards = data.items.map((feedback) => this.renderFeedbackCard(feedback)).join('');

            listEl.innerHTML = `
                <div class="admin-surface">
                    <div class="admin-table-wrap hidden md:block">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>Обращение</th>
                                    <th>Категория</th>
                                    <th>Статус</th>
                                    <th>Пользователь</th>
                                    <th>Вложения</th>
                                    <th>Создано</th>
                                    <th class="text-right">Действия</th>
                                </tr>
                            </thead>
                            <tbody>${rows}</tbody>
                        </table>
                    </div>
                    <div class="md:hidden admin-mobile-list">${cards}</div>
                    <div class="admin-list-footer">
                        <span>Всего: <strong>${data.total}</strong></span>
                        <span>Страница ${data.page} из ${this.state.feedback_total_pages}</span>
                    </div>
                </div>
            `;

            this.renderFeedbackPagination();
        } catch (error) {
            console.error('[Admin] Feedback load error:', error);
            listEl.innerHTML = Components.errorState('Ошибка загрузки обращений');
            this.renderFeedbackPagination();
        }
    },

    renderFeedbackRow(feedback) {
        const images = normalizeImages(feedback.images);
        const user = feedback.user_email
            ? `${feedback.user_email} (ID: ${feedback.user_id})`
            : guestLabel(feedback);
        return `
            <tr>
                <td>
                    <div class="admin-user-cell">
                        <span class="admin-avatar">${AdminIcons.feedback}</span>
                        <div class="min-w-0">
                            <span class="admin-user-cell__name" title="${escapeHtml(feedback.message || '')}">
                                ${escapeHtml(emailLabel(feedback))}
                            </span>
                            <span class="admin-user-cell__email" title="${escapeHtml(feedback.message || '')}">
                                ${escapeHtml(messagePreview(feedback.message))}
                            </span>
                        </div>
                    </div>
                </td>
                <td><span class="admin-badge admin-badge--muted">${escapeHtml(categoryLabel(feedback.category))}</span></td>
                <td>${statusBadge(feedback.status)}</td>
                <td class="admin-muted">${escapeHtml(user)}</td>
                <td>
                    ${images.length
                        ? `<span class="admin-badge admin-badge--muted">${AdminIcons.image} ${images.length}</span>`
                        : '<span class="admin-muted">—</span>'}
                </td>
                <td class="admin-muted admin-nowrap">${escapeHtml(fullDate(feedback.created_at))}</td>
                <td>
                    <div class="admin-row-actions">
                        <button type="button" data-action="view-feedback" data-feedback-id="${feedback.id}"
                                class="admin-row-btn" title="Открыть обращение" aria-label="Открыть обращение ${feedback.id}">
                            Открыть
                        </button>
                    </div>
                </td>
            </tr>
        `;
    },

    renderFeedbackCard(feedback) {
        const images = normalizeImages(feedback.images);
        const user = feedback.user_email || guestLabel(feedback);
        return `
            <div class="admin-mobile-card">
                <div class="admin-mobile-card__top">
                    <span class="admin-avatar">${AdminIcons.feedback}</span>
                    <div class="admin-mobile-card__body min-w-0">
                        <p class="admin-user-cell__name" title="${escapeHtml(emailLabel(feedback))}">${escapeHtml(emailLabel(feedback))}</p>
                        <p class="admin-user-cell__email" title="${escapeHtml(feedback.message || '')}">${escapeHtml(messagePreview(feedback.message, 110))}</p>
                    </div>
                    <button type="button" data-action="view-feedback" data-feedback-id="${feedback.id}"
                            class="admin-icon-btn" aria-label="Открыть обращение ${feedback.id}">
                        ${AdminIcons.chevron}
                    </button>
                </div>
                <div class="admin-mobile-card__badges">
                    ${statusBadge(feedback.status)}
                    <span class="admin-badge admin-badge--muted">${escapeHtml(categoryLabel(feedback.category))}</span>
                    ${images.length ? `<span class="admin-badge admin-badge--muted">${AdminIcons.image} ${images.length}</span>` : ''}
                </div>
                <div class="admin-mobile-card__meta">
                    ${escapeHtml(user)} · ${escapeHtml(fullDate(feedback.created_at))}
                </div>
                <div class="admin-mobile-actions">
                    <button type="button" data-action="update-feedback-status" data-feedback-id="${feedback.id}"
                            data-status="${feedback.status === 'new' ? 'resolved' : 'new'}"
                            class="admin-btn ${feedback.status === 'new' ? 'admin-btn--primary' : 'admin-btn--soft'}">
                        ${feedback.status === 'new' ? 'Решено' : 'В новые'}
                    </button>
                    ${feedback.user_id && feedback.category === 'pro_request' && feedback.status !== 'resolved' ? `
                        <button type="button" data-action="grant-pro-from-feedback" data-feedback-id="${feedback.id}" data-user-id="${feedback.user_id}"
                                class="admin-btn admin-btn--soft">
                            Выдать PRO
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    },

    openFeedbackDetailModal(feedback) {
        if (this.feedbackModal) {
            if (this._feedbackModalKeydown) document.removeEventListener('keydown', this._feedbackModalKeydown);
            this.feedbackModal.remove();
            this.feedbackModal = null;
        }

        const host = document.getElementById('modals') || document.body;
        const admin = this;
        const images = normalizeImages(feedback.images);
        const imagesJson = escapeHtml(JSON.stringify(images));

        const backdrop = document.createElement('div');
        backdrop.className = 'admin-modal-backdrop';

        const panel = document.createElement('div');
        panel.className = 'admin-sheet';
        panel.tabIndex = -1;
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'admin-feedback-modal-title');

        panel.innerHTML = `
            <span class="admin-sheet__grabber" aria-hidden="true"></span>
            <div class="admin-sheet__head">
                <div class="flex items-start gap-3 min-w-0">
                    <span class="admin-avatar admin-avatar--admin" style="width:42px;height:42px;flex-basis:42px">
                        ${AdminIcons.feedback}
                    </span>
                    <div class="min-w-0">
                        <h2 id="admin-feedback-modal-title" class="admin-sheet__title">Обращение #${feedback.id}</h2>
                        <p class="admin-sheet__subtitle">${escapeHtml(emailLabel(feedback))}</p>
                        <div class="admin-mobile-card__badges" style="margin-top:7px">
                            <span data-status-badge>${statusBadge(feedback.status)}</span>
                            <span class="admin-badge admin-badge--muted">${escapeHtml(categoryLabel(feedback.category))}</span>
                        </div>
                    </div>
                </div>
                <button type="button" data-action="close-feedback-modal" class="admin-sheet__close" aria-label="Закрыть">
                    ${AdminIcons.close}
                </button>
            </div>

            <div class="admin-sheet__body">
                <section class="admin-sheet-section">
                    <div class="admin-facts">
                        <div class="admin-fact">
                            <span class="admin-fact__label">Пользователь</span>
                            <span class="admin-fact__value">${feedback.user_email ? `${escapeHtml(feedback.user_email)} (ID: ${feedback.user_id})` : 'Гость'}</span>
                        </div>
                        <div class="admin-fact">
                            <span class="admin-fact__label">Email</span>
                            <span class="admin-fact__value">${escapeHtml(emailLabel(feedback))}</span>
                        </div>
                        <div class="admin-fact">
                            <span class="admin-fact__label">Создано</span>
                            <span class="admin-fact__value">${escapeHtml(fullDate(feedback.created_at))}</span>
                        </div>
                    </div>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Сообщение</h3>
                    <p class="text-sm whitespace-pre-wrap" style="color:inherit;line-height:1.6">${escapeHtml(feedback.message)}</p>
                </section>

                ${images.length ? `
                <section class="admin-sheet-section" data-images="${imagesJson}">
                    <h3 class="admin-sheet-section__title">Скриншоты (${images.length})</h3>
                    <div class="admin-image-grid">
                        ${images.map((image) => `
                            <button type="button" data-action="view-full-image" data-url="${escapeHtml(image.url)}"
                                    class="admin-image-tile" aria-label="Открыть изображение">
                                <img src="${escapeHtml(image.thumbnail_url || image.url)}" alt="Скриншот обращения"
                                     loading="lazy">
                            </button>
                        `).join('')}
                    </div>
                </section>
                ` : ''}

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Действия</h3>
                    <div class="flex flex-col gap-2">
                        <button type="button" data-action="update-feedback-status" data-feedback-id="${feedback.id}" data-status="resolved"
                                class="admin-btn admin-btn--primary justify-center" ${feedback.status === 'resolved' ? 'disabled' : ''}>
                            ${AdminIcons.check} Отметить как решённое
                        </button>
                        <button type="button" data-action="update-feedback-status" data-feedback-id="${feedback.id}" data-status="new"
                                class="admin-btn admin-btn--soft justify-center" ${feedback.status === 'new' ? 'disabled' : ''}>
                            Вернуть в новые
                        </button>
                        ${feedback.user_id && feedback.category === 'pro_request' && feedback.status !== 'resolved' ? `
                            <button type="button" data-action="grant-pro-from-feedback" data-feedback-id="${feedback.id}" data-user-id="${feedback.user_id}"
                                    class="admin-btn admin-btn--soft justify-center">
                                ${AdminIcons.shield} Выдать PRO и отметить решённым
                            </button>
                        ` : ''}
                    </div>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Ответ по email</h3>
                    <textarea id="admin-feedback-reply-text" rows="4" class="admin-textarea"
                              placeholder="Напишите ответ пользователю…"></textarea>
                    <button type="button" data-action="send-feedback-reply" data-feedback-id="${feedback.id}"
                            class="admin-btn admin-btn--primary justify-center mt-2">
                        ${AdminIcons.feedback} Отправить ответ
                    </button>
                </section>
            </div>

            <div class="admin-sheet__foot">
                <button type="button" data-action="close-feedback-modal" class="admin-btn admin-btn--ghost flex-1">Закрыть</button>
            </div>
        `;

        backdrop.appendChild(panel);
        host.appendChild(backdrop);
        this.feedbackModal = backdrop;
        this._feedbackModalOpener = document.activeElement;

        panel.querySelectorAll('.admin-image-tile img').forEach((img) => {
            img.addEventListener('error', () => {
                img.closest('.admin-image-tile')?.classList.add('is-broken');
                img.remove();
            }, { once: true });
        });

        document.body.classList.add('overflow-hidden');

        this._feedbackModalBackdropClick = (event) => {
            if (event.target === backdrop) admin.closeFeedbackModal();
        };
        backdrop.addEventListener('click', this._feedbackModalBackdropClick);

        this._feedbackModalKeydown = (event) => {
            if (event.key === 'Escape') admin.closeFeedbackModal();
        };
        document.addEventListener('keydown', this._feedbackModalKeydown);

        setTimeout(() => {
            backdrop.classList.add('is-open');
            panel.focus?.();
        }, 10);
    },

    closeFeedbackModal() {
        const backdrop = this.feedbackModal;
        if (!backdrop) return;
        backdrop.classList.remove('is-open');
        setTimeout(() => {
            if (this.feedbackModal === backdrop) {
                backdrop.remove();
                this.feedbackModal = null;
            }
            if (!this.userModal && !this.imageViewer) {
                document.body.classList.remove('overflow-hidden');
            }
            if (this._feedbackModalKeydown) {
                document.removeEventListener('keydown', this._feedbackModalKeydown);
                this._feedbackModalKeydown = null;
            }
            if (this._feedbackModalBackdropClick) {
                backdrop.removeEventListener('click', this._feedbackModalBackdropClick);
                this._feedbackModalBackdropClick = null;
            }
            this._feedbackModalOpener?.focus?.();
            this._feedbackModalOpener = null;
        }, 180);
    },

    async updateFeedback(feedbackId, data, { closeModal = false } = {}) {
        try {
            await API.patch(`/admin/feedback/${feedbackId}`, data, this.app.state.tokens.access);
            this.app.showToast('Обращение обновлено', 'success');
            if (closeModal) this.closeFeedbackModal();
            await Promise.all([this.loadFeedback(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Feedback update error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления обращения', 'error');
            }
        }
    },

    async sendFeedbackReply(feedbackId, replyText) {
        const button = this.feedbackModal?.querySelector('[data-action="send-feedback-reply"]');
        if (button) {
            button.disabled = true;
            button.classList.add('opacity-60');
        }
        try {
            await API.post(`/admin/feedback/${feedbackId}/reply`, { reply_text: replyText }, this.app.state.tokens.access);
            this.app.showToast('Ответ отправлен по email', 'success');

            const textarea = this.feedbackModal?.querySelector('#admin-feedback-reply-text');
            if (textarea) textarea.value = '';

            const badge = this.feedbackModal?.querySelector('[data-status-badge]');
            if (badge) {
                badge.innerHTML = '<span class="admin-badge admin-badge--muted">Решён</span>';
            }

            await Promise.all([this.loadFeedback(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Feedback reply error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка отправки ответа', 'error');
            }
        } finally {
            if (button) {
                button.disabled = false;
                button.classList.remove('opacity-60');
            }
        }
    },

    async grantProFromFeedback(feedbackId, userId) {
        if (!await Components.confirmModal({
            title: 'Выдать PRO?',
            message: 'Пользователю будет выдан PRO статус, а обращение отмечено как решённое. Продолжить?',
            confirmText: 'Выдать PRO',
            confirmClass: 'bg-primary-600 hover:bg-primary-700 text-white shadow-md',
            cancelText: 'Отмена'
        })) return;

        try {
            await API.patch(`/admin/feedback/${feedbackId}`, { status: 'resolved', grant_pro: true }, this.app.state.tokens.access);
            this.app.showToast('PRO выдан, обращение отмечено как решённое', 'success');
            this.closeFeedbackModal();
            await Promise.all([this.loadFeedback(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Grant PRO from feedback error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка выдачи PRO', 'error');
            }
        }
    },
};
