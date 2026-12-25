/**
 * «Шаблоны» — the template library: a vertical searchable list with one start
 * action per card, an overflow menu for AI/edit/duplicate/delete and the
 * empty state that can seed a template from the last workout.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import {
    AI_PROGRAM_BADGE,
    AI_PROGRAM_BADGE_SHORT,
    AI_PROGRAM_DISCLAIMER,
    AI_TEMPLATE_ACK_KEY,
} from './constants.js';

export const templateMethods = {
    templatesState: null,

    hasAiTemplateAck(templateId) {
        try {
            const raw = localStorage.getItem(AI_TEMPLATE_ACK_KEY);
            const list = raw ? JSON.parse(raw) : [];
            return Array.isArray(list) && list.includes(String(templateId));
        } catch (error) {
            return false;
        }
    },

    markAiTemplateAck(templateId) {
        try {
            const raw = localStorage.getItem(AI_TEMPLATE_ACK_KEY);
            const list = Array.isArray(raw ? JSON.parse(raw) : []) ? JSON.parse(raw || '[]') : [];
            const id = String(templateId);
            if (!list.includes(id)) list.push(id);
            localStorage.setItem(AI_TEMPLATE_ACK_KEY, JSON.stringify(list.slice(-200)));
        } catch (error) {
            /* ignore storage errors */
        }
    },

    async ensureAiTemplateDisclaimer(app, template) {
        if (template?.source !== 'ai') return true;
        if (this.hasAiTemplateAck(template.id)) return true;
        const confirmed = await Components.confirmModal({
            title: 'Тренировка от ИИ-тренера',
            message: AI_PROGRAM_DISCLAIMER,
            confirmText: 'Понятно, начать',
            cancelText: 'Назад',
            confirmClass: 'bg-lime-500 hover:bg-lime-400 text-zinc-950 shadow-md',
        });
        if (confirmed) this.markAiTemplateAck(template.id);
        return Boolean(confirmed);
    },

    async renderTemplatesScreen(container, app) {
        this.app = app;
        this.stopWorkoutTimer();
        const headerAction = `
            <button type="button" data-templates-create
                    class="rounded-xl bg-lime-500 px-3 py-2 text-xs font-bold text-zinc-950 shadow-sm btn-press">
                + Создать
            </button>
        `;
        const isDetail = this.route?.view === 'template';
        const body = this.renderWorkoutsSubscreen(container, app, {
            title: isDetail ? 'Шаблон' : 'Шаблоны',
            action: headerAction,
            backView: this.route?.backView || (isDetail ? 'templates' : 'home'),
            body: `
                <div class="space-y-3">
                    <div class="h-10 rounded-xl bg-surface-100 dark:bg-white/5"></div>
                    ${[1, 2, 3].map(() => `<div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>`).join('')}
                </div>
            `,
        });
        if (!body) return;
        container.querySelector('[data-templates-create]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.showBuildWorkout(app);
        });

        const token = app.state.tokens.access;
        const [templatesResult, activeResult, historyResult, catalogResult, metaResult, programsResult] = await Promise.allSettled([
            API.get('/workouts/templates', token),
            API.get('/workouts/sessions/active', token),
            API.get('/workouts/history?limit=30', token),
            API.get('/workouts/exercises', token),
            API.get('/workouts/exercises/meta', token),
            API.get('/workouts/programs', token),
        ]);

        if (!['templates', 'template'].includes(this.route?.view)) return;
        if (!container.querySelector('#workouts-body')) return;

        const templates = templatesResult.status === 'fulfilled' && Array.isArray(templatesResult.value)
            ? templatesResult.value
            : [];
        let active = activeResult.status === 'fulfilled' ? activeResult.value : null;
        if (active && active.status !== 'active') active = null;
        if (!active) active = this.getActiveLocalSession();

        const history = historyResult.status === 'fulfilled' ? (historyResult.value?.sessions || []) : [];
        const catalog = catalogResult.status === 'fulfilled' && Array.isArray(catalogResult.value)
            ? catalogResult.value
            : [];
        const meta = metaResult.status === 'fulfilled' ? metaResult.value : {};
        const programs = programsResult.status === 'fulfilled' && Array.isArray(programsResult.value)
            ? programsResult.value
            : [];
        const programsById = new Map(programs.map((program) => [Number(program.id), program]));

        const groupLabels = meta?.muscle_groups || {};
        const catalogByName = new Map(catalog.map(item => [(item.name || '').trim().toLowerCase(), item]));
        const groups = this.collectTemplateGroups(templates, catalogByName, groupLabels);
        const lastUsed = new Map();
        history.forEach(session => {
            if (session.template_id != null && !lastUsed.has(session.template_id)) lastUsed.set(session.template_id, session);
        });

        this.templatesState = {
            templates,
            active,
            history,
            catalogByName,
            groupLabels,
            groups,
            lastUsed,
            programsById,
            query: '',
            group: '',
        };

        if (this.route?.view === 'template' && this.route?.id != null) {
            const template = templates.find(item => String(item.id) === String(this.route.id));
            if (template) {
                this.renderTemplateDetail(body, app, template);
                return;
            }
        }

        this.renderTemplatesList(body, app);
    },

    collectTemplateGroups(templates, catalogByName, groupLabels) {
        const counts = new Map();
        (templates || []).forEach(template => {
            const seen = new Set();
            (template.exercises || []).forEach(ex => {
                const entry = catalogByName.get((ex.name || '').trim().toLowerCase());
                const group = entry?.muscle_group;
                if (!group || seen.has(group)) return;
                seen.add(group);
                counts.set(group, (counts.get(group) || 0) + 1);
            });
        });
        return [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([slug]) => ({ slug, label: groupLabels[slug] || slug }));
    },

    templateGroupLabel(template, state) {
        const counts = new Map();
        (template.exercises || []).forEach(ex => {
            const entry = state.catalogByName.get((ex.name || '').trim().toLowerCase());
            const group = entry?.muscle_group;
            if (!group) return;
            counts.set(group, (counts.get(group) || 0) + 1);
        });
        const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
        if (!best) return '';
        return state.groupLabels[best[0]] || best[0];
    },

    matchesTemplateFilter(template, state) {
        const query = (state.query || '').trim().toLowerCase();
        if (query) {
            const nameMatch = (template.name || '').toLowerCase().includes(query);
            const exerciseMatch = (template.exercises || []).some(ex => (ex.name || '').toLowerCase().includes(query));
            if (!nameMatch && !exerciseMatch) return false;
        }
        if (state.group) {
            const matchesGroup = (template.exercises || []).some(ex => {
                const entry = state.catalogByName.get((ex.name || '').trim().toLowerCase());
                return entry?.muscle_group === state.group;
            });
            if (!matchesGroup) return false;
        }
        return true;
    },

    renderTemplatesList(body, app) {
        const state = this.templatesState;
        if (!state) return;
        body.innerHTML = `
            <div class="mb-4 space-y-3">
                <div class="relative">
                    <input type="search" id="template-search-input"
                           value="${this.escapeHtml(state.query)}"
                           placeholder="Поиск по названию или упражнению…"
                           class="w-full rounded-xl bg-surface-100 py-3 pl-10 pr-4 text-sm placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-lime-500/30 dark:bg-white/5"
                           aria-label="Поиск шаблонов">
                    <svg class="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                    </svg>
                </div>
                ${state.groups.length ? `
                    <div class="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none" role="group" aria-label="Группа мышц">
                        <button type="button" data-template-group="" class="template-chip ${state.group === '' ? 'is-active' : ''}">Все</button>
                        ${state.groups.map(group => `
                            <button type="button" data-template-group="${group.slug}" class="template-chip ${state.group === group.slug ? 'is-active' : ''}">${this.escapeHtml(group.label)}</button>
                        `).join('')}
                    </div>
                ` : ''}
            </div>
            <div id="templates-results"></div>
        `;

        const input = body.querySelector('#template-search-input');
        input?.addEventListener('input', (event) => {
            state.query = event.target.value;
            this.renderTemplateResults(body, app);
        });
        body.querySelectorAll('[data-template-group]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                state.group = btn.dataset.templateGroup || '';
                this.renderTemplatesList(body, app);
            });
        });

        this.renderTemplateResults(body, app);
    },

    renderTemplateResults(body, app) {
        const state = this.templatesState;
        const host = body.querySelector('#templates-results');
        if (!state || !host) return;

        const filtered = state.templates.filter(template => this.matchesTemplateFilter(template, state));
        if (state.templates.length === 0) {
            host.innerHTML = `
                <div class="glass rounded-2xl p-5 text-center">
                    <p class="text-sm font-semibold">Пока нет шаблонов</p>
                    <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">Создайте первый шаблон — или соберите его из последней тренировки.</p>
                    <div class="mt-4 grid gap-2">
                        <button type="button" data-template-create-empty class="rounded-xl bg-lime-500 py-3 text-sm font-bold text-zinc-950 shadow-sm btn-press">Создать с нуля</button>
                        <button type="button" data-template-from-last class="rounded-xl border border-surface-200 py-3 text-sm font-semibold dark:border-white/10">Из последней тренировки</button>
                    </div>
                </div>
            `;
            this.bindTemplateResultEvents(host, app);
            return;
        }

        if (filtered.length === 0) {
            host.innerHTML = `
                <div class="rounded-2xl border border-dashed border-surface-200 py-8 text-center text-sm text-surface-500 dark:border-white/10 dark:text-surface-400">
                    <p>Ничего не найдено</p>
                    <button type="button" data-template-reset class="mt-2 text-xs font-semibold text-lime-600 dark:text-lime-400">Сбросить фильтры</button>
                </div>
            `;
            this.bindTemplateResultEvents(host, app);
            return;
        }

        host.innerHTML = `<div class="space-y-2">${filtered.map(template => this.renderTemplateCard(template, state)).join('')}</div>`;
        this.bindTemplateResultEvents(host, app);
    },

    renderTemplateCard(template, state) {
        const count = (template.exercises || []).length;
        const group = this.templateGroupLabel(template, state);
        const used = state.lastUsed.get(template.id);
        const disabled = !!state.active;
        return `
            <div class="glass rounded-2xl p-4">
                <div class="flex items-start gap-3">
                    <button type="button" class="min-w-0 flex-1 text-left" data-template-open data-template-id="${template.id}">
                        <h3 class="truncate text-sm font-bold">${this.escapeHtml(template.name)}</h3>
                        ${template.source === 'ai' ? `<span class="program-ai-badge program-ai-badge--xs mt-1">${AI_PROGRAM_BADGE_SHORT}</span>` : ''}
                        <p class="mt-0.5 text-[11px] text-surface-500 dark:text-surface-400">
                            ${count} ${Utils.pluralize(count, 'упражнение', 'упражнения', 'упражнений')} · ~${this.estimateTemplateMinutes(template)} мин
                        </p>
                        <p class="mt-0.5 truncate text-[11px] text-surface-400 dark:text-surface-500">
                            ${group ? `${this.escapeHtml(group)} · ` : ''}${used ? `последний раз ${Utils.formatRelativeDate(used.completed_at || used.started_at)}` : 'ещё не запускался'}
                        </p>
                    </button>
                    <div class="flex flex-shrink-0 items-center gap-1">
                        <button type="button" data-template-menu data-template-id="${template.id}"
                                class="flex h-11 w-11 items-center justify-center rounded-xl text-lg text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-white/10"
                                aria-label="Действия с шаблоном ${this.escapeHtml(template.name)}">⋯</button>
                        <button type="button" data-template-start data-template-id="${template.id}" ${disabled ? 'disabled' : ''}
                                class="h-11 rounded-xl px-3 text-xs font-bold ${disabled ? 'bg-surface-200 text-surface-500 dark:bg-white/10 dark:text-surface-400' : 'bg-lime-500 text-zinc-950 shadow-sm btn-press'}">
                            ${disabled ? 'Активна' : 'Начать'}
                        </button>
                    </div>
                </div>
            </div>
        `;
    },

    bindTemplateResultEvents(host, app) {
        const state = this.templatesState;
        if (!state) return;

        host.querySelector('[data-template-reset]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            state.query = '';
            state.group = '';
            const body = host.closest('#workouts-body');
            if (body) this.renderTemplatesList(body, app);
        });
        host.querySelector('[data-template-create-empty]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openWorkoutBuilder(app, { context: 'create' });
        });
        host.querySelector('[data-template-from-last]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.createTemplateFromLast(app);
        });

        host.querySelectorAll('[data-template-open]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.templateId, 10);
                const template = state.templates.find(item => item.id === id);
                if (template) this.openWorkoutView(app, 'template', { id });
            });
        });
        host.querySelectorAll('[data-template-start]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.templateId, 10);
                const template = state.templates.find(item => item.id === id);
                if (template && !state.active) this.startTemplateSession(app, template, btn, { withAi: false });
            });
        });
        host.querySelectorAll('[data-template-menu]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.templateId, 10);
                const template = state.templates.find(item => item.id === id);
                if (template) this.openTemplateMenu(app, template);
            });
        });
    },

    renderTemplateDetail(body, app, template) {
        const state = this.templatesState;
        const disabled = !!state?.active;
        const count = (template.exercises || []).length;
        const program = template.program_id != null ? state?.programsById?.get(Number(template.program_id)) : null;
        const programLine = template.program_id != null
            ? `День ${(template.program_day_index ?? 0) + 1} плана${program ? ` «${this.escapeHtml(program.name)}»` : ''}`
            : '';
        body.innerHTML = `
            <div class="glass rounded-2xl p-4">
                <div class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                        ${template.source === 'ai' ? `<span class="program-ai-badge mb-2">${AI_PROGRAM_BADGE}</span>` : ''}
                        <h2 class="text-lg font-bold">${this.escapeHtml(template.name)}</h2>
                        <p class="mt-1 text-xs text-surface-500 dark:text-surface-400">
                            ${count} ${Utils.pluralize(count, 'упражнение', 'упражнения', 'упражнений')} · ~${this.estimateTemplateMinutes(template)} мин
                        </p>
                        ${programLine ? `<p class="mt-1 text-[11px] text-surface-400 dark:text-surface-500">${programLine}</p>` : ''}
                        ${program ? `<button type="button" data-template-open-program data-program-id="${program.id}" class="mt-1 text-[11px] font-semibold text-lime-600 dark:text-lime-400">Открыть план →</button>` : ''}
                    </div>
                    <button type="button" data-template-detail-menu class="flex h-11 w-11 items-center justify-center rounded-xl text-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-white/10" aria-label="Действия с шаблоном">⋯</button>
                </div>
                ${template.source === 'ai' ? `
                    <div class="program-disclaimer mt-3">
                        <span class="program-disclaimer__icon" aria-hidden="true">i</span>
                        <p>${this.escapeHtml(AI_PROGRAM_DISCLAIMER)}</p>
                    </div>
                ` : ''}

                <div class="mt-4 space-y-2">
                    ${(template.exercises || []).map((ex, index) => {
                        const cardio = (ex.exercise_type || 'weight_reps') !== 'weight_reps';
                        const duration = Number(ex.target_duration_seconds) > 0
                            ? Utils.formatDurationHuman(Number(ex.target_duration_seconds))
                            : '';
                        const distance = Number(ex.target_distance_m) > 0
                            ? `${Number((ex.target_distance_m / 1000).toFixed(2))} км`
                            : '';
                        const target = cardio
                            ? [`${ex.target_sets || 1} подх.`, duration, distance].filter(Boolean).join(' · ')
                            : `${ex.target_sets || 1} подх. × ${ex.target_reps || 10} повт.${ex.target_weight_kg ? ` · ${ex.target_weight_kg} кг` : ''}`;
                        return `
                        <div class="template-exercise-row flex items-center gap-3 rounded-xl bg-surface-50 p-3 dark:bg-white/5">
                            <span class="w-5 text-center text-xs font-semibold text-surface-400">${index + 1}</span>
                            <div class="min-w-0 flex-1">
                                <p class="truncate text-sm font-semibold">${this.escapeHtml(ex.name)}</p>
                                <p class="text-[11px] text-surface-500 dark:text-surface-400">${target}</p>
                            </div>
                        </div>
                    `;
                    }).join('')}
                </div>

                <button type="button" data-template-detail-start ${disabled ? 'disabled' : ''}
                        class="mt-4 w-full rounded-xl py-3 text-sm font-bold ${disabled ? 'bg-surface-200 text-surface-500 dark:bg-white/10 dark:text-surface-400' : 'bg-lime-500 text-zinc-950 shadow-md btn-press'}">
                    ${disabled ? 'Сначала завершите активную тренировку' : 'Начать тренировку'}
                </button>
            </div>
        `;

        body.querySelector('[data-template-detail-start]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!disabled) this.startTemplateSession(app, template, e.currentTarget, { withAi: false });
        });
        body.querySelector('[data-template-detail-menu]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openTemplateMenu(app, template);
        });
        body.querySelector('[data-template-open-program]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = parseInt(e.currentTarget.dataset.programId, 10);
            if (!isNaN(id)) this.openWorkoutView(app, 'program', { id });
        });
    },

    openTemplateMenu(app, template) {
        this.closeTemplateMenu();
        const online = app.state.isOnline !== false && navigator.onLine !== false;
        const disabled = !!this.templatesState?.active;
        const sheet = document.createElement('div');
        sheet.id = 'template-action-sheet';
        sheet.className = 'drum-sheet fixed inset-0 z-[60] pointer-events-auto';
        sheet.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-template-menu-close></div>
            <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 flex flex-col rounded-t-2xl border-t border-zinc-200 bg-white text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100" role="dialog" aria-modal="true" aria-label="Действия с шаблоном">
                <div class="drum-sheet-handle mx-auto h-1 w-10 flex-shrink-0 rounded-full bg-zinc-300 dark:bg-white/20"></div>
                <div class="flex items-start justify-between gap-3 px-4 pb-2 pt-1">
                    <div class="min-w-0">
                        <div class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Шаблон</div>
                        <h2 class="truncate text-base font-bold">${this.escapeHtml(template.name)}</h2>
                    </div>
                    <button type="button" data-template-menu-close class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-sm text-zinc-500 dark:bg-white/5 dark:text-zinc-400">✕</button>
                </div>
                <div class="space-y-2 px-4 pb-6 pt-2">
                    <button type="button" data-template-menu-ai ${online && !disabled ? '' : 'disabled'}
                            class="drum-option w-full ${online && !disabled ? '' : 'opacity-50'}">
                        <span class="drum-option__icon">✦</span>
                        <span class="min-w-0 flex-1 text-left">
                            <span class="block text-sm font-semibold">Подсказки ИИ на тренировку</span>
                            <span class="block text-[11px] text-zinc-500">${online ? (disabled ? 'Сначала завершите активную тренировку' : 'Подберёт нагрузку на эту сессию') : 'Недоступно офлайн'}</span>
                        </span>
                    </button>
                    <button type="button" data-template-menu-edit class="drum-option w-full">
                        <span class="drum-option__icon">✏️</span>
                        <span class="min-w-0 flex-1 text-left text-sm font-semibold">Редактировать</span>
                    </button>
                    <button type="button" data-template-menu-duplicate class="drum-option w-full">
                        <span class="drum-option__icon">⧉</span>
                        <span class="min-w-0 flex-1 text-left text-sm font-semibold">Дублировать</span>
                    </button>
                    <button type="button" data-template-menu-delete class="drum-option drum-option--danger w-full">
                        <span class="drum-option__icon">🗑️</span>
                        <span class="min-w-0 flex-1 text-left text-sm font-semibold">Удалить</span>
                    </button>
                </div>
            </div>
        `;

        const bodyWasLocked = document.body.classList.contains('overflow-hidden');
        let closed = false;
        const close = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onKeydown);
            if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
            sheet.remove();
            if (this._templateMenuClose === close) this._templateMenuClose = null;
        };
        const onKeydown = (event) => {
            if (event.key === 'Escape') close();
        };
        this._templateMenuClose = close;

        sheet.addEventListener('click', async (event) => {
            if (event.target.closest('[data-template-menu-close]')) {
                close();
                return;
            }
            if (event.target.closest('[data-template-menu-ai]')) {
                if (online && !disabled) {
                    close();
                    await this.startTemplateWithAi(app.elements.pageContent, app, template.id, null);
                }
                return;
            }
            if (event.target.closest('[data-template-menu-edit]')) {
                close();
                this.openWorkoutBuilder(app, { context: 'edit-template', template });
                return;
            }
            if (event.target.closest('[data-template-menu-duplicate]')) {
                close();
                await this.duplicateTemplate(app, template);
                return;
            }
            if (event.target.closest('[data-template-menu-delete]')) {
                close();
                await this.deleteTemplate(app, template);
            }
        });

        document.addEventListener('keydown', onKeydown);
        (document.getElementById('modals') || document.body).appendChild(sheet);
        document.body.classList.add('overflow-hidden');
    },

    closeTemplateMenu() {
        this._templateMenuClose?.();
    },

    async duplicateTemplate(app, template) {
        const payload = {
            name: `${template.name} (копия)`,
            description: template.description || null,
            // Provenance survives duplication: a copy of an AI day stays AI.
            source: template.source === 'ai' ? 'ai' : 'manual',
            exercises: (template.exercises || []).map((ex, index) => ({
                name: ex.name,
                catalog_id: ex.catalog_id ?? null,
                order: index,
                target_sets: ex.target_sets || 1,
                target_reps: ex.target_reps ?? 10,
                target_weight_kg: ex.target_weight_kg ?? null,
                target_duration_seconds: ex.target_duration_seconds ?? null,
                target_distance_m: ex.target_distance_m ?? null,
                exercise_type: ex.exercise_type || 'weight_reps',
                rest_seconds: ex.rest_seconds ?? 90,
                superset_group: ex.superset_group ?? null,
                notes: ex.notes ?? null,
            })),
        };
        try {
            await API.post('/workouts/templates', payload, app.state.tokens.access);
            app.showToast('Шаблон скопирован', 'success');
            this.openWorkoutView(app, 'templates');
        } catch (error) {
            app.showToast(error.message || 'Не удалось скопировать шаблон', 'error');
        }
    },

    async deleteTemplate(app, template) {
        if (!await Components.confirmModal({
            title: 'Удалить шаблон?',
            message: `Шаблон «${template.name}» будет удалён безвозвратно.`,
            confirmText: 'Удалить',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
            cancelText: 'Назад',
        })) return;
        try {
            await API.delete(`/workouts/templates/${template.id}`, app.state.tokens.access);
            app.showToast('Шаблон удалён', 'info');
            this.openWorkoutView(app, 'templates');
        } catch (error) {
            app.showToast(error.message || 'Не удалось удалить шаблон', 'error');
        }
    },

    async createTemplateFromLast(app) {
        const state = this.templatesState;
        const last = (state?.history || []).find(session => session.status === 'completed')
            || this.getLocalCompletedSessions().find(session => session.status === 'completed');
        if (!last || !(last.exercises || []).length) {
            app.showToast('Нет завершённой тренировки — соберите шаблон с нуля', 'info');
            return this.openWorkoutBuilder(app, { context: 'create' });
        }
        return this.openWorkoutBuilder(app, {
            context: 'from-last',
            sourceSession: last,
            name: `${last.name || 'Тренировка'} (шаблон)`,
        });
    },

    /**
     * Shared "start a template" path for the diary cards, the template list and
     * the start sheet. It keeps the existing countdown + offline fallback.
     */
    async startTemplateSession(app, template, button, { withAi = false } = {}) {
        if (this.getActiveLocalSession()) {
            app.showToast('Сначала завершите активную тренировку', 'info');
            return;
        }
        if (template?.source === 'ai') {
            const confirmed = await this.ensureAiTemplateDisclaimer(app, template);
            if (!confirmed) return;
        }
        if (withAi) {
            if (this.isGeneratingPreview) return;
            if (button) button.disabled = true;
            try {
                await this.startTemplateWithAi(app.elements.pageContent, app, template.id, button);
            } finally {
                if (button) button.disabled = false;
            }
            return;
        }

        const originalHtml = button?.innerHTML;
        if (button) {
            button.disabled = true;
            button.textContent = 'Запуск...';
        }

        try {
            await app.ensureFreshToken();
        } catch (error) {
            if (button) {
                button.disabled = false;
                button.innerHTML = originalHtml;
            }
            app.showToast('Не удалось обновить сессию', 'error');
            return;
        }

        const endpoint = `/workouts/templates/${template.id}/start`;
        const sessionPromise = API.post(endpoint, {}, app.state.tokens.access);

        try {
            const session = await sessionPromise;
            this.playWorkoutLaunchTransition();
            await this.renderWorkoutScreen(app.elements.pageContent, app, session.id);
        } catch (error) {
            if (error?.offlineQueued) {
                const localSession = await this.startLocalSessionFromTemplate(app, template, endpoint);
                this.playWorkoutLaunchTransition();
                await this.renderWorkoutScreen(app.elements.pageContent, app, localSession.key);
                return;
            }
            console.error('[Workouts] Start template error:', error);
            app.showToast(error.message || 'Ошибка запуска', 'error');
            if (button) {
                button.disabled = false;
                button.innerHTML = originalHtml;
            }
        }
    },
};
