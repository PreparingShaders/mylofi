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

    /**
     * A page-level loading indicator that does not flash.
     *
     * A local render usually finishes in a few milliseconds, so painting a
     * spinner immediately makes every tab switch blink. This shows one only if
     * the container has not been replaced after `delay`. While the startup
     * splash still covers the page its own spinner is the only indicator, so
     * the timer starts when the splash goes away - that avoids a second ring
     * next to the logo. Returns a cancel function.
     */
    deferredLoading(container, delay = 180) {
        if (!container) return () => {};

        let settled = false;
        let timer = null;
        let contentObserver = null;
        let splashObserver = null;

        const stop = () => {
            if (settled) return;
            settled = true;
            if (timer !== null) clearTimeout(timer);
            contentObserver?.disconnect();
            splashObserver?.disconnect();
        };

        // The render itself replaces the children; that is the "loaded"
        // signal, so the spinner is dropped before it can overwrite it. Watch
        // from the start: a render that finishes before the splash goes away
        // must not let a later timer paint over its content.
        contentObserver = new MutationObserver(stop);
        contentObserver.observe(container, { childList: true });

        const startTimer = () => {
            if (settled) return;
            timer = setTimeout(() => {
                if (settled) return;
                stop();
                container.innerHTML = Components.loadingSpinner();
            }, delay);
        };

        const splash = document.getElementById('app-splash');
        if (splash) {
            splashObserver = new MutationObserver(() => {
                if (splash.isConnected) return;
                splashObserver.disconnect();
                splashObserver = null;
                startTimer();
            });
            splashObserver.observe(splash.parentNode || document.body, { childList: true });
        } else {
            startTimer();
        }
        return stop;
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