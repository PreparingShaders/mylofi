/**
 * Admin tab and paging: switching between users and feedback, and the
 * prev/next page actions for both lists.
 *
 * Methods are mixed into the `Admin` singleton, so `this.state` and the sibling
 * loaders resolve exactly as before.
 */

export const tabMethods = {
    async loadTabData() {
        if (this.state.activeTab === 'users') {
            await this.loadUsers();
        } else if (this.state.activeTab === 'feedback') {
            await this.loadFeedback();
        }
    },

    async switchTab(tab) {
        this.state.activeTab = tab;
        const usersTab = this.container.querySelector('#admin-users-tab');
        const feedbackTab = this.container.querySelector('#admin-feedback-tab');
        const usersBtn = this.container.querySelector('[data-tab="users"]');
        const feedbackBtn = this.container.querySelector('[data-tab="feedback"]');

        // Clear the destination panel's rendered rows before switching, so a
        // stale list never lingers behind the new tab's loading spinner.
        const usersList = this.container.querySelector('#admin-users');
        const feedbackList = this.container.querySelector('#admin-feedback-list');
        const usersPagination = this.container.querySelector('#admin-pagination');
        const feedbackPagination = this.container.querySelector('#admin-feedback-pagination');

        if (tab === 'users') {
            usersTab.classList.remove('hidden');
            feedbackTab.classList.add('hidden');
            usersBtn.classList.add('border-lime-500', 'text-lime-600', 'dark:text-lime-400');
            usersBtn.classList.remove('text-surface-500', 'dark:text-zinc-400', 'border-transparent');
            feedbackBtn.classList.remove('border-lime-500', 'text-lime-600', 'dark:text-lime-400');
            feedbackBtn.classList.add('text-surface-500', 'dark:text-zinc-400', 'border-transparent');
            if (usersList) usersList.innerHTML = '';
            if (usersPagination) usersPagination.innerHTML = '';
            await this.loadUsers();
        } else {
            usersTab.classList.add('hidden');
            feedbackTab.classList.remove('hidden');
            feedbackBtn.classList.add('border-lime-500', 'text-lime-600', 'dark:text-lime-400');
            feedbackBtn.classList.remove('text-surface-500', 'dark:text-zinc-400', 'border-transparent');
            usersBtn.classList.remove('border-lime-500', 'text-lime-600', 'dark:text-lime-400');
            usersBtn.classList.add('text-surface-500', 'dark:text-zinc-400', 'border-transparent');
            if (feedbackList) feedbackList.innerHTML = '';
            if (feedbackPagination) feedbackPagination.innerHTML = '';
            await this.loadFeedback();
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
};
