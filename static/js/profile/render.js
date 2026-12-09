/**
 * Profile page render: loads the user and usage, then assembles the theme
 * switcher, the plan card, the persona card and the anthropometrics block.
 *
 * Methods are mixed into the `Profile` singleton, so `this.app` and the sibling
 * handlers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components, escapeHtml } from '../components.js';
import { renderAnthropometrics, renderPersonaCard, renderPlan, renderThemeSwitcher } from './helpers.js';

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

        // Usage data is non-critical: the profile still renders without it.
        try {
            usage = await API.get('/users/me/usage', this.app.state.tokens.access);
        } catch (error) {
            console.warn('[Profile] Usage load error:', error);
        }

        container.innerHTML = `
            <div class="p-4">
                <div class="flex justify-between items-center mb-6">
                    <h2 class="text-xl font-bold">Профиль</h2>
                    <button data-action="logout"
                            class="text-red-500 text-sm font-medium">
                        Выйти
                    </button>
                </div>

                ${renderThemeSwitcher()}

                ${user.is_admin ? `
                <div class="glass rounded-2xl p-4 mb-4">
                    <h3 class="font-semibold mb-3">Панель управления</h3>
                    <button type="button" data-action="show-admin"
                            class="w-full py-3 rounded-xl bg-lime-500 hover:bg-lime-400 text-zinc-950 font-semibold text-sm transition-all btn-press">
                        Админ-панель
                    </button>
                </div>
                ` : ''}

                <div class="glass rounded-2xl p-4 mb-4">
                    <h3 class="font-semibold mb-3">Данные пользователя</h3>
                    <p class="text-sm text-surface-600 dark:text-zinc-300 mb-1">
                        <span class="text-surface-500">Email:</span> ${escapeHtml(user.email)}
                    </p>
                    <p class="text-sm text-surface-600 dark:text-zinc-300 mb-1">
                        <span class="text-surface-500">Имя:</span> ${escapeHtml(user.full_name || '—')}
                    </p>
                    <p class="text-sm text-surface-600 dark:text-zinc-300">
                        <span class="text-surface-500">Роль:</span> ${user.is_admin ? 'admin' : (user.role || 'user')}
                    </p>
                    <button type="button" data-action="change-password"
                            class="w-full mt-3 py-2.5 px-4 rounded-xl glass border border-surface-200/70 dark:border-white/10 text-sm font-medium hover:bg-surface-100 dark:hover:bg-white/5 transition-all text-surface-900 dark:text-white flex items-center justify-center">
                        Сменить пароль
                    </button>
                </div>

                ${renderPlan(usage)}

                ${renderAnthropometrics(user)}

                ${renderPersonaCard(user)}

                <div class="text-xs text-surface-400 text-center">
                    Зарегистрирован: ${user.created_at ? new Date(user.created_at).toLocaleDateString('ru-RU') : '—'}
                </div>
            </div>
        `;

        this.bindPersonaEvents(container);
    },
};
