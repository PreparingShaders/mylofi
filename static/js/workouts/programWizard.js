/**
 * ProgramWizard — state controller for the AI workout-plan wizard.
 *
 * Owns the answers, the localStorage draft, the backend request and the
 * generation/error states. The rendering itself is delegated to QuestionFlow
 * and the declarative steps in programQuestions.js.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import {
    PROGRAM_WIZARD_DRAFT_KEY,
    PROGRAM_WIZARD_DRAFT_TTL_MS,
} from './constants.js';
import { ExercisePicker } from './exercisePicker.js';
import { ExerciseCatalogStore } from './exerciseCatalogStore.js';
import { QuestionFlow } from './questionFlow.js';
import {
    buildDefaultAnswers,
    buildProgramSteps,
    formatLimit,
    normalizedAnswers,
    toPayload,
} from './programQuestions.js';

const DRAFT_VERSION = 1;
const DRAFT_SAVE_DEBOUNCE_MS = 200;
const POLL_INTERVAL_MS = 2000;
const POLL_MAX_ATTEMPTS = 60;

const GENERATION_STAGES = [
    'Собираем дни',
    'Подбираем упражнения',
    'Проверяем ограничения',
];

export function loadWizardDraft() {
    try {
        const raw = localStorage.getItem(PROGRAM_WIZARD_DRAFT_KEY);
        if (!raw) return null;
        const draft = JSON.parse(raw);
        if (!draft || draft.version !== DRAFT_VERSION || typeof draft.answers !== 'object') return null;
        if (Date.now() - Number(draft.updatedAt || 0) > PROGRAM_WIZARD_DRAFT_TTL_MS) {
            localStorage.removeItem(PROGRAM_WIZARD_DRAFT_KEY);
            return null;
        }
        return draft;
    } catch (error) {
        return null;
    }
}

export function saveWizardDraft(draft) {
    try {
        localStorage.setItem(PROGRAM_WIZARD_DRAFT_KEY, JSON.stringify({
            version: DRAFT_VERSION,
            stepId: draft.stepId || 'goal',
            answers: normalizedAnswers(draft.answers || {}),
            returnToReview: Boolean(draft.returnToReview),
            updatedAt: Date.now(),
        }));
    } catch (error) {
        console.warn('[ProgramWizard] Failed to save draft:', error);
    }
}

export function clearWizardDraft() {
    try {
        localStorage.removeItem(PROGRAM_WIZARD_DRAFT_KEY);
    } catch (error) {
        /* ignore storage errors */
    }
}

export function hasWizardDraft() {
    return Boolean(loadWizardDraft());
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function newRequestId() {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
    } catch (error) {
        /* fall through */
    }
    return `wizard-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isOnline() {
    // Rely on the browser's connectivity flag only as a hint: a stale
    // `app.state.isOnline` (for example after a dropped WebSocket) must not
    // block a request to a reachable server. Real network failures are still
    // handled by the request try/catch below.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
}

function profileFromApp(app) {
    const user = app?.state?.user || {};
    const parts = [];
    if (user.gender) parts.push(user.gender === 'female' ? 'Женщина' : 'Мужчина');
    if (user.age) parts.push(`${user.age} лет`);
    if (user.height_cm) parts.push(`${Math.round(user.height_cm)} см`);
    if (user.weight_kg) parts.push(`${Number(user.weight_kg).toFixed(1)} кг`);
    return {
        gender: user.gender || null,
        age: user.age || null,
        height_cm: user.height_cm || null,
        weight_kg: user.weight_kg || null,
        goal: user.goal || null,
        activity_level: user.activity_level || null,
        summary: parts.join(', ') || null,
    };
}

async function loadWizardContext(app) {
    const token = app.state.tokens.access;
    let saved = null;
    let catalog = [];
    try {
        const [preferencesResult, catalogResult] = await Promise.allSettled([
            API.get('/workouts/preferences', token),
            ExerciseCatalogStore.load(token),
        ]);
        if (preferencesResult.status === 'fulfilled') saved = preferencesResult.value || {};
        if (catalogResult.status === 'fulfilled') {
            catalog = Array.isArray(catalogResult.value?.exercises) ? catalogResult.value.exercises : [];
        }
    } catch (error) {
        console.warn('[ProgramWizard] Context load failed:', error);
    }
    if (!catalog.length) {
        try {
            catalog = await ExerciseCatalogStore.load(token).then((res) => res?.exercises || []).catch(() => []);
        } catch (error) {
            catalog = [];
        }
    }
    const catalogById = new Map((catalog || []).map((item) => [Number(item.id), item]));
    const online = isOnline(app);
    return {
        app,
        online,
        preferences: saved?.preferences || null,
        profile: saved?.profile || profileFromApp(app),
        history: saved?.history || {},
        limit: saved?.limit || (online ? { allowed: true, limit: 1, used: 0, remaining: 1 } : { allowed: false, message: 'Нужен интернет' }),
        catalog,
        catalogById,
    };
}

function findStepLabel(steps, stepId) {
    const index = steps.findIndex((step) => step.id === stepId);
    if (index < 0) return 'начало';
    return steps[index].title || `шаг ${index + 1}`;
}

function generationBodyHtml(activeStage = 0) {
    return `
        <div class="qf-generation">
            <div class="qf-generation__spinner" aria-hidden="true"></div>
            <ul class="qf-generation__stages" data-gen-stages>
                ${GENERATION_STAGES.map((stage, index) => `
                    <li class="qf-generation__stage ${index < activeStage ? 'is-done' : ''} ${index === activeStage ? 'is-active' : ''}">
                        <span class="qf-generation__dot" aria-hidden="true">${index < activeStage ? '✓' : index + 1}</span>
                        <span>${escapeHtml(stage)}</span>
                    </li>
                `).join('')}
            </ul>
            <p class="qf-hint">Можно закрыть окно — план продолжится на сервере и появится на главной.</p>
        </div>
    `;
}

function failedStateHtml(message, { retryLabel = 'Повторить', manualLabel = 'Собрать вручную' } = {}) {
    return `
        <div class="qf-error-state">
            <div class="qf-error-state__icon" aria-hidden="true">!</div>
            <p class="qf-error-state__message">${escapeHtml(message || 'Не удалось создать план')}</p>
            <p class="qf-hint">Ответы сохранены — можно повторить попытку или собрать тренировку вручную.</p>
            <div class="qf-error-state__actions">
                ${retryLabel ? `<button type="button" class="qf-btn qf-btn--primary" data-gen-retry>${escapeHtml(retryLabel)}</button>` : ''}
                <button type="button" class="qf-btn qf-btn--ghost" data-gen-manual>${escapeHtml(manualLabel)}</button>
            </div>
        </div>
    `;
}

function errorMessageFrom(err) {
    if (err?.isTierLimit) return err.message || 'Лимит ИИ-плана исчерпан';
    if (err?.isTimeout) {
        return 'Сервер не ответил вовремя. Проверьте главную — если план создан, он появится там, или попробуйте ещё раз.';
    }
    if (err?.isNetworkError || err?.offlineQueued) {
        return 'Нет подключения к интернету. Ответы сохранены — попробуйте, когда появится связь.';
    }
    return err?.message || 'Не удалось создать план';
}

async function fetchProgramFresh(app, programId) {
    const token = app.state.tokens.access;
    try {
        return await API.getFresh(`/workouts/programs/${programId}`, token);
    } catch (error) {
        return await API.get(`/workouts/programs/${programId}`, token);
    }
}

async function findProgramByRequestId(app, requestId) {
    if (!requestId) return null;
    const token = app.state.tokens.access;
    try {
        const list = await API.getFresh('/workouts/programs', token);
        const programs = Array.isArray(list) ? list : [];
        return programs.find((item) => item && item.request_id === requestId) || null;
    } catch (error) {
        return null;
    }
}

function showFailedState(flow, app, answers, ctx, options, state = {}, session = null) {
    const message = state.message || 'Не удалось создать план';
    const canRetry = state.canRetry !== false;
    flow.setCustomState({
        eyebrow: 'План тренировок',
        title: state.title || 'Не получилось создать план',
        subtitle: '',
        bodyHtml: failedStateHtml(message, {
            retryLabel: canRetry ? (state.retryLabel || 'Повторить') : '',
        }),
        footerHtml: '',
        bind(root) {
            root.querySelector('[data-gen-retry]')?.addEventListener('click', () => {
                submitGeneration(flow, app, answers, ctx, options, session);
            });
            root.querySelector('[data-gen-manual]')?.addEventListener('click', () => {
                flow.close();
                options.onManual?.();
            });
        },
    });
}

async function submitGeneration(flow, app, answers, ctx, options, session = {}) {
    session.generationCleanup?.();
    session.generationCleanup = null;
    session.submissionAccepted = false;
    if (!isOnline(app)) {
        showFailedState(flow, app, answers, ctx, options, {
            title: 'Нужен интернет',
            message: 'Для создания плана с ИИ нужно подключение к интернету. Ответы сохранены.',
            retryLabel: 'Повторить',
        }, session);
        return;
    }

    const token = app.state.tokens.access;
    const requestId = newRequestId();
    let stageTimer = null;
    let wsCleanup = null;
    let pollTimer = null;
    let closedByUser = false;
    let acceptedProgramId = null;

    const cleanupListeners = () => {
        if (stageTimer) clearInterval(stageTimer);
        stageTimer = null;
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = null;
        if (wsCleanup) {
            try { wsCleanup(); } catch (error) { /* ignore */ }
            wsCleanup = null;
        }
    };
    session.generationCleanup = cleanupListeners;

    const finishWithProgram = (programId) => {
        cleanupListeners();
        session.generationCleanup = null;
        clearWizardDraft();
        flow.close();
        options.onOpenProgram?.(programId);
    };

    flow.setCustomState({
        eyebrow: 'Создаём план',
        title: 'Готовим план…',
        subtitle: 'Обычно занимает меньше минуты',
        bodyHtml: generationBodyHtml(0),
        footerHtml: '',
        bind(root) {
            root.querySelector('[data-gen-cancel]')?.addEventListener('click', () => {
                closedByUser = true;
                cleanupListeners();
                flow.close();
            });
        },
    });

    // The footer is replaced with a simple close hint button.
    const footer = flow.root?.querySelector('[data-qf-footer]');
    if (footer) {
        footer.innerHTML = '<span class="qf-footer__spacer"></span><div class="qf-footer__right"><button type="button" class="qf-btn qf-btn--ghost" data-gen-cancel>Закрыть</button></div>';
        footer.querySelector('[data-gen-cancel]')?.addEventListener('click', () => {
            closedByUser = true;
            cleanupListeners();
            flow.close();
        });
    }

    let stage = 0;
    const advanceStage = () => {
        stage = Math.min(GENERATION_STAGES.length - 1, stage + 1);
        const host = flow.root?.querySelector('[data-gen-stages]');
        if (host) host.outerHTML = `<ul class="qf-generation__stages" data-gen-stages>${GENERATION_STAGES.map((name, index) => `
            <li class="qf-generation__stage ${index < stage ? 'is-done' : ''} ${index === stage ? 'is-active' : ''}">
                <span class="qf-generation__dot" aria-hidden="true">${index < stage ? '✓' : index + 1}</span>
                <span>${escapeHtml(name)}</span>
            </li>`).join('')}</ul>`;
    };
    stageTimer = setInterval(advanceStage, 2500);

    const handleStatus = async (status, programId) => {
        if (flow.closed) return;
        if (status === 'ready') {
            finishWithProgram(programId);
            return;
        }
        if (status === 'failed') {
            cleanupListeners();
            let message = 'Не удалось создать план. Попробуйте ещё раз.';
            try {
                const program = await fetchProgramFresh(app, programId);
                if (program?.ai_error) message = program.ai_error;
            } catch (error) {
                /* keep generic message */
            }
            showFailedState(flow, app, answers, ctx, options, {
                title: 'Не получилось создать план',
                message,
            }, session);
        }
    };

    let acceptedStatus = 'pending';
    try {
        await app.ensureFreshToken?.();
        const response = await API.postImmediate('/workouts/programs/generate', {
            ...toPayload(answers),
            request_id: requestId,
        }, app.state.tokens.access, 30000);
        acceptedProgramId = response?.program_id;
        acceptedStatus = response?.ai_status || 'pending';
        if (!acceptedProgramId) throw new Error('Сервер не вернул план');
        // The plan is now persisted server-side: the local draft can go.
        session.submissionAccepted = true;
        clearWizardDraft();
    } catch (err) {
        // The server may have created the plan even when the response was
        // lost (timeout, flaky link, page going background). Recover by the
        // idempotency key before telling the user it failed.
        const networkish = !err?.status || err?.isNetworkError || err?.isTimeout;
        if (networkish) {
            const recovered = await findProgramByRequestId(app, requestId);
            if (recovered?.id) {
                acceptedProgramId = recovered.id;
                acceptedStatus = recovered.ai_status || 'pending';
                session.submissionAccepted = true;
                clearWizardDraft();
            }
        }
        if (!acceptedProgramId) {
            cleanupListeners();
            if (err?.isTierLimit && err.detail?.resets_at) {
                ctx.limit = { ...(ctx.limit || {}), allowed: false, remaining: 0, resets_at: err.detail.resets_at };
            }
            showFailedState(flow, app, answers, ctx, options, {
                title: err?.status === 409 ? 'План уже готовится' : 'Не получилось создать план',
                message: errorMessageFrom(err),
                canRetry: true,
                retryLabel: 'Повторить',
            }, session);
            return;
        }
    }

    if (acceptedStatus === 'ready') {
        finishWithProgram(acceptedProgramId);
        return;
    }

    // Listen for the server push, but keep polling as a safety net too: a
    // missed push (or a socket that looks connected while silent) must never
    // leave the screen stuck on "Готовим план…".
    if (app.realtime) {
        wsCleanup = app.realtime.on('workout_program_ready', (payload) => {
            if (!payload || Number(payload.program_id) !== Number(acceptedProgramId)) return;
            handleStatus(payload.ai_status, acceptedProgramId);
        });
    }

    let attempts = 0;
    const poll = async () => {
        if (closedByUser || flow.closed) return;
        attempts += 1;
        if (attempts > POLL_MAX_ATTEMPTS) {
            cleanupListeners();
            showFailedState(flow, app, answers, ctx, options, {
                title: 'План ещё готовится',
                message: 'Это занимает дольше обычного. План появится на главной, когда будет готов.',
                canRetry: false,
                manualLabel: 'Закрыть',
            }, session);
            return;
        }
        try {
            const program = await fetchProgramFresh(app, acceptedProgramId);
            if (closedByUser || flow.closed) return;
            const status = program?.ai_status || 'pending';
            if (status === 'ready' || status === 'failed') {
                await handleStatus(status, acceptedProgramId);
                return;
            }
        } catch (error) {
            /* network hiccup: retry until the deadline */
        }
        if (!closedByUser && !flow.closed) pollTimer = setTimeout(poll, POLL_INTERVAL_MS);
    };
    pollTimer = setTimeout(poll, 1500);
}

export async function openProgramWizard(app, options = {}) {
    // One wizard overlay at a time.
    document.getElementById('question-flow-overlay')?.remove();

    const ctx = await loadWizardContext(app);
    const steps = buildProgramSteps();
    const defaults = buildDefaultAnswers(ctx);
    let answers = defaults;
    let initialStepId = null;
    let returnToReview = false;

    const draft = loadWizardDraft();
    if (draft) {
        const resume = await Components.confirmModal({
            title: 'Продолжить заполнение?',
            message: `У вас есть сохранённые ответы. Продолжить с шага «${findStepLabel(steps, draft.stepId)}»?`,
            confirmText: 'Продолжить',
            cancelText: 'Начать заново',
        });
        if (resume) {
            answers = normalizedAnswers({ ...defaults, ...draft.answers });
            initialStepId = draft.stepId || null;
            returnToReview = Boolean(draft.returnToReview);
        } else {
            clearWizardDraft();
        }
    }

    const session = { submissionAccepted: false, generationCleanup: null };
    let flow = null;
    let draftTimer = null;

    const persistDraftNow = () => {
        if (!flow || session.submissionAccepted) return;
        const step = flow.currentStep();
        saveWizardDraft({
            stepId: step?.id || 'goal',
            answers,
            returnToReview: flow.returnToReview,
        });
    };

    const scheduleDraftSave = () => {
        if (draftTimer) clearTimeout(draftTimer);
        draftTimer = setTimeout(() => {
            draftTimer = null;
            persistDraftNow();
        }, DRAFT_SAVE_DEBOUNCE_MS);
    };

    flow = new QuestionFlow({
        title: 'План тренировок',
        steps,
        answers,
        context: ctx,
        initialStepId,
        returnToReview,
        onChange: scheduleDraftSave,
        onStepChange: () => {
            if (draftTimer) clearTimeout(draftTimer);
            persistDraftNow();
        },
        onClose: () => {
            if (draftTimer) clearTimeout(draftTimer);
            draftTimer = null;
            if (!session.submissionAccepted) persistDraftNow();
        },
        onSecondary: (api) => {
            if (draftTimer) clearTimeout(draftTimer);
            persistDraftNow();
            flow.close();
            options.onManual?.();
        },
        onOpenCatalog: async (mode, api) => {
            const token = app.state.tokens.access;
            const key = mode === 'preferred' ? 'preferred_exercise_ids' : 'excluded_exercise_ids';
            const otherKey = mode === 'preferred' ? 'excluded_exercise_ids' : 'preferred_exercise_ids';
            const preSelected = (answers[key] || []).map((id) => ({ id }));
            try {
                const picked = await ExercisePicker.open({
                    app,
                    token,
                    multi: true,
                    preSelected,
                    allowedEquipment: answers.available_equipment,
                    title: mode === 'preferred' ? 'Хочу видеть в плане' : 'Не включать',
                    selectButtonText: 'Готово',
                });
                if (picked) {
                    const ids = picked.map((item) => Number(item.id)).filter((n) => n > 0);
                    answers[key] = ids;
                    const pickedSet = new Set(ids);
                    answers[otherKey] = (answers[otherKey] || []).filter((id) => !pickedSet.has(Number(id)));
                    api.update();
                    api.rerender();
                }
            } catch (error) {
                app.showToast(error?.message || 'Не удалось открыть упражнения', 'error');
            }
        },
        onComplete: async (finalAnswers) => {
            await submitGeneration(flow, app, finalAnswers, ctx, {
                ...options,
                onOpenProgram: (programId) => {
                    options.onOpenProgram?.(programId);
                },
            }, session);
        },
    });

    // Closing the overlay (X, Esc, backdrop) during generation must stop the
    // socket listener/poll, while the server-side task keeps running.
    const originalClose = flow.close.bind(flow);
    flow.close = () => {
        session.generationCleanup?.();
        session.generationCleanup = null;
        originalClose();
    };

    flow.open();
    return flow;
}

export default {
    openProgramWizard,
    loadWizardDraft,
    saveWizardDraft,
    clearWizardDraft,
    hasWizardDraft,
};
