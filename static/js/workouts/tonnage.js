/**
 * Tonnage dashboard: aggregated weight moved per week / month / all time.
 *
 * The rendering, the local offline mirror of the server aggregate and the
 * filter sheet live here. The methods are mixed into the `Workouts` object, so
 * `this` is still the workout module and the shared helpers (escapeHtml,
 * recentSessions, stats, app) resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';

// Half the tonnage marker (w-2.5) plus its border, used to keep the marker and
// the guide line inside the plot when the last slot sits at 100%.
const TONNAGE_MARKER_RADIUS = 6;

export const tonnageMethods = {
    tonnageData: null,
    tonnageState: { period: 'week', filters: { start_date: '', end_date: '', muscle_group: '', exercise_name: '', template_id: '' } },

    getTonnageState() {
        if (!this.tonnageState) {
            this.tonnageState = { period: 'week', filters: { start_date: '', end_date: '', muscle_group: '', exercise_name: '', template_id: '' } };
        }
        if (!this.tonnageState.filters) this.tonnageState.filters = { start_date: '', end_date: '', muscle_group: '', exercise_name: '', template_id: '' };
        return this.tonnageState;
    },

    buildTonnageQuery(periodOverride = null) {
        const state = this.getTonnageState();
        const period = periodOverride || state.period;
        const params = new URLSearchParams({ period });
        Object.entries(state.filters).forEach(([key, value]) => {
            if (value !== '' && value !== null && value !== undefined) params.set(key, value);
        });
        return `/workouts/tonnage?${params.toString()}`;
    },

    countActiveTonnageFilters() {
        const { filters } = this.getTonnageState();
        return Object.values(filters).filter(v => v !== '' && v !== null && v !== undefined).length;
    },

    tonnageFilterChips({ meta = {}, templates = [] } = {}) {
        const { filters } = this.getTonnageState();
        const chips = [];
        if (filters.start_date || filters.end_date) {
            const start = filters.start_date || '…';
            const end = filters.end_date || '…';
            chips.push({ key: 'dates', label: `Период: ${start} – ${end}` });
        }
        if (filters.muscle_group) {
            const label = meta?.muscle_groups?.[filters.muscle_group] || filters.muscle_group;
            chips.push({ key: 'muscle_group', label });
        }
        if (filters.exercise_name) {
            chips.push({ key: 'exercise_name', label: `Упражнение: ${filters.exercise_name}` });
        }
        if (filters.template_id) {
            const template = (templates || []).find(item => String(item.id) === String(filters.template_id));
            chips.push({ key: 'template_id', label: `Шаблон: ${template?.name || filters.template_id}` });
        }
        return chips;
    },

    clearTonnageFilter(key) {
        const state = this.getTonnageState();
        if (key === 'dates') {
            state.filters.start_date = '';
            state.filters.end_date = '';
            return true;
        }
        if (key in state.filters) {
            state.filters[key] = '';
            return true;
        }
        return false;
    },

    resetTonnageFilters() {
        this.getTonnageState().filters = {
            start_date: '',
            end_date: '',
            muscle_group: '',
            exercise_name: '',
            template_id: '',
        };
    },

    // Local mirror of get_filtered_tonnage over the already-loaded history, used
    // when the endpoint is unreachable (offline) so the module is never empty.
    computeLocalTonnage(sessions, periodOverride = null) {
        const state = this.getTonnageState();
        const period = periodOverride || state.period;
        const { filters } = state;
        const now = new Date();
        const completed = (sessions || []).filter(s => s.status === 'completed' || !s.status);
        const startOfLocalDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const localKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const localMonthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

        const parseLocalDate = (value, endOfDay = false) => {
            const [y, m, d] = String(value).split('-').map(Number);
            if (!y || !m || !d) return null;
            return endOfDay
                ? new Date(y, m - 1, d, 23, 59, 59, 999)
                : new Date(y, m - 1, d, 0, 0, 0, 0);
        };

        const earliest = completed
            .map(s => new Date(s.completed_at || s.started_at))
            .filter(d => !isNaN(d.getTime()))
            .reduce((min, d) => (min === null || d < min ? d : min), null);

        let start;
        if (filters.start_date) start = parseLocalDate(filters.start_date) || startOfLocalDay(now);
        else if (period === 'month') start = startOfLocalDay(new Date(now.getTime() - 30 * 86400000));
        else if (period === 'all') start = earliest
            ? new Date(earliest.getFullYear(), earliest.getMonth(), 1)
            : new Date(now.getFullYear(), now.getMonth(), 1);
        else start = startOfLocalDay(new Date(now.getTime() - 7 * 86400000));

        const end = filters.end_date ? (parseLocalDate(filters.end_date, true) || now) : now;
        const needle = (filters.exercise_name || '').trim().toLowerCase();
        const templateId = filters.template_id ? parseInt(filters.template_id, 10) : null;
        const muscleGroup = filters.muscle_group || '';

        const granularity = period === 'all' ? 'month' : 'day';
        const bucketMap = new Map();
        if (granularity === 'month') {
            const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
            const lastMonth = new Date(end.getFullYear(), end.getMonth(), 1);
            while (cursor <= lastMonth) {
                const key = localMonthKey(cursor);
                bucketMap.set(key, {
                    key,
                    label: `${cursor.toLocaleDateString('ru-RU', { month: 'short' })} ${cursor.getFullYear()}`,
                    tonnage_kg: 0,
                    workouts: 0,
                    sets_count: 0,
                });
                cursor.setMonth(cursor.getMonth() + 1);
            }
        } else {
            const cursor = startOfLocalDay(start);
            const lastDay = startOfLocalDay(end);
            while (cursor <= lastDay) {
                const key = localKey(cursor);
                bucketMap.set(key, {
                    key,
                    label: `${cursor.getDate()} ${cursor.toLocaleDateString('ru-RU', { month: 'short' })}`,
                    tonnage_kg: 0,
                    workouts: 0,
                    sets_count: 0,
                });
                cursor.setDate(cursor.getDate() + 1);
            }
        }

        let total = 0;
        let workouts = 0;
        let sets = 0;
        (sessions || []).forEach(session => {
            if (session.status && session.status !== 'completed') return;
            if (templateId && session.template_id !== templateId) return;
            const stamp = new Date(session.completed_at || session.started_at);
            if (isNaN(stamp.getTime()) || stamp < start || stamp > end) return;

            let sessionTonnage = 0;
            let sessionSets = 0;
            (session.exercises || []).forEach(ex => {
                if (needle && !(ex.name || '').trim().toLowerCase().includes(needle)) return;
                if (muscleGroup) {
                    const targets = Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [];
                    const primary = new Set(
                        targets.filter(t => t && t.role === 'primary').map(t => t.muscle_group)
                    );
                    if (!primary.size && ex.muscle_group) primary.add(ex.muscle_group);
                    if (!primary.has(muscleGroup)) return;
                }
                (ex.sets || []).forEach(set => {
                    if (!set.is_completed) return;
                    if (String(set.set_type || 'normal').toLowerCase() === 'warmup') return;
                    if (set.weight_kg == null) return;
                    if (set.reps == null) return;
                    sessionTonnage += set.weight_kg * set.reps;
                    sessionSets += 1;
                });
            });

            // Sessions without any matching set are excluded, like the
            // server's inner join does.
            if (sessionSets === 0) return;

            total += sessionTonnage;
            sets += sessionSets;
            workouts += 1;
            const key = granularity === 'month' ? localMonthKey(stamp) : localKey(stamp);
            const bucket = bucketMap.get(key);
            if (bucket) {
                bucket.tonnage_kg += sessionTonnage;
                bucket.sets_count += sessionSets;
                bucket.workouts += 1;
            }
        });

        const series = [...bucketMap.values()].map(bucket => ({ ...bucket, tonnage_kg: Math.round(bucket.tonnage_kg * 10) / 10 }));
        return {
            period,
            total_tonnage_kg: Math.round(total * 10) / 10,
            workouts_count: workouts,
            sets_count: sets,
            avg_tonnage_kg: workouts ? Math.round((total / workouts) * 10) / 10 : 0,
            previous_total_tonnage_kg: null,
            delta_kg: null,
            delta_percent: null,
            granularity,
            series,
        };
    },

    renderTonnageModule(data) {
        const { period } = this.getTonnageState();
        const hasFilters = this.countActiveTonnageFilters() > 0;
        const fallback = !data;
        const payload = data || this.computeLocalTonnage(this.recentSessions);
        const total = Math.round(payload.total_tonnage_kg || 0);
        const deltaPercent = payload.delta_percent;

        const tabs = [
            { value: 'week', label: 'Неделя' },
            { value: 'month', label: 'Месяц' },
            { value: 'all', label: 'Всё время' },
        ];

        const streakWeeks = Number(this.stats?.current_streak_weeks) || 0;

        return `
            <div class="glass rounded-2xl p-4">
                <div class="flex justify-between items-center gap-2 mb-3">
                    <div class="flex items-baseline gap-2 min-w-0">
                        <h3 class="text-sm font-semibold text-surface-500 uppercase tracking-wider truncate">Общий тоннаж</h3>
                        ${streakWeeks > 0 ? `<span class="text-[11px] font-semibold text-primary-600 dark:text-primary-400 flex-shrink-0">Серия: ${streakWeeks} нед.</span>` : ''}
                    </div>
                    <button type="button" data-action="tonnage-open-filters"
                            class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold flex-shrink-0 ${hasFilters
                                ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400'
                                : 'glass text-surface-500 dark:text-surface-400'}">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 2v-5.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"/></svg>
                        Фильтры${hasFilters ? ` · ${this.countActiveTonnageFilters()}` : ''}
                    </button>
                </div>

                <div class="flex gap-1 p-1 rounded-xl bg-surface-100 dark:bg-white/5 mb-3">
                    ${tabs.map(tab => `
                        <button type="button" data-action="tonnage-period" data-period="${tab.value}"
                                class="flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${period === tab.value
                                    ? 'bg-surface-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                    : 'text-surface-500 dark:text-surface-400'}">
                            ${tab.label}
                        </button>
                    `).join('')}
                </div>

                <div class="grid grid-cols-3 gap-2 text-center mb-3">
                    <div class="bg-surface-50 dark:bg-white/5 p-2.5 rounded-xl">
                        <div class="text-xs text-surface-400">Тоннаж</div>
                        <div class="text-lg font-bold">${(total / 1000).toFixed(total >= 1000 ? 1 : 2)} т</div>
                    </div>
                    <div class="bg-surface-50 dark:bg-white/5 p-2.5 rounded-xl">
                        <div class="text-xs text-surface-400">Тренировок</div>
                        <div class="text-lg font-bold">${payload.workouts_count || 0}</div>
                    </div>
                    <div class="bg-surface-50 dark:bg-white/5 p-2.5 rounded-xl">
                        <div class="text-xs text-surface-400">Ср. за тренировку</div>
                        <div class="text-lg font-bold">${Math.round(payload.avg_tonnage_kg || 0)} кг</div>
                    </div>
                </div>

                ${Components.tonnageLineChart(payload.series)}

                <div class="mt-3 pt-3 border-t border-surface-200 dark:border-white/10 text-xs text-surface-500 dark:text-surface-400 flex items-center justify-between gap-2">
                    <span>${deltaPercent === null || deltaPercent === undefined
                        ? 'Нет данных для сравнения с прошлым периодом'
                        : `К прошлому периоду: <span class="${deltaPercent >= 0 ? 'text-lime-600 dark:text-lime-400' : 'text-rose-500 dark:text-rose-400'} font-semibold">${deltaPercent >= 0 ? '+' : ''}${deltaPercent}%</span>`}</span>
                    <button type="button" data-action="view-statistics"
                            class="flex-shrink-0 text-xs font-semibold text-primary-600 dark:text-primary-400">Вся статистика →</button>
                </div>
                ${fallback ? '<div class="mt-1.5 text-[10px] text-amber-600 dark:text-amber-400 text-right">офлайн-данные</div>' : ''}
            </div>
        `;
    },

    bindTonnageModuleEvents(container, app) {
        container.querySelectorAll('[data-action="tonnage-period"]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.getTonnageState().period = btn.dataset.period;
                this.refreshTonnageModule(app)
                    .catch(error => console.warn('[Workouts] Tonnage refresh failed:', error));
            });
        });
        container.querySelectorAll('[data-action="tonnage-open-filters"]').forEach(btn => {
            btn.addEventListener('click', () => this.showTonnageFiltersSheet(app));
        });
        container.querySelectorAll('[data-action="view-statistics"]').forEach(btn => {
            btn.addEventListener('click', () => app.openWorkoutRoute({ view: 'home', scrollTo: '#workouts-progress' }));
        });
        container.querySelectorAll('[data-role="tonnage-chart"]').forEach(chart => {
            this.bindTonnageChart(chart);
        });
    },

    // Hover / tap indicators for the tonnage area chart. The chart markup owns
    // the geometry (slot x/y per point); this only drives the marker, the guide
    // line and the readout, and falls back to the last point on pointer leave.
    bindTonnageChart(chart) {
        let points = [];
        try {
            points = JSON.parse(chart.dataset.points || '[]');
        } catch (error) {
            console.warn('[Workouts] Malformed tonnage chart data:', error);
            return;
        }
        if (!points.length) return;

        const marker = chart.querySelector('[data-tonnage-marker]');
        const guide = chart.querySelector('[data-tonnage-guide]');
        const readout = chart.querySelector('[data-tonnage-readout]');
        const plot = marker?.parentElement || null;
        const defaultIndex = points.length - 1;
        const defaultReadout = readout?.textContent || '';

        const formatValue = (value) => `${Math.round(value).toLocaleString('ru-RU')} кг`;

        // The marker is 10px wide and centred on its x, so the first/last slot
        // would push it (and the guide) past the plot on narrow viewports.
        // Inset by the radius as a share of the measured plot width.
        const clampX = (x) => {
            const width = plot?.getBoundingClientRect().width || 0;
            if (!width) return Math.min(100, Math.max(0, x));
            const inset = (TONNAGE_MARKER_RADIUS / width) * 100;
            return Math.min(100 - inset, Math.max(inset, x));
        };

        const place = (index) => {
            const point = points[index];
            if (!point) return null;
            const x = clampX(point.x);
            if (marker) {
                marker.style.left = `${x}%`;
                marker.style.top = `${point.y}%`;
                marker.classList.remove('opacity-0');
            }
            if (guide) {
                guide.style.left = `${x}%`;
                guide.classList.remove('opacity-0');
            }
            return point;
        };

        const show = (index) => {
            const point = place(index);
            if (!point) return;
            if (readout) {
                readout.textContent = point.label ? `${point.label}: ${formatValue(point.value)}` : formatValue(point.value);
            }
        };

        // Resting state keeps the period total visible instead of the last
        // (often empty) bucket; once the user points at or taps a bucket, that
        // value stays on screen (leaving the plot no longer resets it).
        const reset = () => {
            place(defaultIndex);
            if (readout) readout.textContent = defaultReadout;
        };

        chart.querySelectorAll('[data-tonnage-hit]').forEach(hit => {
            const index = Number(hit.dataset.tonnageHit);
            hit.addEventListener('pointerenter', () => show(index));
            // Touch devices have no hover, so a tap pins the same indicator.
            hit.addEventListener('pointerdown', () => show(index));
            hit.addEventListener('click', () => show(index));
        });

        // Anchor the indicator on the latest point right after mount, so the
        // chart never opens with a missing/misplaced marker.
        reset();
    },

    async refreshTonnageModule(app) {
        const host = document.getElementById('tonnage-module');
        if (!host) return;
        try {
            const data = await API.get(this.buildTonnageQuery(), app.state.tokens.access);
            this.tonnageData = data;
        } catch (error) {
            console.warn('[Workouts] Tonnage request failed, falling back to local history:', error);
            this.tonnageData = null;
        }
        // The dashboard may have navigated away while the request was in flight
        const current = document.getElementById('tonnage-module');
        if (!current) return;
        current.innerHTML = this.renderTonnageModule(this.tonnageData);
        this.bindTonnageModuleEvents(current, app);
    },

    // Bottom sheet with the advanced tonnage filters: date range, muscle group,
    // exercise and source template.
    async showTonnageFiltersSheet(app, { onApply = null } = {}) {
        this.app = app;
        const state = this.getTonnageState();
        const token = app.state.tokens?.access || null;
        // Re-opening replaces the previous sheet: close it through its own
        // handler so the body scroll lock is released instead of leaking.
        this.closeTonnageFiltersSheet();

        let meta = { muscle_groups: {} };
        let templates = [];
        const exerciseNames = [...new Set(
            (this.recentSessions || []).flatMap(s => (s.exercises || []).map(ex => ex.name).filter(Boolean))
        )].sort((a, b) => a.localeCompare(b, 'ru'));

        // Catalog meta and templates are optional: the sheet must still work
        // offline with whatever is already known client-side.
        if (navigator.onLine !== false) {
            const [metaResult, templatesResult] = await Promise.all([
                API.get('/workouts/exercises/meta', token).catch(() => null),
                API.get('/workouts/templates', token).catch(() => null),
            ]);
            if (metaResult) meta = metaResult;
            if (Array.isArray(templatesResult)) templates = templatesResult;
        }

        const filters = state.filters;
        const groupOptions = Object.entries(meta.muscle_groups || {});

        const sheet = document.createElement('div');
        sheet.id = 'tonnageFiltersSheet';
        sheet.className = 'drum-sheet fixed inset-0 z-[60] pointer-events-auto';
        sheet.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-action="tonnage-filters-close"></div>
            <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 rounded-t-2xl border-t border-zinc-200 dark:border-white/10 flex flex-col drum-sheet-safe" role="dialog" aria-modal="true" aria-labelledby="tonnage-filters-title">
                <div class="w-10 h-1 rounded-full bg-zinc-300 dark:bg-white/20 mx-auto drum-sheet-handle flex-shrink-0"></div>
                <div class="flex items-start justify-between gap-3 px-4 pt-1 pb-2">
                    <div class="min-w-0">
                        <div class="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Тоннаж</div>
                        <div id="tonnage-filters-title" class="text-base font-bold">Фильтры</div>
                    </div>
                    <button type="button" data-action="tonnage-filters-close" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
                </div>

                <div class="px-4 pb-4 overflow-y-auto space-y-4">
                    <div>
                        <label class="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Период (даты)</label>
                        <div class="flex gap-2 mt-1.5">
                            <input type="date" data-filter="start_date" value="${this.escapeHtml(filters.start_date)}"
                                   class="flex-1 px-3 py-2.5 text-sm glass-input rounded-xl">
                            <input type="date" data-filter="end_date" value="${this.escapeHtml(filters.end_date)}"
                                   class="flex-1 px-3 py-2.5 text-sm glass-input rounded-xl">
                        </div>
                        <p class="text-[11px] text-zinc-500 mt-1.5">Указанные даты заменяют переключатель «Неделя / Месяц / Всё время».</p>
                    </div>

                    <div>
                        <label class="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold" for="tonnage-filter-group">Группа мышц</label>
                        <select id="tonnage-filter-group" data-filter="muscle_group" class="w-full px-3 py-2.5 text-sm glass-input rounded-xl mt-1.5">
                            <option value="">Любая</option>
                            ${groupOptions.map(([slug, label]) => `
                                <option value="${slug}" ${filters.muscle_group === slug ? 'selected' : ''}>${this.escapeHtml(label)}</option>
                            `).join('')}
                        </select>
                    </div>

                    <div>
                        <label class="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold" for="tonnage-filter-exercise">Упражнение</label>
                        <input id="tonnage-filter-exercise" type="text" list="tonnage-exercise-options" data-filter="exercise_name"
                               value="${this.escapeHtml(filters.exercise_name)}" placeholder="Любое упражнение"
                               class="w-full px-3 py-2.5 text-sm glass-input rounded-xl mt-1.5">
                        <datalist id="tonnage-exercise-options">
                            ${exerciseNames.map(name => `<option value="${this.escapeHtml(name)}"></option>`).join('')}
                        </datalist>
                    </div>

                    <div>
                        <label class="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold" for="tonnage-filter-template">Шаблон</label>
                        <select id="tonnage-filter-template" data-filter="template_id" class="w-full px-3 py-2.5 text-sm glass-input rounded-xl mt-1.5">
                            <option value="">Любой</option>
                            ${templates.map(t => `
                                <option value="${t.id}" ${String(filters.template_id) === String(t.id) ? 'selected' : ''}>${this.escapeHtml(t.name)}</option>
                            `).join('')}
                        </select>
                    </div>
                </div>

                <div class="px-4 pb-4 pt-2 flex gap-2 border-t border-zinc-200 dark:border-white/10">
                    <button type="button" data-action="tonnage-filters-reset"
                            class="flex-1 py-3 rounded-2xl glass text-sm font-semibold">Сбросить</button>
                    <button type="button" data-action="tonnage-filters-apply"
                            class="flex-1 py-3 rounded-2xl bg-lime-500 text-zinc-950 font-bold text-sm shadow-md btn-press">Применить</button>
                </div>
            </div>
        `;

        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };
        // Scroll lock: remember whether the body was already locked by another
        // sheet so closing this one never unlocks scrolling we do not own.
        const bodyWasLocked = document.body.classList.contains('overflow-hidden');
        let closed = false;
        const close = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown);
            if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
            sheet.remove();
            if (this._tonnageFiltersClose === close) this._tonnageFiltersClose = null;
        };
        this._tonnageFiltersClose = close;

        sheet.addEventListener('click', (e) => {
            const action = e.target.closest('[data-action]')?.dataset.action;
            if (action === 'tonnage-filters-close') close();
            if (action === 'tonnage-filters-reset') {
                state.filters = { start_date: '', end_date: '', muscle_group: '', exercise_name: '', template_id: '' };
                close();
                if (onApply) onApply();
                else this.refreshTonnageModule(app);
            }
            if (action === 'tonnage-filters-apply') {
                sheet.querySelectorAll('[data-filter]').forEach(input => {
                    state.filters[input.dataset.filter] = input.value || '';
                });
                close();
                if (onApply) onApply();
                else this.refreshTonnageModule(app);
            }
        });
        document.addEventListener('keydown', onKeydown);

        (document.getElementById('modals') || document.body).appendChild(sheet);
        document.body.classList.add('overflow-hidden');
    },

    // Safe to call when no filters sheet is open.
    closeTonnageFiltersSheet() {
        this._tonnageFiltersClose?.();
    },
};
