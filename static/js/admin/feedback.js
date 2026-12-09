/**
 * Admin feedback tab: the list loader, the detail modal and the actions
 * (status/category update, reply, grant PRO from a request).
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';

export const feedbackMethods = {
    async loadFeedback() {
        const listEl = this.container.querySelector('#admin-feedback-list');
        if (!listEl) return;
        listEl.innerHTML = Components.loadingSpinner();

        try {
            const query = this.buildFeedbackQuery();
            const data = await API.get(`/admin/feedback${query ? `?${query}` : ''}`, this.app.state.tokens.access);

            this.syncFilterUI();

            this.state.feedback_total = data.total;
            this.state.feedback_total_pages = Math.ceil(data.total / data.page_size) || 1;

            if (!data.items || data.items.length === 0) {
                listEl.innerHTML = `<p class="text-sm text-surface-500 dark:text-surface-400 text-center py-8">Обращений не найдено</p>`;
                this.renderFeedbackPagination();
                return;
            }

            const categoryLabels = {
                pro_request: 'PRO запрос',
                bug: 'Баг',
                question: 'Вопрос',
            };
            const statusLabels = {
                new: 'Новый',
                resolved: 'Решён',
            };
            const statusColors = {
                new: 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400',
                resolved: 'bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400',
            };

            listEl.innerHTML = `
                <div class="glass rounded-2xl overflow-hidden">
                    <div class="w-full overflow-x-auto scrollbar-thin hidden md:block">
                        <table class="w-full text-sm">
                            <thead>
                                <tr class="border-b border-surface-200 dark:border-white/10">
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">ID</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Email</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Категория</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Статус</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Пользователь</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Скриншоты</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Создано</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${data.items.map(f => {
                                    const images = f.images || [];
                                    return `
                                    <tr class="border-b border-surface-100 dark:border-white/5 hover:bg-surface-50 dark:hover:bg-white/5">
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${f.id}</td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300 font-medium">${escapeHtml(f.email)}</td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${categoryLabels[f.category] || f.category}</td>
                                        <td class="px-4 py-3">
                                            <span class="px-2 py-1 rounded-lg text-xs font-semibold ${statusColors[f.status] || 'bg-surface-100 text-surface-600'}">
                                                ${statusLabels[f.status] || f.status}
                                            </span>
                                        </td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">
                                            ${f.user_email ? `${escapeHtml(f.user_email)} (ID: ${f.user_id})` : 'Гость'}
                                        </td>
                                        <td class="px-4 py-3">
                                            ${images.length > 0 ? `
                                                <button data-action="view-feedback-images" data-images='${escapeHtml(JSON.stringify(images))}'
                                                        class="text-xs font-medium text-lime-600 dark:text-lime-400 hover:text-lime-700 dark:hover:text-lime-300 transition-colors">
                                                    Просмотр (${images.length})
                                                </button>
                                            ` : '<span class="text-surface-400 dark:text-zinc-500">—</span>'}
                                        </td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${new Date(f.created_at).toLocaleString('ru-RU')}</td>
<td class="px-4 py-3">
                                            <div class="flex items-center gap-1">
                                                <button data-action="view-feedback" data-feedback-id="${f.id}"
                                                        class="p-1 rounded-lg text-surface-600 dark:text-zinc-300 hover:text-primary-600 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors"
                                                        title="查看详情" aria-label="查看详情">
                                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.25 11.25l.04.04M21 12c0 9-9 21-9 21S3 21 3 12a9 9 0 1118 0z"></path>
                                                    </svg>
                                                </button>
                                                ${f.status === 'new' ? `
                                                    <button data-action="update-feedback-status" data-feedback-id="${f.id}" data-status="resolved"
                                                            class="p-1 rounded-lg text-surface-600 dark:text-zinc-300 hover:text-lime-600 dark:hover:text-lime-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors"
                                                            title="Отметить решённым" aria-label="Отметить решённым">
                                                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                                                    </button>
                                                ` : `
                                                    <button data-action="update-feedback-status" data-feedback-id="${f.id}" data-status="new"
                                                            class="p-1 rounded-lg text-surface-600 dark:text-zinc-300 hover:text-lime-600 dark:hover:text-lime-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors"
                                                            title="Вернуть в новые" aria-label="Вернуть в новые">
                                                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                                                    </button>
                                                `}
                                                ${f.user_id && f.category === 'pro_request' && f.status !== 'resolved' ? `
                                                    <button data-action="grant-pro-from-feedback" data-feedback-id="${f.id}" data-user-id="${f.user_id}"
                                                            class="p-1 rounded-lg text-surface-600 dark:text-zinc-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors"
                                                            title="Выдать PRO" aria-label="Выдать PRO">
                                                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/></svg>
                                                    </button>
                                                ` : ''}
                                            </div>
                                        </td>
                                    </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>

                    <div class="block md:hidden space-y-2 p-4">
                        ${data.items.map(f => {
                            const images = f.images || [];
                            const categoryLabels = {
                                pro_request: 'PRO запрос',
                                bug: 'Баг',
                                question: 'Вопрос',
                            };
                            const statusLabels = {
                                new: 'Новый',
                                resolved: 'Решён',
                            };
                            const statusColors = {
                                new: 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400',
                                resolved: 'bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400',
                            };
                            return `
                            <div class="glass rounded-xl p-3 space-y-2">
                                <button data-action="view-feedback" data-feedback-id="${f.id}"
                                        class="w-full text-left p-3 rounded-xl hover:bg-surface-100 dark:hover:bg-white/5 transition-colors group"
                                        aria-label="Подробнее об обращении #${f.id}">
                                    <div class="flex items-start gap-3">
                                        <div class="flex-1 min-w-0">
                                            <div class="flex items-center gap-2">
                                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${statusColors[f.status] || 'bg-surface-100 text-surface-600'}">
                                                    ${statusLabels[f.status] || f.status}
                                                </span>
                                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400">
                                                    ${categoryLabels[f.category] || f.category}
                                                </span>
                                            </div>
                                            <p class="text-sm font-semibold truncate text-surface-900 dark:text-zinc-100 mt-1">${escapeHtml(f.email)}</p>
                                            <p class="text-xs text-surface-500 dark:text-surface-400 truncate mt-0.5">${escapeHtml(f.message).slice(0, 80)}${f.message.length > 80 ? '...' : ''}</p>
                                            <p class="text-xs text-surface-400 dark:text-surface-500 mt-0.5">
                                                ${f.user_email ? `${escapeHtml(f.user_email)} (ID: ${f.user_id})` : 'Гость'} · ${new Date(f.created_at).toLocaleString('ru-RU')}
                                            </p>
                                            ${images.length > 0 ? `
                                            <p class="text-xs text-lime-600 dark:text-lime-400 mt-1">📎 ${images.length} фото</p>
                                            ` : ''}
                                        </div>
                                        <svg class="w-4 h-4 text-surface-400 dark:text-surface-500 group-hover:text-primary-600 dark:group-hover:text-zinc-200 transition-colors shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                                        </svg>
                                    </div>
                                </button>
                                <div class="flex items-center gap-1.5 pt-1 border-t border-surface-100 dark:border-white/5">
                                    ${f.status === 'new' ? `
                                        <button data-action="update-feedback-status" data-feedback-id="${f.id}" data-status="resolved"
                                                class="flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400 hover:bg-lime-200 dark:hover:bg-lime-900/50 transition-colors">
                                            Решено
                                        </button>
                                    ` : `
                                        <button data-action="update-feedback-status" data-feedback-id="${f.id}" data-status="new"
                                                class="flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-surface-100 text-surface-700 dark:bg-white/5 dark:text-zinc-300 hover:bg-surface-200 transition-colors">
                                            В новые
                                        </button>
                                    `}
                                    ${f.user_id && f.category === 'pro_request' && f.status !== 'resolved' ? `
                                        <button data-action="grant-pro-from-feedback" data-feedback-id="${f.id}" data-user-id="${f.user_id}"
                                                class="flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-900/50 transition-colors">
                                            PRO
                                        </button>
                                    ` : ''}
                                </div>
                            </div>
                            `;
                        }).join('')}
                    </div>

                    <div class="px-4 py-3 border-t border-surface-200 dark:border-white/10 flex items-center justify-between">
                        <span class="text-xs text-surface-500 dark:text-surface-400">Всего: ${data.total}</span>
                        <span class="text-xs text-surface-500 dark:text-surface-400">Страница ${data.page} из ${this.state.feedback_total_pages}</span>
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

    openFeedbackDetailModal(feedback) {
        if (this.feedbackModal) {
            this.feedbackModal.remove();
        }

        const host = document.getElementById('modals') || document.body;

        const backdrop = document.createElement('div');
        backdrop.className = 'fixed inset-0 z-50 bg-black/40 backdrop-blur-sm opacity-0 transition-opacity duration-200 pointer-events-auto';

        const panel = document.createElement('div');
        panel.className = 'fixed inset-x-0 bottom-0 z-[60] glass-strong rounded-t-2xl max-h-[85vh] overflow-y-auto transform transition-transform duration-200 translate-y-full pointer-events-auto';

        const categoryLabels = {
            pro_request: 'PRO запрос',
            bug: 'Баг',
            question: 'Вопрос',
        };
        const statusLabels = {
            new: 'Новый',
            resolved: 'Решён',
        };
        const statusColors = {
            new: 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400',
            resolved: 'bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400',
        };

        const images = feedback.images || [];

        panel.innerHTML = `
            <div class="w-12 h-1.5 bg-zinc-700 rounded-full mx-auto my-3"></div>

            <div class="flex items-center justify-between mb-4 px-4">
                <div class="flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl flex items-center justify-center bg-lime-500/10 text-lime-600 dark:text-lime-400">
                        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"></path>
                        </svg>
                    </div>
                    <div>
                        <h3 class="text-lg font-bold text-surface-900 dark:text-zinc-100">Обращение #${feedback.id}</h3>
                        <p class="text-sm text-surface-500 dark:text-surface-400">${escapeHtml(feedback.email)}</p>
                    </div>
                </div>
                <button data-action="close-feedback-modal" class="min-w-[44px] min-h-[44px] p-2.5 rounded-lg flex items-center justify-center text-surface-500 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>
            </div>

            <div class="space-y-4 px-4">
                <div class="flex items-center gap-2 flex-wrap">
                    <span data-status-badge class="px-2 py-1 rounded-lg text-xs font-semibold ${statusColors[feedback.status] || 'bg-surface-100 text-surface-600'}">
                        ${statusLabels[feedback.status] || feedback.status}
                    </span>
                    <span class="px-2 py-1 rounded-lg text-xs font-semibold bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400">
                        ${categoryLabels[feedback.category] || feedback.category}
                    </span>
                </div>

                <div class="space-y-2 text-sm">
                    <div class="flex justify-between">
                        <span class="text-surface-500 dark:text-surface-400">Пользователь</span>
                        <span class="text-surface-900 dark:text-zinc-100 font-medium">${feedback.user_email ? `${escapeHtml(feedback.user_email)} (ID: ${feedback.user_id})` : 'Гость'}</span>
                    </div>
                    <div class="flex justify-between">
                        <span class="text-surface-500 dark:text-surface-400">Создано</span>
                        <span class="text-surface-900 dark:text-zinc-100 font-medium">${new Date(feedback.created_at).toLocaleString('ru-RU')}</span>
                    </div>
                </div>

                <div class="pt-2 border-t border-surface-200 dark:border-white/10">
                    <p class="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-2">Сообщение</p>
                    <p class="text-sm text-surface-700 dark:text-zinc-300 whitespace-pre-wrap">${escapeHtml(feedback.message)}</p>
                </div>

                ${images.length > 0 ? `
                <div class="pt-2 border-t border-surface-200 dark:border-white/10">
                    <p class="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-2">Скриншоты (${images.length})</p>
                    <div class="grid grid-cols-2 md:grid-cols-3 gap-2">
                        ${images.map(img => `
                            <button data-action="view-full-image" data-url="${img.url}"
                                    class="aspect-square rounded-xl overflow-hidden bg-surface-100 dark:bg-white/5 hover:scale-[1.02] transition-transform cursor-zoom-in"
                                    aria-label="Открыть изображение">
                                <img src="${img.thumbnail_url || img.url}" alt="Screenshot" class="w-full h-full object-cover">
                            </button>
                        `).join('')}
                    </div>
                </div>
                ` : ''}

                <div class="pt-4 border-t border-surface-200 dark:border-white/10">
                    <p class="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-3">Действия</p>
                    <div class="space-y-2">
                        <button data-action="update-feedback-status" data-feedback-id="${feedback.id}" data-status="resolved"
                                class="w-full px-3 py-2 rounded-xl text-sm font-semibold transition-all
                                       ${feedback.status === 'resolved' ? 'bg-surface-100 text-surface-500 dark:bg-white/5 dark:text-zinc-500 cursor-not-allowed opacity-50' : 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400 hover:bg-lime-200 dark:hover:bg-lime-900/50'}"
                                ${feedback.status === 'resolved' ? 'disabled' : ''}>
                            Отметить как решённое
                        </button>
                        <button data-action="update-feedback-status" data-feedback-id="${feedback.id}" data-status="new"
                                class="w-full px-3 py-2 rounded-xl text-sm font-semibold transition-all
                                       ${feedback.status === 'new' ? 'bg-surface-100 text-surface-500 dark:bg-white/5 dark:text-zinc-500 cursor-not-allowed opacity-50' : 'bg-surface-100 text-surface-700 dark:bg-white/5 dark:text-zinc-300 hover:bg-surface-200'}"
                                ${feedback.status === 'new' ? 'disabled' : ''}>
                            Вернуть в новые
                        </button>
                        ${feedback.user_id && feedback.category === 'pro_request' && feedback.status !== 'resolved' ? `
                        <button data-action="grant-pro-from-feedback" data-feedback-id="${feedback.id}" data-user-id="${feedback.user_id}"
                                class="w-full px-3 py-2 rounded-xl text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 transition-colors flex items-center justify-center gap-2">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6"></path>
                            </svg>
                            Выдать PRO и отметить решённым
                        </button>
                        ` : ''}
                    </div>
                </div>

                <div class="pt-4 border-t border-surface-200 dark:border-white/10">
                    <p class="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-3">Ответ по Email</p>
                    <div class="space-y-2">
                        <textarea id="admin-feedback-reply-text" rows="4"
                                  class="w-full px-3 py-2 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-lime-500/30"
                                  placeholder="Напишите ответ пользователю..."></textarea>
                        <button data-action="send-feedback-reply" data-feedback-id="${feedback.id}"
                                class="w-full px-3 py-2 rounded-xl text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 transition-colors flex items-center justify-center gap-2">
                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M22 12c0 4.713-3.788 8.533-8.533 8.533S5 16.713 5 12 8.788 3.467 13.5 3.467 22 7.287 22 12zM5.51 7.51 12 14l6.49-6.49L18 12.51 12 18.51 6 12.51z"></path>
                            </svg>
                            Отправить ответ по Email
                        </button>
                    </div>
                </div>
            </div>
        `;

        backdrop.appendChild(panel);
        host.appendChild(backdrop);
        this.feedbackModal = backdrop;

        document.body.classList.add('overflow-hidden');

        this._feedbackModalBackdropClick = (e) => {
            if (e.target === backdrop) {
                Admin.closeFeedbackModal();
            }
        };
        backdrop.addEventListener('click', this._feedbackModalBackdropClick);

        this._feedbackModalKeydown = (e) => {
            if (e.key === 'Escape') Admin.closeFeedbackModal();
        };
        document.addEventListener('keydown', this._feedbackModalKeydown);

        setTimeout(() => {
            backdrop.classList.remove('opacity-0');
            panel.classList.remove('translate-y-full');
        }, 10);
    },

    closeFeedbackModal() {
        const backdrop = this.feedbackModal;
        if (!backdrop) return;
        const panel = backdrop.firstElementChild;
        backdrop.classList.add('opacity-0');
        if (panel) panel.classList.add('translate-y-full');
        setTimeout(() => {
            if (this.feedbackModal === backdrop) {
                backdrop.remove();
                this.feedbackModal = null;
            }
            document.body.classList.remove('overflow-hidden');
            if (this._feedbackModalKeydown) {
                document.removeEventListener('keydown', this._feedbackModalKeydown);
                this._feedbackModalKeydown = null;
            }
            if (this._feedbackModalBackdropClick) {
                backdrop.removeEventListener('click', this._feedbackModalBackdropClick);
                this._feedbackModalBackdropClick = null;
            }
        }, 200);
    },

    async updateFeedback(feedbackId, data) {
        try {
            await API.patch(`/admin/feedback/${feedbackId}`, data, this.app.state.tokens.access);
            this.app.showToast('Обращение обновлено', 'success');
            this.closeFeedbackModal();
            await this.loadFeedback();
        } catch (error) {
            console.error('[Admin] Feedback update error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления обращения', 'error');
            }
        }
    },

    async sendFeedbackReply(feedbackId, replyText) {
        try {
            await API.post(`/admin/feedback/${feedbackId}/reply`, { reply_text: replyText }, this.app.state.tokens.access);
            this.app.showToast('Ответ отправлен по email', 'success');

            const textarea = this.feedbackModal?.querySelector('#admin-feedback-reply-text');
            if (textarea) textarea.value = '';

            const badge = this.feedbackModal?.querySelector('[data-status-badge]');
            if (badge) {
                badge.textContent = 'Решён';
                badge.className = 'px-2 py-1 rounded-lg text-xs font-semibold bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400';
            }

            await this.loadFeedback();
        } catch (error) {
            console.error('[Admin] Feedback reply error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка отправки ответа', 'error');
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
            await this.loadFeedback();
        } catch (error) {
            console.error('[Admin] Grant PRO from feedback error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка выдачи PRO', 'error');
            }
        }
    },
};
