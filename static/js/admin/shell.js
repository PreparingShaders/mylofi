/**
 * Admin shell: the page frame (header, tabs, search, filters) and the two
 * pagination renderers.
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * loaders resolve exactly as before.
 */

export const shellMethods = {
    async render(container, app) {
        this.app = app;
        this.container = container;

        this.state.activeTab = 'users';
        this.state.search = '';
        this.state.is_active = null;
        this.state.is_admin = null;
        this.state.feedback_status = null;
        this.state.feedback_category = null;
        this.state.page = 1;
        this.state.feedback_page = 1;

        container.innerHTML = this.renderShell();
        await this.loadStats();
        await this.loadTabData();
    },

    renderShell() {
        return `
            <div class="admin-panel space-y-6">
                <div id="admin-stats" class="space-y-4"></div>

                <!-- Tab Navigation -->
                <div class="flex gap-2 border-b border-surface-200 dark:border-white/10 pb-2">
                    <button data-action="admin-tab" data-tab="users"
                            class="admin-tab-btn px-4 py-2.5 text-sm font-medium rounded-t-xl transition-all
                                   border-b-2 -mb-px">
                        Пользователи
                    </button>
                    <button data-action="admin-tab" data-tab="feedback"
                            class="admin-tab-btn px-4 py-2.5 text-sm font-medium rounded-t-xl transition-all
                                   border-b-2 -mb-px">
                        Обратная связь
                    </button>
                </div>

                <!-- Users Tab Content -->
                <div id="admin-users-tab" class="space-y-4">
                    <div class="flex flex-col sm:flex-row gap-2">
                        <div class="relative flex-1">
                            <svg class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400 dark:text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                            </svg>
                            <input type="text" id="admin-search" data-action="admin-search"
                                   placeholder="Поиск по email или имени..."
                                   class="w-full pl-10 pr-4 py-2.5 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 placeholder-surface-400 dark:placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-lime-500/30">
                        </div>
                        <div class="flex gap-2">
                            <select id="admin-filter-active" data-action="admin-filter" data-filter="is_active"
                                    class="px-3 py-2 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-lime-500/30">
                                <option value="">Все статусы</option>
                                <option value="true">Активные</option>
                                <option value="false">Заблокированные</option>
                            </select>
                            <select id="admin-filter-admin" data-action="admin-filter" data-filter="is_admin"
                                    class="px-3 py-2 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-lime-500/30">
                                <option value="">Все роли</option>
                                <option value="true">Админы</option>
                                <option value="false">Пользователи</option>
                            </select>
                            <button data-action="admin-reset-filters"
                                    class="px-3 py-2 rounded-xl glass text-xs font-semibold text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors">
                                Сбросить
                            </button>
                        </div>
                    </div>

                    <div id="admin-users" class="min-h-[120px]"></div>

                    <div id="admin-pagination" class="flex justify-center"></div>
                </div>

                <!-- Feedback Tab Content -->
                <div id="admin-feedback-tab" class="space-y-4 hidden">
                    <div class="flex flex-col sm:flex-row gap-2">
                        <div class="relative flex-1">
                            <svg class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-400 dark:text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                            </svg>
                            <input type="text" id="admin-feedback-search" data-action="admin-feedback-search"
                                   placeholder="Поиск по email или сообщению..."
                                   class="w-full pl-10 pr-4 py-2.5 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 placeholder-surface-400 dark:placeholder-surface-500 focus:outline-none focus:ring-2 focus:ring-lime-500/30">
                        </div>
                        <div class="flex gap-2">
                            <select id="admin-feedback-filter-status" data-action="admin-feedback-filter" data-filter="status"
                                    class="px-3 py-2 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-lime-500/30">
                                <option value="">Все статусы</option>
                                <option value="new">Новые</option>
                                <option value="resolved">Решённые</option>
                            </select>
                            <select id="admin-feedback-filter-category" data-action="admin-feedback-filter" data-filter="category"
                                    class="px-3 py-2 rounded-xl glass-input text-sm text-surface-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-lime-500/30">
                                <option value="">Все категории</option>
                                <option value="pro_request">PRO запрос</option>
                                <option value="bug">Баг</option>
                                <option value="question">Вопрос</option>
                            </select>
                            <button data-action="admin-feedback-reset-filters"
                                    class="px-3 py-2 rounded-xl glass text-xs font-semibold text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-white/5 transition-colors">
                                Сбросить
                            </button>
                        </div>
                    </div>

                    <div id="admin-feedback-list" class="min-h-[120px]"></div>

                    <div id="admin-feedback-pagination" class="flex justify-center"></div>
                </div>
            </div>
        `;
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
            <div class="flex items-center gap-2">
                <button data-action="admin-prev-page"
                        class="px-3 py-1.5 rounded-xl text-sm font-semibold flex items-center gap-1 transition-all
                               ${hasPrev
                                   ? 'glass text-surface-900 dark:text-zinc-100 hover:bg-surface-100 dark:hover:bg-white/10'
                                   : 'text-surface-400 dark:text-zinc-500 cursor-not-allowed opacity-50'}
                               " ${!hasPrev ? 'disabled' : ''}>
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
                    </svg>
                </button>
                <span class="text-xs text-surface-500 dark:text-surface-400">Стр. ${currentPage} / ${totalPages}</span>
                <button data-action="admin-next-page"
                        class="px-3 py-1.5 rounded-xl text-sm font-semibold flex items-center gap-1 transition-all
                               ${hasNext
                                   ? 'glass text-surface-900 dark:text-zinc-100 hover:bg-surface-100 dark:hover:bg-white/10'
                                   : 'text-surface-400 dark:text-zinc-500 cursor-not-allowed opacity-50'}
                               " ${!hasNext ? 'disabled' : ''}>
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                    </svg>
                </button>
            </div>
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
            <div class="flex items-center gap-2">
                <button data-action="admin-feedback-prev-page"
                        class="px-3 py-1.5 rounded-xl text-sm font-semibold flex items-center gap-1 transition-all
                               ${hasPrev
                                   ? 'glass text-surface-900 dark:text-zinc-100 hover:bg-surface-100 dark:hover:bg-white/10'
                                   : 'text-surface-400 dark:text-zinc-500 cursor-not-allowed opacity-50'}
                               " ${!hasPrev ? 'disabled' : ''}>
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path>
                    </svg>
                </button>
                <span class="text-xs text-surface-500 dark:text-surface-400">Стр. ${currentPage} / ${totalPages}</span>
                <button data-action="admin-feedback-next-page"
                        class="px-3 py-1.5 rounded-xl text-sm font-semibold flex items-center gap-1 transition-all
                               ${hasNext
                                   ? 'glass text-surface-900 dark:text-zinc-100 hover:bg-surface-100 dark:hover:bg-white/10'
                                   : 'text-surface-400 dark:text-zinc-500 cursor-not-allowed opacity-50'}
                               " ${!hasNext ? 'disabled' : ''}>
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                    </svg>
                </button>
            </div>
        `;
    },
};
