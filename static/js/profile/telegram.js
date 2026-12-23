/**
 * Profile "Telegram" section: link status, one-time deep-link code for email
 * accounts, and adding email + password to a Telegram-created account.
 *
 * Rendering is pure and driven by `Profile.user` / `Profile._telegramState`,
 * so the section can be replaced in place after every action without
 * re-rendering the whole profile page.
 */
import { API } from '../api.js';
import { Components, escapeHtml } from '../components.js';
import { Telegram } from '../telegram.js';

const LINK_POLL_INTERVAL_MS = 4000;

function renderStatusBadge(user) {
    const linked = Boolean(user?.telegram_linked);
    return `
        <span class="profile-telegram-status ${linked ? 'profile-telegram-status--linked' : 'profile-telegram-status--idle'}">
            ${linked ? 'Привязан' : 'Не привязан'}
        </span>
    `;
}

function renderTelegramHeader(user) {
    return `
        <div class="flex items-center gap-2.5 mb-3">
            <span class="profile-icon" aria-hidden="true">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M21 4L3 11l7 3 3 7 8-17z"/>
                </svg>
            </span>
            <div class="min-w-0 flex-1">
                <h3 id="profile-telegram-title" class="font-semibold leading-tight">Telegram</h3>
                <p class="text-[11px] text-surface-500 dark:text-surface-400">Вход через Mini App и привязка аккаунта</p>
            </div>
            ${renderStatusBadge(user)}
        </div>
    `;
}

function renderLinkCodeBox(state) {
    const link = state.linkCode;
    if (!link?.code) return '';
    const deepLink = String(link.deep_link || '').trim();
    return `
        <div class="profile-telegram-block">
            <span class="profile-telegram-label">Код привязки</span>
            <div class="profile-telegram-code-row">
                <code class="profile-telegram-code">${escapeHtml(link.code)}</code>
                <button type="button" data-action="telegram-copy-link-code" class="profile-telegram-copy">
                    Скопировать
                </button>
            </div>
            <p class="profile-telegram-hint">
                Откройте бота InspectorAI, нажмите кнопку «Привязать Telegram» — аккаунт привяжется автоматически.
                Код действует 10 минут.
            </p>
            ${deepLink ? `
            <a href="${escapeHtml(deepLink)}" target="_blank" rel="noopener noreferrer"
               class="profile-telegram-btn profile-telegram-btn--primary">
                Открыть бота в Telegram
            </a>
            ` : `
            <p class="profile-telegram-error">Ссылка на бота не настроена. Попробуйте позже или обратитесь в поддержку.</p>
            `}
            <button type="button" data-action="telegram-create-link-code" class="profile-telegram-btn profile-telegram-btn--secondary">
                Сгенерировать новый код
            </button>
        </div>
    `;
}

function renderLinkIdle() {
    return `
        <div class="profile-telegram-block">
            <p class="profile-telegram-text">
                Привяжите Telegram, чтобы открывать MyLofi из бота InspectorAI без ввода пароля.
                Данные сайта и Mini App общие.
            </p>
            <button type="button" data-action="telegram-create-link-code" class="profile-telegram-btn profile-telegram-btn--primary">
                Привязать Telegram
            </button>
        </div>
    `;
}

function renderLinkedEmailUser() {
    return `
        <div class="profile-telegram-block">
            <p class="profile-telegram-text">
                Вы можете входить в MyLofi и через Telegram, и по email с паролем.
            </p>
            <button type="button" data-action="telegram-unlink" class="profile-telegram-btn profile-telegram-btn--danger">
                Отвязать Telegram
            </button>
        </div>
    `;
}

function renderTelegramEmailForm(state) {
    if (state.emailStage === 'code' && state.email) {
        return `
            <div class="profile-telegram-block">
                <p class="profile-telegram-text">
                    Мы отправили 6-значный код на <span class="font-medium text-surface-800 dark:text-zinc-100">${escapeHtml(state.email)}</span>.
                </p>
                <form id="telegram-email-confirm-form" class="profile-telegram-form" novalidate>
                    <label for="telegram-email-code" class="profile-telegram-label">Код из письма</label>
                    <input id="telegram-email-code" name="code" type="text" inputmode="numeric"
                           autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" placeholder="123456"
                           required class="glass-input profile-telegram-input profile-telegram-code-input">
                    <button type="submit" class="profile-telegram-btn profile-telegram-btn--primary">
                        Подтвердить email
                    </button>
                    <button type="button" data-action="telegram-email-reset" class="profile-telegram-btn profile-telegram-btn--secondary">
                        Изменить email
                    </button>
                </form>
            </div>
        `;
    }

    return `
        <div class="profile-telegram-block">
            <p class="profile-telegram-text">
                Аккаунт создан через Telegram. Добавьте email и пароль, чтобы входить на сайт и в PWA
                с тем же аккаунтом. Telegram останется привязан.
            </p>
            <form id="telegram-email-form" class="profile-telegram-form" novalidate>
                <label for="telegram-email-input" class="profile-telegram-label">Email</label>
                <input id="telegram-email-input" name="email" type="email" autocomplete="email"
                       value="${escapeHtml(state.email || '')}" placeholder="you@email.com"
                       required class="glass-input profile-telegram-input">
                <label for="telegram-email-password" class="profile-telegram-label">Пароль</label>
                <input id="telegram-email-password" name="password" type="password" autocomplete="new-password"
                       minlength="8" placeholder="Минимум 8 символов"
                       required class="glass-input profile-telegram-input">
                <button type="submit" class="profile-telegram-btn profile-telegram-btn--primary">
                    Получить код на email
                </button>
                <p class="profile-telegram-hint">
                    Код придёт на указанный email. После подтверждения вход по email и паролю станет доступен на сайте.
                </p>
            </form>
        </div>
    `;
}

export function renderTelegramSection(user, state = {}) {
    let content;
    if (user?.email_is_placeholder) {
        content = renderTelegramEmailForm(state);
    } else if (user?.telegram_linked) {
        content = renderLinkedEmailUser();
    } else if (state.linkCode?.code) {
        content = renderLinkCodeBox(state);
    } else {
        content = renderLinkIdle();
    }

    return `
        <section id="profile-telegram-section" class="glass profile-card rounded-2xl p-4 mb-4"
                 aria-labelledby="profile-telegram-title">
            ${renderTelegramHeader(user)}
            ${content}
        </section>
    `;
}

export const telegramMethods = {
    _ensureTelegramState() {
        if (!this._telegramState) {
            this._telegramState = {
                linkCode: null,
                emailStage: 'idle',
                email: '',
            };
        }
        return this._telegramState;
    },

    _refreshTelegramSection() {
        const state = this._ensureTelegramState();
        const current = document.getElementById('profile-telegram-section');
        if (!current) return null;
        const user = this.user || this.app?.state?.user || {};
        const wrapper = document.createElement('div');
        wrapper.innerHTML = renderTelegramSection(user, state);
        const next = wrapper.firstElementChild;
        if (!next) return null;
        current.replaceWith(next);
        return next;
    },

    _stopTelegramLinkPolling() {
        if (this._telegramPollTimer) {
            clearInterval(this._telegramPollTimer);
            this._telegramPollTimer = null;
        }
    },

    _startTelegramLinkPolling() {
        this._stopTelegramLinkPolling();
        const state = this._ensureTelegramState();
        const link = state.linkCode;
        if (!link?.code) return;
        const code = link.code;
        const expiresAt = link.expires_at ? new Date(link.expires_at).getTime() : NaN;

        this._telegramPollTimer = setInterval(async () => {
            const current = this._ensureTelegramState().linkCode;
            if (!current || current.code !== code) {
                this._stopTelegramLinkPolling();
                return;
            }
            if (!document.getElementById('profile-telegram-section')) {
                this._stopTelegramLinkPolling();
                return;
            }
            if (Number.isFinite(expiresAt) && Date.now() >= expiresAt) {
                this._stopTelegramLinkPolling();
                this._telegramState.linkCode = null;
                this._refreshTelegramSection();
                this.app?.showToast('Код привязки истёк — сгенерируйте новый', 'info');
                return;
            }
            try {
                const user = await API.getFresh('/users/me', this.app?.state?.tokens?.access);
                if (!user?.telegram_linked) return;
                this._stopTelegramLinkPolling();
                this._telegramState.linkCode = null;
                this.user = user;
                if (this.app) {
                    this.app.state.user = user;
                    this.app.saveTokens();
                }
                this._refreshTelegramSection();
                this.app?.showToast('Telegram привязан к аккаунту', 'success');
            } catch (error) {
                // Transient polling failure: the next tick tries again.
            }
        }, LINK_POLL_INTERVAL_MS);
    },

    async createTelegramLinkCode() {
        if (this._telegramBusy) return;
        this._telegramBusy = true;
        try {
            const result = await API.postImmediate(
                '/users/me/telegram/link-code',
                {},
                this.app.state.tokens.access
            );
            const state = this._ensureTelegramState();
            state.linkCode = result;
            this._refreshTelegramSection();
            this._startTelegramLinkPolling();
            this.app.showToast('Код привязки готов', 'success');
        } catch (error) {
            this.app.showToast(
                Telegram.errorMessage(error, 'Не удалось создать код привязки'),
                'error'
            );
            if (Telegram.errorCode(error) === 'telegram_already_linked') {
                this.app._lastViewRefreshAt = 0;
                this.app.refreshCurrentView();
            }
        } finally {
            this._telegramBusy = false;
        }
    },

    async copyTelegramLinkCode() {
        const code = this._ensureTelegramState().linkCode?.code;
        if (!code) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(code);
                this.app.showToast('Код скопирован', 'success');
                return;
            }
        } catch (error) {
            // Clipboard permission denied: fall back to selecting the code.
        }
        const el = document.querySelector('.profile-telegram-code');
        if (el && window.getSelection && document.createRange) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            this.app.showToast('Код выделен — скопируйте его вручную', 'info');
            return;
        }
        this.app.showToast('Не удалось скопировать код', 'error');
    },

    async unlinkTelegram() {
        if (this._telegramBusy) return;
        const confirmed = await Components.confirmModal({
            title: 'Отвязать Telegram?',
            message: 'Вы больше не сможете входить в MyLofi через бота, но вход по email и паролю продолжит работать.',
            confirmText: 'Отвязать',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white font-semibold',
            cancelText: 'Отмена',
        });
        if (!confirmed) return;

        this._telegramBusy = true;
        try {
            const user = await API.deleteImmediate('/users/me/telegram', this.app.state.tokens.access);
            if (user) {
                this.user = user;
                this.app.state.user = user;
                this.app.saveTokens();
            }
            this._stopTelegramLinkPolling();
            this._ensureTelegramState().linkCode = null;
            this._refreshTelegramSection();
            this.app.showToast('Telegram отвязан', 'success');
        } catch (error) {
            this.app.showToast(
                Telegram.errorMessage(error, 'Не удалось отвязать Telegram'),
                'error'
            );
        } finally {
            this._telegramBusy = false;
        }
    },

    resetTelegramEmailForm() {
        const state = this._ensureTelegramState();
        state.emailStage = 'idle';
        this._refreshTelegramSection();
    },

    async handleTelegramEmailRequest(event, app) {
        event.preventDefault();
        if (this._telegramBusy) return;
        const form = event.target;
        const email = String(form.querySelector('[name="email"]')?.value || '').trim().toLowerCase();
        const password = String(form.querySelector('[name="password"]')?.value || '');
        const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        if (!emailValid) {
            this.app.showToast('Введите корректный email', 'error');
            return;
        }
        if (password.length < 8) {
            this.app.showToast('Пароль должен быть не короче 8 символов', 'error');
            return;
        }

        this._telegramBusy = true;
        const button = form.querySelector('button[type="submit"]');
        if (button) {
            button.disabled = true;
            button.classList.add('opacity-60', 'pointer-events-none');
        }
        try {
            await API.postImmediate(
                '/users/me/email/request-code',
                { email, password },
                this.app.state.tokens.access
            );
            const state = this._ensureTelegramState();
            state.email = email;
            state.emailStage = 'code';
            this._refreshTelegramSection();
            this.app.showToast('Код подтверждения отправлен на email', 'success');
            setTimeout(() => document.getElementById('telegram-email-code')?.focus(), 0);
        } catch (error) {
            this.app.showToast(
                Telegram.errorMessage(error, 'Не удалось отправить код'),
                'error'
            );
            if (button) {
                button.disabled = false;
                button.classList.remove('opacity-60', 'pointer-events-none');
            }
        } finally {
            this._telegramBusy = false;
        }
    },

    async handleTelegramEmailConfirm(event, app) {
        event.preventDefault();
        if (this._telegramBusy) return;
        const form = event.target;
        const code = String(form.querySelector('[name="code"]')?.value || '').trim();
        const state = this._ensureTelegramState();
        const email = state.email;
        if (!email) {
            this.app.showToast('Сначала запросите код подтверждения', 'error');
            return;
        }
        if (!/^\d{6}$/.test(code)) {
            this.app.showToast('Введите 6-значный код из письма', 'error');
            return;
        }

        this._telegramBusy = true;
        const button = form.querySelector('button[type="submit"]');
        if (button) {
            button.disabled = true;
            button.classList.add('opacity-60', 'pointer-events-none');
        }
        try {
            const user = await API.postImmediate(
                '/users/me/email/confirm',
                { email, code },
                this.app.state.tokens.access
            );
            if (user) {
                this.user = user;
                this.app.state.user = user;
                this.app.saveTokens();
            }
            state.emailStage = 'idle';
            state.email = '';
            this._refreshTelegramSection();
            this.app.showToast('Email и пароль добавлены — теперь можно входить на сайте', 'success');
            // Refresh the account card (it shows the old placeholder email).
            this.app._lastViewRefreshAt = 0;
            this.app.refreshCurrentView();
        } catch (error) {
            const reason = Telegram.errorCode(error);
            if (['code_expired', 'code_not_found'].includes(reason)) {
                state.emailStage = 'idle';
                this._refreshTelegramSection();
            } else if (button) {
                button.disabled = false;
                button.classList.remove('opacity-60', 'pointer-events-none');
            }
            this.app.showToast(
                Telegram.errorMessage(error, 'Не удалось подтвердить email'),
                'error'
            );
        } finally {
            this._telegramBusy = false;
        }
    },
};
