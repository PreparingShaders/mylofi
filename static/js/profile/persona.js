/**
 * AI persona: the card state, the read-back and the save.
 *
 * Methods are mixed into the `Profile` singleton, so `this.app` and `this.render`
 * resolve exactly as before.
 */
import { API } from '../api.js';
import { AI_PERSONAS, PERSONA_OPTION_ACTIVE, PERSONA_OPTION_BASE, PERSONA_OPTION_IDLE, PERSONA_TEXT_MAX } from './helpers.js';

export const personaMethods = {
    /**
     * Persona selection is kept local until "Сохранить". The API retires the
     * custom wording whenever the persona is not "custom", so the persona and its
     * text have to travel in one request - saving on every tap would send the
     * text away the moment the user looked at another persona.
     */
    setPersona(container, persona) {
        const value = AI_PERSONAS.some((option) => option.value === persona) ? persona : null;
        if (!value) return;

        container.querySelectorAll('[data-action="set-ai-persona"]').forEach((btn) => {
            const active = btn.dataset.value === value;
            btn.setAttribute('aria-pressed', String(active));
            btn.className = PERSONA_OPTION_BASE + ' ' + (active ? PERSONA_OPTION_ACTIVE : PERSONA_OPTION_IDLE);
        });

        const field = container.querySelector('#persona-custom-field');
        if (field) field.classList.toggle('hidden', value !== 'custom');
    },

    /** Current persona straight from the pressed chip, so the DOM is the state. */
    readPersona(container) {
        return container.querySelector('[data-action="set-ai-persona"][aria-pressed="true"]')?.dataset.value || 'kind';
    },

    bindPersonaEvents(container) {
        const textarea = container.querySelector('#persona-custom-text');
        if (!textarea) return;

        const counter = container.querySelector('#persona-custom-count');
        textarea.addEventListener('input', () => {
            if (counter) counter.textContent = `${textarea.value.length}/${PERSONA_TEXT_MAX}`;
        });
    },

    async savePersona(container) {
        const persona = this.readPersona(container);
        const raw = container.querySelector('#persona-custom-text')?.value ?? '';
        const customText = raw.trim().slice(0, PERSONA_TEXT_MAX);

        try {
            await API.patch('/users/me', {
                ai_persona: persona,
                ai_persona_custom_text: persona === 'custom' ? customText : null,
            }, this.app.state.tokens.access);

            this.app.showToast('Стиль ИИ-нутрициолога обновлён', 'success');
            // Re-reads /users/me, so the card shows what the server stored rather
            // than what this tab believes it sent.
            await this.render(container, this.app);
        } catch (error) {
            if (error?.offlineQueued) {
                this.app.showToast('Нет связи. Настройка применится при появлении сети', 'info');
                return;
            }
            console.error('[Profile] Save persona error:', error);
            this.app.showToast(error?.data?.detail || error?.message || 'Не удалось сохранить стиль нутрициолога', 'error');
        }
    },
};
