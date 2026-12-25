/**
 * Admin users tab: the list, the user detail sheet and the per-user actions
 * (block/unblock, admin flag, quota reset, PRO grant/extend).
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';
import { AdminIcons } from './icons.js';

const fullDate = (value) => value ? new Date(value).toLocaleString('ru-RU') : '—';
const shortDate = (value) => value ? new Date(value).toLocaleDateString('ru-RU') : '—';

const roleLabel = (user) => {
    if (user.is_admin) return 'Администратор';
    return 'Пользователь';
};

const initials = (name, email) => {
    const source = (name || '').trim();
    if (source) {
        const parts = source.split(/\s+/);
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return (email || '?').slice(0, 2).toUpperCase();
};

const displayName = (user) => user.full_name?.trim() || user.email;
const secondaryLine = (user) => user.full_name?.trim() ? user.email : `ID ${user.id}`;
// Long emails have no spaces; let the browser break them after "@" and "."
// instead of cutting a random word in the middle inside the modal header.
const breakableEmail = (value) => escapeHtml(value || '').replace(/@/g, '@<wbr>').replace(/\./g, '.<wbr>');

const statusBadge = (user, { short = false } = {}) => user.is_active
    ? `<span class="admin-badge admin-badge--ok">${short ? 'Активен' : 'Активен'}</span>`
    : `<span class="admin-badge admin-badge--danger">${short ? 'Блок' : 'Заблокирован'}</span>`;

const userBadges = (user) => `
    ${statusBadge(user)}
    ${user.is_admin ? `<span class="admin-badge admin-badge--admin">Админ</span>` : ''}
    ${user.is_premium ? `<span class="admin-badge admin-badge--warning">PRO</span>` : ''}
`;

const premiumLabel = (user) => {
    if (!user.is_premium) return 'Нет';
    if (!user.premium_expires_at) return 'Бессрочно';
    return `до ${shortDate(user.premium_expires_at)}`;
};

const statTile = (label, value, { accent = false } = {}) => `
    <div class="admin-stat-tile ${accent ? 'admin-stat-tile--accent' : ''}">
        <span class="admin-stat-tile__label">${escapeHtml(label)}</span>
        <span class="admin-stat-tile__value">${escapeHtml(String(value))}</span>
    </div>
`;

const factCard = (label, value, { wide = false } = {}) => `
    <div class="admin-fact-card ${wide ? 'admin-fact-card--wide' : ''}">
        <span class="admin-fact-card__label">${escapeHtml(label)}</span>
        <span class="admin-fact-card__value">${escapeHtml(String(value))}</span>
    </div>
`;

const compactFact = (label, value) => `
    <div class="admin-fact">
        <span class="admin-fact__label">${escapeHtml(label)}</span>
        <span class="admin-fact__value">${escapeHtml(String(value))}</span>
    </div>
`;

export const userMethods = {
    async loadUsers() {
        const listEl = this.container.querySelector('#admin-users');
        if (!listEl) return;
        listEl.innerHTML = '<div class="admin-surface"><div class="admin-empty"><span class="admin-skeleton" style="width:160px;height:12px"></span></div></div>';

        try {
            const query = this.buildUsersQuery();
            const data = await API.get(`/admin/users${query ? `?${query}` : ''}`, this.app.state.tokens.access);

            this.syncFilterUI();
            this.state.total = data.total;
            this.state.total_pages = Math.ceil(data.total / data.page_size) || 1;

            if (!data.items || data.items.length === 0) {
                listEl.innerHTML = `
                    <div class="admin-surface">
                        <div class="admin-empty">
                            ${AdminIcons.users}
                            <p>Пользователи не найдены</p>
                            <span>Измените поиск или сбросьте фильтры.</span>
                        </div>
                    </div>
                `;
                this.renderPagination();
                return;
            }

            const rows = data.items.map((user) => this.renderUserRow(user)).join('');
            const cards = data.items.map((user) => this.renderUserCard(user)).join('');

            listEl.innerHTML = `
                <div class="admin-surface">
                    <div class="admin-table-wrap hidden md:block">
                        <table class="admin-table">
                            <thead>
                                <tr>
                                    <th>Пользователь</th>
                                    <th>Роль</th>
                                    <th>Статус</th>
                                    <th>PRO</th>
                                    <th>Активность</th>
                                    <th>Создан</th>
                                    <th class="text-right">Действия</th>
                                </tr>
                            </thead>
                            <tbody>${rows}</tbody>
                        </table>
                    </div>
                    <div class="md:hidden admin-mobile-list">${cards}</div>
                    <div class="admin-list-footer">
                        <span>Всего: <strong>${data.total}</strong></span>
                        <span>Страница ${data.page} из ${this.state.total_pages}</span>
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

    renderUserRow(user) {
        const name = displayName(user);
        const secondary = secondaryLine(user);
        return `
            <tr>
                <td>
                    <div class="admin-user-cell">
                        <span class="admin-avatar ${user.is_admin ? 'admin-avatar--admin' : ''}">${escapeHtml(initials(user.full_name, user.email))}</span>
                        <div class="min-w-0">
                            <span class="admin-user-cell__name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
                            <span class="admin-user-cell__email" title="${escapeHtml(secondary)}">${escapeHtml(secondary)}</span>
                        </div>
                    </div>
                </td>
                <td>
                    <span class="admin-badge ${user.is_admin ? 'admin-badge--admin' : 'admin-badge--muted'}">${roleLabel(user)}</span>
                </td>
                <td>${statusBadge(user)}</td>
                <td>
                    ${user.is_premium
                        ? `<span class="admin-badge admin-badge--warning" title="${escapeHtml(fullDate(user.premium_expires_at))}">${escapeHtml(premiumLabel(user))}</span>`
                        : '<span class="admin-muted">—</span>'}
                </td>
                <td class="admin-muted admin-nowrap" title="${escapeHtml(fullDate(user.last_seen_at))}">${escapeHtml(shortDate(user.last_seen_at))}</td>
                <td class="admin-muted admin-nowrap">${escapeHtml(shortDate(user.created_at))}</td>
                <td>
                    <div class="admin-row-actions">
                        <button type="button" data-action="view-user" data-user-id="${user.id}"
                                class="admin-row-btn" title="Открыть карточку" aria-label="Открыть карточку ${escapeHtml(name)}">
                            Открыть
                        </button>
                    </div>
                </td>
            </tr>
        `;
    },

    renderUserCard(user) {
        const name = displayName(user);
        const secondary = secondaryLine(user);
        return `
            <div class="admin-mobile-card">
                <div class="admin-mobile-card__top">
                    <span class="admin-avatar ${user.is_admin ? 'admin-avatar--admin' : ''}">${escapeHtml(initials(user.full_name, user.email))}</span>
                    <div class="admin-mobile-card__body min-w-0">
                        <p class="admin-user-cell__name" title="${escapeHtml(name)}">${escapeHtml(name)}</p>
                        <p class="admin-user-cell__email" title="${escapeHtml(secondary)}">${escapeHtml(secondary)}</p>
                    </div>
                    <button type="button" data-action="view-user" data-user-id="${user.id}"
                            class="admin-icon-btn admin-icon-btn--sm" aria-label="Открыть карточку ${escapeHtml(name)}">
                        ${AdminIcons.chevron}
                    </button>
                </div>
                <div class="admin-mobile-card__badges">${userBadges(user)}</div>
                <div class="admin-mobile-stats">
                    <div class="admin-mobile-stat">
                        <span class="admin-mobile-stat__label">Тренировки</span>
                        <span class="admin-mobile-stat__value">${Number(user.completed_workouts_count || 0)}</span>
                    </div>
                    <div class="admin-mobile-stat">
                        <span class="admin-mobile-stat__label">Приёмы пищи</span>
                        <span class="admin-mobile-stat__value">${Number(user.total_meals_count || 0)}</span>
                    </div>
                    <div class="admin-mobile-stat">
                        <span class="admin-mobile-stat__label">Был(а)</span>
                        <span class="admin-mobile-stat__value" title="${escapeHtml(fullDate(user.last_seen_at))}">${escapeHtml(shortDate(user.last_seen_at))}</span>
                    </div>
                </div>
            </div>
        `;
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
            if (this._userModalKeydown) document.removeEventListener('keydown', this._userModalKeydown);
            this.userModal.remove();
            this.userModal = null;
        }

        const isCurrentUser = this.app.state.user && user.id === this.app.state.user.id;
        const host = document.getElementById('modals') || document.body;
        const admin = this;

        const backdrop = document.createElement('div');
        backdrop.className = 'admin-modal-backdrop';

        const panel = document.createElement('div');
        panel.className = 'admin-sheet';
        panel.tabIndex = -1;
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'admin-user-modal-title');

        const defaultStart = new Date().toISOString().split('T')[0];
        const defaultEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        panel.innerHTML = `
            <span class="admin-sheet__grabber" aria-hidden="true"></span>
            <div class="admin-sheet__head">
                <div class="flex items-start gap-3 min-w-0">
                    <span class="admin-avatar ${user.is_admin ? 'admin-avatar--admin' : ''}" style="width:44px;height:44px;flex-basis:44px;border-radius:14px;font-size:13px">
                        ${escapeHtml(initials(user.full_name, user.email))}
                    </span>
                    <div class="min-w-0">
                        <h2 id="admin-user-modal-title" class="admin-sheet__title">${user.full_name?.trim() ? escapeHtml(displayName(user)) : breakableEmail(user.email)}</h2>
                        <p class="admin-sheet__subtitle">${user.full_name?.trim() ? breakableEmail(user.email) : `ID ${user.id}`}</p>
                        <div class="admin-mobile-card__badges" style="margin-top:7px">${userBadges(user)}</div>
                    </div>
                </div>
                <button type="button" data-action="close-user-modal" class="admin-sheet__close" aria-label="Закрыть">
                    ${AdminIcons.close}
                </button>
            </div>

            <div class="admin-sheet__body">
                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Использование</h3>
                    <div class="admin-stat-tiles">
                        ${statTile('Приёмов пищи', user.total_meals_count || 0)}
                        ${statTile('Тренировок', user.completed_workouts_count || 0)}
                        ${statTile('AI-запросов', user.total_ai_requests || 0, { accent: Number(user.total_ai_requests || 0) > 0 })}
                        ${statTile('Квота ИИ сегодня', user.meal_ai_daily_count || 0)}
                    </div>
                    <div class="admin-facts admin-facts--compact">
                        ${compactFact('Создано тренировок', user.created_workouts_count || 0)}
                        ${compactFact('Последний AI-приём', shortDate(user.last_meal_ai_date))}
                        ${compactFact('Последний AI-разбор тренировки', shortDate(user.last_workout_ai_analysis_at))}
                        ${compactFact('Последний AI-разбор питания', shortDate(user.last_nutrition_ai_analysis_at))}
                    </div>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Аккаунт</h3>
                    <div class="admin-fact-grid">
                        ${factCard('ID', user.id)}
                        ${factCard('Роль', roleLabel(user))}
                        ${factCard('Статус', user.is_active ? 'Активен' : 'Заблокирован')}
                        ${factCard('PRO', premiumLabel(user))}
                        ${factCard('Последняя активность', fullDate(user.last_seen_at), { wide: true })}
                    </div>
                    <div class="admin-facts admin-facts--compact">
                        ${compactFact('Создан', fullDate(user.created_at))}
                        ${compactFact('Обновлён', fullDate(user.updated_at))}
                    </div>
                </section>

                ${!isCurrentUser ? `
                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Доступ</h3>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button type="button" data-action="modal-toggle-active" data-user-id="${user.id}" data-active="${user.is_active}"
                                class="admin-btn ${user.is_active ? 'admin-btn--danger' : 'admin-btn--primary'} justify-center">
                            ${user.is_active ? 'Заблокировать' : 'Активировать'}
                        </button>
                        <button type="button" data-action="modal-toggle-admin" data-user-id="${user.id}" data-admin="${user.is_admin}"
                                class="admin-btn ${user.is_admin ? 'admin-btn--danger' : 'admin-btn--soft'} justify-center">
                            ${user.is_admin ? 'Снять админа' : 'Назначить админом'}
                        </button>
                    </div>
                    <button type="button" data-action="modal-reset-quota" data-user-id="${user.id}"
                            class="admin-btn admin-btn--soft justify-center mt-2">
                        ${AdminIcons.rotate} Сбросить ИИ-квоту
                    </button>
                </section>

                <section class="admin-sheet-section">
                    <h3 class="admin-sheet-section__title">Подписка PRO</h3>
                    <div class="grid grid-cols-3 gap-2">
                        <button type="button" data-action="modal-premium-grant" data-user-id="${user.id}" data-days="7"
                                class="admin-btn admin-btn--primary justify-center">+7 дней</button>
                        <button type="button" data-action="modal-premium-grant" data-user-id="${user.id}" data-days="30"
                                class="admin-btn admin-btn--primary justify-center">+30 дней</button>
                        <button type="button" data-action="modal-premium-revoke" data-user-id="${user.id}"
                                class="admin-btn admin-btn--danger justify-center" ${user.is_premium ? '' : 'disabled'}>Отозвать</button>
                    </div>
                    <div class="admin-field-grid mt-3">
                        <div class="admin-field">
                            <label for="custom-premium-start">Дата начала</label>
                            <input type="date" id="custom-premium-start" value="${defaultStart}" class="admin-input">
                        </div>
                        <div class="admin-field">
                            <label for="custom-premium-end">Дата окончания</label>
                            <input type="date" id="custom-premium-end" value="${defaultEnd}" class="admin-input">
                        </div>
                        <div class="admin-field admin-field--wide">
                            <button type="button" data-action="modal-premium-grant-custom" data-user-id="${user.id}"
                                    class="admin-btn admin-btn--soft justify-center">Выдать на выбранный период</button>
                        </div>
                    </div>
                </section>
                ` : `
                <section class="admin-sheet-section">
                    <p class="admin-muted text-xs" style="margin:0">Это ваш аккаунт. Управление доступом и подпиской для него недоступно.</p>
                </section>
                `}
            </div>

            <div class="admin-sheet__foot">
                <button type="button" data-action="close-user-modal" class="admin-btn admin-btn--ghost flex-1">Закрыть</button>
            </div>
        `;

        backdrop.appendChild(panel);
        host.appendChild(backdrop);
        this.userModal = backdrop;
        this._userModalOpener = document.activeElement;

        document.body.classList.add('overflow-hidden');

        this._userModalBackdropClick = (event) => {
            if (event.target === backdrop) admin.closeUserModal();
        };
        backdrop.addEventListener('click', this._userModalBackdropClick);

        this._userModalKeydown = (event) => {
            if (event.key === 'Escape') admin.closeUserModal();
        };
        document.addEventListener('keydown', this._userModalKeydown);

        setTimeout(() => {
            backdrop.classList.add('is-open');
            panel.focus?.();
        }, 10);
    },

    closeUserModal() {
        const backdrop = this.userModal;
        if (!backdrop) return;
        backdrop.classList.remove('is-open');
        setTimeout(() => {
            if (this.userModal === backdrop) {
                backdrop.remove();
                this.userModal = null;
            }
            if (!this.feedbackModal && !this.imageViewer) {
                document.body.classList.remove('overflow-hidden');
            }
            if (this._userModalKeydown) {
                document.removeEventListener('keydown', this._userModalKeydown);
                this._userModalKeydown = null;
            }
            if (this._userModalBackdropClick) {
                backdrop.removeEventListener('click', this._userModalBackdropClick);
                this._userModalBackdropClick = null;
            }
            this._userModalOpener?.focus?.();
            this._userModalOpener = null;
        }, 180);
    },

    async toggleActive(userId, isActive, { closeModal = false } = {}) {
        const confirmed = await Components.confirmModal({
            title: isActive ? 'Заблокировать пользователя?' : 'Активировать пользователя?',
            message: isActive
                ? 'Пользователь потеряет доступ к приложению до повторной активации.'
                : 'Пользователь снова сможет входить в приложение.',
            confirmText: isActive ? 'Заблокировать' : 'Активировать',
            confirmClass: isActive ? 'bg-red-600 hover:bg-red-700 text-white shadow-md' : 'bg-lime-600 hover:bg-lime-700 text-white shadow-md',
            cancelText: 'Отмена'
        });
        if (!confirmed) return;

        try {
            await API.patch(`/admin/users/${userId}/status`, { is_active: !isActive }, this.app.state.tokens.access);
            this.app.showToast(isActive ? 'Пользователь заблокирован' : 'Пользователь активирован', 'success');
            if (closeModal) this.closeUserModal();
            await Promise.all([this.loadUsers(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Toggle active error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления статуса', 'error');
            }
        }
    },

    async toggleAdmin(userId, isAdmin, { closeModal = false } = {}) {
        const confirmed = await Components.confirmModal({
            title: isAdmin ? 'Снять права администратора?' : 'Назначить администратором?',
            message: isAdmin
                ? 'Пользователь потеряет доступ к административной панели.'
                : 'Пользователь получит полный доступ к административной панели.',
            confirmText: isAdmin ? 'Снять права' : 'Назначить',
            confirmClass: isAdmin ? 'bg-red-600 hover:bg-red-700 text-white shadow-md' : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md',
            cancelText: 'Отмена'
        });
        if (!confirmed) return;

        try {
            await API.patch(`/admin/users/${userId}/status`, { is_admin: !isAdmin }, this.app.state.tokens.access);
            this.app.showToast(isAdmin ? 'Права администратора сняты' : 'Пользователь назначен администратором', 'success');
            if (closeModal) this.closeUserModal();
            await Promise.all([this.loadUsers(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Toggle admin error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления роли', 'error');
            }
        }
    },

    async resetQuota(userId, { closeModal = false } = {}) {
        const confirmed = await Components.confirmModal({
            title: 'Сбросить ИИ-квоту?',
            message: 'Счётчики AI для этого пользователя будут обнулены.',
            confirmText: 'Сбросить',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
            cancelText: 'Отмена'
        });
        if (!confirmed) return;

        try {
            await API.post(`/admin/users/${userId}/reset-ai-quota`, null, this.app.state.tokens.access);
            this.app.showToast('Квота ИИ сброшена', 'success');
            if (closeModal) this.closeUserModal();
            await Promise.all([this.loadUsers(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Reset quota error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка сброса квоты', 'error');
            }
        }
    },

    async updatePremium(userId, action, days, { closeModal = false } = {}) {
        if (action === 'revoke') {
            const confirmed = await Components.confirmModal({
                title: 'Отозвать PRO?',
                message: 'Пользователь сразу вернётся к ограничениям Free.',
                confirmText: 'Отозвать',
                confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                cancelText: 'Отмена'
            });
            if (!confirmed) return;
        }

        const labels = {
            grant_7: 'PRO выдан на 7 дней',
            grant_30: 'PRO выдан на 30 дней',
            revoke: 'PRO отозван',
        };
        try {
            await API.patch(`/admin/users/${userId}/premium`, { action, days: days ?? null }, this.app.state.tokens.access);
            this.app.showToast(labels[action] || 'Подписка обновлена', 'success');
            if (closeModal) this.closeUserModal();
            await Promise.all([this.loadUsers(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Premium update error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления подписки', 'error');
            }
        }
    },

    async updatePremiumCustom(userId, startDate, endDate, { closeModal = false } = {}) {
        try {
            await API.patch(`/admin/users/${userId}/premium`, { action: 'grant_custom', start_date: startDate, end_date: endDate }, this.app.state.tokens.access);
            this.app.showToast(`PRO выдан до ${endDate}`, 'success');
            if (closeModal) this.closeUserModal();
            await Promise.all([this.loadUsers(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Premium custom update error:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Ошибка обновления подписки', 'error');
            }
        }
    },
};
