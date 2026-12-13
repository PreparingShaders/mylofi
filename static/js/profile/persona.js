/**
 * AI persona: the card state, the read-back and the save.
 *
 * Methods are mixed into the `Profile` singleton, so `this.app` and `this.render`
 * resolve exactly as before.
 */
import { API } from '../api.js';
import {
    AI_ADDRESS_STYLES,
    AI_PERSONAS,
    AI_RESPONSE_LENGTHS,
    PERSONA_TEXT_MAX,
    personaPreview,
} from './helpers.js';

function applyPersonaPreview(container, persona) {
    const preview = personaPreview(persona);
    const label = container.querySelector('#persona-preview-label');
    const text = container.querySelector('#persona-preview-text');
    if (label) label.textContent = preview.label;
    if (text) text.textContent = preview.text;
}

/* Manner state is read from and written to the DOM, exactly like the persona:
   aria-pressed holds a segmented choice, aria-checked holds the switch, and the
   global save button sends all of it in one PATCH. */
const MANNER_GROUPS = {
    address: { action: 'set-ai-address', options: AI_ADDRESS_STYLES, fallback: 'auto' },
    length: { action: 'set-ai-length', options: AI_RESPONSE_LENGTHS, fallback: 'normal' },
};

export const personaMethods = {
    /**
     * Persona selection is kept local until "Сохранить". The API retires the
     * custom wording whenever the persona is not "custom", so the persona and its
     * text have to travel in one request - saving on every tap would send the
     * text away the moment the user looked at another persona.
     *
     * The pressed state lives in aria-pressed and the styling in CSS, so the chip
     * look and the accessible state can never drift apart.
     */
    setPersona(container, persona) {
        const value = AI_PERSONAS.some((option) => option.value === persona) ? persona : null;
        if (!value) return;

        container.querySelectorAll('[data-action="set-ai-persona"]').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
        });

        const field = container.querySelector('#persona-custom-field');
        if (field) field.classList.toggle('hidden', value !== 'custom');

        applyPersonaPreview(container, value);
    },

    /** Current persona straight from the pressed chip, so the DOM is the state. */
    readPersona(container) {
        return container.querySelector('[data-action="set-ai-persona"][aria-pressed="true"]')?.dataset.value || 'kind';
    },

    /**
     * One segmented manner row: address or length. The hint under the track is
     * updated from the same option list the render used, so the two can never
     * describe different choices.
     */
    setManner(container, group, value) {
        const config = MANNER_GROUPS[group];
        if (!config) return;
        const option = config.options.find((item) => item.value === value);
        if (!option) return;

        container.querySelectorAll(`[data-action="${config.action}"]`).forEach((btn) => {
            btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
        });

        const hint = container.querySelector(`#persona-${group}-hint`);
        if (hint) hint.textContent = option.hint;
    },

    toggleHumor(container) {
        const row = container.querySelector('[data-action="toggle-ai-humor"]');
        if (!row) return;
        row.setAttribute('aria-checked', String(row.getAttribute('aria-checked') !== 'true'));
    },

    /** The whole manner block as the API stores it. */
    readManner(container) {
        const read = (group) => {
            const config = MANNER_GROUPS[group];
            return container
                .querySelector(`[data-action="${config.action}"][aria-pressed="true"]`)
                ?.dataset.value || config.fallback;
        };
        return {
            ai_address_style: read('address'),
            ai_response_length: read('length'),
            // The switch is on unless the user explicitly turned it off.
            ai_humor_enabled:
                container.querySelector('[data-action="toggle-ai-humor"]')?.getAttribute('aria-checked') !== 'false',
        };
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
                ...this.readManner(container),
            }, this.app.state.tokens.access);

            this.app.showToast('Характер ИИ обновлён', 'success');
            // Re-reads /users/me, so the card shows what the server stored rather
            // than what this tab believes it sent.
            await this.render(container, this.app);
        } catch (error) {
            if (error?.offlineQueued) {
                this.app.showToast('Нет связи. Настройка применится при появлении сети', 'info');
                return;
            }
            console.error('[Profile] Save persona error:', error);
            this.app.showToast(error?.data?.detail || error?.message || 'Не удалось сохранить характер ИИ', 'error');
        }
    },
};
