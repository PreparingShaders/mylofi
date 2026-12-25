/**
 * Admin shell: the page frame (header, tabs, search, filters) and the
 * pagination renderers.
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * loaders resolve exactly as before.
 */
import { AdminIcons } from './icons.js';
import { ERROR_KIND_OPTIONS, kindLabel } from './format.js';

export const shellMethods = {
    async render(container, app) {
        this.app = app;
        this.container = container;

        this.state.activeTab = 'users';
        this.state.search = '';
        this.state.is_active = null;
        this.state.is_admin = null;
        this.state.feedback_search = '';
        this.state.feedback_status = null;
        this.state.feedback_category = null;
        this.state.page = 1;
        this.state.feedback_page = 1;
        this.state.analyticsDays = 14;
        this.state.analytics = null;
        this.state.aiDays = 14;
        this.state.ai = null;
        this.state.errorsSearch = '';
        this.state.errorsSource = '';
        this.state.errorsKind = '';
        this.state.errorsDays = '';
        this.state.errorsPage = 1;
        this.state.errorsTotal = 0;
        this.state.errorsTotalPages = 1;
        this.state.errorsData = null;
        this.state.expandedErrors = new Set();
        this.state.stats = null;
        this.state.features = null;

        container.innerHTML = this.renderShell();
        await Promise.all([this.loadStats(), this.loadFeatureFlags(), this.loadTabData()]);
    },

    renderShell() {
        return `
            <div class="admin-page">
                <header class="admin-header">
                    <div class="admin-header__identity">
                        <button type="button" data-action="admin-back" class="admin-back-btn"
                                aria-label="Вернуться в профиль" title="Вернуться в профиль">
                            ${AdminIcons.back}
                        </button>
                        <div class="min-w-0">
                            <p class="admin-eyebrow">Управление</p>
                            <h1 class="admin-title">Админ-панель</h1>
                            <p class="admin-subtitle">Пользователи, ИИ, ошибки и поддержка</p>
                        </div>
                    </div>
                    <div class="admin-header__actions">
                        <span id="admin-updated" class="admin-updated"></span>
                        <button type="button" data-action="admin-refresh" class="admin-btn admin-btn--ghost admin-refresh-btn"
                                aria-label="Обновить данные" title="Обновить данные">
                            ${AdminIcons.refresh}
                            <span class="admin-refresh-btn__label">Обновить</span>
                        </button>
                    </div>
                </header>

                <div id="admin-stats"></div>
                <div id="admin-feature-flag"></div>

                <nav class="admin-tabs" role="tablist" aria-label="Разделы админ-панели">
                    <button type="button" data-action="admin-tab" data-tab="users"
                            id="admin-users-tab-label" class="admin-tab" role="tab"
                            aria-selected="true" aria-controls="admin-users-tab">
                        ${AdminIcons.users}
                        <span>Пользователи</span>
                        <span id="admin-users-count" class="admin-tab__count hidden"></span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="feedback"
                            id="admin-feedback-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-feedback-tab">
                        ${AdminIcons.feedback}
                        <span>Обращения</span>
                        <span id="admin-feedback-count" class="admin-tab__count hidden"></span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="ai"
                            id="admin-ai-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-ai-tab">
                        ${AdminIcons.ai}
                        <span>ИИ</span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="errors"
                            id="admin-errors-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-errors-tab">
                        ${AdminIcons.bug}
                        <span>Ошибки</span>
                        <span id="admin-errors-count" class="admin-tab__count admin-tab__count--alert hidden"></span>
                    </button>
                    <button type="button" data-action="admin-tab" data-tab="analytics"
                            id="admin-analytics-tab-label" class="admin-tab" role="tab"
                            aria-selected="false" aria-controls="admin-analytics-tab">
                        ${AdminIcons.chart}
                        <span>Аналитика</span>
                    </button>
                </nav>

                <section id="admin-users-tab" class="admin-panel" role="tabpanel" aria-labelledby="admin-users-tab-label">
                    <div class="admin-toolbar">
                        <div class="admin-search">
                            ${AdminIcons.search}
                            <input type="search" id="admin-search" data-action="admin-search"
                                   placeholder="Поиск по email или имени…" autocomplete="off"
                                   aria-label="Поиск пользователей">
                            <button type="button" data-action="admin-search-clear" class="admin-search__clear hidden"
                                    aria-label="Очистить поиск">
                                ${AdminIcons.close}
                            </button>
                        </div>
                        <div class="admin-filter-grid">
                            <select id="admin-filter-active" data-action="admin-filter" data-filter="is_active"
                                    class="admin-select" aria-label="Фильтр по статусу">
                                <option value="">Все статусы</option>
                                <option value="true">Активные</option>
                                <option value="false">Заблокированные</option>
                            </select>
                            <select id="admin-filter-admin" data-action="admin-filter" data-filter="is_admin"
                                    class="admin-select" aria-label="Фильтр по роли">
                                <option value="">Все роли</option>
                                <option value="true">Админы</option>
                                <option value="false">Пользователи</option>
                            </select>
                            <button type="button" data-action="admin-reset-filters" class="admin-filter-reset">
                                Сбросить
                            </button>
                        </div>
                    </div>

                    <div id="admin-users"></div>
                    <div id="admin-pagination" class="admin-pagination"></div>
                </section>

                <section id="admin-feedback-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-feedback-tab-label">
                    <div class="admin-toolbar">
                        <div class="admin-search">
                            ${AdminIcons.search}
                            <input type="search" id="admin-feedback-search" data-action="admin-feedback-search"
                                   placeholder="Поиск по email или сообщению…" autocomplete="off"
                                   aria-label="Поиск обращений">
                            <button type="button" data-action="admin-feedback-search-clear" class="admin-search__clear hidden"
                                    aria-label="Очистить поиск">
                                ${AdminIcons.close}
                            </button>
                        </div>
                        <div class="admin-filter-grid">
                            <select id="admin-feedback-filter-status" data-action="admin-feedback-filter" data-filter="status"
                                    class="admin-select" aria-label="Фильтр по статусу обращения">
                                <option value="">Все статусы</option>
                                <option value="new">Новые</option>
                                <option value="resolved">Решённые</option>
                            </select>
                            <select id="admin-feedback-filter-category" data-action="admin-feedback-filter" data-filter="category"
                                    class="admin-select" aria-label="Фильтр по категории обращения">
                                <option value="">Все категории</option>
                                <option value="pro_request">PRO запрос</option>
                                <option value="bug">Баг</option>
                                <option value="question">Вопрос</option>
                            </select>
                            <button type="button" data-action="admin-feedback-reset-filters" class="admin-filter-reset">
                                Сбросить
                            </button>
                        </div>
                    </div>

                    <div id="admin-feedback-list"></div>
                    <div id="admin-feedback-pagination" class="admin-pagination"></div>
                </section>

                <section id="admin-ai-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-ai-tab-label">
                    <div id="admin-ai"></div>
                </section>

                <section id="admin-errors-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-errors-tab-label">
                    <div id="admin-errors-summary"></div>
                    <div class="admin-toolbar">
                        <div class="admin-search">
                            ${AdminIcons.search}
                            <input type="search" id="admin-errors-search" autocomplete="off"
                                   placeholder="Поиск по тексту, пути или типу…"
                                   aria-label="Поиск ошибок">
                            <button type="button" data-action="admin-errors-search-clear" class="admin-search__clear hidden"
                                    aria-label="Очистить поиск">
                                ${AdminIcons.close}
                            </button>
                        </div>
                        <div class="admin-filter-grid">
                            <select id="admin-errors-filter-source" data-action="admin-errors-filter" data-filter="source"
                                    class="admin-select" aria-label="Источник ошибки">
                                <option value="">Все источники</option>
                                <option value="client">Клиент</option>
                                <option value="ai">ИИ</option>
                                <option value="server">Сервер</option>
                                <option value="network">Сеть</option>
                            </select>
                            <select id="admin-errors-filter-kind" data-action="admin-errors-filter" data-filter="kind"
                                    class="admin-select" aria-label="Тип ошибки">
                                <option value="">Все типы</option>
                                ${ERROR_KIND_OPTIONS.map((kind) => `
                                    <option value="${kind}">${kindLabel(kind)}</option>
                                `).join('')}
                            </select>
                            <select id="admin-errors-filter-days" data-action="admin-errors-filter" data-filter="days"
                                    class="admin-select" aria-label="Период">
                                <option value="">За всё время</option>
                                <option value="1">За 24 часа</option>
                                <option value="7">За 7 дней</option>
                                <option value="30">За 30 дней</option>
                            </select>
                            <button type="button" data-action="admin-errors-reset-filters" class="admin-filter-reset">
                                Сбросить
                            </button>
                            <button type="button" data-action="admin-clear-errors-old"
                                    class="admin-filter-reset admin-filter-reset--danger"
                                    title="Удалить записи старше 30 дней">
                                ${AdminIcons.trash}
                                <span>Очистить старые</span>
                            </button>
                        </div>
                    </div>
                    <div id="admin-errors-list"></div>
                    <div id="admin-errors-pagination" class="admin-pagination"></div>
                </section>

                <section id="admin-analytics-tab" class="admin-panel hidden" role="tabpanel" aria-labelledby="admin-analytics-tab-label">
                    <div id="admin-analytics"></div>
                </section>
            </div>
        `;
    },

    setUpdatedLabel() {
        const el = this.container?.querySelector('#admin-updated');
        if (!el) return;
        const now = new Date();
        el.textContent = `Обновлено ${now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
    },

    async refreshAll() {
        const button = this.container?.querySelector('[data-action="admin-refresh"]');
        if (button) {
            button.disabled = true;
            button.classList.add('is-loading');
        }
        try {
            await Promise.all([this.loadStats(), this.loadFeatureFlags(), this.loadTabData()]);
            this.setUpdatedLabel();
        } finally {
            if (button) {
                button.disabled = false;
                button.classList.remove('is-loading');
            }
        }
    },

    updateTabCounts(stats = this.state.stats) {
        if (!stats || !this.container) return;
        const usersCount = this.container.querySelector('#admin-users-count');
        const feedbackCount = this.container.querySelector('#admin-feedback-count');
        const errorsCount = this.container.querySelector('#admin-errors-count');
        if (usersCount) {
            usersCount.textContent = String(stats.total_users ?? 0);
            usersCount.classList.toggle('hidden', !stats.total_users);
        }
        if (feedbackCount) {
            feedbackCount.textContent = String(stats.feedback_unresolved ?? 0);
            feedbackCount.classList.toggle('hidden', !stats.feedback_unresolved);
            feedbackCount.classList.toggle('admin-tab__count--alert', Boolean(stats.feedback_unresolved));
        }
        if (errorsCount) {
            const errorsToday = Number(stats.errors_today ?? 0);
            errorsCount.textContent = String(errorsToday);
            errorsCount.classList.toggle('hidden', !errorsToday);
        }
    },

    renderPagination() {
        const el = this.container.querySelector('#admin-pagination');
        if (!el) return;

        const total = this.state.total;
        const pageSize = this.state.page_size;
        const currentPage = this.state.page;
        const totalPages = Math.ceil(total / pageSize) || 1;
        const hasPrev = currentPage > 1;
        const hasNext = currentPage < totalPages;

        el.innerHTML = `
            <button type="button" data-action="admin-prev-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="Предыдущая страница" ${hasPrev ? '' : 'disabled'}>
                ${AdminIcons.back}
            </button>
            <span class="admin-pagination__page">Стр. ${currentPage} из ${totalPages}</span>
            <button type="button" data-action="admin-next-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="Следующая страница" ${hasNext ? '' : 'disabled'}>
                ${AdminIcons.chevron}
            </button>
        `;
    },

    renderFeedbackPagination() {
        const el = this.container.querySelector('#admin-feedback-pagination');
        if (!el) return;

        const total = this.state.feedback_total;
        const pageSize = this.state.page_size;
        const currentPage = this.state.feedback_page;
        const totalPages = Math.ceil(total / pageSize) || 1;
        const hasPrev = currentPage > 1;
        const hasNext = currentPage < totalPages;

        el.innerHTML = `
            <button type="button" data-action="admin-feedback-prev-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="Предыдущая страница" ${hasPrev ? '' : 'disabled'}>
                ${AdminIcons.back}
            </button>
            <span class="admin-pagination__page">Стр. ${currentPage} из ${totalPages}</span>
            <button type="button" data-action="admin-feedback-next-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="Следующая страница" ${hasNext ? '' : 'disabled'}>
                ${AdminIcons.chevron}
            </button>
        `;
    },

    renderErrorsPagination() {
        const el = this.container.querySelector('#admin-errors-pagination');
        if (!el) return;

        const total = this.state.errorsTotal;
        const pageSize = this.state.page_size;
        const currentPage = this.state.errorsPage;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const hasPrev = currentPage > 1;
        const hasNext = currentPage < totalPages;

        el.innerHTML = `
            <button type="button" data-action="admin-errors-prev-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="Предыдущая страница" ${hasPrev ? '' : 'disabled'}>
                ${AdminIcons.back}
            </button>
            <span class="admin-pagination__page">Стр. ${currentPage} из ${totalPages}</span>
            <button type="button" data-action="admin-errors-next-page" class="admin-btn admin-btn--ghost admin-page-btn"
                    aria-label="Следующая страница" ${hasNext ? '' : 'disabled'}>
                ${AdminIcons.chevron}
            </button>
        `;
    },
};
