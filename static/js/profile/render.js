/**
 * Profile page render: loads the user and usage, then assembles the account
 * card, the anthropometrics block, the AI style summary, the plan and the
 * settings card (appearance, password, support) in that order.
 *
 * Telegram linking is hidden for now: the section stays implemented in
 * ./telegram.js and can be brought back by flipping the flag below.
 *
 * Methods are mixed into the `Profile` singleton, so `this.app` and the sibling
 * handlers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { renderAccountCard, renderAnthropometrics, renderPersonaCard, renderPlan, renderSettingsCard } from './helpers.js';
import { renderTelegramSection } from './telegram.js';

const SHOW_TELEGRAM_SECTION = false;

export const renderMethods = {
    async render(container, app) {
        this.app = app;
        // renderPage() bumps this token on every navigation: a slow profile
        // response must not paint over a page the user already switched to.
        const renderToken = app._renderToken;
        const isStale = () => Number.isFinite(renderToken) && app._renderToken !== renderToken;

        let user;
        let usage = null;
        try {
            user = await API.get('/users/me', this.app.state.tokens.access);
        } catch (error) {
            if (isStale()) return;
            console.error('[Profile] Load error:', error);
            container.innerHTML = Components.errorState('Ошибка загрузки профиля');
            return;
        }
        if (isStale()) return;

        this.user = user;
        let telegramState = null;
        if (SHOW_TELEGRAM_SECTION) {
            telegramState = this._ensureTelegramState();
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
        }

        // Usage data is non-critical: the profile still renders without it.
        try {
            usage = await API.get('/users/me/usage', this.app.state.tokens.access);
        } catch (error) {
            console.warn('[Profile] Usage load error:', error);
        }
        if (isStale()) return;

        container.innerHTML = `
            <div class="profile-page">
                <header class="profile-head">
                    <div class="min-w-0">
                        <h2 class="profile-head__title">Профиль</h2>
                        <p class="profile-head__sub">Аккаунт, тариф и настройки</p>
                    </div>
                    <div class="profile-head__actions">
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

                ${renderAnthropometrics(user)}

                ${renderPersonaCard(user)}

                ${renderPlan(usage)}

                ${SHOW_TELEGRAM_SECTION ? renderTelegramSection(user, telegramState) : ''}

                ${renderSettingsCard()}
            </div>
        `;

        this.bindPersonaEvents(container);
        if (SHOW_TELEGRAM_SECTION && telegramState?.linkCode?.code) {
            this._startTelegramLinkPolling();
        }
    },
};
