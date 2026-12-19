/**
 * Hero body-map controller for the workouts home.
 *
 * Compact interactive SVG card: mode segments, front/back switch, legend,
 * horizontal group/region chips, fixed-height selection panel, and two bottom
 * sheets (muscle details and "insights & data"). Uses the unchanged
 * `createBodyMap()` contract from bodyMap.js and hands selection off to the
 * shared ExercisePicker / add-to-workout path.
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

export const RECOVERY_LABELS = {
    ready: 'Восстановлена',
    recovering: 'Восстанавливается',
    fatigued: 'Утомлена',
    high_fatigue: 'Высокая усталость',
    no_data: 'Нет данных',
};

export const BALANCE_LABELS = {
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

export const muscleHeroMethods = {
    _muscleHeroState: null,
    _muscleHeroRun: 0,

    destroyMuscleHero() {
        this.closeMuscleHeroSheets?.();
        if (this._muscleHeroState?.map) {
            try {
                this._muscleHeroState.map.destroy();
            } catch (error) {
                console.warn('[MuscleHero] Failed to destroy map:', error);
            }
            if (this._muscleHeroState) this._muscleHeroState.map = null;
        }
        this._muscleHeroState = null;
        this._muscleHeroRun = (this._muscleHeroRun || 0) + 1;
    },

    closeMuscleHeroSheets() {
        if (this._muscleHeroSheetClose) {
            const close = this._muscleHeroSheetClose;
            this._muscleHeroSheetClose = null;
            close();
        }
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
            console.error('[MuscleHero] Picker failed:', error);
            app?.showToast?.(error?.message || 'Не удалось открыть упражнения', 'error');
        }
    },

    /**
     * Render the hero map card into `host`.
     *
     * `preloaded` is optional and carries `{ meta, mapData, analyticsError }`
     * from the home loader's phase A so the card paints without re-fetching.
     */
    async renderMuscleHero(host, app, preloaded = null) {
        if (!host) return;
        this.destroyMuscleHero();
        const runId = this._muscleHeroRun;
        const token = app.state.tokens.access;

        host.innerHTML = `
            <div class="muscle-explorer muscle-hero glass" data-muscle-hero>
                <div class="muscle-hero__controls">
                    <div class="muscle-hero__mode-row">
                        <div class="workout-period-tabs" role="tablist" aria-label="Показатель">
                            ${[['load', 'Нагрузка'], ['recovery', 'Восстановление'], ['balance', 'Баланс']].map(([key, label]) => `
                                <button type="button" role="tab" data-muscle-mode="${key}"
                                        aria-selected="${key === 'load'}"
                                        class="workout-period-tab ${key === 'load' ? 'is-active' : ''}">${label}</button>
                            `).join('')}
                        </div>
                        <button type="button" data-muscle-info class="muscle-hero__info-btn" aria-label="Инсайты и данные" title="Инсайты и данные">ⓘ</button>
                    </div>
                </div>
                <div class="muscle-hero__mapcol">
                    <div class="muscle-hero__view-row">
                        <div class="muscle-hero__view-switch" role="group" aria-label="Вид тела">
                            <span class="muscle-hero__view-thumb" aria-hidden="true"></span>
                            <button type="button" data-muscle-view="front" aria-pressed="true" class="is-active">Спереди</button>
                            <button type="button" data-muscle-view="back" aria-pressed="false">Сзади</button>
                        </div>
                    </div>
                    <div id="muscle-map-host" class="muscle-hero__map"></div>
                    <div id="muscle-legend" class="muscle-hero__legend" aria-label="Легенда"></div>
                </div>
                <div class="muscle-hero__side">
                    <div id="muscle-group-list" class="muscle-hero__chips ep-chip-row" role="group" aria-label="Группы мышц"></div>
                    <div id="muscle-region-list" class="muscle-hero__chips muscle-hero__chips--regions ep-chip-row" role="group" aria-label="Регионы мышц"></div>
                    <div id="muscle-selection" class="muscle-hero__selection" aria-live="polite"></div>
                    <div id="muscle-hero-insight" class="muscle-hero__insight"></div>
                </div>
                ${preloaded?.footerHtml ? `<div class="muscle-hero__footer">${preloaded.footerHtml}</div>` : ''}
            </div>
        `;
        const root = host.querySelector('[data-muscle-hero]');
        if (!root) return;

        const state = {
            host,
            root,
            meta: preloaded?.meta || {},
            data: preloaded?.mapData || null,
            analyticsError: preloaded?.analyticsError === true,
            metaUnavailable: false,
            mode: this._muscleHeroState?.mode || 'load',
            view: this._muscleHeroState?.view || 'front',
            selected: { group: null, region: null },
            map: null,
            runId,
            app,
        };
        this._muscleHeroState = state;

        const e = (value) => this.escapeHtml(value ?? '');
        const groupLabel = (group) => state.meta.muscle_groups?.[group] || group || '';
        const regionLabel = (region) => state.meta.muscle_regions?.[region]?.label || region || '';

        const renderModeTabs = () => {
            root.querySelectorAll('[data-muscle-mode]').forEach((btn) => {
                const active = btn.dataset.muscleMode === state.mode;
                btn.setAttribute('aria-selected', String(active));
                btn.classList.toggle('is-active', active);
            });
        };

        const renderViewButtons = () => {
            root.querySelectorAll('[data-muscle-view]').forEach((btn) => {
                const active = btn.dataset.muscleView === state.view;
                btn.setAttribute('aria-pressed', String(active));
                btn.classList.toggle('is-active', active);
            });
            const viewSwitch = root.querySelector('.muscle-hero__view-switch');
            viewSwitch?.classList.toggle('is-back', state.view === 'back');
        };

        const renderLegend = () => {
            const legend = root.querySelector('#muscle-legend');
            if (!legend) return;
            const items = legendItems(state.mode);
            legend.innerHTML = items.map((item) => {
                if (state.mode === 'load') {
                    return `
                        <span class="muscle-hero__legend-item">
                            <span class="muscle-hero__legend-swatch" style="background: var(--bm-level-${item.level}-color)"></span>${e(item.label)}
                        </span>
                    `;
                }
                const cssStatus = String(item.status).replace(/_/g, '-');
                return `
                    <span class="muscle-hero__legend-item">
                        <span class="muscle-hero__legend-swatch" style="background: var(--bm-state-${cssStatus}-color)"></span>${e(item.label)}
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

        const renderGroupChips = () => {
            const list = root.querySelector('#muscle-group-list');
            if (!list) return;
            const groups = Array.isArray(state.meta.body_muscle_groups) && state.meta.body_muscle_groups.length
                ? state.meta.body_muscle_groups
                : Object.keys(state.meta.muscle_groups || {}).filter((key) => key !== 'full_body' && key !== 'cardio');
            list.innerHTML = groups.map((group) => {
                const active = state.selected.group === group;
                return `
                    <button type="button" data-muscle-group="${e(group)}" aria-pressed="${active}"
                            class="muscle-hero__chip ${active ? 'is-active' : ''}">
                        <span class="muscle-hero__chip-label">${e(groupLabel(group))}</span>
                    </button>
                `;
            }).join('');
        };

        const groupRegions = (group) => Object.entries(state.meta.muscle_regions || {})
            .filter(([, entry]) => entry?.group === group)
            .map(([key, entry]) => ({ key, label: entry.label || key }));

        const renderRegionChips = () => {
            const hostEl = root.querySelector('#muscle-region-list');
            if (!hostEl) return;
            if (!state.selected.group) {
                hostEl.innerHTML = '';
                hostEl.classList.add('is-empty');
                return;
            }
            hostEl.classList.remove('is-empty');
            const regions = groupRegions(state.selected.group);
            hostEl.innerHTML = `
                <button type="button" data-muscle-region="" aria-pressed="${!state.selected.region}"
                        class="muscle-hero__chip muscle-hero__chip--region ${!state.selected.region ? 'is-active' : ''}">
                    Вся группа
                </button>
                ${regions.map(({ key, label }) => `
                    <button type="button" data-muscle-region="${e(key)}" aria-pressed="${state.selected.region === key}"
                            class="muscle-hero__chip muscle-hero__chip--region ${state.selected.region === key ? 'is-active' : ''}">
                        ${e(label)}
                    </button>
                `).join('')}
            `;
        };

        const selectionMetric = (group, region) => {
            if (!state.data || state.analyticsError) return 'Нет данных';
            const groupData = state.data.groups?.[group] || {};
            const regionData = region ? (state.data.regions?.[region] || {}) : null;
            if (state.mode === 'recovery') {
                return recoveryLabel(groupData.recovery_status);
            }
            if (state.mode === 'balance') {
                const status = region
                    ? (regionData?.balance_status || 'insufficient_data')
                    : (groupData.volume_status || 'no_data');
                return balanceLabel(status);
            }
            const metric = region ? regionData : groupData;
            return `${fmtNumber(metric?.stimulus_sets_7d)} подх. за 7 дн.`;
        };

        const renderSelection = () => {
            const panel = root.querySelector('#muscle-selection');
            if (!panel) return;
            const { group, region } = state.selected;
            if (!group) {
                panel.innerHTML = '';
                panel.classList.add('is-empty');
                return;
            }
            panel.classList.remove('is-empty');
            const title = region ? regionLabel(region) : groupLabel(group);
            const subtitle = region ? groupLabel(group) : 'Группа мышц';
            const metric = selectionMetric(group, region);
            const groupData = state.data?.groups?.[group] || {};
            const extra = state.mode === 'load'
                ? (groupData.last_trained_at ? `Последняя: ${formatDateTime(groupData.last_trained_at)}` : '')
                : (groupData.sessions_7d != null ? `Тренировок за 7 дней: ${groupData.sessions_7d || 0}` : '');
            panel.innerHTML = `
                <div class="muscle-hero__selection-row">
                    <div class="muscle-hero__selection-text">
                        <p class="muscle-hero__selection-title">${e(title)}</p>
                        <p class="muscle-hero__selection-meta">${e(subtitle)} · <span>${e(metric)}</span>${extra ? ` · ${e(extra)}` : ''}</p>
                    </div>
                    <button type="button" data-muscle-details class="muscle-hero__details-btn">Детали</button>
                </div>
                <button type="button" data-muscle-find class="muscle-hero__find-btn">
                    Подобрать упражнения →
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

        const renderInsightPreview = () => {
            const hostEl = root.querySelector('#muscle-hero-insight');
            if (!hostEl) return;
            if (state.analyticsError || !Array.isArray(state.data?.insights) || !state.data.insights.length) {
                hostEl.innerHTML = '';
                hostEl.classList.add('is-empty');
                return;
            }
            hostEl.classList.remove('is-empty');
            const first = state.data.insights[0];
            const text = insightText(first);
            hostEl.innerHTML = `
                <p class="muscle-hero__insight-title">${e(text.title)}</p>
                <p class="muscle-hero__insight-body">${e(text.body)}</p>
                <button type="button" data-muscle-info class="muscle-hero__insight-more">Все наблюдения →</button>
            `;
        };

        const detailRows = (group, region) => {
            const groupData = state.data?.groups?.[group] || {};
            const regionData = region ? (state.data?.regions?.[region] || {}) : null;
            const rows = [];
            if (state.mode === 'recovery') {
                const status = groupData.recovery_status || 'no_data';
                rows.push(['Оценка для группы', region ? `«${groupLabel(group)}» целиком` : groupLabel(group)]);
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
            return rows;
        };

        const openSheet = (title, contentHtml, onMount) => {
            this.closeMuscleHeroSheets();
            const sheet = document.createElement('div');
            sheet.id = 'muscle-hero-sheet';
            sheet.className = 'drum-sheet fixed inset-0 z-[60] pointer-events-auto';
            sheet.innerHTML = `
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-mh-sheet-close></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 flex max-h-[88dvh] flex-col rounded-t-2xl border-t border-zinc-200 bg-white text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100"
                     role="dialog" aria-modal="true" aria-label="${e(title)}">
                    <div class="drum-sheet-handle mx-auto h-1 w-10 flex-shrink-0 rounded-full bg-zinc-300 dark:bg-white/20"></div>
                    <div class="flex items-start justify-between gap-3 px-4 pb-2 pt-1">
                        <h2 class="text-base font-bold">${e(title)}</h2>
                        <button type="button" data-mh-sheet-close class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-sm text-zinc-500 dark:bg-white/5 dark:text-zinc-400" aria-label="Закрыть">✕</button>
                    </div>
                    <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                        ${contentHtml}
                    </div>
                </div>
            `;
            const bodyWasLocked = document.body.classList.contains('overflow-hidden');
            let closed = false;
            const onKeydown = (event) => {
                if (event.key === 'Escape') closeOnce();
            };
            const closeOnce = () => {
                if (closed) return;
                closed = true;
                document.removeEventListener('keydown', onKeydown);
                if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
                sheet.remove();
                if (this._muscleHeroSheetClose === closeOnce) this._muscleHeroSheetClose = null;
            };
            this._muscleHeroSheetClose = closeOnce;
            sheet.addEventListener('click', (event) => {
                if (event.target.closest('[data-mh-sheet-close]')) {
                    closeOnce();
                    return;
                }
                if (event.target.closest('[data-muscle-find]')) {
                    closeOnce();
                    this.openMuscleExercisePicker(app, state).catch(() => {});
                    return;
                }
                const insightAction = event.target.closest('[data-muscle-insight-action]');
                if (insightAction) {
                    const group = insightAction.dataset.insightGroup || state.selected.group;
                    const region = insightAction.dataset.insightRegion || state.selected.region;
                    closeOnce();
                    this.openMuscleExercisePicker(app, state, { group, region }).catch(() => {});
                    return;
                }
                const toggleBtn = event.target.closest('[data-muscle-insights-toggle]');
                if (toggleBtn) {
                    state.showAllInsights = !state.showAllInsights;
                    onMount?.(sheet);
                }
            });
            document.addEventListener('keydown', onKeydown);
            (document.getElementById('modals') || document.body).appendChild(sheet);
            document.body.classList.add('overflow-hidden');
            onMount?.(sheet);
            return sheet;
        };

        const renderDetailSheet = (sheet) => {
            const { group, region } = state.selected;
            if (!group) return;
            const title = region ? regionLabel(region) : groupLabel(group);
            const subtitle = region ? groupLabel(group) : 'Группа мышц';
            const rows = detailRows(group, region);
            const body = sheet.querySelector('.overflow-y-auto');
            if (!body) return;
            body.innerHTML = `
                <p class="text-[11px] text-surface-500 dark:text-surface-400">${e(subtitle)}</p>
                ${state.analyticsError ? '<p class="mt-2 rounded-xl bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">Аналитика временно недоступна — подбор упражнений продолжает работать.</p>' : ''}
                <dl class="mt-3 divide-y divide-surface-200/70 text-xs dark:divide-white/10">
                    ${rows.map(([label, value, raw]) => `
                        <div class="flex items-center justify-between gap-2 py-2">
                            <dt class="text-surface-500 dark:text-surface-400">${e(label)}</dt>
                            <dd class="text-right font-semibold tabular-nums">${raw ? value : e(value)}</dd>
                        </div>
                    `).join('')}
                </dl>
                <p class="mt-3 text-[11px] text-surface-500 dark:text-surface-400">${e(MODE_DESCRIPTIONS[state.mode])}</p>
                <button type="button" data-muscle-find class="mt-4 min-h-[44px] w-full rounded-xl bg-lime-500 px-3 py-2.5 text-sm font-bold text-zinc-950 shadow-sm btn-press">
                    Подобрать упражнения →
                </button>
            `;
        };

        const renderInfoSheet = (sheet) => {
            const body = sheet.querySelector('.overflow-y-auto');
            if (!body) return;
            const insights = Array.isArray(state.data?.insights) ? state.data.insights : [];
            const visible = state.showAllInsights ? insights : insights.slice(0, 3);
            const severityClass = (severity) => {
                if (severity === 'critical') return 'bg-rose-500/10 text-rose-600 dark:text-rose-300';
                if (severity === 'warning') return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
                return 'bg-zinc-500/10 text-zinc-500 dark:text-zinc-400';
            };
            const overall = state.data?.overall || {};
            const generated = state.data?.generated_at ? formatDateTime(state.data.generated_at) : '';
            const coverage = overall.mapping_coverage != null
                ? `${Math.round(Number(overall.mapping_coverage) * 100)}%`
                : '—';
            const confidence = CONFIDENCE_LABELS[overall.confidence] || '—';
            const unmapped = state.data?.unmapped || {};
            body.innerHTML = `
                <div class="rounded-xl border border-surface-200/70 p-3 dark:border-white/10">
                    <p class="text-xs font-semibold">${e(MODE_TITLES[state.mode])}</p>
                    <p class="mt-1 text-[11px] text-surface-500 dark:text-surface-400">${e(MODE_DESCRIPTIONS[state.mode])}</p>
                </div>
                ${state.analyticsError ? '<p class="mt-3 rounded-xl bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">Не удалось загрузить аналитику мышц. Карта и подбор упражнений доступны.</p>' : ''}
                <div class="mt-4 flex items-center justify-between gap-2">
                    <div class="text-[10px] font-semibold uppercase tracking-wider text-surface-400">Наблюдения</div>
                    ${insights.length > 3 ? `
                        <button type="button" data-muscle-insights-toggle class="text-[11px] font-semibold text-lime-600 dark:text-lime-400">
                            ${state.showAllInsights ? 'Свернуть' : `Все (${insights.length})`}
                        </button>
                    ` : ''}
                </div>
                ${!insights.length
                    ? `<p class="mt-2 text-xs text-surface-500 dark:text-surface-400">${state.analyticsError ? 'Не удалось загрузить аналитику.' : 'Пока нет значимых сигналов. Фактические числа доступны на карте.'}</p>`
                    : `<div class="mt-2 space-y-2">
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
                    </div>`}
                <div class="mt-4 rounded-xl border border-surface-200/70 p-3 text-xs text-surface-500 dark:border-white/10 dark:text-surface-400">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-semibold">Данные</span>
                        <span id="muscle-sync-badge" class="hidden rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Есть изменения, ожидающие синхронизации</span>
                    </div>
                    ${state.analyticsError
                        ? '<p class="mt-1 text-amber-700 dark:text-amber-300">Не удалось загрузить аналитику мышц. Карта и подбор упражнений доступны.</p>'
                        : `<p class="mt-1">Покрытие каталога: <span class="font-semibold tabular-nums text-surface-700 dark:text-surface-200">${e(coverage)}</span> · достоверность: ${e(confidence)}</p>
                           <p class="mt-1">Данные на ${e(generated || '—')}</p>
                           ${Number(unmapped.sets || 0) > 0 || Number(unmapped.ambiguous_sets || 0) > 0 ? `<p class="mt-1">Не связано с каталогом: ${Number(unmapped.sets || 0)} подх.${Number(unmapped.ambiguous_sets || 0) > 0 ? `, неоднозначно: ${Number(unmapped.ambiguous_sets || 0)} подх.` : ''}</p>` : ''}`}
                </div>
            `;
        };

        const openInfoSheet = () => {
            const sheet = openSheet('Инсайты и данные', '', (currentSheet) => renderInfoSheet(currentSheet));
            API.readQueue().then((pending) => {
                if (state.runId !== this._muscleHeroRun || !sheet.isConnected) return;
                if (Array.isArray(pending) && pending.length > 0) {
                    sheet.querySelector('#muscle-sync-badge')?.classList.remove('hidden');
                }
            }).catch(() => {});
        };

        const openDetailSheet = () => {
            if (!state.selected.group) return;
            const title = state.selected.region ? regionLabel(state.selected.region) : groupLabel(state.selected.group);
            openSheet(title, '', (currentSheet) => renderDetailSheet(currentSheet));
        };

        const renderAll = () => {
            if (state.runId !== this._muscleHeroRun || !root.isConnected) return;
            renderModeTabs();
            renderViewButtons();
            renderLegend();
            renderGroupChips();
            renderRegionChips();
            renderSelection();
            renderInsightPreview();
        };

        // Delegated listener on the hero root for all inner controls.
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
            const infoBtn = event.target.closest('[data-muscle-info]');
            if (infoBtn) {
                openInfoSheet();
                return;
            }
            const detailsBtn = event.target.closest('[data-muscle-details]');
            if (detailsBtn) {
                openDetailSheet();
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
            }
        });

        // Load meta and analytics independently so an analytics failure never
        // blocks the map, chips or exercise picker.
        if (!preloaded) {
            const [metaResult, dataResult] = await Promise.allSettled([
                ExerciseCatalogStore.load(token),
                API.get('/workouts/muscle-map', token),
            ]);
            if (state.runId !== this._muscleHeroRun || !root.isConnected) return;
            if (metaResult.status === 'fulfilled') {
                state.meta = metaResult.value?.meta || {};
            } else {
                console.error('[MuscleHero] Meta load failed:', metaResult.reason);
                state.meta = {};
            }
            if (dataResult.status === 'fulfilled') {
                state.data = dataResult.value || null;
                state.analyticsError = !state.data;
            } else {
                console.error('[MuscleHero] Muscle map load failed:', dataResult.reason);
                state.analyticsError = true;
            }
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
                    renderGroupChips();
                    renderRegionChips();
                    renderSelection();
                },
            });
            if (state.mode !== 'load') state.map.setMode(state.mode);
            state.map.setMetrics(state.data?.groups || {}, state.data?.regions || {});
            if (state.view !== 'front') state.map.setView(state.view);
        } else if (mapHost) {
            state.metaUnavailable = Object.keys(state.meta || {}).length === 0;
            mapHost.innerHTML = '<div class="muscle-hero__unavailable">Карта временно недоступна</div>';
        }

        renderAll();
    },
};
