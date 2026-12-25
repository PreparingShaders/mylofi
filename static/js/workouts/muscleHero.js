/**
 * Hero body-map controller for the workouts home.
 *
 * Compact interactive SVG card: mode segments, front/back toggle, legend and
 * an in-map info overlay that opens on muscle tap (training frequency, current
 * metrics and useful exercises). Uses the unchanged `createBodyMap()` contract
 * and hands selection off to the shared ExercisePicker / add-to-workout path.
 */
import { API } from '../api.js';
import { Utils } from '../utils.js';
import { ExerciseCatalogStore } from './exerciseCatalogStore.js';
import { createBodyMap } from './bodyMap.js';
import { NEW_YEAR_GARLAND_HTML, NEW_YEAR_SANTA_HAT_HTML } from '../newyear.js';
import { resolveBodyMapGender } from './bodyMapGender.js';
import { ExercisePicker } from './exercisePicker.js';
import { filterExercisesByTarget } from './exerciseTargets.js';

const MODE_TITLES = {
    load: 'Объём за 7 дней',
    recovery: 'Восстановление сейчас',
    balance: 'Баланс за 7 дней',
};

const MODE_DESCRIPTIONS = {
    load: 'Стимул мышц по завершённым рабочим подходам за скользящие 7 дней',
    recovery: 'Оценка остаточной усталости на текущий момент, а не медицинский диагноз',
    balance: 'Сравнение объёма за 7 дней с недельным ориентиром',
};

const CARDIO_DEFAULTS = {
    minutes_7d: 0,
    seconds_7d: 0,
    baseline_weekly_minutes: 0,
    load_level: 0,
    sessions_7d: 0,
    last_cardio_at: null,
    recovery_status: 'no_data',
    volume_status: 'below_target',
    target_weekly: { min: 120, max: 180 },
};

let heartSvgPromise = null;
function loadHeartSvg() {
    if (!heartSvgPromise) {
        heartSvgPromise = fetch('/static/images/body-map/heart.svg')
            .then((response) => {
                if (!response.ok) throw new Error(`Heart SVG failed: ${response.status}`);
                return response.text();
            })
            .catch((error) => {
                heartSvgPromise = null;
                throw error;
            });
    }
    return heartSvgPromise;
}

export const RECOVERY_LABELS = {
    ready: 'Восстановлена',
    recovering: 'Восстанавливается',
    fatigued: 'Утомлена',
    high_fatigue: 'Высокая усталость',
    no_data: 'Нет данных',
};

export const BALANCE_LABELS = {
    below_target: 'Ниже нормы',
    within_target: 'В норме',
    above_target: 'Выше нормы',
    insufficient_data: 'Мало данных',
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
        [2, '2 — средне'],
        [3, '3 — много'],
        [4, '4 — макс'],
    ].map(([level, label]) => ({ level, label }));
};

export const muscleHeroMethods = {
    _muscleHeroState: null,
    _muscleHeroRun: 0,

    destroyMuscleHero() {
        this.closeMuscleHeroSheets?.();
        if (this._muscleHeroState?.resizeHandler) {
            window.removeEventListener('resize', this._muscleHeroState.resizeHandler);
        }
        if (this._muscleHeroState?.map) {
            try {
                this._muscleHeroState.map.destroy();
            } catch (error) {
                console.warn('[MuscleHero] Failed to destroy map:', error);
            }
            if (this._muscleHeroState) this._muscleHeroState.map = null;
        }
        if (this._muscleHeroState?.closeTimer) {
            clearTimeout(this._muscleHeroState.closeTimer);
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

    async openCardioExercisePicker(app) {
        try {
            const picked = await ExercisePicker.open({
                app,
                token: app.state.tokens.access,
                multi: true,
                initialGroup: 'cardio',
                title: 'Кардио',
                selectButtonText: 'Добавить',
            });
            if (picked?.length) {
                await this.commitPickedCatalogExercises(app, picked);
            }
        } catch (error) {
            console.error('[MuscleHero] Cardio picker failed:', error);
            app?.showToast?.(error?.message || 'Не удалось открыть кардио', 'error');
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
                ${NEW_YEAR_GARLAND_HTML}
                <div class="muscle-hero__controls">
                    <div class="muscle-hero__mode-row">
                        <div class="workout-period-tabs" role="tablist" aria-label="Показатель">
                            ${[['load', 'Нагрузка'], ['recovery', 'Восстановление'], ['balance', 'Баланс']].map(([key, label]) => `
                                <button type="button" role="tab" data-muscle-mode="${key}"
                                        aria-selected="${key === 'load'}"
                                        class="workout-period-tab ${key === 'load' ? 'is-active' : ''}">${label}</button>
                            `).join('')}
                        </div>
                        <div class="muscle-hero__view-switch" role="group" aria-label="Вид тела">
                            <span class="muscle-hero__view-thumb" aria-hidden="true"></span>
                            <button type="button" data-muscle-view="front" aria-pressed="true" class="is-active">Спереди</button>
                            <button type="button" data-muscle-view="back" aria-pressed="false">Сзади</button>
                        </div>
                        <button type="button" data-muscle-info class="muscle-hero__info-btn" aria-label="Инсайты и данные" title="Инсайты и данные">ⓘ</button>
                    </div>
                </div>
                <div class="muscle-hero__mapcol">
                    <button type="button" class="muscle-hero__cardio" data-muscle-cardio
                            data-mode="load" data-level="0" data-selected="false"
                            aria-pressed="false" aria-label="Кардио: 0 мин за 7 дней">
                        <span class="muscle-hero__cardio-icon" data-cardio-icon aria-hidden="true"></span>
                        <span class="muscle-hero__cardio-value" data-cardio-value>0 мин</span>
                    </button>
                    <div id="muscle-map-host" class="muscle-hero__map"></div>
                    <div class="ny-santa-layer">${NEW_YEAR_SANTA_HAT_HTML}</div>
                    <div id="muscle-hero-empty" class="muscle-hero__empty" hidden>
                        <p class="muscle-hero__empty-title">Пока нет данных о нагрузке мышц</p>
                        <p class="muscle-hero__empty-hint">Начните тренировку — или ИИ составит план</p>
                    </div>
                    <div id="muscle-hero-popover" class="muscle-hero__popover" aria-live="polite" hidden></div>
                    <div id="muscle-legend" class="muscle-hero__legend" aria-label="Легенда"></div>
                </div>
            </div>
        `;
        const root = host.querySelector('[data-muscle-hero]');
        if (!root) return;

        const state = {
            host,
            root,
            meta: preloaded?.meta || {},
            exercises: Array.isArray(preloaded?.exercises) ? preloaded.exercises : [],
            data: preloaded?.mapData || null,
            analyticsError: preloaded?.analyticsError === true,
            metaUnavailable: false,
            mode: this._muscleHeroState?.mode || 'load',
            view: this._muscleHeroState?.view || 'front',
            selected: { group: null, region: null, cardio: false },
            closeTimer: null,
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

        const cardioData = () => {
            const source = state.data?.cardio || {};
            return {
                ...CARDIO_DEFAULTS,
                ...source,
                target_weekly: source.target_weekly || CARDIO_DEFAULTS.target_weekly,
            };
        };

        const cardioTone = () => {
            if (!state.data || state.analyticsError) return 'muted';
            if (state.mode === 'recovery') return 'muted';
            if (state.mode === 'balance') {
                const status = cardioData().volume_status;
                if (status === 'within_target') return 'ok';
                if (status === 'below_target' || status === 'above_target') return 'warn';
                return 'muted';
            }
            return 'accent';
        };

        const cardioStatusLabel = () => balanceLabel(cardioData().volume_status);

        const renderHeart = () => {
            const btn = root.querySelector('[data-muscle-cardio]');
            if (!btn) return;
            const card = cardioData();
            const minutes = Math.max(0, Number(card.minutes_7d) || 0);
            const level = Math.max(0, Math.min(4, Number(card.load_level) || 0));
            const minutesLabel = `${fmtNumber(minutes)} мин`;
            btn.dataset.mode = state.mode;
            btn.dataset.level = String(level);
            if (state.mode === 'balance') {
                btn.dataset.state = card.volume_status || 'below_target';
            } else if (state.mode === 'recovery') {
                btn.dataset.state = card.recovery_status || 'no_data';
            } else {
                delete btn.dataset.state;
            }
            btn.dataset.selected = state.selected.cardio ? 'true' : 'false';
            btn.setAttribute('aria-pressed', state.selected.cardio ? 'true' : 'false');
            const valueEl = btn.querySelector('[data-cardio-value]');
            if (valueEl) valueEl.textContent = minutesLabel;
            let ariaLabel;
            if (state.mode === 'recovery') {
                ariaLabel = `Кардио: восстановление не оценивается, ${minutesLabel} за 7 дней`;
            } else if (state.mode === 'balance') {
                ariaLabel = `Кардио: ${cardioStatusLabel()}, ${minutesLabel} за 7 дней`;
            } else {
                ariaLabel = `Кардио: ${minutesLabel} за 7 дней, уровень ${level} из 4`;
            }
            btn.setAttribute('aria-label', ariaLabel);
        };

        const mountHeartSvg = () => {
            const icon = root.querySelector('[data-cardio-icon]');
            if (!icon) return;
            loadHeartSvg().then((svgText) => {
                if (state.runId !== this._muscleHeroRun || !icon.isConnected) return;
                icon.innerHTML = svgText;
                const svg = icon.querySelector('svg');
                if (svg) {
                    svg.setAttribute('aria-hidden', 'true');
                    svg.setAttribute('width', '54');
                    svg.setAttribute('height', '77');
                }
            }).catch((error) => {
                console.error('[MuscleHero] Heart SVG load failed:', error);
            });
        };

        const isTrackedRegion = (region) => Boolean(
            region && state.meta?.muscle_regions?.[region]?.balance_tracked
        );

        const balanceStatusFor = (group, region) => {
            if (!state.data || state.analyticsError) return 'no_data';
            if (isTrackedRegion(region)) {
                return state.data.regions?.[region]?.balance_status || 'insufficient_data';
            }
            return state.data.groups?.[group]?.volume_status || 'no_data';
        };

        const balanceMetricFor = (group, region) => {
            if (!state.data || state.analyticsError) return {};
            if (isTrackedRegion(region)) return state.data.regions?.[region] || {};
            return state.data.groups?.[group] || {};
        };

        const selectionMetric = (group, region) => {
            if (!state.data || state.analyticsError) return 'Нет данных';
            const groupData = state.data.groups?.[group] || {};
            const regionData = region ? (state.data.regions?.[region] || {}) : null;
            if (state.mode === 'recovery') {
                return recoveryLabel(groupData.recovery_status);
            }
            if (state.mode === 'balance') {
                return balanceLabel(balanceStatusFor(group, region));
            }
            const metric = region ? regionData : groupData;
            return `${fmtNumber(metric?.stimulus_sets_7d)} подх. за 7 дн.`;
        };

        const usefulExercises = (group, region) => {
            if (!state.exercises.length) return [];
            let rows = filterExercisesByTarget(state.exercises, { group, region }).slice(0, 3);
            if (!rows.length && region) {
                rows = filterExercisesByTarget(state.exercises, { group }).slice(0, 3);
            }
            return rows.map(ex => ex.name).filter(Boolean);
        };

        const popoverTone = (group, region) => {
            if (!state.data || state.analyticsError) return 'muted';
            const groupData = state.data.groups?.[group] || {};
            if (state.mode === 'recovery') {
                const status = groupData.recovery_status;
                if (status === 'ready') return 'ok';
                if (status === 'recovering') return 'warn';
                if (status === 'fatigued' || status === 'high_fatigue') return 'bad';
                return 'muted';
            }
            if (state.mode === 'balance') {
                const status = balanceStatusFor(group, region);
                if (status === 'within_target') return 'ok';
                if (status === 'below_target' || status === 'above_target') return 'warn';
                return 'muted';
            }
            return 'accent';
        };

        const buildCardioPopoverHtml = () => {
            const card = cardioData();
            const minutes = Math.max(0, Number(card.minutes_7d) || 0);
            const minutesLabel = `${fmtNumber(minutes)} мин`;
            const sessions = Number(card.sessions_7d) || 0;
            const sessionsLabel = `${sessions} ${Utils.pluralize(sessions, 'тренировка', 'тренировки', 'тренировок')}`;
            const target = card.target_weekly || CARDIO_DEFAULTS.target_weekly;
            const status = card.volume_status || 'below_target';
            const pill = state.mode === 'recovery'
                ? 'Не оценивается'
                : (state.mode === 'balance' ? balanceLabel(status) : `${minutesLabel} за 7 дн.`);
            const facts = [];
            if (state.mode === 'recovery') {
                facts.push(['Минуты за 7 дней', minutesLabel]);
                facts.push(['Оценка', 'Не оценивается']);
                facts.push(['Тренировок', sessionsLabel]);
            } else if (state.mode === 'balance') {
                facts.push(['Минуты за 7 дней', minutesLabel]);
                facts.push(['Ориентир', `${fmtNumber(target.min)}–${fmtNumber(target.max)} мин`]);
                facts.push(['Тренировок', sessionsLabel]);
            } else {
                facts.push(['Минуты за 7 дней', minutesLabel]);
                facts.push(['Уровень нагрузки', `${Math.max(0, Math.min(4, Number(card.load_level) || 0))} из 4`]);
                facts.push(['Тренировок', sessionsLabel]);
                facts.push(['Последнее кардио', card.last_cardio_at ? Utils.formatRelativeDate(card.last_cardio_at) : '—']);
            }
            return `
                <span class="muscle-hero__popover-arrow" aria-hidden="true"></span>
                <div class="muscle-hero__popover-head">
                    <div class="muscle-hero__popover-title-wrap">
                        <p class="muscle-hero__popover-kicker">Сердце · кардио</p>
                        <p class="muscle-hero__popover-title">Кардио</p>
                    </div>
                    <button type="button" data-muscle-close class="muscle-hero__popover-close" aria-label="Закрыть">✕</button>
                </div>
                <div class="muscle-hero__popover-body">
                    <span class="muscle-hero__popover-pill" data-tone="${e(cardioTone())}">${e(pill)}</span>
                    <div class="muscle-hero__popover-facts">
                        ${facts.map(([label, value]) => `
                            <div class="muscle-hero__fact">
                                <span class="muscle-hero__fact-label">${e(label)}</span>
                                <span class="muscle-hero__fact-value">${e(value)}</span>
                            </div>
                        `).join('')}
                    </div>
                    <p class="muscle-hero__cardio-hint">Шкала недельных минут: 0 — нет, 1 — до 60, 2 — 60–120, 3 — 120–180, 4 — 180+.</p>
                </div>
                <div class="muscle-hero__popover-actions">
                    <button type="button" data-muscle-cardio-find class="muscle-hero__find-btn" aria-label="Подобрать кардио">Подобрать кардио</button>
                    <button type="button" data-muscle-details class="muscle-hero__details-btn" aria-label="Детали">Детали</button>
                </div>
            `;
        };

        const buildPopoverHtml = () => {
            if (state.selected.cardio) return buildCardioPopoverHtml();
            const { group, region } = state.selected;
            const groupData = state.data?.groups?.[group] || {};
            const regionData = region ? (state.data?.regions?.[region] || {}) : null;
            const tooltipData = regionData || groupData;
            const title = region ? regionLabel(region) : groupLabel(group);
            const kicker = region ? groupLabel(group) : 'Группа мышц';
            const tone = popoverTone(group, region);
            const pill = selectionMetric(group, region);
            const sessions = groupData.sessions_7d || 0;
            const sessionsLabel = `${sessions} ${Utils.pluralize(sessions, 'тренировка', 'тренировки', 'тренировок')}`;

            const facts = [];
            if (!state.data || state.analyticsError) {
                facts.push(['Данные', 'Недоступны']);
            } else if (state.mode === 'recovery') {
                // Recovery is only estimated per parent group in the MVP.
                const scope = region ? ' группы' : '';
                facts.push([`Усталость${scope}`, `${fmtNumber(groupData.fatigue_score)}%`]);
                facts.push([`Восстановление${scope}`, `${fmtNumber(groupData.recovery_pct)}%`]);
                facts.push(['Тренировок', sessionsLabel]);
            } else if (state.mode === 'balance') {
                const tracked = isTrackedRegion(region);
                const metric = balanceMetricFor(group, region);
                const target = metric?.target_weekly || null;
                const scope = region && !tracked ? ' группы' : '';
                facts.push([`Стимул${scope}`, `${fmtNumber(metric?.stimulus_sets_7d)} подх.`]);
                facts.push([`Ориентир${scope}`, target ? `${fmtNumber(target.min)}–${fmtNumber(target.max)} подх.` : '—']);
                facts.push(['Тренировок', sessionsLabel]);
            } else {
                facts.push(['Стимул', `${fmtNumber(tooltipData?.stimulus_sets_7d ?? groupData.stimulus_sets_7d)} подх.`]);
                facts.push(['Тренировок', sessionsLabel]);
                facts.push(['Последняя', groupData.last_trained_at ? Utils.formatRelativeDate(groupData.last_trained_at) : '—']);
            }
            const groupCardio = state.data?.cardio?.muscles?.[group];
            if (groupCardio && Number(groupCardio.minutes_7d) > 0) {
                facts.push(['Кардио-вклад', `${fmtNumber(groupCardio.minutes_7d)} мин`]);
            }
            const exercises = usefulExercises(group, region);

            return `
                <span class="muscle-hero__popover-arrow" aria-hidden="true"></span>
                <div class="muscle-hero__popover-head">
                    <div class="muscle-hero__popover-title-wrap">
                        <p class="muscle-hero__popover-kicker">${e(kicker)}</p>
                        <p class="muscle-hero__popover-title">${e(title)}</p>
                    </div>
                    <button type="button" data-muscle-close class="muscle-hero__popover-close" aria-label="Закрыть">✕</button>
                </div>
                <div class="muscle-hero__popover-body">
                    <span class="muscle-hero__popover-pill" data-tone="${e(tone)}">${e(pill)}</span>
                    <div class="muscle-hero__popover-facts">
                        ${facts.map(([label, value]) => `
                            <div class="muscle-hero__fact">
                                <span class="muscle-hero__fact-label">${e(label)}</span>
                                <span class="muscle-hero__fact-value">${e(value)}</span>
                            </div>
                        `).join('')}
                    </div>
                    ${exercises.length ? `
                        <div class="muscle-hero__popover-exercises">
                            <span>Полезные упражнения</span>
                            <ul>
                                ${exercises.map(name => `<li>${e(name)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}
                </div>
                <div class="muscle-hero__popover-actions">
                    <button type="button" data-muscle-find class="muscle-hero__find-btn" aria-label="Подобрать упражнения">Подобрать упражнения</button>
                    <button type="button" data-muscle-details class="muscle-hero__details-btn" aria-label="Детали">Детали</button>
                </div>
            `;
        };

        /**
         * The tooltip always opens on the left half of the card and the
         * silhouette always parks on the right, so the pair never swaps sides.
         * The map is measured at its resting position and then shifted/scaled
         * with a single transform, which the CSS animates.
         */
        const positionPopover = (panel, options = {}) => {
            const animate = options.animate === true;
            const mapHost = root.querySelector('#muscle-map-host');
            const santaLayer = root.querySelector('.ny-santa-layer');
            const mapcol = root.querySelector('.muscle-hero__mapcol');
            if (!panel || !mapHost || !mapcol || panel.hidden) return;

            panel.style.removeProperty('height');
            panel.style.removeProperty('--arrow-x');
            // Measure at the resting position so repeated taps and in-flight
            // transitions never skew the silhouette bounds.
            mapHost.style.transition = 'none';
            mapHost.style.transform = 'none';
            // The New Year hat lives in a sibling layer; mirror the map's
            // park/scale transform so it stays glued to the head.
            if (santaLayer) {
                santaLayer.style.transition = 'none';
                santaLayer.style.transform = 'none';
            }

            const colRect = mapcol.getBoundingClientRect();
            const mapRect = mapHost.getBoundingClientRect();
            const colW = colRect.width;
            const mapH = mapRect.height;
            const mapTop = mapRect.top - colRect.top;

            let bodyLeft = Infinity;
            let bodyRight = -Infinity;
            mapHost.querySelectorAll('path[data-region]:not([data-hit])').forEach((path) => {
                const rect = path.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                const left = rect.left - colRect.left;
                const right = left + rect.width;
                if (left < bodyLeft) bodyLeft = left;
                if (right > bodyRight) bodyRight = right;
            });
            if (!Number.isFinite(bodyLeft) || !Number.isFinite(bodyRight)) {
                bodyLeft = mapRect.left - colRect.left + mapRect.width * 0.3;
                bodyRight = bodyLeft + mapRect.width * 0.4;
            }

            const edge = 2;
            const gap = 10;
            const tipW = panel.offsetWidth;
            const bodyW = Math.max(1, bodyRight - bodyLeft);
            const hostCenter = mapRect.left - colRect.left + mapRect.width / 2;
            const bodyCenter = (bodyLeft + bodyRight) / 2;
            const applyTransform = (transform) => {
                if (animate) {
                    void mapHost.offsetWidth;
                    mapHost.style.transition = '';
                    mapHost.style.transform = transform;
                    if (santaLayer) {
                        santaLayer.style.transition = '';
                        santaLayer.style.transform = transform;
                    }
                } else {
                    mapHost.style.transform = transform;
                    if (santaLayer) santaLayer.style.transform = transform;
                    void mapHost.offsetWidth;
                    mapHost.style.transition = '';
                    if (santaLayer) santaLayer.style.transition = '';
                }
            };

            const applyCardioLayout = () => {
                const heart = root.querySelector('[data-muscle-cardio]');
                const heartRect = heart ? heart.getBoundingClientRect() : null;
                const heartBottom = heartRect
                    ? heartRect.bottom - colRect.top
                    : mapTop + 88;
                const heartCenterX = heartRect
                    ? heartRect.left + heartRect.width / 2 - colRect.left
                    : colW - 40;
                const tipLeft = Math.max(edge, colW - edge - tipW);
                const tipTop = Math.max(mapTop + 4, heartBottom + 6);
                const availableH = Math.max(190, mapTop + mapH - tipTop - 2);
                const tipHeight = Math.min(availableH, 420);
                panel.style.left = `${Math.round(tipLeft)}px`;
                panel.style.top = `${Math.round(tipTop)}px`;
                panel.style.height = `${Math.round(tipHeight)}px`;
                panel.dataset.side = 'cardio';
                panel.style.setProperty(
                    '--arrow-x',
                    `${Math.round(Math.max(22, Math.min(tipW - 22, heartCenterX - tipLeft)))}px`,
                );

                // Cardio tooltip sits on the right below the heart, so the
                // silhouette parks on the left to keep both visible.
                const bodyRoom = Math.max(52, colW - edge * 2 - gap - tipW);
                const scale = Math.min(1, Math.max(0.56, bodyRoom / bodyW));
                const scaledBodyW = bodyW * scale;
                // Keep the silhouette at its natural spot when there is room;
                // only move it as far left as needed to clear the tooltip.
                const naturalCenter = hostCenter + (bodyCenter - hostCenter) * scale;
                const minCenter = edge + scaledBodyW / 2;
                const maxCenter = tipLeft - gap - scaledBodyW / 2;
                const targetCenter = Math.max(
                    minCenter,
                    Math.min(naturalCenter, Math.max(minCenter, maxCenter)),
                );
                const shift = targetCenter - naturalCenter;
                const transform = `translate3d(${Math.round(shift)}px, 0, 0) scale(${scale.toFixed(3)})`;
                applyTransform(transform);
            };

            if (state.selected.cardio) {
                applyCardioLayout();
                return;
            }

            const selected = [...mapHost.querySelectorAll('path.is-selected')];
            let anchorY = mapTop + mapH / 2;
            if (selected.length) {
                let top = Infinity;
                let bottom = -Infinity;
                selected.forEach((path) => {
                    const rect = path.getBoundingClientRect();
                    top = Math.min(top, rect.top - colRect.top);
                    bottom = Math.max(bottom, rect.top - colRect.top + rect.height);
                });
                anchorY = (top + bottom) / 2;
            }

            const tipH = panel.offsetHeight;
            // Room right for the silhouette when the tooltip sits on the left.
            const bodyRoom = Math.max(52, colW - edge * 2 - gap - tipW);
            const scale = Math.min(1, Math.max(0.56, bodyRoom / bodyW));
            const scaledBodyW = bodyW * scale;
            // Keep the tooltip on the left and the silhouette on the right,
            // centring the pair (the direction never flips).
            const groupLeft = Math.max(edge, (colW - (tipW + gap + scaledBodyW)) / 2);
            const tipLeft = groupLeft;
            const bodyLeftTarget = tipLeft + tipW + gap;
            const targetCenter = bodyLeftTarget + scaledBodyW / 2;
            const shift = targetCenter - (hostCenter + (bodyCenter - hostCenter) * scale);
            const transform = `translate3d(${Math.round(shift)}px, 0, 0) scale(${scale.toFixed(3)})`;

            const tipTop = mapTop + Math.max(0, (mapH - tipH) / 2);
            panel.style.left = `${Math.round(tipLeft)}px`;
            panel.style.top = `${Math.round(tipTop)}px`;
            panel.dataset.side = 'left';

            const centerY = mapTop + mapH / 2;
            const arrowY = centerY + (anchorY - centerY) * scale - tipTop;
            panel.style.setProperty(
                '--arrow-y',
                `${Math.round(Math.max(18, Math.min(tipH - 18, arrowY)))}px`,
            );
            applyTransform(transform);
        };

        const hidePopover = () => {
            const panel = root.querySelector('#muscle-hero-popover');
            const mapHost = root.querySelector('#muscle-map-host');
            const santaLayer = root.querySelector('.ny-santa-layer');
            const mapcol = root.querySelector('.muscle-hero__mapcol');
            if (!panel || panel.hidden) return;
            clearTimeout(state.closeTimer);
            panel.classList.remove('is-open');
            mapcol?.classList.remove('is-popover-open', 'is-cardio-open');
            if (mapHost) mapHost.style.transform = '';
            if (santaLayer) {
                santaLayer.style.transition = '';
                santaLayer.style.transform = '';
            }
            state.closeTimer = setTimeout(() => {
                if (panel.classList.contains('is-open')) return;
                panel.hidden = true;
                panel.innerHTML = '';
                panel.removeAttribute('data-side');
                panel.classList.remove('is-cardio');
                panel.style.removeProperty('height');
                panel.style.removeProperty('--arrow-x');
            }, 280);
        };

        const renderPopover = () => {
            const panel = root.querySelector('#muscle-hero-popover');
            const mapcol = root.querySelector('.muscle-hero__mapcol');
            if (!panel) return;
            const selectedCardio = Boolean(state.selected.cardio);
            if (!state.selected.group && !selectedCardio) {
                hidePopover();
                return;
            }
            const wasOpen = !panel.hidden && panel.classList.contains('is-open');
            clearTimeout(state.closeTimer);
            panel.hidden = false;
            panel.classList.toggle('is-cardio', selectedCardio);
            mapcol?.classList.add('is-popover-open');
            mapcol?.classList.toggle('is-cardio-open', selectedCardio);
            panel.innerHTML = buildPopoverHtml();
            if (wasOpen) {
                positionPopover(panel, { animate: false });
                return;
            }
            positionPopover(panel, { animate: true });
            requestAnimationFrame(() => panel.classList.add('is-open'));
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

        const detailRows = (group, region) => {
            if (state.selected.cardio) {
                const card = cardioData();
                const target = card.target_weekly || CARDIO_DEFAULTS.target_weekly;
                const status = card.volume_status || 'below_target';
                return [
                    ['Минуты за 7 дней', `${fmtNumber(card.minutes_7d)} мин`, true],
                    ['Уровень нагрузки', `${Math.max(0, Math.min(4, Number(card.load_level) || 0))} из 4`, true],
                    [
                        'Баланс',
                        `<span class="rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}">${e(balanceLabel(status))}</span>`,
                        true,
                    ],
                    ['Ориентир', `${fmtNumber(target.min)}–${fmtNumber(target.max)} мин/нед`, true],
                    ['Тренировок за 7 дней', String(card.sessions_7d || 0), true],
                    [
                        'Последнее кардио',
                        card.last_cardio_at
                            ? formatDateTime(card.last_cardio_at)
                            : (state.data ? '—' : 'нет данных'),
                        true,
                    ],
                ];
            }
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
                const tracked = isTrackedRegion(region);
                const metric = balanceMetricFor(group, region);
                const status = balanceStatusFor(group, region);
                const target = metric?.target_weekly || null;
                rows.push([
                    tracked ? 'Баланс региона' : 'Баланс группы',
                    `<span class="rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(status)}">${e(balanceLabel(status))}</span>`,
                    true,
                ]);
                if (region && !tracked) {
                    rows.push(['Область', `${regionLabel(region)} · баланс по группе`, true]);
                    rows.push(['Стимул области за 7 дней', `${fmtNumber(regionData?.stimulus_sets_7d)} подх.`, true]);
                }
                rows.push([
                    region && !tracked ? 'Стимул группы за 7 дней' : 'Стимул за 7 дней',
                    `${fmtNumber(metric?.stimulus_sets_7d)} подх.`,
                    true,
                ]);
                rows.push([
                    'Ориентир',
                    target ? `${fmtNumber(target.min)}–${fmtNumber(target.max)} подх./нед` : '—',
                    true,
                ]);
                if (tracked) {
                    rows.push([
                        'Покрытие регионов группы',
                        `${Math.round(Number(groupData.regional_coverage || 0) * 100)}%`,
                        true,
                    ]);
                } else if (!region && groupData.ramp_rate != null) {
                    rows.push(['Рост к базовому', `×${fmtNumber(groupData.ramp_rate)}`, true]);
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
            const groupCardio = state.data?.cardio?.muscles?.[group];
            if (groupCardio && Number(groupCardio.minutes_7d) > 0) {
                rows.push(['Кардио-вклад за 7 дней', `${fmtNumber(groupCardio.minutes_7d)} мин`, true]);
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
                if (event.target.closest('[data-muscle-cardio-find]')) {
                    closeOnce();
                    this.openCardioExercisePicker(app).catch(() => {});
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
            const isCardio = Boolean(state.selected.cardio);
            if (!group && !isCardio) return;
            const title = isCardio
                ? 'Кардио'
                : (region ? regionLabel(region) : groupLabel(group));
            const subtitle = isCardio
                ? 'Сердце · кардио-нагрузка'
                : (region ? groupLabel(group) : 'Группа мышц');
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
                <p class="mt-3 text-[11px] text-surface-500 dark:text-surface-400">${e(isCardio ? 'Недельная шкала кардио: 0 — нет, 1 — до 60, 2 — 60–120, 3 — 120–180, 4 — 180+ минут.' : MODE_DESCRIPTIONS[state.mode])}</p>
                <button type="button" ${isCardio ? 'data-muscle-cardio-find' : 'data-muscle-find'} class="mt-4 min-h-[44px] w-full rounded-xl bg-lime-500 px-3 py-2.5 text-sm font-bold text-zinc-950 shadow-sm btn-press">
                    ${isCardio ? 'Подобрать кардио →' : 'Подобрать упражнения →'}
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
            if (!state.selected.group && !state.selected.cardio) return;
            const title = state.selected.cardio
                ? 'Кардио'
                : (state.selected.region ? regionLabel(state.selected.region) : groupLabel(state.selected.group));
            openSheet(title, '', (currentSheet) => renderDetailSheet(currentSheet));
        };

        const hasMuscleData = () => {
            if (!state.data) return false;
            const cardio = state.data.cardio || {};
            if (Number(cardio.minutes_7d || 0) > 0 || Number(cardio.sessions_7d || 0) > 0) return true;
            const groups = state.data.groups || {};
            return Object.values(groups).some((group) => (
                Number(group?.stimulus_sets_7d || 0) > 0
                || Number(group?.sessions_7d || 0) > 0
                || Number(group?.primary_sets_7d || 0) > 0
            ));
        };

        const renderEmptyHint = () => {
            const emptyEl = root.querySelector('#muscle-hero-empty');
            if (!emptyEl) return;
            const showEmpty = !state.data || !hasMuscleData();
            emptyEl.hidden = !showEmpty;
            root.classList.toggle('is-empty', showEmpty);
        };

        const renderAll = () => {
            if (state.runId !== this._muscleHeroRun || !root.isConnected) return;
            renderModeTabs();
            renderViewButtons();
            renderLegend();
            renderHeart();
            renderEmptyHint();
            renderPopover();
        };

        const clearSelection = () => {
            state.selected = { group: null, region: null, cardio: false };
            state.map?.select({ group: null, region: null }).catch(() => {});
            renderHeart();
            renderPopover();
        };

        // Delegated listener on the hero root for all inner controls.
        root.addEventListener('click', (event) => {
            const cardioBtn = event.target.closest('[data-muscle-cardio]');
            if (cardioBtn) {
                if (state.selected.cardio) {
                    clearSelection();
                    return;
                }
                state.selected = { group: null, region: null, cardio: true };
                state.map?.select({ group: null, region: null }).catch(() => {});
                renderHeart();
                renderPopover();
                return;
            }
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
                if (state.selected.group) clearSelection();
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
            const closeBtn = event.target.closest('[data-muscle-close]');
            if (closeBtn) {
                clearSelection();
                return;
            }
            const findBtn = event.target.closest('[data-muscle-find]');
            if (findBtn) {
                this.openMuscleExercisePicker(app, state).catch(() => {});
                return;
            }
            const cardioFindBtn = event.target.closest('[data-muscle-cardio-find]');
            if (cardioFindBtn) {
                this.openCardioExercisePicker(app).catch(() => {});
                return;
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
                gender: resolveBodyMapGender(state.app),
                onSelect: (payload) => {
                    if (!payload) return;
                    const next = {
                        group: payload.group || null,
                        region: payload.region || null,
                        cardio: false,
                    };
                    const same = state.selected.group === next.group
                        && (state.selected.region || null) === (next.region || null);
                    if (same) {
                        clearSelection();
                        return;
                    }
                    state.selected = next;
                    renderHeart();
                    renderPopover();
                },
            });
            if (state.mode !== 'load') state.map.setMode(state.mode);
            state.map.setMetrics(state.data?.groups || {}, state.data?.regions || {}, state.data?.cardio || {});
            if (state.view !== 'front') state.map.setView(state.view);
        } else if (mapHost) {
            state.metaUnavailable = Object.keys(state.meta || {}).length === 0;
            mapHost.innerHTML = '<div class="muscle-hero__unavailable">Карта временно недоступна</div>';
        }

        state.resizeHandler = () => {
            const panel = root.querySelector('#muscle-hero-popover');
            if (panel && !panel.hidden) positionPopover(panel, { animate: false });
        };
        window.addEventListener('resize', state.resizeHandler);

        mountHeartSvg();
        renderAll();
    },
};
