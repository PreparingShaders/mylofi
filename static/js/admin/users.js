/**
 * Admin users tab: the list loader, the user detail modal and the per-user
 * actions (block/unblock, admin flag, quota reset, PRO grant/extend).
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';

export const userMethods = {
    async loadUsers() {
        const listEl = this.container.querySelector('#admin-users');
        if (!listEl) return;
        listEl.innerHTML = Components.loadingSpinner();

        try {
            const query = this.buildUsersQuery();
            const data = await API.get(`/admin/users${query ? `?${query}` : ''}`, this.app.state.tokens.access);

            this.syncFilterUI();

            this.state.total = data.total;
            this.state.total_pages = Math.ceil(data.total / data.page_size) || 1;

            if (!data.items || data.items.length === 0) {
                listEl.innerHTML = `<p class="text-sm text-surface-500 dark:text-surface-400 text-center py-8">Пользователи не найдены</p>`;
                this.renderPagination();
                return;
            }

            const isCurrentUser = (id) => this.app.state.user && id === this.app.state.user.id;

            const getInitials = (name) => {
                if (!name) return '?';
                const parts = name.trim().split(/\s+/);
                if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
                return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
            };

            const avatarColorClass = (user) => user.is_admin
                ? 'bg-lime-500/10 text-lime-600 dark:text-lime-400'
                : 'bg-primary-600/10 text-primary-600 dark:text-zinc-200';

            listEl.innerHTML = `
                <div class="glass rounded-2xl overflow-hidden">
                    <div class="w-full overflow-x-auto scrollbar-thin hidden md:block">
                        <table class="w-full text-sm">
                            <thead>
                                <tr class="border-b border-surface-200 dark:border-white/10">
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">ID</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Email</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Имя</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Активен</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Админ</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Квота</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Создано</th>
                                    <th class="text-left px-4 py-3 text-xs font-semibold text-surface-500 dark:text-surface-400">Действия</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${data.items.map(u => {
                                    const self = isCurrentUser(u.id);
                                    return `
                                    <tr class="border-b border-surface-100 dark:border-white/5 hover:bg-surface-50 dark:hover:bg-white/5">
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${u.id}</td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300 font-medium">${escapeHtml(u.email)}</td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${escapeHtml(u.full_name || '—')}</td>
                                        <td class="px-4 py-3">
                                            ${self
                                                ? `<span class="px-2 py-1 rounded-lg text-xs font-semibold ${u.is_active ? 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}">${u.is_active ? 'Активен' : 'Заблокирован'}</span>`
                                                : `<button data-action="toggle-active" data-user-id="${u.id}" data-active="${u.is_active}" class="px-2 py-1 rounded-lg text-xs font-semibold transition-all ${u.is_active ? 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}">${u.is_active ? 'Активен' : 'Заблокирован'}</button>`
                                            }
                                        </td>
                                        <td class="px-4 py-3">
                                            ${self
                                                ? `<span class="px-2 py-1 rounded-lg text-xs font-semibold ${u.is_admin ? 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400' : 'bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400'}">${u.is_admin ? 'Админ' : 'Пользователь'}</span>`
                                                : `<button data-action="toggle-admin" data-user-id="${u.id}" data-admin="${u.is_admin}" class="px-2 py-1 rounded-lg text-xs font-semibold transition-all ${u.is_admin ? 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400' : 'bg-surface-100 text-surface-600 dark:bg-white/5 dark:text-zinc-400'}">${u.is_admin ? 'Админ' : 'Пользователь'}</button>`
                                            }
                                        </td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${u.meal_ai_daily_count}</td>
                                        <td class="px-4 py-3 text-surface-700 dark:text-zinc-300">${u.created_workouts_count}</td>
                                        <td class="px-4 py-3">
                                            <div class="flex items-center gap-1">
                                                <button data-action="view-user" data-user-id="${u.id}"
                                                        class="p-1 rounded-lg text-surface-600 dark:text-zinc-300 hover:text-primary-600 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors"
                                                        title="Подробнее" aria-label="Подробнее">
                                                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.25 11.25l.04.04M21 12c0 9-9 21-9 21S3 21 3 12a9 9 0 1118 0z"></path>
                                                    </svg>
                                                </button>
                                                ${self ? '' : `<button data-action="reset-quota" data-user-id="${u.id}" class="text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 transition-colors">Сбросить квоту</button>`}
                                            </div>
                                        </td>
                                    </tr>
                                    `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>

                    <div class="block md:hidden space-y-2 p-4">
                        ${data.items.map(u => {
                            const self = isCurrentUser(u.id);
                            const initials = getInitials(u.full_name);
                            const colorClass = avatarColorClass(u);
                            return `
                            <button data-action="view-user" data-user-id="${u.id}"
                                    class="w-full text-left p-3 rounded-xl hover:bg-surface-100 dark:hover:bg-white/5 transition-colors group"
                                    aria-label="Подробнее о ${escapeHtml(u.full_name || u.email)}">
                                <div class="flex items-center gap-3">
                                    <div class="w-10 h-10 rounded-xl flex items-center justify-center ${colorClass} shrink-0">
                                        <span class="text-sm font-semibold">${initials}</span>
                                    </div>
                                    <div class="flex-1 min-w-0">
                                        <p class="text-sm font-semibold truncate text-surface-900 dark:text-zinc-100">${escapeHtml(u.full_name || u.email)}</p>
                                        <p class="text-xs text-surface-500 dark:text-surface-400 truncate">${escapeHtml(u.email)}</p>
                                    </div>
                                    <div class="flex items-center gap-2 shrink-0">
                                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${u.is_active ? 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}">
                                            ${u.is_active ? 'Активен' : 'Блок'}
                                        </span>
                                        <svg class="w-4 h-4 text-surface-400 dark:text-surface-500 group-hover:text-primary-600 dark:group-hover:text-zinc-200 transition-colors shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                                        </svg>
                                    </div>
                                </div>
                            </button>
                            `;
                        }).join('')}
                    </div>

                    <div class="px-4 py-3 border-t border-surface-200 dark:border-white/10 flex items-center justify-between">
                        <span class="text-xs text-surface-500 dark:text-surface-400">Всего: ${data.total}</span>
                        <span class="text-xs text-surface-500 dark:text-surface-400">Страница ${data.page} из ${this.state.total_pages}</span>
                    </div>
                </div>
            `;

            this.renderPagination();
        } catch (error) {
            console.error('[Admin] Users load error:', error);
            listEl.innerHTML = Components.errorState('Ошибка загрузки пользователей');
            this.renderPagination();
        }
    },

    async viewUser(userId) {
        try {
            const user = await API.get(`/admin/users/${userId}`, this.app.state.tokens.access);
            this.showUserModal(user);
        } catch (error) {
            console.error('[Admin] User load error:', error);
            this.app.showToast(error?.data?.detail || error?.message || 'Ошибка загрузки пользователя', 'error');
        }
    },

    showUserModal(user) {
        if (this.userModal) {
            this.userModal.remove();
        }

        const isCurrentUser = this.app.state.user && user.id === this.app.state.user.id;
        const host = document.getElementById('modals') || document.body;

        const backdrop = document.createElement('div');
        backdrop.className = 'fixed inset-0 z-50 bg-black/40 backdrop-blur-sm opacity-0 transition-opacity duration-200 pointer-events-auto';

        const panel = document.createElement('div');
        panel.className = 'fixed inset-x-0 bottom-0 z-[60] glass-strong rounded-t-2xl max-h-[85vh] overflow-y-auto transform transition-transform duration-200 translate-y-full pointer-events-auto';

        const avatarColor = user.is_admin
            ? 'bg-lime-500/10 text-lime-400'
            : 'bg-primary-600/10 text-primary-600 dark:text-zinc-200';

        const fmtDate = (v) => v ? new Date(v).toLocaleDateString('ru-RU') : null;
        const defaultStart = new Date().toISOString().split('T')[0];
        const defaultEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        panel.innerHTML = `
            <div class="w-12 h-1.5 bg-zinc-700 rounded-full mx-auto my-3"></div>

            <div class="flex items-center justify-between mb-4 px-4">
                <div class="flex items-center gap-3">
                    <div class="w-10 h-10 rounded-xl flex items-center justify-center ${avatarColor}">
                        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"></path>
                        </svg>
                    </div>
                    <div>
                        <h3 class="text-lg font-bold text-surface-900 dark:text-zinc-100">${escapeHtml(user.full_name || user.email)}</h3>
                        <p class="text-sm text-surface-500 dark:text-surface-400">${escapeHtml(user.email)}</p>
                    </div>
                </div>
                <button data-action="close-user-modal" class="min-w-[44px] min-h-[44px] p-2.5 rounded-lg flex items-center justify-center text-surface-500 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>
            </div>

            <div class="space-y-3 text-sm px-4">
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">ID</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.id}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Роль</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${escapeHtml(user.role)}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Статус</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.is_active ? 'Активен' : 'Заблокирован'}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Премиум</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.is_premium
                        ? (user.premium_expires_at
                            ? `Активен (до ${fmtDate(user.premium_expires_at)})`
                            : 'Бессрочно')
                        : 'Нет'}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Квота ИИ (сегодня)</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.meal_ai_daily_count}</span>
                </div>
                ${user.last_meal_ai_date ? `
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Последний AI приём</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${fmtDate(user.last_meal_ai_date)}</span>
                </div>` : ''}
                ${user.last_workout_ai_analysis_at ? `
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Последний AI тренировка</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${fmtDate(user.last_workout_ai_analysis_at)}</span>
                </div>` : ''}
                ${user.last_nutrition_ai_analysis_at ? `
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Последний AI питание</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${fmtDate(user.last_nutrition_ai_analysis_at)}</span>
                </div>` : ''}
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Создано тренировок</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.created_workouts_count}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Последняя активность</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.last_seen_at ? new Date(user.last_seen_at).toLocaleString('ru-RU') : '—'}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Приёмов пищи всего</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.total_meals_count || 0}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Завершено тренировок</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.completed_workouts_count || 0}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">AI запросов всего</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${user.total_ai_requests || 0}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Создан</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${new Date(user.created_at).toLocaleString('ru-RU')}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-surface-500 dark:text-surface-400">Обновлён</span>
                    <span class="text-surface-900 dark:text-zinc-100 font-medium">${new Date(user.updated_at).toLocaleString('ru-RU')}</span>
                </div>
            </div>

            ${!isCurrentUser ? `
            <div class="flex flex-col gap-2 mt-6 pt-4 border-t border-surface-200 dark:border-white/10 px-4 pb-16">
                <button data-action="modal-toggle-active" data-user-id="${user.id}" data-active="${user.is_active}"
                        class="w-full px-3 py-2 rounded-xl text-sm font-semibold transition-all
                               ${user.is_active
                                   ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400 hover:bg-red-100'
                                   : 'bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400 hover:bg-lime-200'}">
                    ${user.is_active ? 'Деактивировать' : 'Активировать'}
                </button>
                <button data-action="modal-toggle-admin" data-user-id="${user.id}" data-admin="${user.is_admin}"
                        class="w-full px-3 py-2 rounded-xl text-sm font-semibold transition-all
                               ${user.is_admin
                                   ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400 hover:bg-red-100'
                                   : 'bg-primary-600 text-white hover:bg-primary-700'}">
                    ${user.is_admin ? 'Убрать админа' : 'Назначить админом'}
                </button>
                <button data-action="modal-reset-quota" data-user-id="${user.id}"
                        class="w-full px-3 py-2 rounded-xl text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors">
                    Сбросить квоту
                </button>
                <div class="pt-2">
                    <p class="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-2">Подписка PRO</p>
                    <div class="grid grid-cols-3 gap-2">
                        <button data-action="modal-premium-grant" data-user-id="${user.id}" data-days="7"
                                class="px-2 py-2 rounded-xl text-xs font-semibold bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400 hover:bg-lime-200 dark:hover:bg-lime-900/50 transition-colors">
                            Выдать на 7 дней
                        </button>
                        <button data-action="modal-premium-grant" data-user-id="${user.id}" data-days="30"
                                class="px-2 py-2 rounded-xl text-xs font-semibold bg-lime-100 text-lime-700 dark:bg-lime-900/30 dark:text-lime-400 hover:bg-lime-200 dark:hover:bg-lime-900/50 transition-colors">
                            Выдать на 30 дней
                        </button>
                        <button data-action="modal-premium-revoke" data-user-id="${user.id}"
                                class="px-2 py-2 rounded-xl text-xs font-semibold bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors">
                            Отозвать премиум
                        </button>
                    </div>
                    <div class="mt-4 pt-3 border-t border-surface-200/20 dark:border-white/10 space-y-2.5">
                        <p class="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider">Кастомный период PRO</p>
                        <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2 items-end">
                            <div class="md:col-span-2">
                                <label class="block text-xs text-surface-400 dark:text-surface-500 mb-1">Дата начала</label>
                                <input type="date" id="custom-premium-start" value="${defaultStart}"
                                       class="bg-surface-800 text-surface-100 border border-surface-700/80 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500/80 [color-scheme:dark]">
                            </div>
                            <div class="md:col-span-2">
                                <label class="block text-xs text-surface-400 dark:text-surface-500 mb-1">Дата окончания</label>
                                <input type="date" id="custom-premium-end" value="${defaultEnd}"
                                       class="bg-surface-800 text-surface-100 border border-surface-700/80 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500/80 [color-scheme:dark]">
                            </div>
                            <div class="sm:col-span-2 md:col-span-1">
                                <button data-action="modal-premium-grant-custom" data-user-id="${user.id}"
                                        class="w-full h-[34px] px-3 py-2 rounded-xl text-xs font-semibold bg-amber-600/90 hover:bg-amber-600 text-white transition-colors">
                                    Применить
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>` : ''}
        `;

        backdrop.appendChild(panel);
        host.appendChild(backdrop);
        this.userModal = backdrop;

        // Lock background scroll
        document.body.classList.add('overflow-hidden');

        // Backdrop click to close (click outside panel)
        this._userModalBackdropClick = (e) => {
            if (e.target === backdrop) {
                Admin.closeUserModal();
            }
        };
        backdrop.addEventListener('click', this._userModalBackdropClick);

        this._userModalKeydown = (e) => {
            if (e.key === 'Escape') Admin.closeUserModal();
        };
        document.addEventListener('keydown', this._userModalKeydown);

        setTimeout(() => {
            backdrop.classList.remove('opacity-0');
            panel.classList.remove('translate-y-full');
        }, 10);
    },

    closeUserModal() {
        const backdrop = this.userModal;
        if (!backdrop) return;
        const panel = backdrop.firstElementChild;
        backdrop.classList.add('opacity-0');
        if (panel) panel.classList.add('translate-y-full');
        setTimeout(() => {
            if (this.userModal === backdrop) {
                backdrop.remove();
                this.userModal = null;
            }
            // Restore background scroll
            document.body.classList.remove('overflow-hidden');
            if (this._userModalKeydown) {
                document.removeEventListener('keydown', this._userModalKeydown);
                this._userModalKeydown = null;
            }
            if (this._userModalBackdropClick) {
                backdrop.removeEventListener('click', this._userModalBackdropClick);
                this._userModalBackdropClick = null;
            }
        }, 200);
    },

    async toggleActive(userId, isActive) {
        try {
            await API.patch(`/admin/users/${userId}/status`, { is_active: !isActive }, this.app.state.tokens.access);
            this.app.showToast('Статус пользователя обновлён', 'success');
            await this.loadUsers();
        } catch (error) {
            console.error('[Admin] Toggle active error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления статуса', 'error');
            }
        }
    },

    async toggleAdmin(userId, isAdmin) {
        try {
            await API.patch(`/admin/users/${userId}/status`, { is_admin: !isAdmin }, this.app.state.tokens.access);
            this.app.showToast('Статус администратора обновлён', 'success');
            await this.loadUsers();
        } catch (error) {
            console.error('[Admin] Toggle admin error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления роли', 'error');
            }
        }
    },

    async resetQuota(userId) {
        if (!await Components.confirmModal({
            title: 'Сбросить ИИ-квоту?',
            message: 'Сбросить счётчики AI для этого пользователя?',
            confirmText: 'Сбросить',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
            cancelText: 'Отмена'
        })) return;

        try {
            await API.post(`/admin/users/${userId}/reset-ai-quota`, null, this.app.state.tokens.access);
            this.app.showToast('Квота ИИ сброшена', 'success');
            await this.loadUsers();
        } catch (error) {
            console.error('[Admin] Reset quota error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка сброса квоты', 'error');
            }
        }
    },

    async updatePremium(userId, action, days) {
        const labels = { grant_7: 'Премиум выдан на 7 дней', grant_30: 'Премиум выдан на 30 дней', revoke: 'Премиум отозван' };
        try {
            await API.patch(`/admin/users/${userId}/premium`, { action, days: days ?? null }, this.app.state.tokens.access);
            this.app.showToast(labels[action] || 'Подписка обновлена', 'success');
            await this.loadUsers();
        } catch (error) {
            console.error('[Admin] Premium update error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления подписки', 'error');
            }
        }
    },

    async updatePremiumCustom(userId, startDate, endDate) {
        try {
            await API.patch(`/admin/users/${userId}/premium`, { action: 'grant_custom', start_date: startDate, end_date: endDate }, this.app.state.tokens.access);
            this.app.showToast(`Премиум выдан до ${endDate}`, 'success');
            await this.loadUsers();
        } catch (error) {
            console.error('[Admin] Premium custom update error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления подписки', 'error');
            }
        }
    },
};
