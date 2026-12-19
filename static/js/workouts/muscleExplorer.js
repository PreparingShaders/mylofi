/**
 * «Прогресс → Мышцы» controller: the interactive SVG body map with load,
 * recovery and balance modes, a selected-subject detail panel, insights and
 * the handoff into ExercisePicker / the shared add-to-workout path.
 */
import { API } from '../api.js';
import { ExerciseCatalogStore } from './exerciseCatalogStore.js';
import { createBodyMap } from './bodyMap.js';
import { ExercisePicker } from './exercisePicker.js';

const MODE_TITLES = {
    load: 'Объём за 7 дней',
    recovery: 'Восстановление сейчас',
    balance: 'Баланс за 7 дней',
};

const MODE_DESCRIPTIONS = {
    load: 'Стимул мышц по завершённым рабочим подходам за скользящие 7 дней',
    recovery: 'Оценка остаточной усталости на текущий момент, а не медицинский диагноз',
    balance: 'Сравнение объёма за 7 дней с настраиваемым недельным ориентиром',
};

const RECOVERY_LABELS = {
    ready: 'Восстановлена',
    recovering: 'Восстанавливается',
    fatigued: 'Утомлена',
    high_fatigue: 'Высокая усталость',
    no_data: 'Нет данных',
};

const BALANCE_LABELS = {
    below_target: 'Ниже ориентира',
    within_target: 'В ориентире',
    above_target: 'Выше ориентира',
    insufficient_data: 'Недостаточно данных',
    no_data: 'Нет данных',
};

const CONFIDENCE_LABELS = {
    high: 'высокая',
    medium: 'средняя',
    low: 'низкая',
};

const fmtNumber = (value) => {
    const number = Number(value || 0);
    if (!Number.isFinite(number)) return '0';
    if (Math.abs(number - Math.round(number)) < 0.05) return String(Math.round(number));
    return number.toFixed(1);
};

const formatDateTime = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    try {
        return date.toLocaleString('ru-RU', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch (error) {
        return date.toISOString();
    }
};

const balanceLabel = (status) => BALANCE_LABELS[status] || BALANCE_LABELS.no_data;
const recoveryLabel = (status) => RECOVERY_LABELS[status] || RECOVERY_LABELS.no_data;

const statusBadgeClass = (status) => {
    if (status === 'ready' || status === 'within_target') {
        return 'bg-lime-500/10 text-lime-700 dark:text-lime-300';
    }
    if (status === 'recovering' || status === 'below_target') {
        return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
    }
    if (status === 'fatigued') {
        return 'bg-orange-500/10 text-orange-700 dark:text-orange-300';
    }
    if (status === 'high_fatigue') {
        return 'bg-rose-500/10 text-rose-600 dark:text-rose-300';
    }
    if (status === 'above_target') {
        return 'bg-violet-500/10 text-violet-700 dark:text-violet-300';
    }
    return 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400';
};

const legendItems = (mode) => {
    if (mode === 'recovery') {
        return [
            ['ready', recoveryLabel('ready')],
            ['recovering', recoveryLabel('recovering')],
            ['fatigued', recoveryLabel('fatigued')],
            ['high_fatigue', recoveryLabel('high_fatigue')],
            ['no_data', recoveryLabel('no_data')],
        ].map(([status, label]) => ({ status, label }));
    }
    if (mode === 'balance') {
        return [
            ['below_target', balanceLabel('below_target')],
            ['within_target', balanceLabel('within_target')],
            ['above_target', balanceLabel('above_target')],
            ['insufficient_data', balanceLabel('insufficient_data')],
            ['no_data', balanceLabel('no_data')],
        ].map(([status, label]) => ({ status, label }));
    }
    return [
        [0, '0 — нет'],
        [1, '1 — мало'],
        [2, '2 — умеренно'],
        [3, '3 — много'],
        [4, '4 — очень много'],
    ].map(([level, label]) => ({ level, label }));
};

export const muscleExplorerMethods = {
    destroyMuscleExplorer() {
        if (this._muscleExplorerState?.map) {
            try {
                this._muscleExplorerState.map.destroy();
            } catch (error) {
                console.warn('[MuscleExplorer] Failed to destroy map:', error);
            }
            this._muscleExplorerState.map = null;
        }
        this._muscleExplorerState = null;
        this._muscleExplorerRun = (this._muscleExplorerRun || 0) + 1;
    },

    async openMuscleExercisePicker(app, state, target = null) {
        const resolved = target || state?.selected || {};
        const meta = state?.meta || {};
        const region = resolved.region || null;
        const group = resolved.group
            || (region ? meta.muscle_regions?.[region]?.group : null)
            || null;
        if (!group && !region) return;
        const groupLabel = meta.muscle_groups?.[group] || group || '';
        const regionLabel = region ? (meta.muscle_regions?.[region]?.label || region) : '';
        const title = region
            ? `Упражнения: ${regionLabel}`
            : `Упражнения: ${groupLabel}`;
        try {
            const picked = await ExercisePicker.open({
                app,
                token: app.state.tokens.access,
                multi: true,
                initialTarget: { group, region, role: resolved.role || 'any' },
                title,
                selectButtonText: 'Добавить',
            });
            if (picked?.length) {
                await this.commitPickedCatalogExercises(app, picked);
            }
        } catch (error) {
            console.error('[MuscleExplorer] Picker failed:', error);
            app?.showToast?.(error?.message || 'Не удалось открыть упражнения', 'error');
        }
    },

    async renderMuscleExplorer(host, app) {
        if (!host) return;
        this.destroyMuscleExplorer();
        const runId = this._muscleExplorerRun;
        const token = app.state.tokens.access;
        host.innerHTML = `
            <div class="muscle-explorer space-y-4" data-muscle-explorer>
                <div class="glass rounded-2xl p-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <div class="workout-period-tabs flex-shrink-0" role="tablist" aria-label="Показатель">
                        ${[['load', 'Нагрузка'], ['recovery', 'Восстановление'], ['balance', 'Баланс']].map(([key, label]) => `
                            <button type="button" role="tab" data-muscle-mode="${key}"
                                    aria-selected="${key === 'load'}"
                                    class="workout-period-tab ${key === 'load' ? 'is-active' : ''}">${label}</button>
                        `).join('')}
                    </div>
                    <div class="ml-auto flex flex-shrink-0 items-center gap-1" role="group" aria-label="Вид тела">
                        <button type="button" data-muscle-view="front" aria-pressed="true"
                                class="min-h-[36px] rounded-xl px-2 text-[11px] font-semibold bg-lime-500 text-zinc-950">Спереди</button>
                        <button type="button" data-muscle-view="back" aria-pressed="false"
                                class="min-h-[36px] rounded-xl px-2 text-[11px] font-semibold bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300">Сзади</button>
                    </div>
                </div>
                <div class="muscle-explorer-grid">
                    <section class="glass rounded-2xl p-2.5 lg:p-4" aria-labelledby="muscle-map-title">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                            <div class="min-w-0">
                                <h2 id="muscle-map-title" class="text-sm font-semibold text-surface-900 dark:text-surface-50">${MODE_TITLES.load}</h2>
                                <p id="muscle-map-description" class="mt-0.5 hidden text-[11px] text-surface-500 dark:text-surface-400 sm:block">${MODE_DESCRIPTIONS.load}</p>
                            </div>
                            <div id="muscle-legend" class="flex min-w-0 max-w-full flex-wrap items-center gap-1.5" aria-label="Легенда"></div>
                        </div>
                        <div id="muscle-map-host" class="mt-3 min-h-[260px]"></div>
                        <div class="mt-3 border-t border-surface-200/70 pt-3 dark:border-white/10">
                            <div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Список мышц</div>
                            <div id="muscle-group-list" class="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3"></div>
                            <div id="muscle-region-list" class="mt-2 flex flex-wrap gap-1.5"></div>
                        </div>
                    </section>
                    <aside class="space-y-3">
                        <section id="muscle-detail" class="glass rounded-2xl p-4" aria-live="polite"></section>
                        <section id="muscle-insights" class="glass rounded-2xl p-4"></section>
                        <section id="muscle-coverage" class="glass rounded-2xl p-4 text-xs text-surface-500 dark:text-surface-400"></section>
                    </aside>
                </div>
            </div>
        `;
        const root = host.querySelector('[data-muscle-explorer]');
        if (!root) return;

        const state = {
            host,
            root,
            meta: {},
            data: null,
            analyticsError: false,
            mode: 'load',
            view: 'front',
            selected: { group: null, region: null },
            showAllInsights: false,
            map: null,
            runId,
            app,
        };
        this._muscleExplorerState = state;

        const e = (value) => this.escapeHtml(value ?? '');
        const groupLabel = (group) => state.meta.muscle_groups?.[group] || group || '';
        const regionLabel = (region) => state.meta.muscle_regions?.[region]?.label || region || '';

        const renderModeTabs = () => {
            root.querySelectorAll('[data-muscle-mode]').forEach((btn) => {
                const active = btn.dataset.muscleMode === state.mode;
                btn.setAttribute('aria-selected', String(active));
                btn.classList.toggle('is-active', active);
            });
            const title = root.querySelector('#muscle-map-title');
            const description = root.querySelector('#muscle-map-description');
            if (title) title.textContent = MODE_TITLES[state.mode] || MODE_TITLES.load;
            if (description) description.textContent = MODE_DESCRIPTIONS[state.mode] || MODE_DESCRIPTIONS.load;
        };

        const renderViewButtons = () => {
            root.querySelectorAll('[data-muscle-view]').forEach((btn) => {
                const active = btn.dataset.muscleView === state.view;
                btn.setAttribute('aria-pressed', String(active));
                btn.classList.toggle('bg-lime-500', active);
                btn.classList.toggle('text-zinc-950', active);
                btn.classList.toggle('bg-zinc-100', !active);
                btn.classList.toggle('text-surface-600', !active);
                btn.classList.toggle('dark:bg-white/5', !active);
                btn.classList.toggle('dark:text-surface-300', !active);
            });
        };

        const renderLegend = () => {
            const legend = root.querySelector('#muscle-legend');
            if (!legend) return;
            const items = legendItems(state.mode);
            legend.innerHTML = items.map((item) => {
                if (state.mode === 'load') {
                    return `
                        <span class="inline-flex items-center gap-1 text-[10px] text-surface-500 dark:text-surface-400">
                            <span class="h-3 w-3 rounded-sm" style="background: var(--bm-level-${item.level}-color)"></span>${e(item.label)}
                        </span>
                    `;
                }
                const cssStatus = String(item.status).replace(/_/g, '-');
                return `
                    <span class="inline-flex items-center gap-1 text-[10px] text-surface-500 dark:text-surface-400">
                        <span class="h-3 w-3 rounded-sm" style="background: var(--bm-state-${cssStatus}-color)"></span>${e(item.label)}
                    </span>
                `;
            }).join('');
        };

        const groupSummary = (group) => {
            if (!state.data || state.analyticsError) return '—';
            const metric = state.data.groups?.[group] || {};
            if (state.mode === 'recovery') return recoveryLabel(metric.recovery_status);
            if (state.mode === 'balance') return balanceLabel(metric.volume_status);
            return `${fmtNumber(metric.stimulus_sets_7d)} подх.`;
        };

        const renderGroupList = () => {
            const list = root.querySelector('#muscle-group-list');
            if (!list) return;
            const groups = Array.isArray(state.meta.body_muscle_groups) && state.meta.body_muscle_groups.length
                ? state.meta.body_muscle_groups
                : Object.keys(state.meta.muscle_groups || {}).filter((key) => key !== 'full_body' && key !== 'cardio');
            list.innerHTML = groups.map((group) => {
                const active = state.selected.group === group;
                const metric = state.data?.groups?.[group] || {};
                let statusForClass = '';
                if (state.mode === 'recovery') statusForClass = metric.recovery_status;
                if (state.mode === 'balance') statusForClass = metric.volume_status;
                return `
                    <button type="button" data-muscle-group="${e(group)}" aria-pressed="${active}"
                            class="flex min-h-[44px] flex-col items-start justify-center rounded-xl px-2.5 py-1.5 text-left transition-colors ${active ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100/80 text-surface-700 dark:bg-white/5 dark:text-surface-200'}">
                        <span class="text-xs font-semibold leading-tight">${e(groupLabel(group))}</span>
                        <span class="mt-0.5 rounded px-1 text-[10px] font-medium ${active ? 'text-zinc-200 dark:text-zinc-600' : statusBadgeClass(statusForClass)}">${e(groupSummary(group))}</span>
                    </button>
                `;
            }).join('');
        };

        const groupRegions = (group) => Object.entries(state.meta.muscle_regions || {})
            .filter(([, entry]) => entry?.group === group)
            .map(([key, entry]) => ({ key, label: entry.label || key }));

        const renderRegionList = () => {
            const hostEl = root.querySelector('#muscle-region-list');
            if (!hostEl) return;
            if (!state.selected.group) {
                hostEl.innerHTML = '';
                return;
            }
            const regions = groupRegions(state.selected.group);
            hostEl.innerHTML = `
                <button type="button" data-muscle-region="" aria-pressed="${!state.selected.region}"
                        class="min-h-[36px] rounded-xl px-2.5 py-1 text-[11px] font-semibold ${!state.selected.region ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                    Вся группа
                </button>
                ${regions.map(({ key, label }) => `
                    <button type="button" data-muscle-region="${e(key)}" aria-pressed="${state.selected.region === key}"
                            class="min-h-[36px] rounded-xl px-2.5 py-1 text-[11px] font-semibold ${state.selected.region === key ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950' : 'bg-zinc-100 text-surface-600 dark:bg-white/5 dark:text-surface-300'}">
                        ${e(label)}
                    </button>
                `).join('')}
            `;
        };

        const renderDetail = () => {
            const detail = root.querySelector('#muscle-detail');
            if (!detail) return;
            const { group, region } = state.selected;
            if (!group) {
                detail.innerHTML = `
                    <div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Выбранная область</div>
                    <p class="mt-2 text-sm text-surface-500 dark:text-surface-400">Выберите мышцу на карте или в списке, чтобы увидеть детали и подобрать упражнения.</p>
                `;
                return;
            }
            const groupData = state.data?.groups?.[group] || {};
            const regionData = region ? (state.data?.regions?.[region] || {}) : null;
            const title = region ? regionLabel(region) : groupLabel(group);
            const subtitle = region ? groupLabel(group) : 'Группа мышц';
            const rows = [];
            if (state.mode === 'recovery') {
                const status = groupData.recovery_status || 'no_data';
                rows.push([
                    'Оценка для группы',
                    state.mode === 'recovery' && region ? `«${groupLabel(group)}» целиком` : groupLabel(group),
                ]);
                rows.push([
                    'Статус',
                    `<span class="rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}">${e(recoveryLabel(status))}</span>`,
                    true,
                ]);
                rows.push(['Остаточная усталость', `${fmtNumber(groupData.fatigue_score)}%`, true]);
                rows.push(['Восстановление', `${fmtNumber(groupData.recovery_pct)}%`, true]);
                if (groupData.sessions_7d != null) rows.push(['Тренировок за 7 дней', String(groupData.sessions_7d || 0), true]);
            } else if (state.mode === 'balance') {
                const metric = region ? regionData : groupData;
                const status = region ? (regionData?.balance_status || 'insufficient_data') : (groupData.volume_status || 'no_data');
                const target = metric?.target_weekly || null;
                rows.push([
                    region ? 'Баланс региона' : 'Баланс группы',
                    `<span class="rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}">${e(balanceLabel(status))}</span>`,
                    true,
                ]);
                rows.push(['Стимул за 7 дней', `${fmtNumber(metric?.stimulus_sets_7d)} подх.`, true]);
                if (region) {
                    rows.push([
                        'Ориентир',
                        target ? `${fmtNumber(target.min)}–${fmtNumber(target.max)} подх./нед` : 'не отслеживается',
                        true,
                    ]);
                    rows.push([
                        'Покрытие регионов группы',
                        `${Math.round(Number(groupData.regional_coverage || 0) * 100)}%`,
                        true,
                    ]);
                } else {
                    rows.push([
                        'Ориентир',
                        target ? `${fmtNumber(target.min)}–${fmtNumber(target.max)} подх./нед` : '—',
                        true,
                    ]);
                    if (groupData.ramp_rate != null) {
                        rows.push(['Рост к базовому', `×${fmtNumber(groupData.ramp_rate)}`, true]);
                    }
                }
            } else {
                const metric = region ? regionData : groupData;
                rows.push(['Стимул за 7 дней', `${fmtNumber(metric?.stimulus_sets_7d)} подх.`, true]);
                rows.push([
                    'Основные / вспомогательные',
                    `${fmtNumber(metric?.primary_sets_7d)} / ${fmtNumber(metric?.secondary_sets_7d)}`,
                    true,
                ]);
                rows.push(['Уровень нагрузки', `${metric?.load_level ?? 0} из 4`, true]);
                if (region) {
                    rows.push([
                        'Ориентир',
                        metric?.target_weekly
                            ? `${fmtNumber(metric.target_weekly.min)}–${fmtNumber(metric.target_weekly.max)} подх./нед`
                            : 'не отслеживается',
                        true,
                    ]);
                    rows.push([
                        'Покрытие регионов группы',
                        `${Math.round(Number(groupData.regional_coverage || 0) * 100)}%`,
                        true,
                    ]);
                } else {
                    rows.push(['Тренировок за 7 дней', String(groupData.sessions_7d || 0), true]);
                    rows.push([
                        'Последняя нагрузка',
                        groupData.last_trained_at
                            ? formatDateTime(groupData.last_trained_at)
                            : (state.data ? '—' : 'нет данных'),
                        true,
                    ]);
                }
            }
            detail.innerHTML = `
                <div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Выбранная область</div>
                <h3 class="mt-1 text-base font-bold leading-snug">${e(title)}</h3>
                <p class="text-[11px] text-surface-500 dark:text-surface-400">${e(subtitle)}</p>
                ${state.analyticsError ? '<p class="mt-2 rounded-xl bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">Аналитика временно недоступна — подбор упражнений продолжает работать.</p>' : ''}
                <dl class="mt-3 divide-y divide-surface-200/70 text-xs dark:divide-white/10">
                    ${rows.map(([label, value, raw]) => `
                        <div class="flex items-center justify-between gap-2 py-1.5">
                            <dt class="text-surface-500 dark:text-surface-400">${e(label)}</dt>
                            <dd class="text-right font-semibold tabular-nums">${raw ? value : e(value)}</dd>
                        </div>
                    `).join('')}
                </dl>
                <button type="button" data-muscle-find
                        class="mt-4 min-h-[44px] w-full rounded-xl bg-lime-500 px-3 py-2.5 text-sm font-bold text-zinc-950 shadow-sm btn-press">
                    Найти упражнения
                </button>
            `;
        };

        const insightText = (insight) => {
            const group = groupLabel(insight.group);
            const region = insight.region ? regionLabel(insight.region) : '';
            const related = insight.related_region ? regionLabel(insight.related_region) : '';
            const metrics = insight.metrics || {};
            if (insight.code === 'regional_imbalance') {
                return {
                    title: `${region} получает меньше стимула, чем ${related}`,
                    body: `Разница ${fmtNumber(metrics.difference)} подх., отношение ×${metrics.ratio != null ? fmtNumber(metrics.ratio) : '∞'}.`,
                };
            }
            if (insight.code === 'volume_spike' || insight.code === 'volume_caution') {
                return {
                    title: `${group}: объём растёт быстрее базового`,
                    body: `За 7 дней ${fmtNumber(metrics.stimulus_sets_7d)} подх., рост ×${fmtNumber(metrics.ramp_rate)} к базовому.`,
                };
            }
            if (insight.code === 'recovery_risk') {
                return {
                    title: `${group}: высокая остаточная усталость`,
                    body: `Оценка усталости ${fmtNumber(metrics.fatigue_score)}%, восстановление ${fmtNumber(metrics.recovery_pct)}%.`,
                };
            }
            if (insight.code === 'single_group_dominance') {
                return {
                    title: `${group} — ${Math.round(Number(metrics.share || 0) * 100)}% учтённого объёма`,
                    body: 'Описательный факт: доля одной группы в объёме заметно выше остальных.',
                };
            }
            return {
                title: group || 'Наблюдение',
                body: insight.code,
            };
        };

        const renderInsights = () => {
            const hostEl = root.querySelector('#muscle-insights');
            if (!hostEl) return;
            if (state.analyticsError) {
                hostEl.innerHTML = '<div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Наблюдения</div><p class="mt-2 text-xs text-surface-500 dark:text-surface-400">Не удалось загрузить аналитику.</p>';
                return;
            }
            const insights = Array.isArray(state.data?.insights) ? state.data.insights : [];
            if (!insights.length) {
                hostEl.innerHTML = '<div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Наблюдения</div><p class="mt-2 text-xs text-surface-500 dark:text-surface-400">Пока нет значимых сигналов. Фактические числа доступны на карте.</p>';
                return;
            }
            const visible = state.showAllInsights ? insights : insights.slice(0, 3);
            const severityClass = (severity) => {
                if (severity === 'critical') return 'bg-rose-500/10 text-rose-600 dark:text-rose-300';
                if (severity === 'warning') return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
                return 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400';
            };
            hostEl.innerHTML = `
                <div class="flex items-center justify-between gap-2">
                    <div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Наблюдения</div>
                    ${insights.length > 3 ? `
                        <button type="button" data-muscle-insights-toggle
                                class="text-[11px] font-semibold text-lime-600 dark:text-lime-400">
                            ${state.showAllInsights ? 'Свернуть' : `Все (${insights.length})`}
                        </button>
                    ` : ''}
                </div>
                <div class="mt-2 space-y-2">
                    ${visible.map((insight) => {
                        const text = insightText(insight);
                        const action = insight.code === 'regional_imbalance' && insight.region ? `
                            <button type="button" data-muscle-insight-action
                                    data-insight-group="${e(insight.group || '')}"
                                    data-insight-region="${e(insight.region || '')}"
                                    class="mt-2 min-h-[36px] rounded-xl bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-zinc-950">
                                Упражнения на ${e(regionLabel(insight.region))}
                            </button>
                        ` : '';
                        return `
                            <div class="rounded-xl border border-surface-200/70 p-2.5 dark:border-white/10">
                                <div class="flex items-start justify-between gap-2">
                                    <p class="text-xs font-semibold leading-snug">${e(text.title)}</p>
                                    <span class="flex-shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-semibold ${severityClass(insight.severity)}">${e(insight.severity || 'info')}</span>
                                </div>
                                <p class="mt-1 text-[11px] leading-snug text-surface-500 dark:text-surface-400">${e(text.body)}</p>
                                ${action}
                            </div>
                        `;
                    }).join('')}
                </div>
            `;
        };

        const renderCoverage = async () => {
            const hostEl = root.querySelector('#muscle-coverage');
            if (!hostEl) return;
            const overall = state.data?.overall || {};
            const generated = state.data?.generated_at ? formatDateTime(state.data.generated_at) : '';
            const coverage = overall.mapping_coverage != null
                ? `${Math.round(Number(overall.mapping_coverage) * 100)}%`
                : '—';
            const confidence = CONFIDENCE_LABELS[overall.confidence] || '—';
            const unmapped = state.data?.unmapped || {};
            hostEl.innerHTML = `
                <div class="flex items-center justify-between gap-2">
                    <span class="font-semibold text-surface-500 dark:text-surface-400">Данные</span>
                    <span id="muscle-sync-badge" class="hidden rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Есть изменения, ожидающие синхронизации</span>
                </div>
                ${state.analyticsError
                    ? '<p class="mt-1 text-amber-700 dark:text-amber-300">Не удалось загрузить аналитику мышц. Карта и подбор упражнений доступны.</p>'
                    : `<p class="mt-1">Покрытие каталога: <span class="font-semibold tabular-nums text-surface-700 dark:text-surface-200">${e(coverage)}</span> · достоверность: ${e(confidence)}</p>
                       <p class="mt-1">Данные на ${e(generated || '—')}</p>
                       ${Number(unmapped.sets || 0) > 0 || Number(unmapped.ambiguous_sets || 0) > 0 ? `<p class="mt-1">Не связано с каталогом: ${Number(unmapped.sets || 0)} подх.${Number(unmapped.ambiguous_sets || 0) > 0 ? `, неоднозначно: ${Number(unmapped.ambiguous_sets || 0)} подх.` : ''}</p>` : ''}`}
            `;
            try {
                const pending = await API.readQueue();
                if (state.runId !== this._muscleExplorerRun || !root.isConnected) return;
                if (Array.isArray(pending) && pending.length > 0) {
                    root.querySelector('#muscle-sync-badge')?.classList.remove('hidden');
                }
            } catch (error) {
                // Best-effort badge only.
            }
        };

        const isStale = () => state.runId !== this._muscleExplorerRun || !root.isConnected;
        const renderAll = () => {
            if (isStale()) return;
            renderModeTabs();
            renderViewButtons();
            renderLegend();
            renderGroupList();
            renderRegionList();
            renderDetail();
            renderInsights();
        };

        // Delegated listener on the explorer root for all inner controls.
        root.addEventListener('click', (event) => {
            const modeBtn = event.target.closest('[data-muscle-mode]');
            if (modeBtn) {
                const nextMode = modeBtn.dataset.muscleMode;
                if (!['load', 'recovery', 'balance'].includes(nextMode) || nextMode === state.mode) return;
                state.mode = nextMode;
                state.map?.setMode(nextMode);
                renderAll();
                return;
            }
            const viewBtn = event.target.closest('[data-muscle-view]');
            if (viewBtn) {
                const nextView = viewBtn.dataset.muscleView === 'back' ? 'back' : 'front';
                if (nextView === state.view) return;
                state.view = nextView;
                renderViewButtons();
                Promise.resolve(state.map?.setView(nextView)).then(() => {
                    if (state.map) {
                        state.view = state.map.getView();
                        renderViewButtons();
                    }
                });
                return;
            }
            const groupBtn = event.target.closest('[data-muscle-group]');
            if (groupBtn) {
                const group = groupBtn.dataset.muscleGroup;
                state.selected = { group, region: null };
                state.map?.select({ group, region: null }).then(() => {
                    if (state.map) {
                        state.view = state.map.getView();
                        renderViewButtons();
                    }
                }).catch(() => {});
                renderAll();
                return;
            }
            const regionBtn = event.target.closest('[data-muscle-region]');
            if (regionBtn) {
                const region = regionBtn.dataset.muscleRegion || null;
                const group = region
                    ? (state.meta.muscle_regions?.[region]?.group || state.selected.group)
                    : state.selected.group;
                state.selected = { group, region };
                state.map?.select({ group, region }).then(() => {
                    if (state.map) {
                        state.view = state.map.getView();
                        renderViewButtons();
                    }
                }).catch(() => {});
                renderAll();
                return;
            }
            const findBtn = event.target.closest('[data-muscle-find]');
            if (findBtn) {
                this.openMuscleExercisePicker(app, state).catch(() => {});
                return;
            }
            const insightAction = event.target.closest('[data-muscle-insight-action]');
            if (insightAction) {
                const group = insightAction.dataset.insightGroup || state.selected.group;
                const region = insightAction.dataset.insightRegion || state.selected.region;
                this.openMuscleExercisePicker(app, state, { group, region }).catch(() => {});
                return;
            }
            const toggleBtn = event.target.closest('[data-muscle-insights-toggle]');
            if (toggleBtn) {
                state.showAllInsights = !state.showAllInsights;
                renderInsights();
            }
        });

        // Load meta and analytics independently so an analytics failure never
        // blocks the map, muscle list or exercise picker.
        const [metaResult, dataResult] = await Promise.allSettled([
            ExerciseCatalogStore.load(token),
            API.get('/workouts/muscle-map', token),
        ]);
        if (state.runId !== this._muscleExplorerRun || !root.isConnected) return;

        if (metaResult.status === 'fulfilled') {
            state.meta = metaResult.value?.meta || {};
        } else {
            console.error('[MuscleExplorer] Meta load failed:', metaResult.reason);
            state.meta = {};
        }
        if (dataResult.status === 'fulfilled') {
            state.data = dataResult.value || null;
            state.analyticsError = !state.data;
        } else {
            console.error('[MuscleExplorer] Muscle map load failed:', dataResult.reason);
            state.analyticsError = true;
        }

        const mapHost = root.querySelector('#muscle-map-host');
        if (mapHost && Object.keys(state.meta.svg_region_bindings || {}).length) {
            state.map = createBodyMap(mapHost, {
                meta: state.meta,
                view: state.view,
                mode: state.mode,
                intent: 'explore',
                onSelect: (payload) => {
                    if (!payload) return;
                    state.selected = {
                        group: payload.group || null,
                        region: payload.region || null,
                    };
                    renderGroupList();
                    renderRegionList();
                    renderDetail();
                },
            });
            state.map.setMetrics(state.data?.groups || {}, state.data?.regions || {});
        } else if (mapHost) {
            state.analyticsError = true;
            mapHost.innerHTML = '<div class="flex min-h-[220px] items-center justify-center text-xs text-surface-400">Карта временно недоступна</div>';
        }

        renderAll();
        renderCoverage();
    },
};
