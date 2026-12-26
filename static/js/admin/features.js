/**
 * Global feature switches: the seasonal New Year decoration toggle shown at
 * the top of the admin panel. The switch writes the global flag through
 * `/admin/features/new-year` and mirrors the new state to the current page
 * immediately through the NewYear layer.
 */
import { API } from '../api.js';
import { NewYear } from '../newyear.js';

const snowflakeIcon = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 2v20M4.2 6.5l15.6 9M19.8 6.5 4.2 15.5"/>
        <path d="M9.5 4 12 6.5 14.5 4M9.5 20 12 17.5 14.5 20M4.2 10.8 6.6 9.1 5.7 6.4M19.8 13.2l-2.4 1.7.9 2.7M4.2 13.2l2.4 1.7-.9 2.7M19.8 10.8l-2.4-1.7.9-2.7"/>
    </svg>
`;

const featureSkeleton = () => `
    <div class="admin-feature-card admin-feature-card--skeleton" aria-hidden="true">
        <span class="admin-skeleton admin-feature-card__icon-skeleton"></span>
        <div class="admin-feature-card__body">
            <span class="admin-skeleton" style="display:block;width:150px;height:11px"></span>
            <span class="admin-skeleton" style="display:block;width:72%;height:9px;margin-top:6px"></span>
        </div>
        <span class="admin-skeleton" style="width:44px;height:26px;border-radius:999px"></span>
    </div>
`;

export const featureMethods = {
    async loadFeatureFlags() {
        const host = this.container?.querySelector('#admin-feature-flag');
        if (!host) return;
        if (!this.state.features) host.innerHTML = featureSkeleton();
        try {
            const data = await API.getFresh('/admin/features', this.app.state.tokens.access);
            this.state.features = data;
            host.innerHTML = this.renderFeatureFlags(data);
            this.bindFeatureFlagToggles();
        } catch (error) {
            console.error('[Admin] Feature flags load error:', error);
            host.innerHTML = '';
        }
    },

    bindFeatureFlagToggles() {
        const host = this.container?.querySelector('#admin-feature-flag');
        if (!host) return;
        host.querySelectorAll('[data-action="toggle-flag"]').forEach((btn) => {
            btn.onclick = () => this.toggleFlag(btn.dataset.key, btn.dataset.enabled === 'true', btn);
        });
    },

    async toggleFlag(key, currentlyEnabled, btn) {
        if (!key || !btn || btn.disabled) return;
        btn.disabled = true;
        try {
            const data = await API.patch(
                `/admin/features/${encodeURIComponent(key)}`,
                { enabled: !currentlyEnabled },
                this.app.state.tokens.access,
            );
            this.state.features = data;
            const host = this.container?.querySelector('#admin-feature-flag');
            if (host) {
                host.innerHTML = this.renderFeatureFlags(data);
                this.bindFeatureFlagToggles();
            }
            this.app.showToast('Настройка сохранена', 'success');
        } catch (error) {
            console.error('[Admin] Feature flag toggle error:', error);
            btn.disabled = false;
            this.app.showToast(error?.data?.detail || error?.message || 'Не удалось сохранить настройку', 'error');
        }
    },

    renderFeatureFlags(data) {
        const enabled = Boolean(data?.new_year_enabled);
        const foodFlags = [
            ['food_clarification_enabled', 'Уточняющие вопросы', 'ИИ задаёт один короткий вопрос о скрытом составе, если ответ сильно меняет КБЖУ.'],
            ['food_habits_enabled', 'Профиль привычек', 'Запоминает частые блюда и подтверждённые свойства (жирность, способ готовки).'],
            ['food_completeness_enabled', 'Полнота дневника', 'Мягко отмечает дни, где записано мало еды, и не учитывает их в средних.'],
            ['food_insights_enabled', 'Инсайты и похвала', 'Карточка «Привычки»: похвала за хорошие привычки и разбор повторяющихся просчётов.'],
        ];
        const foodCards = foodFlags.map(([key, title, hint]) => {
            const on = Boolean(data?.[key]);
            return `
                <section class="admin-feature-card" aria-label="${title}">
                    <div class="admin-feature-card__body">
                        <p class="admin-feature-card__title">${title}</p>
                        <p class="admin-feature-card__hint">${hint}</p>
                    </div>
                    <div class="admin-feature-card__control">
                        <span class="admin-feature-card__state ${on ? 'is-on' : ''}">${on ? 'Включено' : 'Выключено'}</span>
                        <button type="button" role="switch" aria-checked="${on}" aria-label="${title}"
                                data-action="toggle-flag" data-key="${key}" data-enabled="${on}" class="admin-switch">
                            <span class="admin-switch__thumb" aria-hidden="true"></span>
                        </button>
                    </div>
                </section>`;
        }).join('');
        return `
            <section class="admin-feature-card" aria-label="Новогоднее оформление">
                <span class="admin-feature-card__icon" aria-hidden="true">${snowflakeIcon}</span>
                <div class="admin-feature-card__body">
                    <p class="admin-feature-card__title">Новогоднее оформление</p>
                    <p class="admin-feature-card__hint">Снег на экранах, гирлянда и шапка на карте мышц. Выключите, чтобы убрать оформление у всех пользователей.</p>
                </div>
                <div class="admin-feature-card__control">
                    <span class="admin-feature-card__state ${enabled ? 'is-on' : ''}">${enabled ? 'Включено' : 'Выключено'}</span>
                    <button type="button" role="switch" aria-checked="${enabled}" aria-label="Новогоднее оформление"
                            data-action="toggle-new-year" class="admin-switch">
                        <span class="admin-switch__thumb" aria-hidden="true"></span>
                    </button>
                </div>
            </section>
            ${foodCards}
        `;
    },

    async toggleNewYear() {
        const host = this.container?.querySelector('#admin-feature-flag');
        const btn = host?.querySelector('[data-action="toggle-new-year"]');
        if (!host || !btn || btn.disabled) return;
        const current = Boolean(this.state.features?.new_year_enabled);
        btn.disabled = true;
        try {
            const data = await API.patch(
                '/admin/features/new-year',
                { enabled: !current },
                this.app.state.tokens.access,
            );
            this.state.features = data;
            host.innerHTML = this.renderFeatureFlags(data);
            this.bindFeatureFlagToggles();
            NewYear.setEnabled(Boolean(data?.new_year_enabled), { persist: true });
            this.app.showToast(
                data?.new_year_enabled
                    ? 'Новогоднее оформление включено для всех'
                    : 'Новогоднее оформление выключено для всех',
                'success',
            );
        } catch (error) {
            console.error('[Admin] New Year toggle error:', error);
            btn.disabled = false;
            this.app.showToast(error?.data?.detail || error?.message || 'Не удалось сохранить настройку', 'error');
        }
    },
};
