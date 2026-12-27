/**
 * Nutrition habits UI: clarifying questions on meal cards, the gentle
 * "day looks incomplete" chip and the habits/insights card.
 *
 * Every block is optional on the API side (the endpoints answer 404 when the
 * feature flag is off), so a missing block simply renders nothing instead of
 * surfacing an error.
 *
 * The habits card is a permanent slide of the analysis section. It never
 * appears/disappears on its own: with an active insight it asks for a reaction,
 * after a reaction it keeps showing the last advice with the chosen answer and
 * when the next one can arrive, and before any advice exists it renders a short
 * placeholder. That keeps the carousel layout and its dots stable.
 */
import { API } from '../api.js';
import { Components, escapeHtml } from '../components.js';

function pluralRu(n, one, few, many) {
    const abs = Math.abs(Number(n) || 0);
    if (abs % 10 === 1 && abs % 100 !== 11) return one;
    if (abs % 10 >= 2 && abs % 10 <= 4 && (abs % 100 < 12 || abs % 100 > 14)) return few;
    return many;
}

function insightReactionLabel(insight) {
    if (!insight) return '';
    switch (insight.status) {
        case 'acted':
            return insight.kind === 'positive' ? 'Спасибо!' : 'Попробовать';
        case 'snoozed':
            return 'Позже';
        case 'dismissed':
            return 'Оставить как есть';
        default:
            return '';
    }
}

function nextInsightLabel(dateISO) {
    if (!dateISO || typeof dateISO !== 'string') return '';
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateISO);
    if (!match) return '';
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    if (date.getTime() <= today.getTime()) return 'Следующий совет может появиться сегодня';
    if (date.getTime() === tomorrow.getTime()) return 'Следующий совет — не раньше завтра';
    const formatted = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    return `Следующий совет — не раньше ${formatted}`;
}

export const habitsMethods = {
    /**
     * Info chip under the dashboard when a finished day looks incompletely
     * logged. Today is never flagged by the server (status in_progress).
     */
    renderDayCompletenessChip(dayCompleteness) {
        if (!dayCompleteness) return '';
        const status = dayCompleteness.status;
        if (status === 'partial_confirmed') {
            return `
                <div class="day-completeness day-completeness--noted" data-day-completeness>
                    <p class="day-completeness__noted-text">День отмечен как неполный — он не входит в средние и привычки.</p>
                </div>`;
        }
        if (status !== 'suspected_partial') return '';
        const hint = escapeHtml(
            dayCompleteness.hint
            || 'Похоже, в этот день записано не всё. Без остальной еды сложно точно оценить неделю.'
        );
        return `
            <div class="day-completeness" data-day-completeness>
                <div class="day-completeness__head">
                    <span class="day-completeness__icon" aria-hidden="true">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M12 3a9 9 0 100 18 9 9 0 000-18z"/></svg>
                    </span>
                    <p class="day-completeness__text">${hint}</p>
                </div>
                <div class="day-completeness__actions">
                    <button type="button" class="day-completeness__btn day-completeness__btn--primary" data-action="completeness-add">Добавить еду</button>
                    <button type="button" class="day-completeness__btn" data-action="completeness-mark" data-status="complete_confirmed">Всё так и было</button>
                    <button type="button" class="day-completeness__btn" data-action="completeness-mark" data-status="partial_confirmed">Не всё записал</button>
                </div>
            </div>`;
    },

    bindCompletenessChip() {
        const container = this.app?.elements?.pageContent;
        if (!container) return;
        container.querySelectorAll('[data-action="completeness-add"]').forEach((btn) => {
            btn.onclick = (event) => {
                event.preventDefault();
                btn.blur();
                this.openNewMealModal(this._state.ui.selectedDate);
            };
        });
        container.querySelectorAll('[data-action="completeness-mark"]').forEach((btn) => {
            btn.onclick = async (event) => {
                event.preventDefault();
                const dateISO = this._state.ui.selectedDate;
                const status = btn.dataset.status;
                if (!dateISO || !status) return;
                const allButtons = container.querySelectorAll('[data-day-completeness] button');
                allButtons.forEach((b) => { b.disabled = true; });
                try {
                    const token = this.app.state.tokens.access;
                    await API.post(
                        this.withTimezone(`/nutrition/days/${encodeURIComponent(dateISO)}/completeness`),
                        { status },
                        token
                    );
                    this.app.showToast(
                        status === 'complete_confirmed'
                            ? 'День учтён в статистике'
                            : 'День помечен как неполный',
                        'success'
                    );
                    this.clearCalendarCache();
                    await this.render(this.app.elements.pageContent, this.app, dateISO);
                } catch (error) {
                    console.error('[Nutrition] Completeness mark error:', error);
                    this.app.showToast(
                        error?.data?.detail || 'Не удалось сохранить отметку',
                        'error'
                    );
                    allButtons.forEach((b) => { b.disabled = false; });
                }
            };
        });
    },

    async submitClarificationAnswer(mealId, optionId, btnEl) {
        const card = btnEl?.closest('.meal-card-slot') || btnEl?.closest('[data-meal-id]');
        card?.querySelectorAll('[data-action="clarify-meal"]').forEach((b) => { b.disabled = true; });
        try {
            const token = this.app.state.tokens.access;
            await API.post(
                this.withTimezone(`/nutrition/meals/${encodeURIComponent(mealId)}/clarification`),
                { option_id: optionId },
                token
            );
            await this.updateCarouselInPlace();
        } catch (error) {
            if (error?.status === 409) {
                // Already answered in another tab: just show the fresh state.
                await this.updateCarouselInPlace();
                return;
            }
            console.error('[Nutrition] Clarification answer error:', error);
            this.app.showToast(error?.data?.detail || 'Не удалось сохранить ответ', 'error');
            card?.querySelectorAll('[data-action="clarify-meal"]').forEach((b) => { b.disabled = false; });
        }
    },

    bindClarificationActions() {
        const container = this.app?.elements?.pageContent;
        if (!container) return;
        container.querySelectorAll('[data-action="clarify-meal"]').forEach((btn) => {
            btn.onclick = (event) => {
                event.stopPropagation();
                event.preventDefault();
                const mealId = btn.dataset.mealId;
                const optionId = btn.dataset.optionId;
                if (!mealId || !optionId) return;
                this.submitClarificationAnswer(mealId, optionId, btn);
            };
        });
    },

    /**
     * The habits endpoint answers 404 when the feature is off; every enabled
     * payload renders a card (active advice, last advice or a placeholder), so
     * the slide is present from the first paint and never pops in later.
     */
    hasHabitsContent(data) {
        if (!data || data.enabled === false) return false;
        return true;
    },

    /** HTML of the habits/insights carousel slide built from the cached payload. */
    buildHabitsSlot() {
        const data = this._state?.cache?.habits;
        if (!this.hasHabitsContent(data)) return '';
        const html = this.renderHabitsCardHtml(data);
        if (!html) return '';
        return `<div class="nut-habits-slot snap-center shrink-0">${html}</div>`;
    },

    renderHabitsCardHtml(data) {
        if (!this.hasHabitsContent(data)) return '';
        const habits = Array.isArray(data.habits) ? data.habits : [];
        const insight = data.active_insight || null;
        const lastInsight = !insight && data.last_insight ? data.last_insight : null;
        const completeness = data.completeness_week || null;
        const partialDays = Number(completeness?.partial_days || 0);

        const actions = (target) => `
            <div class="nut-habits__actions">
                <button type="button" class="nut-habits__btn nut-habits__btn--primary" data-habit-reaction="acted" data-insight-id="${escapeHtml(target.id)}">${target.kind === 'positive' ? 'Спасибо!' : 'Попробовать'}</button>
                <button type="button" class="nut-habits__btn" data-habit-reaction="snoozed" data-insight-id="${escapeHtml(target.id)}">Позже</button>
                <button type="button" class="nut-habits__btn" data-habit-reaction="dismissed" data-insight-id="${escapeHtml(target.id)}">Оставить как есть</button>
            </div>`;

        let insightHtml = '';
        if (insight) {
            const positive = insight.kind === 'positive';
            insightHtml = `
                <div class="nut-habits__insight nut-habits__insight--${positive ? 'positive' : 'corrective'}" data-insight-id="${escapeHtml(insight.id)}" data-habit-state="active">
                    <p class="nut-habits__eyebrow">${positive ? 'Твоя привычка' : 'Наблюдение'}</p>
                    <p class="nut-habits__text">${escapeHtml(insight.text || '')}</p>
                    ${insight.swap_text ? `<p class="nut-habits__swap">${escapeHtml(insight.swap_text)}</p>` : ''}
                    ${actions(insight)}
                </div>`;
        } else if (lastInsight) {
            const positive = lastInsight.kind === 'positive';
            const reactionLabel = insightReactionLabel(lastInsight);
            const statusText = lastInsight.status === 'expired'
                ? 'Совет больше не показывается'
                : `Ты выбрал: «${reactionLabel}»`;
            insightHtml = `
                <div class="nut-habits__insight nut-habits__insight--${positive ? 'positive' : 'corrective'} nut-habits__insight--past" data-insight-id="${escapeHtml(lastInsight.id)}" data-habit-state="past">
                    <p class="nut-habits__eyebrow">Последний совет</p>
                    <p class="nut-habits__text">${escapeHtml(lastInsight.text || '')}</p>
                    ${lastInsight.swap_text ? `<p class="nut-habits__swap">${escapeHtml(lastInsight.swap_text)}</p>` : ''}
                    <p class="nut-habits__reaction" data-habit-status="${escapeHtml(lastInsight.status || '')}">${escapeHtml(statusText)}</p>
                </div>`;
        } else {
            const scheduled = data.refresh_scheduled === true;
            insightHtml = `
                <div class="nut-habits__stub" data-habit-state="empty">
                    <p class="nut-habits__eyebrow">${scheduled ? 'Подбираем совет' : 'Пока без совета'}</p>
                    <p class="nut-habits__stub-text">${scheduled
                        ? 'Изучаем дневник — новый совет появится здесь совсем скоро.'
                        : 'Записывай приёмы пищи: когда появится повторяющийся паттерн, здесь будет персональный совет.'}</p>
                </div>`;
        }

        let nextHtml = '';
        if (!insight) {
            if (data.refresh_scheduled) {
                nextHtml = '<p class="nut-habits__next" data-habits-next>Подбираем следующий совет…</p>';
            } else {
                const label = nextInsightLabel(data.next_insight_at);
                if (label) {
                    nextHtml = `<p class="nut-habits__next" data-habits-next>${escapeHtml(label)}</p>`;
                }
            }
        }

        let profileHtml = '';
        if (habits.length > 0) {
            const chips = habits.slice(0, 8).map((habit) => {
                const attrs = (habit.attributes || [])
                    .map((attribute) => attribute.label)
                    .filter(Boolean)
                    .join(', ');
                const suffix = attrs ? ` — ${escapeHtml(attrs)}` : '';
                return `<span class="nut-habits__chip">${escapeHtml(habit.display_name || habit.dish_key)}${suffix}</span>`;
            }).join('');
            profileHtml = `
                <div class="nut-habits__profile">
                    <p class="nut-habits__eyebrow">Твои частые продукты</p>
                    <div class="nut-habits__chips">${chips}</div>
                </div>`;
        }

        let completenessHtml = '';
        if (partialDays > 0) {
            const daysWord = pluralRu(partialDays, 'день', 'дня', 'дней');
            completenessHtml = `
                <p class="nut-habits__note">
                    <svg class="nut-habits__note-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M12 3a9 9 0 100 18 9 9 0 000-18z"/></svg>
                    <span>За неделю ${partialDays} ${daysWord} без полной записи — средние по ним приблизительные.</span>
                </p>`;
        }

        return `
            <section class="nut-habits glass rounded-3xl" aria-label="Привычки">
                <div class="nut-habits__head">
                    <span class="nut-habits__title">Привычки</span>
                    ${habits.length > 0 ? `<button type="button" class="nut-habits__clear" data-action="clear-habits">Очистить</button>` : ''}
                </div>
                ${insightHtml}
                ${nextHtml}
                ${profileHtml}
                ${completenessHtml}
            </section>`;
    },

    /**
     * Insert, update or remove the habits slide inside the meal carousel.
     * Called after the habits payload arrives, after a reaction/clear and from
     * the carousel rebuild path via buildHabitsSlot().
     */
    renderHabitsSlide(data) {
        if (this._state.ui.selectedPeriod !== 'day') return;
        const page = this.app?.elements?.pageContent;
        const carousel = page?.querySelector('#meal-carousel');
        if (!carousel) return;
        const existing = carousel.querySelector('.nut-habits-slot');
        const html = this.renderHabitsCardHtml(data);
        if (!html) {
            if (existing) {
                existing.remove();
                this.bindMealNav();
            }
            return;
        }
        if (existing) {
            existing.innerHTML = html;
        } else {
            const slot = document.createElement('div');
            slot.className = 'nut-habits-slot snap-center shrink-0';
            slot.innerHTML = html;
            // Analysis order: synergy -> habits -> add-meal + daily recap.
            // The habits slide always sits immediately left of the action
            // stack (after Zone 1 when it exists).
            const actionSlot = carousel.querySelector('.meal-action-stack-slot');
            if (actionSlot) {
                carousel.insertBefore(slot, actionSlot);
            } else {
                const synergySlot = carousel.querySelector('.ai-synergy-stack-slot');
                if (synergySlot) {
                    carousel.insertBefore(slot, synergySlot.nextSibling);
                } else {
                    carousel.insertBefore(slot, carousel.firstElementChild || null);
                }
            }
            this.bindMealNav();
        }
        this.bindHabitsCardActions();
    },

    bindHabitsCardActions() {
        const container = this.app?.elements?.pageContent;
        if (!container) return;
        container.querySelectorAll('.nut-habits').forEach((host) => {
            host.querySelectorAll('[data-habit-reaction]').forEach((btn) => {
                btn.onclick = async () => {
                    const insightId = btn.dataset.insightId;
                    const reaction = btn.dataset.habitReaction;
                    if (!insightId || !reaction) return;
                    const buttons = host.querySelectorAll('.nut-habits__actions button');
                    buttons.forEach((b) => { b.disabled = true; });
                    try {
                        const token = this.app.state.tokens.access;
                        await API.post(`/nutrition/insights/${encodeURIComponent(insightId)}/reaction`, { reaction }, token);
                        await this.loadHabits();
                    } catch (error) {
                        console.error('[Nutrition] Insight reaction error:', error);
                        this.app.showToast(error?.data?.detail || 'Не удалось сохранить ответ', 'error');
                        buttons.forEach((b) => { b.disabled = false; });
                    }
                };
            });

            const clearBtn = host.querySelector('[data-action="clear-habits"]');
            if (clearBtn) {
                clearBtn.onclick = async () => {
                    const confirmed = await Components.confirmModal({
                        title: 'Очистить привычки?',
                        message: 'Профиль привычек очистится: частые продукты и подтверждённые свойства (например, жирность или способ готовки) перестанут учитываться. История блюд останется.',
                        confirmText: 'Очистить',
                        confirmClass: 'bg-red-600 hover:bg-red-700 text-white font-semibold',
                        cancelText: 'Отмена',
                    });
                    if (!confirmed) return;
                    clearBtn.disabled = true;
                    try {
                        const token = this.app.state.tokens.access;
                        await API.delete('/nutrition/habits', token);
                        this.app.showToast('Привычки очищены', 'success');
                        await this.loadHabits();
                    } catch (error) {
                        console.error('[Nutrition] Clear habits error:', error);
                        this.app.showToast(error?.data?.detail || 'Не удалось очистить привычки', 'error');
                        clearBtn.disabled = false;
                    }
                };
            }
        });
    },

    /**
     * Load the habit profile + insight state for the day view.
     *
     * `render: false` is used by the full page render, which awaits this
     * before painting so the slide is part of the initial carousel HTML.
     * A 404 means the server flag is off and the slide stays absent; a
     * transient failure keeps the last known payload instead of making the
     * card vanish.
     */
    async loadHabits({ render = true } = {}) {
        const app = this.app;
        const token = app?.state?.tokens?.access || null;
        if (!token || app?.state?.currentPage !== 'nutrition') return null;
        let data = null;
        try {
            data = await API.getFresh(this.withTimezone('/nutrition/habits'), token);
            this._state.cache.habits = data;
        } catch (error) {
            if (error?.status === 404) {
                this._state.cache.habits = { enabled: false };
            } else {
                console.warn('[Nutrition] Habits unavailable:', error?.message || error);
            }
        }
        if (render) this.renderHabitsSlide(this._state.cache.habits);
        if (data?.refresh_scheduled) this.scheduleHabitsRefresh(0);
        return data;
    },

    scheduleHabitsRefresh(attempt = 0) {
        if (attempt >= 4 || this._habitsRefreshTimer) return;
        this._habitsRefreshTimer = setTimeout(async () => {
            this._habitsRefreshTimer = null;
            const app = this.app;
            const token = app?.state?.tokens?.access || null;
            if (!token || app?.state?.currentPage !== 'nutrition') return;
            try {
                const fresh = await API.getFresh(this.withTimezone('/nutrition/habits'), token);
                this._state.cache.habits = fresh;
                this.renderHabitsSlide(fresh);
                if (fresh?.refresh_scheduled && !fresh?.active_insight) {
                    this.scheduleHabitsRefresh(attempt + 1);
                }
            } catch (_) {
                // quiet: the next full render tries again
            }
        }, 5000 + attempt * 2500);
    },
};
