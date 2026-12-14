/**
 * Admin analytics tab: period trends, engagement, AI health and support
 * breakdown. Data comes from `GET /admin/analytics?days=N`.
 *
 * Methods are mixed into the `Admin` singleton.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';
import { renderBarChart } from './icons.js';

const number = (value) => Number(value || 0).toLocaleString('ru-RU');
const percent = (value) => `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;

const dayLabel = (value) => {
    if (!value) return '';
    return new Date(value).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
};

const CATEGORY_LABELS = {
    pro_request: 'PRO запрос',
    bug: 'Баг',
    question: 'Вопрос',
};

const STATUS_LABELS = {
    new: 'Новые',
    resolved: 'Решённые',
};

const analyticsSkeleton = () => `
    <div class="admin-analytics" aria-hidden="true">
        <div class="admin-card"><div class="admin-skeleton" style="width:40%;height:14px"></div></div>
        <div class="admin-chart-grid">
            ${[0, 1, 2].map(() => `<div class="admin-card"><div class="admin-skeleton" style="width:100%;height:84px"></div></div>`).join('')}
        </div>
        <div class="admin-metric-grid">
            ${[0, 1, 2, 3].map(() => `<div class="admin-skeleton" style="height:70px"></div>`).join('')}
        </div>
    </div>
`;

export const analyticsMethods = {
    async loadAnalytics() {
        const el = this.container?.querySelector('#admin-analytics');
        if (!el) return;
        el.innerHTML = analyticsSkeleton();

        try {
            const data = await API.get(`/admin/analytics?days=${this.state.analyticsDays || 14}`, this.app.state.tokens.access);
            this.state.analytics = data;
            el.innerHTML = this.renderAnalytics(data);
        } catch (error) {
            console.error('[Admin] Analytics load error:', error);
            el.innerHTML = Components.errorState('Не удалось загрузить аналитику');
        }
    },

    async setAnalyticsRange(days) {
        this.state.analyticsDays = Number(days) || 14;
        await this.loadAnalytics();
    },

    renderAnalytics(data) {
        const series = Array.isArray(data.series) ? data.series : [];
        const labels = series.map((point) => dayLabel(point.date));
        const stats = this.state.stats || {};
        const topExercises = data.top_exercises || [];
        const categories = data.feedback_by_category || [];
        const statuses = data.feedback_by_status || [];
        const avgDurationMinutes = Math.round((data.avg_workout_duration_seconds || 0) / 60);
        const engagedToday = series.length ? series[series.length - 1].engaged_users || 0 : 0;

        return `
            <div class="admin-analytics">
                <div class="admin-card admin-analytics__top">
                    <div>
                        <h2 class="admin-card__title">Аналитика за период</h2>
                        <p class="admin-card__hint">Активность, ИИ и поддержка в одном срезе</p>
                    </div>
                    <select data-action="admin-analytics-range" class="admin-select" aria-label="Период аналитики">
                        ${[7, 14, 30, 90].map((days) => `
                            <option value="${days}" ${Number(data.period_days) === days ? 'selected' : ''}>${days} дней</option>
                        `).join('')}
                    </select>
                </div>

                <div class="admin-chart-grid">
                    ${this.renderChartCard('Новые пользователи', series.map((point) => point.new_users), labels, 'Регистрации по дням')}
                    ${this.renderChartCard('Приёмы пищи', series.map((point) => point.meals), labels, 'Записи по дням')}
                    ${this.renderChartCard('Тренировки', series.map((point) => point.workouts), labels, 'Начатые сессии')}
                </div>

                <div class="admin-metric-grid">
                    ${this.renderMetric('DAU', number(stats.active_users_today), 'были активны сегодня')}
                    ${this.renderMetric('WAU', number(stats.active_users_7d), 'были активны за 7 дней')}
                    ${this.renderMetric('Вовлечены', number(engagedToday), 'ели или тренировались сегодня')}
                    ${this.renderMetric('Пользователи с питанием', number(data.users_with_meals), `в среднем ${number(data.avg_meals_per_user)} приёмов`) }
                    ${this.renderMetric('Пользователи с тренировками', number(data.users_with_workouts), `в среднем ${number(data.avg_workouts_per_user)} тренировок`) }
                    ${this.renderMetric('Completion rate', percent(data.workout_completion_rate), `средняя сессия ${avgDurationMinutes} мин`) }
                    ${this.renderMetric('Успешность ИИ', percent(data.ai_success_rate), 'анализ фото за период') }
                    ${this.renderMetric('Средняя оценка блюд', number(data.avg_meal_quality), 'из 10 за период') }
                </div>

                <div class="admin-split-grid">
                    <div class="admin-card">
                        <div class="admin-card__head">
                            <h3 class="admin-card__title">Топ упражнений</h3>
                            <span class="admin-card__hint">по завершённым тренировкам</span>
                        </div>
                        ${topExercises.length ? `
                            <div class="admin-rank-list">
                                ${topExercises.map((exercise, index) => `
                                    <div class="admin-rank-row">
                                        <span class="admin-rank-row__index">${index + 1}</span>
                                        <span class="admin-rank-row__name" title="${escapeHtml(exercise.name)}">${escapeHtml(exercise.name)}</span>
                                        <span class="admin-rank-row__value">${number(exercise.sessions)}</span>
                                    </div>
                                `).join('')}
                            </div>
                        ` : '<div class="admin-chart__empty">Пока нет завершённых тренировок за период</div>'}
                    </div>

                    <div class="admin-card">
                        <div class="admin-card__head">
                            <h3 class="admin-card__title">Поддержка</h3>
                            <span class="admin-card__hint">${number(data.quota_users_at_limit)} упёрлись в квоту</span>
                        </div>
                        <div class="admin-metric-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
                            ${this.renderMetric('Обращения', number(categories.reduce((sum, item) => sum + item.count, 0)), 'за выбранный период')}
                            ${this.renderMetric('Решено', number((statuses.find((item) => item.key === 'resolved') || {}).count || 0), 'за выбранный период')}
                        </div>
                        <div class="admin-rank-list" style="margin-top:12px">
                            ${categories.length ? categories.map((item) => `
                                <div class="admin-rank-row" style="grid-template-columns:minmax(0,1fr) auto">
                                    <span class="admin-rank-row__name">${escapeHtml(CATEGORY_LABELS[item.key] || item.key)}</span>
                                    <span class="admin-rank-row__value">${number(item.count)}</span>
                                </div>
                            `).join('') : '<p class="admin-muted text-xs">Обращений за период нет</p>'}
                        </div>
                        <div class="flex flex-wrap gap-1.5 mt-3">
                            ${statuses.map((item) => `
                                <span class="admin-badge ${item.key === 'resolved' ? 'admin-badge--muted' : 'admin-badge--ok'}">
                                    ${escapeHtml(STATUS_LABELS[item.key] || item.key)}: ${number(item.count)}
                                </span>
                            `).join('')}
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    renderChartCard(title, values, labels, hint) {
        return `
            <div class="admin-card">
                <div class="admin-card__head">
                    <h3 class="admin-card__title">${title}</h3>
                    <span class="admin-card__hint">${hint}</span>
                </div>
                ${renderBarChart(values, labels)}
            </div>
        `;
    },

    renderMetric(label, value, hint) {
        return `
            <div class="admin-metric">
                <p class="admin-metric__label">${label}</p>
                <p class="admin-metric__value">${value}</p>
                <p class="admin-metric__hint">${hint}</p>
            </div>
        `;
    },
};
