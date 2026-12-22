/**
 * Auth modal: the login/register/forgot-password/verify-code/new-password
 * flow, including its form switching, password strength meter, resend timer
 * and close animation.
 *
 * Methods are mixed into the `Components` singleton, so `this.authForm` and
 * the other sibling renderers resolve exactly as before.
 */
import { escapeHtml } from '../html.js';

export const authComponents = {
    /**
     * Auth Modal component for Login/Register forms.
     * Renders a modal with backdrop, close button, and form switching.
     * Styled to match the AI Synergy modal design.
     */
    authModal(initialMode = 'login', ctx = {}) {
        const labels = {
            login: { label: 'Вход', title: 'Войти' },
            register: { label: 'Регистрация', title: 'Создать дневник' },
            'forgot-password': { label: 'Восстановление', title: 'Восстановить пароль' },
            'verify-code': { label: 'Подтверждение', title: 'Введите код' },
            'new-password': { label: 'Новый пароль', title: 'Новый пароль' },
        };
        const t = labels[initialMode] || labels.login;
        return `
            <div class="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" tabindex="-1">
                <div class="auth-modal__backdrop" data-action="close-auth-modal"></div>
                <!-- NOTE: the panel itself must NOT carry data-action="close-auth-modal".
                     The global click delegate in app.js resolves closest('[data-action]')
                     and would treat every click inside the form (inputs, submit,
                     switch buttons) as a close request, instantly hiding the modal.
                     Only the backdrop and the close (✕) button may close it. -->
                <div class="auth-modal__panel" data-auth-panel>
                    <div class="auth-modal__header">
                        <div class="auth-modal__header-left">
                            <div class="auth-modal__title-group">
                                <h2 id="auth-modal-title" class="auth-modal__title">
                                    <span data-auth-mode-label="${t.label}">${t.title}</span>
                                </h2>
                            </div>
                        </div>
                        <button type="button" class="auth-modal__close" data-action="close-auth-modal" aria-label="Закрыть">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/></svg>
                        </button>
                    </div>
                    <div class="auth-modal__body">
                        <div class="auth-modal__form-container" data-auth-form-container>
                            ${this.authForm(initialMode, ctx)}
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    authForm(mode, ctx = {}) {
        const isLogin = mode === 'login';
        const isRegister = mode === 'register';
        const isForgot = mode === 'forgot-password';
        const isVerify = mode === 'verify-code';
        const isNewPassword = mode === 'new-password';

        const errorBanner = `
            <div class="auth-modal__error hidden" data-auth-error></div>
        `;

        if (isLogin) {
            return `
                <form id="login-form" class="auth-modal__form space-y-2.5" data-auth-mode="login">
                    ${errorBanner}
                    <div class="auth-modal__field-group">
                        <label for="login-email" class="auth-modal__field-label">Email</label>
                        <input type="email" id="login-email" name="email" placeholder="Email" required autocomplete="email" class="auth-modal__input">
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="login-password" class="auth-modal__field-label">Пароль</label>
                        <input type="password" id="login-password" name="password" placeholder="Пароль" required autocomplete="current-password" class="auth-modal__input">
                    </div>
                    <div class="auth-modal__field-group">
                        <button type="button" data-action="switch-auth-mode" data-mode="forgot-password" class="auth-modal__forgot-link">
                            Забыли пароль?
                        </button>
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="register">
                        Зарегистрироваться
                    </button>
                    <button type="submit" form="login-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        Войти
                    </button>
                </div>
            `;
        }

        if (isRegister) {
            return `
                <form id="register-form" class="auth-modal__form space-y-2.5" data-auth-mode="register">
                    ${errorBanner}
                    <div class="auth-modal__field-group">
                        <label for="register-email" class="auth-modal__field-label">Email</label>
                        <input type="email" id="register-email" name="email" placeholder="Email" required autocomplete="email" class="auth-modal__input" value="${escapeHtml(ctx.email || '')}">
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="register-name" class="auth-modal__field-label">Имя</label>
                        <input type="text" id="register-name" name="full_name" placeholder="Имя" autocomplete="name" class="auth-modal__input">
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="register-password" class="auth-modal__field-label">Пароль</label>
                        <input type="password" id="register-password" name="password" placeholder="Пароль" required autocomplete="new-password" class="auth-modal__input" data-auth-password>
                        <div class="auth-modal__password-meter" data-auth-password-meter hidden>
                            <div class="auth-modal__meter-bar">
                                <div class="auth-modal__meter-fill" data-auth-password-fill></div>
                            </div>
                            <div class="auth-modal__meter-meta">
                                <span class="auth-modal__meter-label" data-auth-password-label>Слабый</span>
                                <span class="auth-modal__meter-req">10+ символов, цифры, прописные и строчные буквы, спецсимволы</span>
                            </div>
                        </div>
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="register-password-confirm" class="auth-modal__field-label">Подтвердите пароль</label>
                        <input type="password" id="register-password-confirm" name="password_confirm" placeholder="Подтвердите пароль" required autocomplete="new-password" class="auth-modal__input" data-auth-password-confirm>
                        <div class="auth-modal__match" data-auth-password-match hidden></div>
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="login">
                        Войти
                    </button>
                    <button type="submit" form="register-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        Создать дневник
                    </button>
                </div>
            `;
        }

        if (isForgot) {
            const emailVal = ctx.email || '';
            return `
                <form id="forgot-password-form" class="auth-modal__form space-y-2.5" data-auth-mode="forgot-password">
                    ${errorBanner}
                    <p class="auth-modal__hint text-sm text-surface-600 dark:text-zinc-400">
                        Введите email, и мы пришлём код для восстановления пароля.
                    </p>
                    <div class="auth-modal__field-group">
                        <label for="forgot-email" class="auth-modal__field-label">Email</label>
                        <input type="email" id="forgot-email" name="email" placeholder="Email" required autocomplete="email" class="auth-modal__input" value="${escapeHtml(emailVal)}">
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="login">
                        Назад к входу
                    </button>
                    <button type="submit" form="forgot-password-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        Отправить код
                    </button>
                </div>
            `;
        }

        if (isVerify) {
            const isReset = ctx.purpose === 'reset_password';
            return `
                <form id="verify-code-form" class="auth-modal__form space-y-2.5" data-auth-mode="verify-code" data-auth-purpose="${ctx.purpose || 'register'}">
                    ${errorBanner}
                    <p class="auth-modal__hint text-sm text-surface-600 dark:text-zinc-400">
                        ${isReset ? 'Введите код из письма для восстановления пароля.' : 'Введите код из письма для подтверждения регистрации.'}
                    </p>
                    <div class="auth-modal__code-inputs" data-auth-code-inputs>
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="0">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="1">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="2">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="3">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="4">
                        <input type="text" inputmode="numeric" maxlength="1" class="auth-modal__code-cell" data-auth-code-cell data-index="5">
                    </div>
                    <input type="hidden" name="code" data-auth-code-value>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="${isReset ? 'forgot-password' : 'register'}">
                        Назад
                    </button>
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary auth-modal__resend-btn" data-action="resend-code" data-auth-resend data-resend-purpose="${ctx.purpose || 'register'}">
                        <span class="auth-modal__resend-text">Запросить повторно</span>
                        <span class="auth-modal__resend-timer" data-auth-resend-timer hidden>(30с)</span>
                    </button>
                    <button type="submit" form="verify-code-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary" data-auth-verify-submit>
                        ${isReset ? 'Продолжить' : 'Подтвердить'}
                    </button>
                </div>
            `;
        }

        if (isNewPassword) {
            return `
                <form id="new-password-form" class="auth-modal__form space-y-2.5" data-auth-mode="new-password">
                    ${errorBanner}
                    <div class="auth-modal__field-group">
                        <label for="new-password" class="auth-modal__field-label">Новый пароль</label>
                        <input type="password" id="new-password" name="password" placeholder="Новый пароль" required autocomplete="new-password" class="auth-modal__input" data-auth-password>
                        <div class="auth-modal__password-meter" data-auth-password-meter hidden>
                            <div class="auth-modal__meter-bar">
                                <div class="auth-modal__meter-fill" data-auth-password-fill></div>
                            </div>
                            <div class="auth-modal__meter-meta">
                                <span class="auth-modal__meter-label" data-auth-password-label>Слабый</span>
                                <span class="auth-modal__meter-req">10+ символов, цифры, прописные и строчные буквы, спецсимволы</span>
                            </div>
                        </div>
                    </div>
                    <div class="auth-modal__field-group">
                        <label for="new-password-confirm" class="auth-modal__field-label">Подтвердите пароль</label>
                        <input type="password" id="new-password-confirm" name="password_confirm" placeholder="Подтвердите пароль" required autocomplete="new-password" class="auth-modal__input" data-auth-password-confirm>
                        <div class="auth-modal__match" data-auth-password-match hidden></div>
                    </div>
                </form>
                <div class="auth-modal__footer">
                    <button type="button" class="auth-modal__footer-btn auth-modal__footer-btn--secondary" data-action="switch-auth-mode" data-mode="login">
                        Назад к входу
                    </button>
                    <button type="submit" form="new-password-form" class="auth-modal__footer-btn auth-modal__footer-btn--primary">
                        Сохранить пароль
                    </button>
                </div>
            `;
        }

        return this.authForm('login');
    },

    /**
     * Initialize auth modal event handlers (backdrop click, Escape key, form switching).
     * Should be called after the modal is inserted into the DOM.
     */
    initAuthModal(modalEl, app) {
        // Close on backdrop click — only the backdrop itself closes the modal, and
        // stopPropagation keeps the global click delegate in app.js from
        // re-firing close-auth-modal for the same click.
        modalEl.querySelector('.auth-modal__backdrop')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeAuthModal(modalEl);
        });

        // Close button
        modalEl.querySelectorAll('[data-action="close-auth-modal"]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeAuthModal(modalEl);
            });
        });

        // Escape key
        const escHandler = (e) => {
            if (e.key === 'Escape') this.closeAuthModal(modalEl);
        };
        document.addEventListener('keydown', escHandler);
        modalEl._authEscHandler = escHandler;

        // Event delegation for form switching and form submit
        modalEl.addEventListener('click', (e) => {
            const switchBtn = e.target.closest('[data-action="switch-auth-mode"]');
            if (switchBtn) {
                const newMode = switchBtn.dataset.mode;
                const ctx = modalEl._authCtx || {};
                this._switchAuthForm(modalEl, newMode, ctx);
            }

            const resendBtn = e.target.closest('[data-action="resend-code"]');
            if (resendBtn) {
                e.preventDefault();
                e.stopPropagation();
                const ctx = modalEl._authCtx || {};
                const purpose = resendBtn.dataset.resendPurpose || ctx.purpose || 'register';
                app.Auth.handleResendCode(ctx.email, purpose, app, modalEl);
            }
        });

        // Code input: auto-focus next cell, backspace to previous, auto-submit
        modalEl.addEventListener('input', (e) => {
            const cell = e.target.closest('[data-auth-code-cell]');
            if (!cell) return;
            const cells = Array.from(modalEl.querySelectorAll('[data-auth-code-cell]'));
            const idx = cells.indexOf(cell);
            cell.value = cell.value.replace(/\D/g, '').slice(0, 1);
            if (cell.value && idx < cells.length - 1) {
                cells[idx + 1].focus();
            }
            this._updateCodeValue(modalEl);
            const allFilled = cells.every(c => c.value.length === 1);
            if (allFilled) {
                const submitBtn = modalEl.querySelector('[data-auth-verify-submit]');
                if (submitBtn) submitBtn.click();
            }
        });

        modalEl.addEventListener('keydown', (e) => {
            const cell = e.target.closest('[data-auth-code-cell]');
            if (!cell) return;
            const cells = Array.from(modalEl.querySelectorAll('[data-auth-code-cell]'));
            const idx = cells.indexOf(cell);
            if (e.key === 'Backspace' && !cell.value && idx > 0) {
                cells[idx - 1].focus();
            }
        });

        // Paste: distribute pasted digits across cells
        modalEl.addEventListener('paste', (e) => {
            const cell = e.target.closest('[data-auth-code-cell]');
            if (!cell) return;
            e.preventDefault();
            const paste = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\D/g, '').slice(0, 6);
            if (!paste) return;
            const cells = Array.from(modalEl.querySelectorAll('[data-auth-code-cell]'));
            paste.split('').forEach((d, i) => {
                if (cells[i]) cells[i].value = d;
            });
            this._updateCodeValue(modalEl);
            const allFilled = cells.every(c => c.value.length === 1);
            if (allFilled) {
                const submitBtn = modalEl.querySelector('[data-auth-verify-submit]');
                if (submitBtn) submitBtn.click();
            }
        });

        // Submit is handled once by the document-level listener in app.js.
        // Binding it here too made every auth form fire twice: the first
        // request succeeded and the second (same one-time code) failed.

        // Lock body scroll
        modalEl._bodyWasLocked = document.body.classList.contains('overflow-hidden');
        document.body.classList.add('overflow-hidden');

        // Interactive password strength meter (registration and new-password).
        this.initPasswordStrength(modalEl);
    },

    /**
     * Live password strength meter for the registration form. Reads the
     * `data-auth-password` input, scores it against the requirements (10+
     * chars, lowercase, uppercase, digit, symbol) and paints the meter bar +
     * label. Also compares the confirmation field and shows a match hint.
     */
    initPasswordStrength(modalEl) {
        const passwordInput = modalEl.querySelector('[data-auth-password]');
        const confirmInput = modalEl.querySelector('[data-auth-password-confirm]');
        const meter = modalEl.querySelector('[data-auth-password-meter]');
        const fill = modalEl.querySelector('[data-auth-password-fill]');
        const label = modalEl.querySelector('[data-auth-password-label]');
        const matchEl = modalEl.querySelector('[data-auth-password-match]');
        if (!passwordInput || !meter || !fill || !label) return;

        const scorePassword = (pw) => {
            if (!pw) return { score: 0, checks: {} };
            const checks = {
                len10: pw.length >= 10,
                lower: /[a-z]/.test(pw),
                upper: /[A-Z]/.test(pw),
                digit: /\d/.test(pw),
                symbol: /[^A-Za-z0-9]/.test(pw),
            };
            const score = Object.values(checks).filter(Boolean).length;
            return { score, checks };
        };

        const render = () => {
            const pw = passwordInput.value || '';
            const { score, checks } = scorePassword(pw);
            const hasAny = pw.length > 0;
            meter.hidden = !hasAny;

            if (!hasAny) {
                fill.style.width = '0%';
                fill.className = 'auth-modal__meter-fill';
                label.textContent = 'Слабый';
                label.className = 'auth-modal__meter-label';
                if (matchEl) matchEl.hidden = true;
                return;
            }

            const levels = [
                { key: 0, pct: '20%', color: 'bg-red-500', text: 'Слабый', cls: 'text-red-500' },
                { key: 1, pct: '40%', color: 'bg-orange-500', text: 'Низкий', cls: 'text-orange-500' },
                { key: 2, pct: '60%', color: 'bg-amber-500', text: 'Средний', cls: 'text-amber-500' },
                { key: 3, pct: '80%', color: 'bg-lime-500', text: 'Хороший', cls: 'text-lime-500' },
                { key: 4, pct: '100%', color: 'bg-emerald-500', text: 'Надежный', cls: 'text-emerald-500' },
            ];
            const level = levels[Math.min(score, levels.length - 1)];
            fill.style.width = level.pct;
            fill.className = `auth-modal__meter-fill ${level.color}`;
            label.textContent = level.text;
            label.className = `auth-modal__meter-label ${level.cls}`;

            if (confirmInput && matchEl) {
                const confirm = confirmInput.value || '';
                if (confirm.length > 0) {
                    matchEl.hidden = false;
                    const matched = confirm === pw;
                    matchEl.textContent = matched ? 'Пароли совпадают' : 'Пароли не совпадают';
                    matchEl.className = `auth-modal__match ${matched ? 'text-emerald-500' : 'text-red-500'}`;
                } else {
                    matchEl.hidden = true;
                }
            }
        };

        passwordInput.addEventListener('input', render);
        if (confirmInput) confirmInput.addEventListener('input', render);
        render();
    },

    /**
     * Switch the auth modal to a new form mode, preserving context (email,
     * purpose) and updating the title. Re-initialises mode-specific widgets
     * (password strength, code input focus, resend timer).
     */
    _switchAuthForm(modalEl, mode, ctx = {}) {
        modalEl._authCtx = ctx;
        const container = modalEl.querySelector('[data-auth-form-container]');
        const titleLabel = modalEl.querySelector('[data-auth-mode-label]');
        if (!container) return;
        container.innerHTML = this.authForm(mode, ctx);
        if (titleLabel) {
            const labels = {
                login: { label: 'Вход', title: 'Войти' },
                register: { label: 'Регистрация', title: 'Создать дневник' },
                'forgot-password': { label: 'Восстановление', title: 'Восстановить пароль' },
                'verify-code': { label: 'Подтверждение', title: 'Введите код' },
                'new-password': { label: 'Новый пароль', title: 'Новый пароль' },
            };
            const t = labels[mode] || labels.login;
            titleLabel.dataset.authModeLabel = t.label;
            titleLabel.textContent = t.title;
        }
        if (mode === 'verify-code') {
            this.initResendTimer(modalEl);
            const firstCell = modalEl.querySelector('[data-auth-code-cell]');
            if (firstCell) firstCell.focus();
        }
        this.initPasswordStrength(modalEl);
    },

    /**
     * Reassemble the 6-digit code from individual cells into the hidden
     * input so it can be submitted with the form.
     */
    _updateCodeValue(modalEl) {
        const cells = modalEl.querySelectorAll('[data-auth-code-cell]');
        const code = Array.from(cells).map(c => c.value).join('');
        const hidden = modalEl.querySelector('[data-auth-code-value]');
        if (hidden) hidden.value = code;
    },

    /**
     * Start (or restart) the 30-second resend-code countdown timer.
     * Disables the resend button until it reaches zero.
     */
    initResendTimer(modalEl) {
        const btn = modalEl.querySelector('[data-auth-resend]');
        const timerSpan = modalEl.querySelector('[data-auth-resend-timer]');
        const textSpan = modalEl.querySelector('.auth-modal__resend-text');
        if (!btn) return;
        btn.disabled = true;
        let seconds = 30;
        const tick = () => {
            if (timerSpan) {
                timerSpan.hidden = false;
                timerSpan.textContent = `(${seconds}с)`;
            }
            seconds--;
            if (seconds <= 0) {
                btn.disabled = false;
                if (timerSpan) timerSpan.hidden = true;
                if (textSpan) textSpan.textContent = 'Запросить код повторно';
                return;
            }
            setTimeout(tick, 1000);
        };
        tick();
    },

    closeAuthModal(modalEl) {
        if (!modalEl) return Promise.resolve();

        // Remove Escape handler
        if (modalEl._authEscHandler) {
            document.removeEventListener('keydown', modalEl._authEscHandler);
            delete modalEl._authEscHandler;
        }

        // Restore body scroll
        if (!modalEl._bodyWasLocked) document.body.classList.remove('overflow-hidden');

        // Animate out
        const panel = modalEl.querySelector('[data-auth-panel]');
        const backdrop = modalEl.querySelector('.auth-modal__backdrop');
        if (panel) {
            panel.classList.add('scale-95', 'opacity-0');
            panel.style.transformOrigin = 'center bottom';
        }
        if (backdrop) backdrop.classList.add('opacity-0');

        return new Promise(resolve => {
            setTimeout(() => {
                modalEl.remove();
                resolve();
            }, 200);
        });
    },
};
