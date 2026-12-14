/**
 * Admin stats: the KPI cards and the small insight strip in the header.
 *
 * The values come from `GET /admin/stats`, which also carries the 14-day series
 * used by the sparklines. Every label is intentionally explicit about its
 * period so "Тренировок" cannot be mistaken for "тренировок сегодня".
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { AdminIcons, renderSparkline } from './icons.js';

const number = (value) => Number(value || 0).toLocaleString('ru-RU');
const percent = (value) => `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;

const statsSkeleton = () => `
    <div class="admin-stat-grid" aria-hidden="true">
        ${[0, 1, 2, 3].map(() => `
            <div class="admin-stat admin-stat--skeleton">
                <div class="admin-stat__top">
                    <span class="admin-skeleton" style="width:60%;height:10px"></span>
                    <span class="admin-skeleton" style="width:28px;height:28px;border-radius:9px"></span>
                </div>
                <span class="admin-skeleton" style="width:48%;height:26px;margin-top:5px"></span>
                <span class="admin-skeleton" style="width:75%;height:10px;margin-top:4px"></span>
                <span class="admin-skeleton" style="width:100%;height:26px;margin-top:auto"></span>
            </div>
        `).join('')}
    </div>
`;

export const statsMethods = {
    async loadStats() {
        const statsEl = this.container?.querySelector('#admin-stats');
        if (!statsEl) return;
        if (!this.state.stats) statsEl.innerHTML = statsSkeleton();

        try {
            const stats = await API.get('/admin/stats', this.app.state.tokens.access);
            this.state.stats = stats;
            this.updateTabCounts(stats);
            this.setUpdatedLabel();
            statsEl.innerHTML = this.renderStats(stats);
        } catch (error) {
            console.error('[Admin] Stats load error:', error);
            statsEl.innerHTML = Components.errorState('Не удалось загрузить статистику');
        }
    },

    renderStats(stats) {
        const series = Array.isArray(stats.series) ? stats.series : [];
        const usersSpark = series.map((point) => point.new_users);
        const workoutsSpark = series.map((point) => point.completed_workouts);
        const mealsSpark = series.map((point) => point.meals);
        const aiRate = Number(stats.ai_success_rate || 0);
        const aiDanger = aiRate < 80;
        const feedbackUnresolved = Number(stats.feedback_unresolved || 0);

        const card = ({ label, value, meta, icon, tone = '', spark = '', foot = '' }) => `
            <article class="admin-stat ${tone ? `admin-stat--${tone}` : ''}">
                <div class="admin-stat__top">
                    <p class="admin-stat__label">${label}</p>
                    <span class="admin-stat__icon">${icon}</span>
                </div>
                <p class="admin-stat__value">${value}</p>
                <p class="admin-stat__meta">${meta}</p>
                ${foot || spark}
            </article>
        `;

        const proPercent = Math.max(0, Math.min(100, Number(stats.premium_conversion || 0)));
        const proBar = `
            <div class="admin-stat__bar" title="Доля PRO: ${percent(stats.premium_conversion)}">
                <span style="width:${proPercent}%"></span>
            </div>
        `;

        return `
            <div class="admin-stat-grid">
                ${card({
                    label: 'Пользователи',
                    value: number(stats.total_users),
                    meta: `Активных: <strong>${number(stats.active_users)}</strong> · +${number(stats.new_users_7d)} за 7 дней`,
                    icon: AdminIcons.users,
                    spark: renderSparkline(usersSpark),
                })}
                ${card({
                    label: 'PRO',
                    value: number(stats.premium_users),
                    meta: `${percent(stats.premium_conversion)} конверсия · ${number(stats.premium_expiring_7d)} истекают за 7 дней`,
                    icon: AdminIcons.shield,
                    tone: stats.premium_expiring_7d > 0 ? 'warning' : '',
                    foot: proBar,
                })}
                ${card({
                    label: 'Тренировки',
                    value: number(stats.completed_workouts),
                    meta: `Завершено всего · <strong>${number(stats.completed_workouts_7d)}</strong> за 7 дней · ${number(stats.active_workouts)} идут сейчас`,
                    icon: AdminIcons.workout,
                    spark: renderSparkline(workoutsSpark),
                })}
                ${card({
                    label: 'Питание',
                    value: number(stats.total_meals),
                    meta: `Приёмов пищи · <strong>${number(stats.meals_7d)}</strong> за 7 дней · ${number(stats.meals_today)} сегодня`,
                    icon: AdminIcons.meal,
                    spark: renderSparkline(mealsSpark),
                })}
            </div>

            <div class="admin-insight-grid" style="margin-top:10px">
                <div class="admin-insight">
                    <span class="admin-insight__label">Новые сегодня</span>
                    <span class="admin-insight__value">+${number(stats.new_users_today)}</span>
                </div>
                <div class="admin-insight">
                    <span class="admin-insight__label">Активны сегодня</span>
                    <span class="admin-insight__value">${number(stats.active_users_today)}</span>
                </div>
                <div class="admin-insight">
                    <span class="admin-insight__label">Успешность ИИ</span>
                    <span class="admin-insight__value" style="color:${aiDanger ? 'var(--a-danger)' : 'var(--a-accent)'}">
                        ${percent(aiRate)}
                    </span>
                </div>
                <div class="admin-insight">
                    <span class="admin-insight__label">Без ответа</span>
                    <span class="admin-insight__value" style="color:${feedbackUnresolved ? 'var(--a-warning)' : 'var(--a-ink)'}">
                        ${number(feedbackUnresolved)}
                    </span>
                </div>
            </div>
        `;
    },
};
