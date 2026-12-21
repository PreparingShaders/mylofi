/**
 * Workout plan UI: the home "Мой план" card, the plan/program screen, the
 * draft review/activation flow and the manual plan presets sheet.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import {
    AI_PROGRAM_BADGE,
    AI_PROGRAM_BADGE_SHORT,
    AI_PROGRAM_DISCLAIMER,
} from './constants.js';
import { openProgramWizard } from './programWizard.js';

const GOAL_LABELS = {
    general: 'Тонус и общая форма',
    fat_loss: 'Похудение и тонус',
    hypertrophy: 'Набор мышц',
    strength: 'Сила',
    endurance: 'Выносливость',
};

const SPLIT_LABELS = {
    full_body: 'Всё тело',
    upper_lower: 'Верх / низ',
    ppl: 'Тяни / толкай / ноги',
    bro: 'Сплит',
    custom: 'Свой набор дней',
};

const MANUAL_PRESETS = [
    {
        value: 'full_body_1',
        label: '1 тренировка — всё тело',
        description: 'Одна тренировка на всё тело — удобно для старта',
    },
    {
        value: 'full_body_3',
        label: '3 тренировки — всё тело (A / B / C)',
        description: 'Три разные тренировки на всё тело в неделю',
    },
    {
        value: 'split_3',
        label: '3 тренировки — сплит (верх / низ / всё)',
        description: 'Верх тела, низ тела и общая тренировка',
    },
    {
        value: 'custom',
        label: 'Свой набор дней',
        description: 'Создать пустой план и добавить дни самостоятельно',
    },
];

function isOnline(app) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatDayTarget(ex) {
    const cardio = (ex.exercise_type || 'weight_reps') !== 'weight_reps';
    if (cardio) {
        const bits = [`${ex.target_sets || 1} подх.`];
        if (Number(ex.target_duration_seconds) > 0) bits.push(Utils.formatDurationHuman(Number(ex.target_duration_seconds)));
        if (Number(ex.target_distance_m) > 0) bits.push(`${Number((ex.target_distance_m / 1000).toFixed(2))} км`);
        return bits.join(' · ');
    }
    return `${ex.target_sets || 1} подх. × ${ex.target_reps || 10} повт.${ex.rest_seconds ? ` · отдых ${ex.rest_seconds} с` : ''}`;
}

function dayTemplateShape(day, program = null) {
    return {
        id: day.template_id,
        name: day.name,
        description: day.focus,
        program_id: program?.id ?? day.program_id ?? null,
        program_day_index: day.program_day_index,
        source: day.source,
        exercises: day.exercises || [],
    };
}

export const programMethods = {
    _programWatchCleanup: null,

    stopProgramWatch() {
        if (this._programWatchCleanup) {
            try { this._programWatchCleanup(); } catch (error) { /* ignore */ }
            this._programWatchCleanup = null;
        }
    },

    stopHomeProgramWatch() {
        if (this._homeProgramWatchCleanup) {
            try { this._homeProgramWatchCleanup(); } catch (error) { /* ignore */ }
            this._homeProgramWatchCleanup = null;
        }
    },

    watchHomePendingProgram(app, programs) {
        this.stopHomeProgramWatch();
        const picked = this.pickHomeProgram(programs);
        if (!picked || picked.kind !== 'pending' || !picked.program) return;
        const program = picked.program;
        let stopped = false;
        let timer = null;
        let wsCleanup = null;
        const stop = () => {
            if (stopped) return;
            stopped = true;
            if (timer) clearTimeout(timer);
            timer = null;
            if (wsCleanup) {
                try { wsCleanup(); } catch (error) { /* ignore */ }
                wsCleanup = null;
            }
            if (this._homeProgramWatchCleanup === stop) this._homeProgramWatchCleanup = null;
        };
        this._homeProgramWatchCleanup = stop;
        const refresh = () => {
            if (stopped) return;
            stop();
            if (this.route?.view === 'home' && app.elements.pageContent?.querySelector('[data-workouts-home]')) {
                this.renderHome(app.elements.pageContent, app);
            }
        };
        if (app.realtime) {
            wsCleanup = app.realtime.on('workout_program_ready', (payload) => {
                if (payload && Number(payload.program_id) === Number(program.id)) refresh();
            });
        }
        const poll = async () => {
            if (stopped) return;
            try {
                const fresh = await API.getFresh(`/workouts/programs/${program.id}`, app.state.tokens.access);
                if (stopped) return;
                if (fresh && fresh.ai_status !== 'pending') {
                    refresh();
                    return;
                }
            } catch (error) {
                /* retry while pending */
            }
            if (!stopped) timer = setTimeout(poll, 2500);
        };
        timer = setTimeout(poll, 2500);
    },

    // ------------------------------------------------------------------
    // Home "Мой план" card
    // ------------------------------------------------------------------
    pickHomeProgram(programs) {
        const list = Array.isArray(programs) ? programs : [];
        const active = list.find((p) => p.status === 'active');
        if (active) return { kind: 'active', program: active };
        const pending = list.find((p) => p.ai_status === 'pending');
        if (pending) return { kind: 'pending', program: pending };
        const draftReady = list.find((p) => p.status === 'draft' && p.ai_status === 'ready');
        if (draftReady) return { kind: 'draft', program: draftReady };
        const draft = list.find((p) => p.status === 'draft');
        if (draft) return { kind: 'draft', program: draft };
        return null;
    },

    renderMyPlanCard(programs) {
        const picked = this.pickHomeProgram(programs);
        if (!picked) return '';
        const { kind, program } = picked;
        const days = program.days || [];
        const daysPerWeek = Math.max(1, Number(program.days_per_week) || days.length || 3);
        if (kind === 'pending') {
            return `
                <section class="my-plan-card glass" aria-label="Мой план" data-plan-open data-program-id="${program.id}">
                    <div class="my-plan-card__head">
                        <span class="my-plan-card__eyebrow">МОЙ ПЛАН</span>
                        <span class="my-plan-card__status-pill">Готовим…</span>
                    </div>
                    <div class="my-plan-card__row">
                        <div class="min-w-0 flex-1">
                            <p class="my-plan-card__name">Готовим план…</p>
                            <p class="my-plan-card__sub">ИИ подбирает упражнения — план появится здесь</p>
                        </div>
                        <span class="my-plan-card__spinner" aria-hidden="true"></span>
                    </div>
                </section>
            `;
        }
        if (kind === 'draft') {
            return `
                <section class="my-plan-card glass my-plan-card--ready" aria-label="Мой план">
                    <div class="my-plan-card__head">
                        <span class="my-plan-card__eyebrow">МОЙ ПЛАН</span>
                        <button type="button" class="my-plan-card__link" data-plan-open data-program-id="${program.id}">Все →</button>
                    </div>
                    <div class="my-plan-card__row">
                        <div class="min-w-0 flex-1">
                            <p class="my-plan-card__name">План готов — проверить</p>
                            <p class="my-plan-card__sub">${escapeHtml(program.name || 'Мой план')} · ${days.length} ${Utils.pluralize(days.length, 'день', 'дня', 'дней')}</p>
                        </div>
                        <button type="button" class="diary-start-btn" data-plan-open data-program-id="${program.id}">Открыть</button>
                    </div>
                </section>
            `;
        }
        const progress = program.progress || {};
        const completed = Math.max(0, Number(progress.completed_this_week) || 0);
        const dotCount = Math.max(1, daysPerWeek);
        const dots = Array.from({ length: dotCount }, (_, i) =>
            `<span class="my-plan-dot ${i < Math.min(completed, dotCount) ? 'is-done' : ''}"></span>`
        ).join('');
        const nextNumber = progress.next_day_number || 1;
        const dayCount = days.length || daysPerWeek;
        const nextDay = days.find((day) => day.template_id === progress.next_day_template_id);
        const canStart = Boolean(progress.next_day_template_id);
        return `
            <section class="my-plan-card glass my-plan-card--active" aria-label="Мой план">
                <div class="my-plan-card__head">
                    <span class="my-plan-card__eyebrow">МОЙ ПЛАН</span>
                    <button type="button" class="my-plan-card__link" data-plan-open data-program-id="${program.id}">Все →</button>
                </div>
                <p class="my-plan-card__name">${escapeHtml(program.name || 'Мой план')} · ${daysPerWeek} ${Utils.pluralize(daysPerWeek, 'день', 'дня', 'дней')} в неделю</p>
                <div class="my-plan-card__row">
                    <div class="min-w-0 flex-1">
                        <p class="my-plan-card__sub">
                            День ${nextNumber} из ${dayCount}${progress.next_day_name ? ` · ${escapeHtml(progress.next_day_name)}` : ''}
                        </p>
                        <div class="my-plan-card__progress" aria-label="Прогресс недели: ${completed} из ${daysPerWeek}">
                            <span class="my-plan-dots" aria-hidden="true">${dots}</span>
                            <span class="my-plan-card__progress-text">на этой неделе: ${completed} из ${daysPerWeek}</span>
                        </div>
                    </div>
                    <button type="button" class="diary-start-btn" data-plan-start-next
                            data-program-id="${program.id}"
                            data-template-id="${progress.next_day_template_id || ''}"
                            ${canStart ? '' : 'disabled'}>Начать</button>
                </div>
            </section>
        `;
    },

    bindMyPlanEvents(container, app, programs) {
        container.querySelectorAll('[data-plan-open]').forEach((el) => {
            el.addEventListener('click', (event) => {
                event.stopPropagation();
                const id = el.dataset.programId || this.pickHomeProgram(programs)?.program?.id;
                if (id) this.openWorkoutView(app, 'program', { id });
            });
        });
        container.querySelectorAll('[data-plan-start-next]').forEach((btn) => {
            btn.addEventListener('click', async (event) => {
                event.stopPropagation();
                const picked = this.pickHomeProgram(programs);
                const program = picked?.program;
                if (!program) return;
                const day = (program.days || []).find((item) => String(item.template_id) === String(btn.dataset.templateId))
                    || (program.days || []).find((item) => item.template_id === program.progress?.next_day_template_id);
                if (!day) return;
                await this.startProgramDay(app, program, day, btn);
            });
        });
    },

    // ------------------------------------------------------------------
    // Wizard / manual sheet
    // ------------------------------------------------------------------
    async openProgramWizard(app) {
        return openProgramWizard(app, {
            onManual: () => this.openManualPlanSheet(app),
            onOpenProgram: (programId) => {
                this.openWorkoutView(app, 'program', { id: programId });
            },
        });
    },

    openManualPlanSheet(app) {
        this.closeManualPlanSheet?.();
        const online = isOnline(app);
        let selected = 'full_body_3';
        const sheet = document.createElement('div');
        sheet.id = 'manual-plan-sheet';
        sheet.className = 'drum-sheet fixed inset-0 z-[60] pointer-events-auto';
        sheet.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-manual-close></div>
            <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 flex max-h-[90dvh] flex-col rounded-t-2xl border-t border-zinc-200 bg-white text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100" role="dialog" aria-modal="true" aria-labelledby="manual-plan-title">
                <div class="drum-sheet-handle mx-auto h-1 w-10 flex-shrink-0 rounded-full bg-zinc-300 dark:bg-white/20"></div>
                <div class="flex items-start justify-between gap-3 px-4 pb-2 pt-1">
                    <div>
                        <div class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Тренировка</div>
                        <h2 id="manual-plan-title" class="text-base font-bold">Что собираем?</h2>
                    </div>
                    <button type="button" data-manual-close class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-sm text-zinc-500 dark:bg-white/5 dark:text-zinc-400">✕</button>
                </div>
                <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-5">
                    <button type="button" data-manual-start class="drum-option w-full">
                        <span class="drum-option__icon">▶</span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block text-sm font-semibold">Начать тренировку сейчас</span>
                            <span class="block text-[11px] text-zinc-500">Выбрать упражнения и сразу приступить</span>
                        </span>
                    </button>
                    <div class="pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Собрать план тренировок</div>
                    <div class="space-y-2" role="radiogroup" aria-label="Пресет плана">
                        ${MANUAL_PRESETS.map((preset) => `
                            <button type="button" role="radio" aria-checked="${preset.value === selected}"
                                    data-manual-preset="${preset.value}"
                                    class="manual-plan-option ${preset.value === selected ? 'is-active' : ''}">
                                <span class="manual-plan-option__radio" aria-hidden="true"></span>
                                <span class="min-w-0 flex-1 text-left">
                                    <span class="block text-sm font-semibold">${preset.label}</span>
                                    <span class="block text-[11px] text-zinc-500">${preset.description}</span>
                                </span>
                            </button>
                        `).join('')}
                    </div>
                    <p class="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Дни плана собираются в одном конструкторе. План можно активировать, когда в каждом дне есть упражнения.
                    </p>
                    <button type="button" data-manual-create ${online ? '' : 'disabled'}
                            class="w-full rounded-2xl bg-lime-500 py-3 text-sm font-bold text-zinc-950 shadow-md btn-press ${online ? '' : 'opacity-40'}">
                        ${online ? 'Создать план' : 'Для сохранения нужно подключение'}
                    </button>
                </div>
            </div>
        `;
        const bodyWasLocked = document.body.classList.contains('overflow-hidden');
        let closed = false;
        const closeOnce = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown);
            if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
            sheet.remove();
            if (this._manualPlanSheetClose === closeOnce) this._manualPlanSheetClose = null;
        };
        const onKeydown = (event) => {
            if (event.key === 'Escape') closeOnce();
        };
        this._manualPlanSheetClose = closeOnce;
        this.closeManualPlanSheet = closeOnce;

        sheet.addEventListener('click', async (event) => {
            if (event.target.closest('[data-manual-close]')) {
                closeOnce();
                return;
            }
            if (event.target.closest('[data-manual-start]')) {
                closeOnce();
                this.openWorkoutBuilder(app, { context: 'create' });
                return;
            }
            const presetBtn = event.target.closest('[data-manual-preset]');
            if (presetBtn) {
                selected = presetBtn.dataset.manualPreset;
                sheet.querySelectorAll('[data-manual-preset]').forEach((btn) => {
                    const active = btn.dataset.manualPreset === selected;
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-checked', String(active));
                });
                return;
            }
            if (event.target.closest('[data-manual-create]')) {
                if (!isOnline(app)) {
                    app.showToast('Для сохранения нужно подключение', 'info');
                    return;
                }
                const createBtn = event.target.closest('[data-manual-create]');
                createBtn.disabled = true;
                createBtn.textContent = 'Создаём...';
                try {
                    const program = await API.postImmediate('/workouts/programs', {
                        preset: selected,
                    }, app.state.tokens.access);
                    closeOnce();
                    app.showToast('План создан — соберите дни', 'success');
                    await this.openWorkoutView(app, 'program', { id: program.id });
                } catch (error) {
                    app.showToast(error?.message || 'Не удалось создать план', 'error');
                    createBtn.disabled = false;
                    createBtn.textContent = 'Создать план';
                }
            }
        });
        document.addEventListener('keydown', onKeydown);
        (document.getElementById('modals') || document.body).appendChild(sheet);
        document.body.classList.add('overflow-hidden');
    },

    closeManualPlanSheet() {
        this._manualPlanSheetClose?.();
    },

    // ------------------------------------------------------------------
    // Program screen
    // ------------------------------------------------------------------
    async renderProgramScreen(container, app, programId = null) {
        this.stopProgramWatch();
        this.app = app;
        this.stopWorkoutTimer();
        const token = app.state.tokens.access;
        const runId = (this._programScreenRun = (this._programScreenRun || 0) + 1);
        this.stopHomeProgramWatch?.();

        const body = this.renderWorkoutsSubscreen(container, app, {
            title: 'План тренировок',
            backView: 'home',
            body: `
                <div class="space-y-3">
                    <div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>
                    <div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>
                </div>
            `,
        });
        if (!body) return;

        let program = null;
        if (programId != null && programId !== '') {
            try {
                program = await API.get(`/workouts/programs/${programId}`, token);
            } catch (error) {
                program = null;
            }
        } else {
            try {
                const list = await API.get('/workouts/programs', token);
                const programs = Array.isArray(list) ? list : [];
                const picked = this.pickHomeProgram(programs);
                program = picked?.program || programs[0] || null;
            } catch (error) {
                program = null;
            }
        }
        if (runId !== this._programScreenRun || this.route?.view !== 'program' || !body.isConnected) return;

        if (!program) {
            this.renderProgramEmpty(body, app);
            return;
        }
        this.renderProgramBody(body, app, program);
    },

    renderProgramEmpty(body, app) {
        body.innerHTML = `
            <div class="glass rounded-2xl p-5 text-center">
                <div class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-lime-500/15 text-2xl text-lime-600 dark:text-lime-300">◷</div>
                <h2 class="text-base font-bold">Плана пока нет</h2>
                <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Составьте план с ИИ-тренером или соберите его сами из готовых пресетов.
                </p>
                <div class="mt-4 grid gap-2">
                    <button type="button" data-program-empty-ai class="rounded-xl bg-lime-500 py-3 text-sm font-bold text-zinc-950 shadow-sm btn-press">✦ Составить план тренировок с ИИ</button>
                    <button type="button" data-program-empty-manual class="rounded-xl border border-zinc-200 py-3 text-sm font-semibold dark:border-white/10">Собрать самому</button>
                </div>
            </div>
        `;
        body.querySelector('[data-program-empty-ai]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openProgramWizard(app);
        });
        body.querySelector('[data-program-empty-manual]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openManualPlanSheet(app);
        });
    },

    renderProgramBody(body, app, program) {
        const days = [...(program.days || [])].sort((a, b) => (a.program_day_index ?? 0) - (b.program_day_index ?? 0));
        const isPending = program.ai_status === 'pending';
        const isFailed = program.ai_status === 'failed';
        const isDraft = program.status === 'draft';
        const isActive = program.status === 'active';
        const canUse = !isPending && !isFailed;
        const warnings = Array.isArray(program.warnings) ? program.warnings : [];
        const progress = program.progress || {};
        const metaBits = [
            GOAL_LABELS[program.goal] || program.goal,
            `${program.days_per_week || days.length} ${Utils.pluralize(program.days_per_week || days.length, 'день', 'дня', 'дней')} в неделю`,
            program.duration_minutes ? `~${program.duration_minutes} мин` : null,
            SPLIT_LABELS[program.split_type] || program.split_type,
        ].filter(Boolean);

        const statusPill = isActive
            ? '<span class="program-pill program-pill--active">Активный</span>'
            : (isPending ? '<span class="program-pill program-pill--pending">Готовится…</span>'
                : (isFailed ? '<span class="program-pill program-pill--failed">Ошибка</span>'
                    : (program.status === 'archived' ? '<span class="program-pill">Архив</span>' : '<span class="program-pill">Черновик</span>')));

        const pendingHtml = isPending ? `
            <div class="program-state-card glass rounded-2xl p-4 text-center">
                <span class="my-plan-card__spinner mx-auto mb-3" aria-hidden="true"></span>
                <p class="text-sm font-semibold">Готовим план…</p>
                <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">ИИ подбирает упражнения и проверяет ограничения. Обычно это занимает меньше минуты.</p>
            </div>
        ` : '';

        const failedHtml = isFailed ? `
            <div class="program-state-card program-state-card--failed rounded-2xl p-4">
                <p class="text-sm font-semibold text-red-600 dark:text-red-400">Не удалось создать план</p>
                <p class="mt-1 text-xs text-zinc-600 dark:text-zinc-300">${escapeHtml(program.ai_error || 'Попробуйте ещё раз или соберите план вручную.')}</p>
                <div class="mt-3 flex flex-wrap gap-2">
                    <button type="button" data-program-retry class="rounded-xl bg-lime-500 px-4 py-2.5 text-xs font-bold text-zinc-950 btn-press">Повторить</button>
                    <button type="button" data-program-manual class="rounded-xl border border-zinc-200 px-4 py-2.5 text-xs font-semibold dark:border-white/10">Собрать вручную</button>
                    <button type="button" data-program-delete class="rounded-xl px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400">Удалить</button>
                </div>
            </div>
        ` : '';

        const actionButtons = [];
        if (canUse && isDraft) {
            actionButtons.push(`<button type="button" data-program-activate class="rounded-xl bg-lime-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-sm btn-press">Сохранить и сделать активным</button>`);
        }
        if (canUse && program.status === 'archived') {
            actionButtons.push(`<button type="button" data-program-activate class="rounded-xl bg-lime-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-sm btn-press">Сделать активным</button>`);
        }
        actionButtons.push(`<button type="button" data-program-rename class="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-semibold dark:border-white/10">Переименовать</button>`);
        if (canUse && isActive) {
            actionButtons.push(`<button type="button" data-program-deactivate class="rounded-xl border border-zinc-200 px-3 py-2.5 text-xs font-semibold dark:border-white/10">Сделать неактивным</button>`);
        }
        if (!isFailed) {
            actionButtons.push(`<button type="button" data-program-delete class="rounded-xl px-3 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400">${isDraft && !isActive ? 'Удалить черновик' : 'Удалить'}</button>`);
        }

        const dayCards = days.map((day, index) => {
            const exercises = day.exercises || [];
            const count = exercises.length;
            const isAiDay = day.source === 'ai';
            return `
                <article class="glass rounded-2xl p-4" data-program-day-card data-template-id="${day.template_id}">
                    <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-2">
                                <span class="program-day-index">День ${index + 1}</span>
                                ${isAiDay ? `<span class="program-ai-badge">${AI_PROGRAM_BADGE_SHORT}</span>` : ''}
                            </div>
                            <h3 class="mt-1 truncate text-sm font-bold">${escapeHtml(day.name || `День ${index + 1}`)}</h3>
                            <p class="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                                ${count} ${Utils.pluralize(count, 'упражнение', 'упражнения', 'упражнений')} · ~${day.estimated_minutes || 5} мин${day.focus ? ` · ${escapeHtml(day.focus)}` : ''}
                            </p>
                        </div>
                        <div class="flex flex-shrink-0 flex-col items-end gap-1.5">
                            <div class="flex items-center gap-1.5">
                                ${canUse ? `<button type="button" data-program-day-start data-template-id="${day.template_id}" class="rounded-xl bg-lime-500 px-3 py-2 text-xs font-bold text-zinc-950 btn-press">Начать</button>` : ''}
                                <button type="button" data-program-day-edit data-template-id="${day.template_id}" class="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-semibold dark:border-white/10">${count ? 'Изменить' : 'Добавить упражнения'}</button>
                            </div>
                            ${days.length > 1 ? `
                                <div class="flex items-center gap-1">
                                    <button type="button" data-program-day-up data-template-id="${day.template_id}" ${index === 0 ? 'disabled' : ''} class="rounded-lg px-2 py-1 text-xs text-zinc-500 disabled:opacity-30" aria-label="День выше">▲</button>
                                    <button type="button" data-program-day-down data-template-id="${day.template_id}" ${index === days.length - 1 ? 'disabled' : ''} class="rounded-lg px-2 py-1 text-xs text-zinc-500 disabled:opacity-30" aria-label="День ниже">▼</button>
                                </div>
                            ` : ''}
                        </div>
                    </div>
                    ${count ? `
                        <div class="mt-3 space-y-1.5">
                            ${exercises.map((ex) => `
                                <div class="flex items-center gap-2 rounded-xl bg-zinc-50 px-2.5 py-2 text-xs dark:bg-white/5">
                                    <span class="w-5 text-center font-semibold text-zinc-400">${(ex.order ?? 0) + 1}</span>
                                    <span class="min-w-0 flex-1 truncate font-semibold">${escapeHtml(ex.name)}</span>
                                    <span class="flex-shrink-0 text-[10px] text-zinc-500 dark:text-zinc-400">${escapeHtml(formatDayTarget(ex))}</span>
                                </div>
                            `).join('')}
                        </div>
                    ` : `
                        <div class="mt-3 rounded-xl border border-dashed border-zinc-200 p-3 text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                            День пока пустой — добавьте упражнения в конструкторе, чтобы активировать план.
                        </div>
                    `}
                </article>
            `;
        }).join('');

        body.innerHTML = `
            <div class="space-y-3">
                <section class="glass rounded-2xl p-4">
                    <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-2">
                                ${statusPill}
                                ${program.source === 'ai' ? `<span class="program-ai-badge">${AI_PROGRAM_BADGE}</span>` : ''}
                            </div>
                            <h2 class="mt-2 text-lg font-bold">${escapeHtml(program.name || 'Мой план')}</h2>
                            ${program.description ? `<p class="mt-1 text-xs text-zinc-600 dark:text-zinc-300">${escapeHtml(program.description)}</p>` : ''}
                        </div>
                    </div>
                    <div class="mt-2 flex flex-wrap gap-1.5">
                        ${metaBits.map((bit) => `<span class="program-meta-chip">${escapeHtml(bit)}</span>`).join('')}
                    </div>
                    ${canUse && isActive ? `
                        <div class="mt-3 flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span>На этой неделе: ${Math.max(0, Number(progress.completed_this_week) || 0)} из ${program.days_per_week || days.length || 3}</span>
                        </div>
                    ` : ''}
                    <div class="mt-3 flex flex-wrap gap-2">${actionButtons.join('')}</div>
                </section>

                ${program.source === 'ai' ? `
                    <div class="program-disclaimer">
                        <span class="program-disclaimer__icon" aria-hidden="true">i</span>
                        <p>${escapeHtml(AI_PROGRAM_DISCLAIMER)}</p>
                    </div>
                ` : ''}

                ${warnings.length ? `
                    <div class="program-warnings">
                        <div class="program-warnings__title">Что учтено</div>
                        <ul>
                            ${warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}
                        </ul>
                    </div>
                ` : ''}

                ${pendingHtml}
                ${failedHtml}

                ${canUse ? `
                    <div class="space-y-2">
                        <div class="flex items-center justify-between gap-2 px-1">
                            <h3 class="workouts-section__title">Дни плана</h3>
                            <span class="text-[11px] text-zinc-500">${days.length} из 6</span>
                        </div>
                        ${dayCards || `
                            <div class="glass rounded-2xl p-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                                В плане пока нет дней. Добавьте первый день.
                            </div>
                        `}
                        ${days.length < 6 ? `
                            <button type="button" data-program-add-day class="w-full rounded-2xl border border-dashed border-zinc-300 py-3 text-sm font-semibold text-zinc-600 dark:border-white/15 dark:text-zinc-300">
                                + Добавить день
                            </button>
                        ` : ''}
                    </div>
                ` : ''}
            </div>
        `;

        this.bindProgramEvents(body, app, program);
        if (isPending) this.watchPendingProgram(app, program);
    },

    bindProgramEvents(body, app, program) {
        const refresh = async (id = program.id) => {
            await this.renderProgramScreen(app.elements.pageContent, app, id);
        };
        body.querySelector('[data-program-retry]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openProgramWizard(app);
        });
        body.querySelector('[data-program-manual]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openManualPlanSheet(app);
        });
        body.querySelector('[data-program-activate]')?.addEventListener('click', async (event) => {
            event.stopPropagation();
            const btn = event.currentTarget;
            if (!isOnline(app)) {
                app.showToast('Для сохранения нужно подключение', 'info');
                return;
            }
            btn.disabled = true;
            btn.textContent = 'Активируем...';
            try {
                await API.postImmediate(`/workouts/programs/${program.id}/activate`, {}, app.state.tokens.access);
                app.showToast('План активирован!', 'success');
                await refresh(program.id);
            } catch (error) {
                app.showToast(error?.message || 'Не удалось активировать план', 'error');
                btn.disabled = false;
                btn.textContent = 'Сохранить и сделать активным';
            }
        });
        body.querySelector('[data-program-deactivate]')?.addEventListener('click', async (event) => {
            event.stopPropagation();
            if (!isOnline(app)) {
                app.showToast('Для изменения нужно подключение', 'info');
                return;
            }
            try {
                await API.request('PATCH', `/workouts/programs/${program.id}`, { status: 'archived' }, app.state.tokens.access, false, true);
                app.showToast('План убран из активных', 'info');
                await this.openWorkoutView(app, 'home');
            } catch (error) {
                app.showToast(error?.message || 'Не удалось изменить план', 'error');
            }
        });
        body.querySelector('[data-program-delete]')?.addEventListener('click', async (event) => {
            event.stopPropagation();
            if (!isOnline(app)) {
                app.showToast('Для удаления нужно подключение', 'info');
                return;
            }
            const confirmed = await Components.confirmModal({
                title: 'Удалить план?',
                message: `План «${program.name || 'Мой план'}» будет удалён. Тренировки останутся в «Шаблонах».`,
                confirmText: 'Удалить',
                confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                cancelText: 'Назад',
            });
            if (!confirmed) return;
            try {
                await API.request('DELETE', `/workouts/programs/${program.id}`, null, app.state.tokens.access, false, true);
                app.showToast('План удалён. Тренировки остались в «Шаблонах»', 'info');
                await this.openWorkoutView(app, 'home');
            } catch (error) {
                app.showToast(error?.message || 'Не удалось удалить план', 'error');
            }
        });
        body.querySelector('[data-program-rename]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openRenameProgramSheet(app, program, () => refresh(program.id));
        });
        body.querySelectorAll('[data-program-day-start]').forEach((btn) => {
            btn.addEventListener('click', async (event) => {
                event.stopPropagation();
                const day = (program.days || []).find((item) => String(item.template_id) === String(btn.dataset.templateId));
                if (!day) return;
                await this.startProgramDay(app, program, day, btn);
            });
        });
        body.querySelectorAll('[data-program-day-edit]').forEach((btn) => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                const day = (program.days || []).find((item) => String(item.template_id) === String(btn.dataset.templateId));
                if (!day) return;
                this.openWorkoutBuilder(app, {
                    context: 'program-day',
                    programId: program.id,
                    template: dayTemplateShape(day),
                    dayIndex: day.program_day_index,
                    onSaved: async () => {
                        await refresh(program.id);
                    },
                });
            });
        });
        body.querySelector('[data-program-add-day]')?.addEventListener('click', (event) => {
            event.stopPropagation();
            const days = program.days || [];
            this.openWorkoutBuilder(app, {
                context: 'program-day',
                programId: program.id,
                dayIndex: days.length,
                dayName: `День ${days.length + 1}`,
                pickerTitle: 'Упражнения для нового дня',
                onSaved: async () => {
                    await refresh(program.id);
                },
            });
        });
        body.querySelectorAll('[data-program-day-up], [data-program-day-down]').forEach((btn) => {
            btn.addEventListener('click', async (event) => {
                event.stopPropagation();
                if (btn.disabled) return;
                const isUp = btn.hasAttribute('data-program-day-up');
                const ordered = [...(program.days || [])].sort((a, b) => (a.program_day_index ?? 0) - (b.program_day_index ?? 0)).map((d) => d.template_id);
                const idx = ordered.findIndex((id) => String(id) === String(btn.dataset.templateId));
                const target = isUp ? idx - 1 : idx + 1;
                if (idx < 0 || target < 0 || target >= ordered.length) return;
                [ordered[idx], ordered[target]] = [ordered[target], ordered[idx]];
                if (!isOnline(app)) {
                    app.showToast('Для изменения нужно подключение', 'info');
                    return;
                }
                try {
                    await API.request('PUT', `/workouts/programs/${program.id}/days/order`, {
                        template_ids: ordered,
                    }, app.state.tokens.access, false, true);
                    await refresh(program.id);
                } catch (error) {
                    app.showToast(error?.message || 'Не удалось изменить порядок', 'error');
                }
            });
        });
    },

    watchPendingProgram(app, program) {
        this.stopProgramWatch();
        let stopped = false;
        let timer = null;
        let cleanupWs = null;
        const stop = () => {
            stopped = true;
            if (timer) clearTimeout(timer);
            timer = null;
            if (cleanupWs) {
                try { cleanupWs(); } catch (error) { /* ignore */ }
                cleanupWs = null;
            }
        };
        this._programWatchCleanup = stop;

        const check = async () => {
            if (stopped) return;
            if (this.route?.view !== 'program') {
                stop();
                return;
            }
            try {
                const fresh = await API.getFresh(`/workouts/programs/${program.id}`, app.state.tokens.access);
                if (stopped) return;
                if (fresh && (fresh.ai_status === 'ready' || fresh.ai_status === 'failed')) {
                    stop();
                    if (this.route?.view === 'program' && String(this.route?.id ?? program.id) === String(program.id)) {
                        await this.renderProgramScreen(app.elements.pageContent, app, program.id);
                    }
                    return;
                }
            } catch (error) {
                /* retry while pending */
            }
            if (!stopped) timer = setTimeout(check, 2500);
        };

        if (app.realtime) {
            cleanupWs = app.realtime.on('workout_program_ready', (payload) => {
                if (!payload || Number(payload.program_id) !== Number(program.id)) return;
                stop();
                if (this.route?.view === 'program') {
                    this.renderProgramScreen(app.elements.pageContent, app, program.id);
                }
            });
        }
        timer = setTimeout(check, 2500);
    },

    openRenameProgramSheet(app, program, onSaved) {
        const existing = document.getElementById('program-rename-sheet');
        if (existing) existing.remove();
        const sheet = document.createElement('div');
        sheet.id = 'program-rename-sheet';
        sheet.className = 'fixed inset-0 z-[65] flex items-center justify-center bg-black/45 p-4 modal-backdrop pointer-events-auto';
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-modal', 'true');
        sheet.innerHTML = `
            <div class="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl dark:bg-zinc-900">
                <h3 class="text-base font-bold">Название плана</h3>
                <label class="mt-3 block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Название</label>
                <input id="program-rename-name" type="text" maxlength="255" value="${escapeHtml(program.name || '')}"
                       class="mt-1 w-full rounded-xl glass-input px-3 py-2.5 text-sm font-medium">
                <label class="mt-3 block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Описание</label>
                <textarea id="program-rename-desc" rows="2" maxlength="1000"
                          class="mt-1 w-full rounded-xl glass-input px-3 py-2.5 text-sm">${escapeHtml(program.description || '')}</textarea>
                <div class="mt-4 flex gap-2">
                    <button type="button" data-rename-cancel class="flex-1 rounded-2xl glass py-3 text-sm font-semibold">Отмена</button>
                    <button type="button" data-rename-save class="flex-1 rounded-2xl bg-lime-500 py-3 text-sm font-bold text-zinc-950 shadow-md btn-press">Сохранить</button>
                </div>
            </div>
        `;
        const close = () => sheet.remove();
        sheet.querySelector('[data-rename-cancel]')?.addEventListener('click', close);
        sheet.addEventListener('click', (event) => {
            if (event.target === sheet) close();
        });
        sheet.querySelector('[data-rename-save]')?.addEventListener('click', async () => {
            const name = sheet.querySelector('#program-rename-name')?.value.trim() || '';
            const description = sheet.querySelector('#program-rename-desc')?.value.trim() || '';
            if (!name) {
                app.showToast('Введите название плана', 'error');
                return;
            }
            if (!isOnline(app)) {
                app.showToast('Для сохранения нужно подключение', 'info');
                return;
            }
            const saveBtn = sheet.querySelector('[data-rename-save]');
            saveBtn.disabled = true;
            saveBtn.textContent = 'Сохраняем...';
            try {
                await API.request('PATCH', `/workouts/programs/${program.id}`, {
                    name,
                    description,
                }, app.state.tokens.access, false, true);
                close();
                app.showToast('План обновлён', 'success');
                await onSaved?.();
            } catch (error) {
                app.showToast(error?.message || 'Не удалось сохранить', 'error');
                saveBtn.disabled = false;
                saveBtn.textContent = 'Сохранить';
            }
        });
        (document.getElementById('modals') || document.body).appendChild(sheet);
        sheet.querySelector('#program-rename-name')?.focus();
    },

    async startProgramDay(app, program, day, button) {
        if (!day) return;
        const template = dayTemplateShape(day, program);
        return this.startTemplateSession(app, template, button, { withAi: false });
    },
};
