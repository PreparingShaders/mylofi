/**
 * QuestionFlow — reusable modal shell for multi-step question flows.
 *
 * It knows nothing about workouts: the caller supplies declarative step
 * definitions (`id`, `title`, `subtitle`, `body`, `bind`, `validate`, ...).
 * The shell owns the overlay, progress bar, footer, focus management, Esc
 * handling and body scroll lock, so adding a question never means editing HTML
 * in the shell.
 */

const esc = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Reusable question modules (render functions returning HTML strings).
 * They are pure: bindStep() in programQuestions attaches the event handlers.
 */
export const QuestionFields = {
    choiceCards(name, options, value, { columns = 1, compact = false } = {}) {
        return `
            <div class="qf-choice-grid ${columns === 2 ? 'qf-choice-grid--two' : ''} ${compact ? 'qf-choice-grid--compact' : ''}"
                 role="radiogroup" data-qf-group="${esc(name)}">
                ${(options || []).map((option) => {
                    const active = String(option.value) === String(value);
                    return `
                        <button type="button" role="radio" aria-checked="${active}"
                                data-qf-choice="${esc(name)}" data-value="${esc(option.value)}"
                                class="qf-choice-card ${active ? 'is-active' : ''} ${compact ? 'qf-choice-card--compact' : ''}">
                            <span class="qf-choice-card__top">
                                <span class="qf-choice-card__label">${esc(option.label)}</span>
                                ${option.badge ? `<span class="qf-badge">${esc(option.badge)}</span>` : ''}
                                <span class="qf-choice-card__check" aria-hidden="true">${active ? '✓' : ''}</span>
                            </span>
                            ${option.description ? `<span class="qf-choice-card__desc">${esc(option.description)}</span>` : ''}
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    },

    chipMulti(name, options, values, { exclusiveValue = null, max = 0 } = {}) {
        const activeValues = new Set((values || []).map(String));
        return `
            <div class="qf-chips" role="group" data-qf-chips="${esc(name)}">
                ${(options || []).map((option) => {
                    const active = activeValues.has(String(option.value));
                    const disabled = active && max > 0 && activeValues.size >= max && !(exclusiveValue && String(option.value) === String(exclusiveValue) && activeValues.size > 1);
                    return `
                        <button type="button" role="checkbox" aria-checked="${active}"
                                data-qf-chip="${esc(name)}" data-value="${esc(option.value)}"
                                ${max > 1 && !active && activeValues.size >= max && !activeValues.has(String(exclusiveValue)) ? 'disabled' : ''}
                                class="qf-chip ${active ? 'is-active' : ''} ${disabled ? 'opacity-40' : ''}"
                                title="${esc(option.description || '')}">
                            ${esc(option.label)}
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    },

    stepperRow(name, values, value, { label = '', unit = '' } = {}) {
        return `
            <div class="qf-stepper" role="radiogroup" aria-label="${esc(label)}" data-qf-stepper="${esc(name)}">
                ${label ? `<div class="qf-field-label">${esc(label)}</div>` : ''}
                <div class="qf-segments">
                    ${(values || []).map((item) => {
                        const active = String(item) === String(value);
                        return `
                            <button type="button" role="radio" aria-checked="${active}"
                                    data-qf-segment="${esc(name)}" data-value="${esc(item)}"
                                    class="qf-segment ${active ? 'is-active' : ''}">
                                ${esc(item)}${unit ? `<span class="qf-segment__unit">${esc(unit)}</span>` : ''}
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    },

    textField(name, value, { label = '', placeholder = '', maxLength = 250, hint = '', multiline = false } = {}) {
        const common = `data-qf-text="${esc(name)}" maxlength="${Number(maxLength) || 250}" placeholder="${esc(placeholder)}"`;
        return `
            <div class="qf-field">
                ${label ? `<label class="qf-field-label" for="qf-field-${esc(name)}">${esc(label)}</label>` : ''}
                ${multiline
                    ? `<textarea id="qf-field-${esc(name)}" rows="3" class="qf-textarea" ${common}>${esc(value || '')}</textarea>`
                    : `<input id="qf-field-${esc(name)}" type="text" class="qf-input" ${common} value="${esc(value || '')}">`}
                <div class="qf-field-foot">
                    ${hint ? `<span class="qf-hint">${esc(hint)}</span>` : '<span></span>'}
                    <span class="qf-counter" data-qf-counter="${esc(name)}">${String(value || '').length}/${Number(maxLength) || 250}</span>
                </div>
            </div>
        `;
    },

    reviewRow(label, value, stepId, { empty = '—' } = {}) {
        return `
            <div class="qf-review-row">
                <div class="min-w-0">
                    <div class="qf-review-label">${esc(label)}</div>
                    <div class="qf-review-value">${esc(value || empty)}</div>
                </div>
                ${stepId ? `<button type="button" class="qf-review-edit" data-qf-edit="${esc(stepId)}">Изменить</button>` : ''}
            </div>
        `;
    },
};

export class QuestionFlow {
    constructor({
        title = '',
        steps = [],
        answers = {},
        context = {},
        initialStepId = null,
        returnToReview = false,
        onChange = null,
        onComplete = null,
        onClose = null,
        onSecondary = null,
        onOpenCatalog = null,
    } = {}) {
        this.title = title;
        this.steps = steps;
        this.answers = answers;
        this.context = context;
        this.returnToReview = Boolean(returnToReview);
        this.onChange = onChange;
        this.onComplete = onComplete;
        this.onClose = onClose;
        this.onSecondary = onSecondary;
        this.onOpenCatalog = onOpenCatalog;

        this.overlay = null;
        this.root = null;
        this.customState = null;
        this.error = '';
        this.closed = false;
        this.onKeydown = this.handleKeydown.bind(this);

        this.stepIndex = 0;
        if (initialStepId) {
            const idx = this.visibleSteps().findIndex((step) => step.id === initialStepId);
            if (idx >= 0) this.stepIndex = idx;
        }
    }

    visibleSteps() {
        return this.steps.filter((step) => (typeof step.visibleIf === 'function' ? step.visibleIf(this.answers, this.context) : true));
    }

    currentStep() {
        const steps = this.visibleSteps();
        if (this.stepIndex >= steps.length) this.stepIndex = steps.length - 1;
        if (this.stepIndex < 0) this.stepIndex = 0;
        return steps[this.stepIndex] || null;
    }

    stepById(id) {
        return this.steps.find((step) => step.id === id) || null;
    }

    makeApi() {
        return {
            app: this.context.app,
            ctx: this.context,
            answers: this.answers,
            setError: (message) => {
                this.error = message || '';
                const el = this.root?.querySelector('[data-qf-error]');
                if (el) {
                    el.textContent = this.error;
                    el.classList.toggle('hidden', !this.error);
                }
            },
            update: (mutator, { rerender = false, focusTitle = false } = {}) => {
                if (typeof mutator === 'function') mutator(this.answers);
                this.onChange?.(this.answers);
                if (rerender) this.renderCurrent({ focusTitle });
            },
            rerender: (options = {}) => this.renderCurrent({ focusTitle: false, ...options }),
            goToStep: (id) => this.goToStep(id),
            next: () => this.next(),
            prev: () => this.prev(),
            close: () => this.close(),
            openCatalog: (mode) => this.onOpenCatalog?.(mode, this.makeApi()),
            setCustomState: (state) => this.setCustomState(state),
        };
    }

    open() {
        if (this.overlay) return this;
        const bodyWasLocked = document.body.classList.contains('overflow-hidden');
        this._bodyWasLocked = bodyWasLocked;
        this.overlay = document.createElement('div');
        this.overlay.id = 'question-flow-overlay';
        this.overlay.className = 'drum-sheet qf-sheet fixed inset-0 z-[70] pointer-events-auto';
        this.overlay.innerHTML = `
            <div class="drum-sheet-backdrop absolute inset-0 bg-black/45 dark:bg-black/65" data-qf-close></div>
            <div class="qf-panel" role="dialog" aria-modal="true" aria-labelledby="qf-title">
                <div class="drum-sheet-handle mx-auto h-1 w-10 flex-shrink-0 rounded-full bg-zinc-300 dark:bg-white/20"></div>
                <div class="qf-header">
                    <button type="button" class="qf-icon-btn" data-qf-back aria-label="Назад" title="Назад">←</button>
                    <div class="min-w-0 flex-1 text-center">
                        <div class="qf-eyebrow" data-qf-progress></div>
                        <div class="qf-progress" aria-hidden="true"><span data-qf-progress-bar></span></div>
                    </div>
                    <button type="button" class="qf-icon-btn" data-qf-close aria-label="Закрыть" title="Закрыть">✕</button>
                </div>
                <div class="qf-body" data-qf-body></div>
                <div class="qf-footer" data-qf-footer></div>
            </div>
        `;
        (document.getElementById('modals') || document.body).appendChild(this.overlay);
        this.root = this.overlay.querySelector('.qf-panel');
        document.body.classList.add('overflow-hidden');
        document.addEventListener('keydown', this.onKeydown);

        this.overlay.addEventListener('click', (event) => {
            if (event.target.closest('[data-qf-close]')) {
                this.close();
                return;
            }
            if (event.target.closest('[data-qf-back]')) {
                this.prev();
                return;
            }
            const edit = event.target.closest('[data-qf-edit]');
            if (edit) {
                if (this.currentStep()?.id === 'review') {
                    this.returnToReview = true;
                }
                this.goToStep(edit.dataset.qfEdit);
                return;
            }
            const footerAction = event.target.closest('[data-qf-action]');
            if (footerAction) {
                const action = footerAction.dataset.qfAction;
                if (action === 'next') this.next();
                else if (action === 'skip') this.advance(true);
                else if (action === 'complete') this.complete();
                else if (action === 'secondary') this.onSecondary?.(this.makeApi());
            }
        });

        this.renderCurrent({ focusTitle: true });
        return this;
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        document.removeEventListener('keydown', this.onKeydown);
        if (!this._bodyWasLocked) document.body.classList.remove('overflow-hidden');
        this.overlay?.remove();
        this.overlay = null;
        this.root = null;
        this.onClose?.(this.answers);
    }

    destroy() {
        this.close();
    }

    handleKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            this.close();
        }
    }

    setCustomState(state) {
        this.customState = state || null;
        this.renderCurrent({ focusTitle: false });
        if (this.customState?.bind && this.root) {
            this.customState.bind(this.root, this.makeApi());
        }
    }

    clearCustomState() {
        this.customState = null;
        this.renderCurrent({ focusTitle: true });
    }

    goToStep(id) {
        const steps = this.visibleSteps();
        const index = steps.findIndex((step) => step.id === id);
        if (index < 0) return;
        this.stepIndex = index;
        this.error = '';
        this.customState = null;
        this.renderCurrent({ focusTitle: true });
        const step = this.currentStep();
        this.onStepChange?.(step?.id, this.answers);
    }

    prev() {
        if (this.customState) return;
        this.returnToReview = false;
        if (this.stepIndex <= 0) return;
        this.stepIndex -= 1;
        this.error = '';
        this.renderCurrent({ focusTitle: true });
        this.onStepChange?.(this.currentStep()?.id, this.answers);
    }

    validateStep(step) {
        if (!step || typeof step.validate !== 'function') return null;
        return step.validate(this.answers, this.context) || null;
    }

    next() {
        if (this.customState) return;
        const step = this.currentStep();
        if (!step) return;
        if (step.id === 'review') {
            this.complete();
            return;
        }
        const error = this.validateStep(step);
        if (error) {
            this.error = error;
            this.renderError();
            return;
        }
        this.advance(false);
    }

    advance(skipValidation) {
        if (this.customState) return;
        const step = this.currentStep();
        if (!step) return;
        if (!skipValidation) {
            const error = this.validateStep(step);
            if (error) {
                this.error = error;
                this.renderError();
                return;
            }
        }
        this.error = '';
        if (step.optional && skipValidation) {
            step.onSkip?.(this.answers, this.context);
            this.onChange?.(this.answers);
        }
        const steps = this.visibleSteps();
        if (this.returnToReview) {
            const reviewIndex = steps.findIndex((item) => item.id === 'review');
            if (reviewIndex >= 0) {
                this.returnToReview = false;
                this.stepIndex = reviewIndex;
                this.renderCurrent({ focusTitle: true });
                this.onStepChange?.(this.currentStep()?.id, this.answers);
                return;
            }
        }
        if (this.stepIndex < steps.length - 1) {
            this.stepIndex += 1;
            this.renderCurrent({ focusTitle: true });
            this.onStepChange?.(this.currentStep()?.id, this.answers);
        } else {
            this.complete();
        }
    }

    complete() {
        const step = this.currentStep();
        const error = step?.id === 'review'
            ? (step.validate?.(this.answers, this.context) || null)
            : this.validateStep(step);
        if (error) {
            this.error = error;
            this.renderError();
            return;
        }
        this.error = '';
        this.onComplete?.(this.answers, this.makeApi());
    }

    renderError() {
        const el = this.root?.querySelector('[data-qf-error]');
        if (!el) return;
        el.textContent = this.error || '';
        el.classList.toggle('hidden', !this.error);
    }

    renderCurrent({ focusTitle = false } = {}) {
        if (!this.root) return;
        const body = this.root.querySelector('[data-qf-body]');
        const footer = this.root.querySelector('[data-qf-footer]');
        const progressLabel = this.root.querySelector('[data-qf-progress]');
        const progressBar = this.root.querySelector('[data-qf-progress-bar]');
        const backBtn = this.root.querySelector('[data-qf-back]');

        if (this.customState) {
            const state = this.customState;
            if (progressLabel) progressLabel.textContent = state.eyebrow || '';
            if (progressBar?.parentElement) progressBar.parentElement.classList.add('hidden');
            if (backBtn) backBtn.classList.add('invisible');
            body.innerHTML = `
                <div class="qf-custom">
                    <h2 id="qf-title" class="qf-title" tabindex="-1">${esc(state.title || '')}</h2>
                    ${state.subtitle ? `<p class="qf-subtitle">${esc(state.subtitle)}</p>` : ''}
                    ${state.bodyHtml || ''}
                </div>
            `;
            footer.innerHTML = state.footerHtml || '';
            return;
        }

        const steps = this.visibleSteps();
        const step = this.currentStep();
        if (!step) return;
        const isReview = step.id === 'review';
        const stepSteps = steps.filter((item) => item.id !== 'review');
        const stepPosition = stepSteps.findIndex((item) => item.id === step.id) + 1;
        if (progressLabel) {
            progressLabel.textContent = isReview
                ? 'Проверьте план'
                : `Шаг ${stepPosition} из ${stepSteps.length}`;
        }
        const progressParent = progressBar?.parentElement;
        if (progressParent) progressParent.classList.remove('hidden');
        if (progressBar) {
            const denominator = Math.max(1, stepSteps.length);
            const current = isReview ? denominator : stepPosition;
            progressBar.style.width = `${Math.round((current / denominator) * 100)}%`;
        }
        if (backBtn) {
            const canBack = this.stepIndex > 0;
            backBtn.classList.toggle('invisible', !canBack);
            backBtn.disabled = !canBack;
        }

        const api = this.makeApi();
        body.innerHTML = `
            <div class="qf-step-content">
                <h2 id="qf-title" class="qf-title" tabindex="-1">${esc(step.title || '')}</h2>
                ${step.subtitle ? `<p class="qf-subtitle">${esc(step.subtitle)}</p>` : ''}
                <div class="qf-error ${this.error ? '' : 'hidden'}" data-qf-error role="alert" aria-live="polite">${esc(this.error)}</div>
                <div data-qf-step-body>${typeof step.body === 'function' ? step.body(this.answers, this.context, api) : ''}</div>
            </div>
        `;
        step.bind?.(body.querySelector('[data-qf-step-body]'), this.answers, this.context, api);

        const primaryLabel = typeof step.nextLabel === 'function'
            ? step.nextLabel(this.answers, this.context)
            : (step.nextLabel || (isReview ? 'Создать план тренировок' : 'Далее →'));
        const disabled = typeof step.nextDisabled === 'function'
            ? Boolean(step.nextDisabled(this.answers, this.context))
            : false;
        const primaryAction = isReview ? 'complete' : 'next';
        const secondaryHtml = step.optional
            ? `<button type="button" class="qf-btn qf-btn--ghost" data-qf-action="skip">Пропустить</button>`
            : (step.secondary
                ? `<button type="button" class="qf-btn qf-btn--ghost" data-qf-action="secondary">${esc(typeof step.secondary.label === 'function' ? step.secondary.label(this.answers, this.context) : step.secondary.label)}</button>`
                : '');
        footer.innerHTML = `
            <span class="qf-footer__spacer" aria-hidden="true"></span>
            <div class="qf-footer__right">
                ${secondaryHtml}
                <button type="button" class="qf-btn qf-btn--primary" data-qf-action="${primaryAction}" ${disabled ? 'disabled' : ''}>
                    ${esc(primaryLabel)}
                </button>
            </div>
        `;

        if (focusTitle) {
            const titleEl = body.querySelector('#qf-title');
            titleEl?.focus?.({ preventScroll: true });
        }
    }
}

export default QuestionFlow;
