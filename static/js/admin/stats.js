/**
 * Admin stats: the KPI cards, the insight strip and the AI spotlight card.
 *
 * The values come from `GET /admin/stats`, which also carries the 14-day series
 * used by the sparklines and the compact AI highlights (top meal model,
 * average meal wait, errors today).
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';
import { AdminIcons, renderSparkline } from './icons.js';
import { formatSeconds, number, percent } from './format.js';

const statsSkeleton = () => `
    <div class="admin-stats-skeleton" aria-hidden="true">
        <div class="admin-stat-grid">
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
        <div class="admin-insight-grid">
            ${[0, 1, 2, 3, 4, 5].map(() => `
                <div class="admin-insight"><span class="admin-skeleton" style="width:100%;height:14px"></span></div>
            `).join('')}
        </div>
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
        const aiDanger = aiRate < 80 && aiRate > 0;
        const feedbackUnresolved = Number(stats.feedback_unresolved || 0);
        const errorsToday = Number(stats.errors_today || 0);
        const waitSeconds = Number(stats.meal_avg_wait_seconds || 0);
        const topModel = stats.meal_top_model || null;
        const waitLabel = topModel || waitSeconds > 0 ? formatSeconds(waitSeconds) : '—';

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

        const insight = (label, value, tone = '') => `
            <div class="admin-insight ${tone ? `admin-insight--${tone}` : ''}">
                <span class="admin-insight__label">${label}</span>
                <span class="admin-insight__value">${value}</span>
            </div>
        `;

        return `
            <div class="admin-stats-skeleton">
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
                        tone: stats.premium_expiring_7d > 0 ? 'warning' : 'amber',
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

                <div class="admin-insight-grid">
                    ${insight('Новые сегодня', `+${number(stats.new_users_today)}`)}
                    ${insight('Активны сегодня', number(stats.active_users_today))}
                    ${insight('Успешность ИИ', percent(aiRate), aiDanger ? 'danger' : (aiRate > 0 ? 'good' : ''))}
                    ${insight('Ожидание еды', waitLabel)}
                    ${insight('Ошибки сегодня', number(errorsToday), errorsToday > 0 ? 'danger' : '')}
                    ${insight('Без ответа', number(feedbackUnresolved), feedbackUnresolved > 0 ? 'warning' : '')}
                </div>

                <section class="admin-ai-spotlight" aria-label="Сводка по ИИ за 7 дней">
                    <span class="admin-ai-spotlight__icon" aria-hidden="true">${AdminIcons.ai}</span>
                    <div class="admin-ai-spotlight__body">
                        <p class="admin-ai-spotlight__eyebrow">ИИ за 7 дней</p>
                        ${topModel ? `
                            <p class="admin-ai-spotlight__title">
                                Еду чаще всего анализирует <code class="admin-model-chip">${escapeHtml(topModel)}</code>
                            </p>
                            <p class="admin-ai-spotlight__meta">
                                Среднее ожидание ответа: <strong>${escapeHtml(waitLabel)}</strong>
                                · успешных ответов ИИ: <strong>${percent(aiRate)}</strong>
                                · вызовов сегодня: <strong>${number(stats.ai_calls_today)}</strong>
                            </p>
                        ` : waitSeconds > 0 ? `
                            <p class="admin-ai-spotlight__title">Пока ни одна модель не ответила на анализ еды</p>
                            <p class="admin-ai-spotlight__meta">
                                Среднее ожидание ответа: <strong>${escapeHtml(waitLabel)}</strong>
                                · успешных ответов ИИ: <strong>${percent(aiRate)}</strong>
                                · ошибок сегодня: <strong>${number(errorsToday)}</strong>
                            </p>
                        ` : `
                            <p class="admin-ai-spotlight__title">Анализ еды ещё не запускался</p>
                            <p class="admin-ai-spotlight__meta">
                                Как только модель ответит на первый приём пищи, здесь появится её имя и среднее время ожидания.
                                · успешных ответов ИИ: <strong>${percent(aiRate)}</strong>
                            </p>
                        `}
                    </div>
                    <button type="button" data-action="admin-open-ai" class="admin-btn admin-btn--soft admin-ai-spotlight__btn">
                        ${AdminIcons.chart}
                        <span>Все метрики</span>
                    </button>
                </section>
            </div>
        `;
    },
};

// Re-exported for older imports that pulled these helpers from stats.js.
export { number, percent };
