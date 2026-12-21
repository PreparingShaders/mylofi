/**
 * AI style: the unified card state, live preview, dirty state and save.
 *
 * Methods are mixed into the `Profile` singleton, so `this.app` and `this.render`
 * resolve exactly as before.
 */
import { API } from '../api.js';
import {
    AI_ADDRESS_STYLES,
    AI_PERSONAS,
    AI_RESPONSE_LENGTHS,
    AI_TONE_SCALES,
    PERSONA_TEXT_MAX,
    clampToneLevel,
    getPersonaMeta,
    getToneDefaults,
    personaPreview,
    renderStyleModal,
    toneBand,
} from './helpers.js';

const TONE_FIELD_BY_KEY = Object.fromEntries(
    AI_TONE_SCALES.map(({ key, field }) => [key, field])
);

function readTones(container) {
    const tones = {};
    AI_TONE_SCALES.forEach(({ key }) => {
        const input = container.querySelector(`[data-tone="${key}"]`);
        tones[key] = clampToneLevel(input?.value, 50);
    });
    if (tones.humor === 0) tones.sarcasm = 0;
    return tones;
}

function readPersonaValue(container) {
    return container.querySelector('[data-action="set-ai-persona"][aria-pressed="true"]')?.dataset.value || 'kind';
}

function tonesDifferFromPreset(container, persona) {
    const defaults = getToneDefaults(persona);
    const tones = readTones(container);
    return AI_TONE_SCALES.some(({ key }) => tones[key] !== defaults[key]);
}

function setTunedUI(container, tuned) {
    const badge = container.querySelector('#persona-tuned-badge');
    const reset = container.querySelector('#persona-reset-tone');
    const card = container.querySelector('#ai-style-card');
    if (badge) badge.classList.toggle('hidden', !tuned);
    if (reset) reset.classList.toggle('hidden', !tuned);
    if (card) card.dataset.tuned = String(!!tuned);
}

function setToneResetNotice(container, visible) {
    const note = container.querySelector('#persona-tone-reset-note');
    if (note) note.classList.toggle('hidden', !visible);
}

function setSarcasmLocked(container, locked) {
    const input = container.querySelector('[data-tone="sarcasm"]');
    const row = container.querySelector('[data-tone-row="sarcasm"]');
    const note = container.querySelector('#tone-sarcasm-locked');
    if (input) {
        input.disabled = !!locked;
        input.setAttribute('aria-disabled', String(!!locked));
    }
    if (row) row.classList.toggle('is-locked', !!locked);
    if (note) note.classList.toggle('hidden', !locked);
}

function updateToneSlider(container, key, value) {
    const input = container.querySelector(`[data-tone="${key}"]`);
    if (!input) return;
    const level = clampToneLevel(value, 50);
    input.value = String(level);
    const output = container.querySelector(`#tone-${key}-value`);
    if (output) output.textContent = String(level);
    const band = toneBand(key, level);
    const desc = container.querySelector(`#tone-${key}-desc`);
    if (desc) desc.textContent = band.label;
    const scale = AI_TONE_SCALES.find((item) => item.key === key);
    input.setAttribute('aria-valuetext', `${scale?.label || key}: ${level} из 100. ${band.label}`);
}

function styleSnapshot(container) {
    const persona = readPersonaValue(container);
    const read = (action, fallback) => container
        .querySelector(`[data-action="${action}"][aria-pressed="true"]`)
        ?.dataset.value || fallback;
    const address = read('set-ai-address', 'auto');
    const length = read('set-ai-length', 'normal');
    const tones = readTones(container);
    const customText = persona === 'custom'
        ? (container.querySelector('#persona-custom-text')?.value ?? '')
        : '';
    return {
        persona,
        address,
        length,
        tuned: tonesDifferFromPreset(container, persona),
        tones,
        customText,
    };
}

function applyPreview(container) {
    const snapshot = styleSnapshot(container);
    const preview = personaPreview(snapshot.persona, {
        tones: snapshot.tones,
        tuned: snapshot.tuned,
        address: snapshot.address,
        length: snapshot.length,
        customText: snapshot.customText,
    });
    const label = container.querySelector('#persona-preview-label');
    const text = container.querySelector('#persona-preview-text');
    const meta = container.querySelector('#persona-preview-meta');
    if (label) label.textContent = preview.label;
    if (text) text.textContent = preview.text;
    if (meta) meta.textContent = preview.meta;
}

function applyDirty(container) {
    const card = container.querySelector('#ai-style-card');
    const indicator = container.querySelector('#persona-dirty');
    if (!card || !indicator) return;
    let dirty = false;
    try {
        const initial = JSON.parse(card.dataset.initialStyle || '{}');
        dirty = JSON.stringify(initial) !== JSON.stringify(styleSnapshot(container));
    } catch (error) {
        dirty = false;
    }
    indicator.classList.toggle('hidden', !dirty);
    card.classList.toggle('is-dirty', dirty);
}

/* Manner state is read from and written to the DOM, exactly like the persona:
   aria-pressed holds a segmented choice, range inputs hold the tone scales, and
   the global save button sends all of it in one PATCH. */
const MANNER_GROUPS = {
    address: { action: 'set-ai-address', options: AI_ADDRESS_STYLES, fallback: 'auto' },
    length: { action: 'set-ai-length', options: AI_RESPONSE_LENGTHS, fallback: 'normal' },
};

export const personaMethods = {
    /** Open the full style editor as a modal sheet over the profile page. */
    openStyleModal() {
        if (this._styleModal) return;
        const container = document.createElement('div');
        container.innerHTML = renderStyleModal(this.user || {});
        const modalEl = container.firstElementChild;
        if (!modalEl) return;
        document.body.appendChild(modalEl);

        const onKeydown = (event) => {
            if (event.key === 'Escape') this.closeStyleModal();
        };
        document.addEventListener('keydown', onKeydown);
        this._styleModal = {
            modalEl,
            bodyWasLocked: document.body.classList.contains('overflow-hidden'),
            onKeydown,
            previouslyFocused: document.activeElement,
        };
        document.body.classList.add('overflow-hidden');
        this.bindPersonaEvents(modalEl);

        // The close button sits first in the header; focusing it puts keyboard
        // and screen-reader users inside the dialog immediately.
        modalEl.querySelector('[data-action="close-ai-style-modal"][aria-label]')?.focus();
    },

    closeStyleModal() {
        const state = this._styleModal;
        if (!state) return;
        this._styleModal = null;
        const { modalEl, bodyWasLocked, onKeydown, previouslyFocused } = state;
        if (onKeydown) document.removeEventListener('keydown', onKeydown);
        if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');

        modalEl.classList.add('is-closing');
        const panel = modalEl.querySelector('.style-modal__panel');
        panel?.classList.add('is-closing');
        setTimeout(() => {
            modalEl.remove();
            if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
                previouslyFocused.focus();
            }
        }, 180);
    },

    /** The style editor lives in the modal; fall back to the page if it's closed. */
    getStyleContainer() {
        return this._styleModal?.modalEl || this.app?.elements?.pageContent || document;
    },

    /**
     * Preset selection: sets the slider defaults, clears "настроен" and keeps
     * the lost state local until "Сохранить". The pressed state lives in
     * aria-pressed and the styling in CSS, so the chip look and the accessible
     * state can never drift apart.
     */
    setPersona(container, persona) {
        const value = AI_PERSONAS.some((option) => option.value === persona) ? persona : null;
        if (!value) return;
        // Clicking the already selected chip must not wipe tuned sliders.
        if (value === this.readPersona(container)) return;

        const hadTunedTones = tonesDifferFromPreset(container, this.readPersona(container));

        container.querySelectorAll('[data-action="set-ai-persona"]').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(btn.dataset.value === value));
        });

        const meta = getPersonaMeta(value);
        const name = container.querySelector('#persona-selected-name');
        if (name) name.textContent = meta.label;
        const hint = container.querySelector('#persona-selected-hint');
        if (hint) hint.textContent = meta.hint;

        const field = container.querySelector('#persona-custom-field');
        if (field) field.classList.toggle('hidden', value !== 'custom');

        this.resetTone(container, { skipDirty: true });
        setToneResetNotice(container, hadTunedTones);
        applyPreview(container);
        applyDirty(container);
    },

    /** Current persona straight from the pressed chip, so the DOM is the state. */
    readPersona(container) {
        return readPersonaValue(container);
    },

    readTones(container) {
        return readTones(container);
    },

    /**
     * One slider moved: keep the selected preset (with the "настроен" badge)
     * and refresh captions, preview and dirty indicator.
     */
    setTone(container, key, value) {
        if (!TONE_FIELD_BY_KEY[key]) return;
        const currentHumor = clampToneLevel(container.querySelector('[data-tone="humor"]')?.value, 50);
        if (key === 'sarcasm' && currentHumor === 0) return;
        updateToneSlider(container, key, value);
        // Moving the humour slider to zero silences sarcasm on the server; show
        // the same rule immediately, lock the sarcasm slider and explain why.
        if (key === 'humor') {
            const humor = clampToneLevel(value, 50);
            if (humor === 0) {
                updateToneSlider(container, 'sarcasm', 0);
                setSarcasmLocked(container, true);
            } else {
                setSarcasmLocked(container, false);
            }
        }
        setTunedUI(container, tonesDifferFromPreset(container, this.readPersona(container)));
        setToneResetNotice(container, false);
        applyPreview(container);
        applyDirty(container);
    },

    /** "Сбросить тон к пресету": back to the selected preset's defaults. */
    resetTone(container, options = {}) {
        const persona = this.readPersona(container);
        const defaults = getToneDefaults(persona);
        AI_TONE_SCALES.forEach(({ key }) => updateToneSlider(container, key, defaults[key]));
        setSarcasmLocked(container, defaults.humor === 0);
        setTunedUI(container, false);
        setToneResetNotice(container, false);
        applyPreview(container);
        if (!options.skipDirty) applyDirty(container);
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
        applyPreview(container);
        applyDirty(container);
    },

    /** The whole style block exactly as PATCH /users/me expects it. */
    readStyle(container) {
        const persona = this.readPersona(container);
        const isCustom = persona === 'custom';
        const tones = readTones(container);
        const tuned = tonesDifferFromPreset(container, persona);
        const sendTones = isCustom || tuned;
        const raw = container.querySelector('#persona-custom-text')?.value ?? '';
        const style = {
            ai_address_style: container
                .querySelector('[data-action="set-ai-address"][aria-pressed="true"]')
                ?.dataset.value || 'auto',
            ai_response_length: container
                .querySelector('[data-action="set-ai-length"][aria-pressed="true"]')
                ?.dataset.value || 'normal',
            // Legacy toggle is retired: tone scales carry humour and sarcasm.
            // Sending null also clears an old `ai_humor_enabled=false` once the
            // frontend has translated it into explicit zero sliders.
            ai_humor_enabled: null,
            ai_persona_custom_text: isCustom ? raw.trim().slice(0, PERSONA_TEXT_MAX) : null,
        };
        AI_TONE_SCALES.forEach(({ key }) => {
            style[TONE_FIELD_BY_KEY[key]] = sendTones ? tones[key] : null;
        });
        return style;
    },

    readManner(container) {
        const style = this.readStyle(container);
        return {
            ai_address_style: style.ai_address_style,
            ai_response_length: style.ai_response_length,
            ai_humor_enabled: style.ai_humor_enabled,
        };
    },

    bindPersonaEvents(container) {
        const textarea = container.querySelector('#persona-custom-text');
        const counter = container.querySelector('#persona-custom-count');
        if (textarea) {
            textarea.addEventListener('input', () => {
                if (counter) counter.textContent = `${textarea.value.length}/${PERSONA_TEXT_MAX}`;
                applyPreview(container);
                applyDirty(container);
            });
        }

        container.querySelectorAll('input[data-tone]').forEach((input) => {
            input.addEventListener('input', () => {
                this.setTone(container, input.dataset.tone, input.value);
            });
        });

        setSarcasmLocked(container, readTones(container).humor === 0);
        applyPreview(container);
        applyDirty(container);
    },

    async savePersona(container) {
        const persona = this.readPersona(container);
        const style = this.readStyle(container);
        // Switching away from custom keeps sending null so the server retires
        // the text, regardless of what stays in the hidden textarea.
        if (persona !== 'custom') style.ai_persona_custom_text = null;
        if (persona === 'custom' && !style.ai_persona_custom_text) {
            this.app.showToast('Опишите свой стиль или выберите готовый характер', 'error');
            container.querySelector('#persona-custom-text')?.focus();
            return;
        }

        try {
            await API.patch('/users/me', {
                ai_persona: persona,
                ...style,
            }, this.app.state.tokens.access);

            this.closeStyleModal();
            this.app.showToast(
                'Стиль ИИ сохранён. Он применится к новым ответам, старые карточки останутся прежними',
                'success'
            );
            // Re-reads /users/me, so the page shows what the server stored rather
            // than what this tab believes it sent.
            await this.render(this.app.elements.pageContent, this.app);
        } catch (error) {
            if (error?.offlineQueued) {
                this.app.showToast('Нет связи. Настройка применится при появлении сети', 'info');
                return;
            }
            console.error('[Profile] Save persona error:', error);
            this.app.showToast(error?.data?.detail || error?.message || 'Не удалось сохранить стиль ИИ', 'error');
        }
    },
};

export { applyPreview as updatePersonaPreview, applyDirty as updatePersonaDirty };
