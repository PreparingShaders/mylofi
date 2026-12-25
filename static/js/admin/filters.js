/**
 * Admin filter state: the query builders, the search/filter handlers and the
 * reset actions for both the users and the feedback tabs.
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * loaders resolve exactly as before.
 */

export const filterMethods = {
    buildUsersQuery() {
        const params = new URLSearchParams();
        if (this.state.search) params.set('search', this.state.search);
        if (this.state.is_active !== null) params.set('is_active', String(this.state.is_active));
        if (this.state.is_admin !== null) params.set('is_admin', String(this.state.is_admin));
        params.set('page', String(this.state.page));
        params.set('page_size', String(this.state.page_size));
        return params.toString();
    },

    buildFeedbackQuery() {
        const params = new URLSearchParams();
        if (this.state.feedback_search) params.set('search', this.state.feedback_search);
        if (this.state.feedback_status) params.set('status', this.state.feedback_status);
        if (this.state.feedback_category) params.set('category', this.state.feedback_category);
        params.set('page', String(this.state.feedback_page));
        params.set('page_size', String(this.state.page_size));
        return params.toString();
    },

    syncFilterUI() {
        const activeFilter = this.container.querySelector('#admin-filter-active');
        const adminFilter = this.container.querySelector('#admin-filter-admin');
        const searchInput = this.container.querySelector('#admin-search');
        if (activeFilter) activeFilter.value = this.state.is_active !== null ? String(this.state.is_active) : '';
        if (adminFilter) adminFilter.value = this.state.is_admin !== null ? String(this.state.is_admin) : '';
        if (searchInput) searchInput.value = this.state.search;

        const feedbackStatusFilter = this.container.querySelector('#admin-feedback-filter-status');
        const feedbackCategoryFilter = this.container.querySelector('#admin-feedback-filter-category');
        const feedbackSearchInput = this.container.querySelector('#admin-feedback-search');
        if (feedbackStatusFilter) feedbackStatusFilter.value = this.state.feedback_status || '';
        if (feedbackCategoryFilter) feedbackCategoryFilter.value = this.state.feedback_category || '';
        if (feedbackSearchInput) feedbackSearchInput.value = this.state.feedback_search || '';

        this.syncSearchClearButtons();
    },

    syncSearchClearButtons() {
        const usersInput = this.container.querySelector('#admin-search');
        const feedbackInput = this.container.querySelector('#admin-feedback-search');
        const errorsInput = this.container.querySelector('#admin-errors-search');
        const usersClear = this.container.querySelector('[data-action="admin-search-clear"]');
        const feedbackClear = this.container.querySelector('[data-action="admin-feedback-search-clear"]');
        const errorsClear = this.container.querySelector('[data-action="admin-errors-search-clear"]');
        const usersValue = usersInput ? usersInput.value : this.state.search;
        const feedbackValue = feedbackInput ? feedbackInput.value : this.state.feedback_search;
        const errorsValue = errorsInput ? errorsInput.value : this.state.errorsSearch;
        if (usersClear) usersClear.classList.toggle('hidden', !usersValue);
        if (feedbackClear) feedbackClear.classList.toggle('hidden', !feedbackValue);
        if (errorsClear) errorsClear.classList.toggle('hidden', !errorsValue);
    },

    async applySearch() {
        const searchInput = this.container.querySelector('#admin-search');
        this.state.search = searchInput ? searchInput.value.trim() : '';
        this.state.page = 1;
        await this.loadUsers();
    },

    async applyFeedbackSearch() {
        const searchInput = this.container.querySelector('#admin-feedback-search');
        this.state.feedback_search = searchInput ? searchInput.value.trim() : '';
        this.state.feedback_page = 1;
        await this.loadFeedback();
    },

    async applyFilter(filter, value) {
        if (filter === 'is_active') {
            this.state.is_active = value === '' ? null : value === 'true';
        } else if (filter === 'is_admin') {
            this.state.is_admin = value === '' ? null : value === 'true';
        }
        this.state.page = 1;
        await this.loadUsers();
    },

    async applyFeedbackFilter(filter, value) {
        if (filter === 'status') {
            this.state.feedback_status = value === '' ? null : value;
        } else if (filter === 'category') {
            this.state.feedback_category = value === '' ? null : value;
        }
        this.state.feedback_page = 1;
        await this.loadFeedback();
    },

    resetFilters() {
        this.state.search = '';
        this.state.is_active = null;
        this.state.is_admin = null;
        this.state.page = 1;
        this.syncFilterUI();
        this.loadUsers();
    },

    resetFeedbackFilters() {
        this.state.feedback_search = '';
        this.state.feedback_status = null;
        this.state.feedback_category = null;
        this.state.feedback_page = 1;
        this.syncFilterUI();
        this.loadFeedback();
    },

    clearUserSearch() {
        this.state.search = '';
        this.state.page = 1;
        this.syncFilterUI();
        this.loadUsers();
    },

    clearFeedbackSearch() {
        this.state.feedback_search = '';
        this.state.feedback_page = 1;
        this.syncFilterUI();
        this.loadFeedback();
    },
};
