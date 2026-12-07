/**
 * Admin stats: the counters shown in the header cards.
 *
 * Methods are mixed into the `Admin` singleton, so `this.app` and `this.container`
 * resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';

export const statsMethods = {
    async loadStats() {
        try {
            const stats = await API.get('/admin/stats', this.app.state.tokens.access);
            const statsEl = this.container.querySelector('#admin-stats');
            if (!statsEl) return;
            statsEl.innerHTML = `
                <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div class="glass rounded-2xl p-4">
                        <p class="text-xs text-surface-500 dark:text-surface-400 font-medium uppercase tracking-wider">Всего пользователей</p>
                        <p class="text-2xl font-bold text-surface-900 dark:text-zinc-100 mt-1">${stats.total_users}</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">Активных: ${stats.active_users}</p>
                    </div>
                    <div class="glass rounded-2xl p-4">
                        <p class="text-xs text-surface-500 dark:text-surface-400 font-medium uppercase tracking-wider">Тренировок</p>
                        <p class="text-2xl font-bold text-surface-900 dark:text-zinc-100 mt-1">${stats.total_workouts}</p>
                        <p class="text-xs text-surface-500 dark:text-surface-400 mt-1">Сегодня: ${stats.active_today}</p>
                    </div>
                    <div class="glass rounded-2xl p-4">
                        <p class="text-xs text-surface-500 dark:text-surface-400 font-medium uppercase tracking-wider">Приёмов пищи</p>
                        <p class="text-2xl font-bold text-surface-900 dark:text-zinc-100 mt-1">${stats.total_meals}</p>
                    </div>
                    <div class="glass rounded-2xl p-4">
                        <p class="text-xs text-surface-500 dark:text-surface-400 font-medium uppercase tracking-wider">Ошибок ИИ</p>
                        <p class="text-2xl font-bold text-surface-900 dark:text-zinc-100 mt-1">${stats.ai_error_rate}%</p>
                    </div>
                </div>
            `;
        } catch (error) {
            console.error('[Admin] Stats load error:', error);
            this.container.querySelector('#admin-stats').innerHTML = Components.errorState('Ошибка загрузки статистики');
        }
    },
};
