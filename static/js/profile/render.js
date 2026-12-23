/**
 * Profile page render: loads the user and usage, then assembles the account
 * card, the plan, the anthropometrics block, the persona card and the settings
 * card (appearance, password, support) in that order.
 *
 * Methods are mixed into the `Profile` singleton, so `this.app` and the sibling
 * handlers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { renderAccountCard, renderAnthropometrics, renderPersonaCard, renderPlan, renderSettingsCard } from './helpers.js';
import { renderTelegramSection } from './telegram.js';

export const renderMethods = {
    async render(container, app) {
        this.app = app;
        let user;
        let usage = null;
        try {
            user = await API.get('/users/me', this.app.state.tokens.access);
        } catch (error) {
            console.error('[Profile] Load error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки профиля');
            return;
        }

        this.user = user;
        const telegramState = this._ensureTelegramState();
        if (user.telegram_linked) {
            telegramState.linkCode = null;
            this._stopTelegramLinkPolling();
        } else if (telegramState.linkCode?.expires_at) {
            const expiresAt = new Date(telegramState.linkCode.expires_at).getTime();
            if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
                telegramState.linkCode = null;
            }
        }
        if (!user.email_is_placeholder) {
            telegramState.emailStage = 'idle';
            telegramState.email = '';
        }

        // Usage data is non-critical: the profile still renders without it.
        try {
            usage = await API.get('/users/me/usage', this.app.state.tokens.access);
        } catch (error) {
            console.warn('[Profile] Usage load error:', error);
        }

        container.innerHTML = `
            <div class="profile-page">
                <header class="flex items-start justify-between gap-3 mb-4 pt-1">
                    <div class="min-w-0">
                        <h2 class="text-xl font-bold tracking-tight">Профиль</h2>
                        <p class="text-[11px] text-surface-500 dark:text-zinc-400 mt-0.5">Аккаунт, тариф и настройки</p>
                    </div>
                    <div class="flex items-center gap-2 flex-shrink-0">
                        ${user.is_admin ? `
                        <button type="button" data-action="show-admin" class="profile-top-btn profile-top-btn--accent"
                                aria-label="Открыть админ-панель" title="Админ-панель">
                            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 3l7 3v5c0 4.5-2.9 8.6-7 10-4.1-1.4-7-5.5-7-10V6l7-3z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M9 12l2 2 4-4"/></svg>
                            <span>Админ</span>
                        </button>
                        ` : ''}
                        <button type="button" data-action="logout" class="profile-top-btn profile-top-btn--danger"
                                aria-label="Выйти из аккаунта">
                            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H3"/></svg>
                            <span>Выйти</span>
                        </button>
                    </div>
                </header>

                ${renderAccountCard(user)}

                ${renderTelegramSection(user, telegramState)}

                ${renderPlan(usage)}

                ${renderAnthropometrics(user)}

                ${renderPersonaCard(user)}

                ${renderSettingsCard()}
            </div>
        `;

        this.bindPersonaEvents(container);
        if (telegramState.linkCode?.code) {
            this._startTelegramLinkPolling();
        }
    },
};
