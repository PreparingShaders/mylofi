/**
 * Admin AI tab: which model answers each AI task, how fast, and what failed.
 * Data comes from `GET /admin/ai-metrics?days=N`, built from `ai_call_logs`.
 *
 * Methods are mixed into the `Admin` singleton.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';
import { AdminIcons } from './icons.js';
import {
    AI_TASK_HINTS,
    aiErrorLabel,
    attemptsLabel,
    callsLabel,
    dayLabel,
    formatMs,
    fullDate,
    number,
    percent,
    plural,
    taskLabel,
    timeOnly,
} from './format.js';

const aiSkeleton = () => `
    <div class="admin-ai" aria-hidden="true">
        <div class="admin-card">
            <div class="admin-skeleton" style="width:200px;height:16px"></div>
            <div class="admin-skeleton" style="width:100%;height:10px;margin-top:10px"></div>
        </div>
        <div class="admin-metric-grid">
            ${[0, 1, 2, 3].map(() => `<div class="admin-skeleton" style="height:78px"></div>`).join('')}
        </div>
        <div class="admin-task-grid">
            ${[0, 1, 2].map(() => `<div class="admin-task-card admin-task-card--skeleton"><div class="admin-skeleton" style="width:100%;height:96px"></div></div>`).join('')}
        </div>
        <div class="admin-card">
            <div class="admin-skeleton" style="width:100%;height:160px"></div>
        </div>
    </div>
`;

export const aiMethods = {
    async loadAi() {
        const el = this.container?.querySelector('#admin-ai');
        if (!el) return;
        el.innerHTML = aiSkeleton();

        try {
            const days = this.state.aiDays || 14;
            const data = await API.get(`/admin/ai-metrics?days=${days}`, this.app.state.tokens.access);
            this.state.ai = data;
            el.innerHTML = this.renderAi(data);
        } catch (error) {
            console.error('[Admin] AI metrics load error:', error);
            el.innerHTML = Components.errorState('Не удалось загрузить метрики ИИ');
        }
    },

    async setAiRange(days) {
        this.state.aiDays = Number(days) || 14;
        await this.loadAi();
    },

    renderAi(data) {
        const tasks = Array.isArray(data.by_task) ? data.by_task : [];
        const models = Array.isArray(data.by_model) ? data.by_model : [];
        const daily = Array.isArray(data.daily) ? data.daily : [];
        const recent = Array.isArray(data.recent) ? data.recent : [];
        const mealTask = tasks.find((task) => task.task === 'meal') || null;
        const hasAnyCalls = Number(data.calls || 0) > 0;

        const metric = (label, value, hint, tone = '') => `
            <div class="admin-metric ${tone ? `admin-metric--${tone}` : ''}">
                <p class="admin-metric__label">${label}</p>
                <p class="admin-metric__value">${value}</p>
                <p class="admin-metric__hint">${hint}</p>
            </div>
        `;

        return `
            <div class="admin-ai">
                <div class="admin-card admin-ai__top">
                    <div class="min-w-0">
                        <h2 class="admin-card__title">Метрики ИИ</h2>
                        <p class="admin-card__hint">
                            Какая модель отвечает на каждую задачу, сколько ждёт пользователь и что падает
                        </p>
                    </div>
                    <select data-action="admin-ai-range" class="admin-select" aria-label="Период метрик ИИ">
                        ${[7, 14, 30, 90].map((days) => `
                            <option value="${days}" ${Number(data.period_days) === days ? 'selected' : ''}>${days} дней</option>
                        `).join('')}
                    </select>
                </div>

                <div class="admin-metric-grid admin-metric-grid--ai">
                    ${metric('Вызовов ИИ', number(data.calls), `${attemptsLabel(data.attempts)} моделей`)}
                    ${metric(
                        'Успешность',
                        hasAnyCalls ? percent(data.success_rate) : '—',
                        hasAnyCalls ? `${number(data.successes)} успешно · ${number(data.failures)} с ошибкой` : 'вызовов за период не было',
                        hasAnyCalls && Number(data.success_rate) < 80 ? 'danger' : (hasAnyCalls ? 'good' : ''),
                    )}
                    ${metric(
                        'Среднее ожидание',
                        hasAnyCalls ? formatMs(data.avg_total_ms) : '—',
                        'от первой попытки до ответа',
                    )}
                    ${metric(
                        'Ответ модели',
                        hasAnyCalls ? formatMs(data.avg_attempt_ms) : '—',
                        'среднее время одной попытки',
                    )}
                </div>

                ${mealTask ? `
                    <div class="admin-card admin-ai-callout">
                        <span class="admin-ai-callout__icon" aria-hidden="true">${AdminIcons.meal}</span>
                        <div class="min-w-0">
                            <p class="admin-ai-callout__title">
                                ${mealTask.top_model
                                    ? `Еду по фото чаще всего анализирует <code class="admin-model-chip">${escapeHtml(mealTask.top_model)}</code>`
                                    : 'Анализ еды по фото ещё не отвечал за этот период'}
                            </p>
                            <p class="admin-ai-callout__meta">
                                ${mealTask.calls
                                    ? `${percent(mealTask.top_model_share)} ответов по еде · ${callsLabel(mealTask.calls)} · успех ${percent(mealTask.success_rate)} · среднее ожидание ${formatMs(mealTask.avg_total_ms)}`
                                    : 'Запустите анализ фото или увеличьте период, чтобы увидеть статистику.'}
                            </p>
                        </div>
                    </div>
                ` : ''}

                <section aria-label="Модели по задачам">
                    <div class="admin-section-head">
                        <h3 class="admin-section-title">Модели по задачам</h3>
                        <span class="admin-card__hint">Доля — от успешных ответов в задаче</span>
                    </div>
                    <div class="admin-task-grid">
                        ${tasks.map((task) => this.renderTaskCard(task)).join('')}
                    </div>
                </section>

                <div class="admin-card">
                    <div class="admin-card__head">
                        <div>
                            <h3 class="admin-card__title">Модели</h3>
                            <p class="admin-card__hint">Все попытки обращений к моделям за период</p>
                        </div>
                    </div>
                    ${models.length ? `
                        <div class="admin-model-list">
                            ${models.map((model, index) => this.renderModelRow(model, index)).join('')}
                        </div>
                    ` : '<div class="admin-chart__empty">За период модели не вызывались</div>'}
                </div>

                <div class="admin-card">
                    <div class="admin-card__head">
                        <div>
                            <h3 class="admin-card__title">Вызовы по дням</h3>
                            <p class="admin-card__hint">Зелёные — успешные ответы, красные — ошибки</p>
                        </div>
                        <div class="admin-chart-legend" aria-hidden="true">
                            <span class="admin-chart-legend__item admin-chart-legend__item--ok">Ответ</span>
                            <span class="admin-chart-legend__item admin-chart-legend__item--fail">Ошибка</span>
                        </div>
                    </div>
                    ${this.renderAiChart(daily)}
                </div>

                <div class="admin-card">
                    <div class="admin-card__head">
                        <div>
                            <h3 class="admin-card__title">Последние вызовы</h3>
                            <p class="admin-card__hint">Каждая строка — попытка обращения к модели</p>
                        </div>
                        <span class="admin-card__hint">${recent.length ? `последние ${recent.length}` : ''}</span>
                    </div>
                    ${recent.length ? `
                        <div class="admin-call-list">
                            ${recent.map((call) => this.renderRecentCall(call)).join('')}
                        </div>
                    ` : '<div class="admin-chart__empty">За период вызовов не было</div>'}
                </div>
            </div>
        `;
    },

    renderTaskCard(task) {
        const label = taskLabel(task.task);
        const hint = AI_TASK_HINTS[task.task] || '';
        const isMeal = task.task === 'meal';
        const hasCalls = Number(task.calls || 0) > 0;
        const share = Math.max(0, Math.min(100, Number(task.top_model_share || 0)));
        const successDanger = hasCalls && Number(task.success_rate) < 80;

        return `
            <article class="admin-task-card ${isMeal ? 'admin-task-card--primary' : ''} ${hasCalls ? '' : 'is-empty'}">
                <div class="admin-task-card__head">
                    <div class="min-w-0">
                        <p class="admin-task-card__name">${escapeHtml(label)}</p>
                        <p class="admin-task-card__hint">${escapeHtml(hint)}</p>
                    </div>
                    ${isMeal ? '<span class="admin-badge admin-badge--ok">главная</span>' : ''}
                </div>

                <div class="admin-task-card__model">
                    ${task.top_model ? `
                        <span class="admin-task-card__model-label">Чаще отвечает</span>
                        <code class="admin-model-chip" title="${escapeHtml(task.top_model)}">${escapeHtml(task.top_model)}</code>
                    ` : '<span class="admin-task-card__model-empty">Пока нет ответов</span>'}
                </div>

                ${hasCalls ? `
                    <div class="admin-progress" title="Доля ответов топ-модели: ${percent(task.top_model_share)}">
                        <span style="width:${share}%"></span>
                    </div>
                    <div class="admin-task-card__stats">
                        <span><strong>${percent(task.top_model_share)}</strong> ответов</span>
                        <span><strong>${number(task.calls)}</strong> ${escapeHtml(plural(task.calls, ['вызов', 'вызова', 'вызовов']))}</span>
                        <span><strong class="${successDanger ? 'is-danger' : ''}">${percent(task.success_rate)}</strong> успех</span>
                        <span><strong>${formatMs(task.avg_total_ms)}</strong> ожидание</span>
                    </div>
                ` : `
                    <div class="admin-task-card__stats">
                        <span>0 вызовов за период</span>
                    </div>
                `}
            </article>
        `;
    },

    renderModelRow(model, index) {
        const share = Math.max(0, Math.min(100, Number(model.share || 0)));
        const success = Number(model.success_rate || 0);
        const taskKeys = Object.keys(model.tasks || {});

        return `
            <div class="admin-model-row">
                <span class="admin-model-row__rank">${index + 1}</span>
                <div class="admin-model-row__main">
                    <div class="admin-model-row__name-line">
                        <code class="admin-model-row__name" title="${escapeHtml(model.model)}">${escapeHtml(model.model)}</code>
                        <span class="admin-badge admin-badge--muted">${escapeHtml(model.provider)}</span>
                        ${share >= 50 ? '<span class="admin-badge admin-badge--ok">основная</span>' : ''}
                    </div>
                    <div class="admin-progress admin-progress--thin" title="Доля успешных ответов: ${percent(model.share)}">
                        <span style="width:${share}%"></span>
                    </div>
                    <p class="admin-model-row__meta">
                        ${number(model.successes)} из ${number(model.attempts)} попыток успешны
                        · ошибок: ${number(model.failures)}
                        · доля ответов: ${percent(model.share)}
                        ${taskKeys.length ? `· задачи: ${taskKeys.map((key) => `${escapeHtml(taskLabel(key))} (${number(model.tasks[key])})`).join(', ')}` : ''}
                        ${model.last_used_at ? `· последний раз: ${escapeHtml(fullDate(model.last_used_at))}` : ''}
                    </p>
                </div>
                <div class="admin-model-row__metrics">
                    <span class="admin-model-row__metric">
                        <strong class="${success < 80 ? 'is-danger' : ''}">${percent(success)}</strong>
                        <small>успех</small>
                    </span>
                    <span class="admin-model-row__metric">
                        <strong>${formatMs(model.avg_ms)}</strong>
                        <small>ответ</small>
                    </span>
                </div>
            </div>
        `;
    },

    renderAiChart(daily) {
        const maxCalls = Math.max(...daily.map((point) => Number(point.calls || 0)), 0);
        if (!daily.length || maxCalls === 0) {
            return '<div class="admin-chart__empty">За выбранный период вызовов не было</div>';
        }
        // Labels every few columns, always ending on the latest day so the
        // right edge never overlaps two dates.
        const step = Math.max(1, Math.ceil(daily.length / 6));
        const labelIndices = new Set();
        for (let i = daily.length - 1; i >= 0; i -= step) labelIndices.add(i);

        return `
            <div class="admin-ai-chart" role="img" aria-label="Вызовы ИИ по дням">
                ${daily.map((point, index) => {
                    const total = Number(point.calls || 0);
                    const failures = Number(point.failures || 0);
                    const successes = Math.max(0, total - failures);
                    const height = total > 0 ? Math.max(5, Math.round((total / maxCalls) * 100)) : 0;
                    const successPct = total > 0 ? (successes / total) * 100 : 0;
                    const failPct = total > 0 ? (failures / total) * 100 : 0;
                    const showLabel = labelIndices.has(index);
                    const title = `${dayLabel(point.date)}: ${number(total)} вызовов, ${number(failures)} с ошибкой${point.avg_wait_ms ? `, ср. ожидание ${formatMs(point.avg_wait_ms)}` : ''}`;
                    return `
                        <div class="admin-ai-chart__col" title="${escapeHtml(title)}">
                            <div class="admin-ai-chart__track">
                                <div class="admin-ai-chart__bar" style="height:${height}%">
                                    ${failures > 0 ? `<span class="admin-ai-chart__fail" style="height:${failPct}%"></span>` : ''}
                                    ${successes > 0 ? `<span class="admin-ai-chart__ok" style="height:${successPct}%"></span>` : ''}
                                </div>
                            </div>
                            <span class="admin-ai-chart__label ${showLabel ? '' : 'is-hidden'}">${showLabel ? dayLabel(point.date) : ''}</span>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    },

    renderRecentCall(call) {
        const success = Boolean(call.success);
        const duration = call.total_ms != null ? call.total_ms : call.duration_ms;
        const attemptsCount = Number(call.attempts_count || 0);
        const durationTitle = attemptsCount > 1
            ? `Время ответа: ${formatMs(duration)} за ${attemptsLabel(attemptsCount)}`
            : 'Время ответа модели';
        const errorText = success
            ? ''
            : `${aiErrorLabel(call.error_type)}${call.error_message ? `: ${call.error_message}` : ''}`;
        let badgeText = 'Ответ';
        if (!success) {
            badgeText = `Ошибка${call.attempt > 1 ? ` · попытка ${call.attempt}` : ''}`;
        } else if (attemptsCount > 1) {
            badgeText = `Ответ · ${attemptsCount} ${plural(attemptsCount, ['попытка', 'попытки', 'попыток'])}`;
        }

        return `
            <div class="admin-call-row ${success ? '' : 'is-failed'}">
                <div class="admin-call-row__lead">
                    <span class="admin-call-row__time" title="${escapeHtml(fullDate(call.created_at))}">${escapeHtml(timeOnly(call.created_at))}</span>
                    <span class="admin-call-row__task">${escapeHtml(taskLabel(call.task))}</span>
                </div>
                <div class="admin-call-row__body">
                    <code class="admin-call-row__model" title="${escapeHtml(call.model)}">${escapeHtml(call.model)}</code>
                    ${!success && errorText ? `<p class="admin-call-row__error" title="${escapeHtml(errorText)}">${escapeHtml(errorText)}</p>` : ''}
                </div>
                <div class="admin-call-row__meta">
                    <span class="admin-call-row__duration" title="${escapeHtml(durationTitle)}">${formatMs(duration)}</span>
                    <span class="admin-badge ${success ? 'admin-badge--ok' : 'admin-badge--danger'}">
                        ${escapeHtml(badgeText)}
                    </span>
                </div>
            </div>
        `;
    },
};
