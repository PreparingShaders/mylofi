/**
 * Floating "i" tooltips for the nutrition dashboard.
 *
 * The tooltip is appended to <body> and positioned with fixed coordinates, so
 * it is never clipped by the ring labels or the card. A tap opens it, a second
 * tap / outside tap / Escape / scroll closes it.
 */
import { escapeHtml } from '../html.js';
import { NUTRIENT_INFO } from './nutrient-info.js';

export const nutrientTooltipMethods = {
    nutrientInfoHtml(key) {
        const info = NUTRIENT_INFO[key];
        if (!info) return '';
        const rows = (info.rows || []).map(([label, text]) => `
            <div class="nutrient-tip__row">
                <dt>${escapeHtml(label)}</dt>
                <dd>${escapeHtml(text)}</dd>
            </div>
        `).join('');
        const chips = (info.sources || []).map((source) => (
            `<span class="nutrient-tip__chip">${escapeHtml(source)}</span>`
        )).join('');
        return `
            <div class="nutrient-tip__title">${escapeHtml(info.title)}</div>
            <p class="nutrient-tip__role">${escapeHtml(info.role || '')}</p>
            ${rows ? `<dl class="nutrient-tip__rows">${rows}</dl>` : ''}
            ${chips ? `
                <span class="nutrient-tip__sources-label">Где содержится</span>
                <div class="nutrient-tip__chips">${chips}</div>
            ` : ''}
            ${info.advice ? `<p class="nutrient-tip__advice"><strong>Совет:</strong> ${escapeHtml(info.advice)}</p>` : ''}
        `;
    },

    /** Bind every `i` button currently in the nutrition page. */
    bindNutrientInfo() {
        const container = this.app?.elements?.pageContent;
        if (!container) return;
        container.querySelectorAll('[data-nutrient-info]').forEach((btn) => {
            btn.onclick = (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.toggleNutrientInfo(btn);
            };
        });
    },

    toggleNutrientInfo(btn) {
        if (this._nutrientTipTrigger === btn) {
            this.closeNutrientInfo();
            return;
        }
        this.showNutrientInfo(btn);
    },

    showNutrientInfo(btn) {
        const key = btn?.dataset?.nutrientInfo;
        const info = NUTRIENT_INFO[key];
        if (!info || typeof document === 'undefined') return;
        this.closeNutrientInfo();

        const tip = document.createElement('div');
        tip.className = 'nutrient-tip';
        tip.setAttribute('role', 'dialog');
        tip.setAttribute('aria-label', info.title);
        tip.innerHTML = this.nutrientInfoHtml(key);
        document.body.appendChild(tip);

        const margin = 10;
        const rect = btn.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
        let left = rect.left + rect.width / 2 - tipRect.width / 2;
        left = Math.max(margin, Math.min(left, viewportWidth - tipRect.width - margin));
        let top = rect.bottom + 8;
        if (top + tipRect.height > viewportHeight - margin) {
            top = rect.top - tipRect.height - 8;
        }
        if (top < margin) top = margin;
        tip.style.left = `${Math.round(left)}px`;
        tip.style.top = `${Math.round(top)}px`;

        btn.setAttribute('aria-expanded', 'true');
        btn.classList.add('is-active');
        this._nutrientTipTrigger = btn;
        this._nutrientTipEl = tip;

        this._nutrientTipKey = (event) => {
            if (event.key === 'Escape') this.closeNutrientInfo();
        };
        document.addEventListener('keydown', this._nutrientTipKey);

        // Defer the outside listener so the click that opened the tooltip does
        // not immediately close it.
        setTimeout(() => {
            if (this._nutrientTipEl !== tip) return;
            this._nutrientTipOutside = (event) => {
                if (!tip.contains(event.target) && event.target !== btn && !btn.contains(event.target)) {
                    this.closeNutrientInfo();
                }
            };
            document.addEventListener('pointerdown', this._nutrientTipOutside, true);
        }, 0);

        this._nutrientTipDismiss = () => this.closeNutrientInfo();
        const scrollHost = this.app?.elements?.pageContent;
        scrollHost?.addEventListener('scroll', this._nutrientTipDismiss, { passive: true });
        window.addEventListener('resize', this._nutrientTipDismiss);
    },

    closeNutrientInfo() {
        if (this._nutrientTipEl) {
            this._nutrientTipEl.remove();
            this._nutrientTipEl = null;
        }
        if (this._nutrientTipTrigger) {
            this._nutrientTipTrigger.setAttribute('aria-expanded', 'false');
            this._nutrientTipTrigger.classList.remove('is-active');
            this._nutrientTipTrigger = null;
        }
        if (this._nutrientTipKey && typeof document !== 'undefined') {
            document.removeEventListener('keydown', this._nutrientTipKey);
            this._nutrientTipKey = null;
        }
        if (this._nutrientTipOutside && typeof document !== 'undefined') {
            document.removeEventListener('pointerdown', this._nutrientTipOutside, true);
            this._nutrientTipOutside = null;
        }
        if (this._nutrientTipDismiss && typeof window !== 'undefined') {
            this.app?.elements?.pageContent?.removeEventListener('scroll', this._nutrientTipDismiss);
            window.removeEventListener('resize', this._nutrientTipDismiss);
            this._nutrientTipDismiss = null;
        }
    },
};
