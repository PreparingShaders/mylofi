/**
 * Shared UI primitives: the spinner, the error/empty placeholders and the
 * `Components` singleton that aggregates every component module.
 *
 * The domains live in ./components/*.js and are mixed in below, so `this`
 * and the cross-renderer calls inside the HTML templates resolve exactly as
 * before. `escapeHtml` is re-exported here for the modules that imported it
 * from this file.
 */
import { escapeHtml } from './html.js';
import { authComponents } from './components/auth.js';
import { chartComponents } from './components/charts.js';
import { mealComponents } from './components/meals.js';
import { formComponents } from './components/forms.js';
import { synergyComponents } from './components/synergy.js';

export { escapeHtml };

export const Components = {
    loadingSpinner(size = 'h-8 w-8') {
        return `<div class="flex items-center justify-center"><div class="animate-spin rounded-full ${size} border-2 border-primary-600 dark:border-zinc-200 border-t-transparent"></div></div>`;
    },

    errorState(message = 'Что-то пошло не так', onRetry = null) {
        // `message` may be a raw proxy HTML page or a server detail echoing
        // user input; it is data, never markup.
        return `<div class="p-8 text-center text-red-500">${escapeHtml(message)}</div>`;
    },

    emptyState(message = 'Нет данных', actionText = null, onAction = null) {
        return `<div class="p-8 text-center text-surface-500 dark:text-surface-400">${escapeHtml(message)}</div>`;
    },
};

Object.assign(Components, authComponents, chartComponents, mealComponents, formComponents, synergyComponents);