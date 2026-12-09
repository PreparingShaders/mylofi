
import { API } from './api.js';
import { shellMethods } from './admin/shell.js';
import { filterMethods } from './admin/filters.js';
import { tabMethods } from './admin/tabs.js';
import { statsMethods } from './admin/stats.js';
import { userMethods } from './admin/users.js';
import { feedbackMethods } from './admin/feedback.js';
import { imageMethods } from './admin/images.js';

const Admin = {
    app: null,
    container: null,
    userModal: null,
    feedbackModal: null,

    state: {
        activeTab: 'users',
        search: '',
        feedback_search: '',
        is_active: null,
        is_admin: null,
        feedback_status: null,
        feedback_category: null,
        page: 1,
        page_size: 20,
        total: 0,
        total_pages: 1,
        feedback_total: 0,
        feedback_page: 1,
        feedback_total_pages: 1,
    },

};

Object.assign(Admin, shellMethods, filterMethods, tabMethods, statsMethods, userMethods, feedbackMethods, imageMethods);

document.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'admin-tab') {
        const btn = e.target.closest('[data-action="admin-tab"]');
        const tab = btn.dataset.tab;
        if (tab && tab !== Admin.state.activeTab) {
            Admin.switchTab(tab);
        }
        return;
    }
    if (action === 'toggle-active') {
        const btn = e.target.closest('[data-action="toggle-active"]');
        Admin.toggleActive(parseInt(btn.dataset.userId), btn.dataset.active === 'true');
    }
    if (action === 'toggle-admin') {
        const btn = e.target.closest('[data-action="toggle-admin"]');
        Admin.toggleAdmin(parseInt(btn.dataset.userId), btn.dataset.admin === 'true');
    }
    if (action === 'reset-quota') {
        const btn = e.target.closest('[data-action="reset-quota"]');
        Admin.resetQuota(parseInt(btn.dataset.userId));
    }
    if (action === 'view-user') {
        e.preventDefault();
        const btn = e.target.closest('[data-action="view-user"]');
        Admin.viewUser(parseInt(btn.dataset.userId));
    }
    if (action === 'close-user-modal') {
        Admin.closeUserModal();
    }
    if (action === 'modal-toggle-active') {
        const btn = e.target.closest('[data-action="modal-toggle-active"]');
        Admin.closeUserModal();
        Admin.toggleActive(parseInt(btn.dataset.userId), btn.dataset.active === 'true');
    }
    if (action === 'modal-toggle-admin') {
        const btn = e.target.closest('[data-action="modal-toggle-admin"]');
        Admin.closeUserModal();
        Admin.toggleAdmin(parseInt(btn.dataset.userId), btn.dataset.admin === 'true');
    }
    if (action === 'modal-reset-quota') {
        const btn = e.target.closest('[data-action="modal-reset-quota"]');
        Admin.closeUserModal();
        Admin.resetQuota(parseInt(btn.dataset.userId));
    }
    if (action === 'modal-premium-grant') {
        const btn = e.target.closest('[data-action="modal-premium-grant"]');
        const days = parseInt(btn.dataset.days);
        Admin.closeUserModal();
        Admin.updatePremium(parseInt(btn.dataset.userId), `grant_${days}`, days);
    }
    if (action === 'modal-premium-grant-custom') {
        const btn = e.target.closest('[data-action="modal-premium-grant-custom"]');
        const userId = parseInt(btn.dataset.userId);
        const startInput = document.getElementById('custom-premium-start');
        const endInput = document.getElementById('custom-premium-end');
        const startDate = startInput ? startInput.value : '';
        const endDate = endInput ? endInput.value : '';
        if (!startDate || !endDate) {
            Admin.app.showToast('Укажите начальную и конечную даты', 'error');
            return;
        }
        if (startDate > endDate) {
            Admin.app.showToast('Начальная дата не может быть позже конечной', 'error');
            return;
        }
        Admin.closeUserModal();
        Admin.updatePremiumCustom(userId, startDate, endDate);
    }
    if (action === 'modal-premium-revoke') {
        const btn = e.target.closest('[data-action="modal-premium-revoke"]');
        Admin.closeUserModal();
        Admin.updatePremium(parseInt(btn.dataset.userId), 'revoke');
    }
    if (action === 'admin-reset-filters') {
        Admin.resetFilters();
    }
    if (action === 'admin-prev-page') {
        const el = e.target.closest('[data-action="admin-prev-page"]');
        if (!el.disabled) Admin.prevPage();
    }
    if (action === 'admin-next-page') {
        const el = e.target.closest('[data-action="admin-next-page"]');
        if (!el.disabled) Admin.nextPage();
    }
    if (action === 'admin-feedback-prev-page') {
        const el = e.target.closest('[data-action="admin-feedback-prev-page"]');
        if (!el.disabled) Admin.prevFeedbackPage();
    }
    if (action === 'admin-feedback-next-page') {
        const el = e.target.closest('[data-action="admin-feedback-next-page"]');
        if (!el.disabled) Admin.nextFeedbackPage();
    }
    if (action === 'view-feedback') {
        e.preventDefault();
        const btn = e.target.closest('[data-action="view-feedback"]');
        const feedbackId = parseInt(btn.dataset.feedbackId);
        try {
            const feedback = await API.get(`/admin/feedback/${feedbackId}`, Admin.app.state.tokens.access);
            Admin.openFeedbackDetailModal(feedback);
        } catch (error) {
            console.error('[Admin] Feedback load error:', error);
            Admin.app.showToast(error?.data?.detail || error?.message || 'Ошибка загрузки обращения', 'error');
        }
    }
    if (action === 'view-feedback-images') {
        const btn = e.target.closest('[data-action="view-feedback-images"]');
        const images = JSON.parse(btn.dataset.images);
        // Open first image in full view
        if (images.length > 0) {
            Admin.openFullScreenImage(images[0].url, images);
        }
    }
    if (action === 'view-full-image') {
        const btn = e.target.closest('[data-action="view-full-image"]');
        const url = btn.dataset.url;
        const imagesAttr = btn.closest('[data-images]')?.dataset.images;
        const images = imagesAttr ? JSON.parse(imagesAttr) : [{url}];
        Admin.openFullScreenImage(url, images);
    }
    if (action === 'close-feedback-modal') {
        Admin.closeFeedbackModal();
    }
    if (action === 'update-feedback-status') {
        const btn = e.target.closest('[data-action="update-feedback-status"]');
        const feedbackId = parseInt(btn.dataset.feedbackId);
        const status = btn.dataset.status;
        Admin.updateFeedback(feedbackId, { status });
    }
    if (action === 'grant-pro-from-feedback') {
        const btn = e.target.closest('[data-action="grant-pro-from-feedback"]');
        const feedbackId = parseInt(btn.dataset.feedbackId);
        const userId = parseInt(btn.dataset.userId);
        Admin.grantProFromFeedback(feedbackId, userId);
    }
    if (action === 'send-feedback-reply') {
        const btn = e.target.closest('[data-action="send-feedback-reply"]');
        const feedbackId = parseInt(btn.dataset.feedbackId);
        const textarea = Admin.feedbackModal?.querySelector('#admin-feedback-reply-text');
        const replyText = textarea ? textarea.value.trim() : '';
        if (!replyText) {
            textarea?.focus();
            return;
        }
        Admin.sendFeedbackReply(feedbackId, replyText);
    }
    if (action === 'admin-feedback-reset-filters') {
        Admin.resetFeedbackFilters();
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest('#admin-search')) {
        e.preventDefault();
        Admin.applySearch();
    }
    if (e.key === 'Enter' && e.target.closest('#admin-feedback-search')) {
        e.preventDefault();
        Admin.applyFeedbackSearch();
    }
});

document.addEventListener('change', (e) => {
    const select = e.target.closest('[data-action="admin-filter"]');
    if (select) {
        Admin.applyFilter(select.dataset.filter, select.value);
    }
    const feedbackSelect = e.target.closest('[data-action="admin-feedback-filter"]');
    if (feedbackSelect) {
        Admin.applyFeedbackFilter(feedbackSelect.dataset.filter, feedbackSelect.value);
    }
});

export { Admin };