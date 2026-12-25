/**
 * Admin tab and paging: switching between users, feedback, AI metrics,
 * errors and analytics, plus the prev/next page actions for the list tabs.
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * loaders resolve exactly as before.
 */

const TABS = ['users', 'feedback', 'ai', 'errors', 'analytics'];

export const tabMethods = {
    async loadTabData() {
        if (this.state.activeTab === 'users') {
            await this.loadUsers();
        } else if (this.state.activeTab === 'feedback') {
            await this.loadFeedback();
        } else if (this.state.activeTab === 'ai') {
            await this.loadAi();
        } else if (this.state.activeTab === 'errors') {
            await this.loadErrors();
        } else if (this.state.activeTab === 'analytics') {
            await this.loadAnalytics();
        }
    },

    async switchTab(tab) {
        if (!TABS.includes(tab) || tab === this.state.activeTab) return;
        this.state.activeTab = tab;

        const panels = {
            users: this.container.querySelector('#admin-users-tab'),
            feedback: this.container.querySelector('#admin-feedback-tab'),
            ai: this.container.querySelector('#admin-ai-tab'),
            errors: this.container.querySelector('#admin-errors-tab'),
            analytics: this.container.querySelector('#admin-analytics-tab'),
        };

        Object.entries(panels).forEach(([key, panel]) => {
            if (!panel) return;
            panel.classList.toggle('hidden', key !== tab);
        });

        this.container.querySelectorAll('[data-action="admin-tab"]').forEach((button) => {
            button.setAttribute('aria-selected', String(button.dataset.tab === tab));
        });

        // Clear the destination list before showing its loading state, so a
        // stale page never lingers behind the new tab's spinner.
        if (tab === 'users') {
            const list = this.container.querySelector('#admin-users');
            const pagination = this.container.querySelector('#admin-pagination');
            if (list) list.innerHTML = '';
            if (pagination) pagination.innerHTML = '';
            await this.loadUsers();
        } else if (tab === 'feedback') {
            const list = this.container.querySelector('#admin-feedback-list');
            const pagination = this.container.querySelector('#admin-feedback-pagination');
            if (list) list.innerHTML = '';
            if (pagination) pagination.innerHTML = '';
            await this.loadFeedback();
        } else if (tab === 'ai') {
            await this.loadAi();
        } else if (tab === 'errors') {
            const list = this.container.querySelector('#admin-errors-list');
            if (list) list.innerHTML = '';
            await this.loadErrors();
        } else {
            await this.loadAnalytics();
        }
    },

    prevPage() {
        if (this.state.page > 1) {
            this.state.page -= 1;
            this.loadUsers();
        }
    },

    nextPage() {
        if (this.state.page < this.state.total_pages) {
            this.state.page += 1;
            this.loadUsers();
        }
    },

    prevFeedbackPage() {
        if (this.state.feedback_page > 1) {
            this.state.feedback_page -= 1;
            this.loadFeedback();
        }
    },

    nextFeedbackPage() {
        if (this.state.feedback_page < this.state.feedback_total_pages) {
            this.state.feedback_page += 1;
            this.loadFeedback();
        }
    },

    prevErrorsPage() {
        if (this.state.errorsPage > 1) {
            this.state.errorsPage -= 1;
            this.loadErrors();
        }
    },

    nextErrorsPage() {
        if (this.state.errorsPage < this.state.errorsTotalPages) {
            this.state.errorsPage += 1;
            this.loadErrors();
        }
    },
};
