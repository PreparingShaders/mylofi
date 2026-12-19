/**
 * Shared workout shell: the three-mode tab bar (Дневник / Шаблоны / Прогресс),
 * the sticky page header and the block skeletons every tab renders while its
 * data is in flight.
 *
 * Methods are mixed into the `Workouts` singleton, so the tab buttons can call
 * `app.openWorkoutRoute()` without importing the App module.
 */
export const frameMethods = {
    route: { tab: 'diary', sub: null, id: null },

    setRoute(route = {}) {
        this.route = {
            tab: route.tab || 'diary',
            sub: route.sub || null,
            id: route.id == null || route.id === '' ? null : route.id,
        };
        return this.route;
    },

    /**
     * Switch a workout tab (and optional sub-mode) through the app router, so
     * the URL, the browser history and the bottom-nav highlight stay in sync.
     */
    openWorkoutTab(app, tab, { sub = null, id = null } = {}) {
        app.openWorkoutRoute({ tab, sub, id });
    },

    renderWorkoutTabs(activeTab = 'diary') {
        const tabs = [
            { key: 'diary', label: 'Дневник' },
            { key: 'templates', label: 'Шаблоны' },
            { key: 'progress', label: 'Прогресс' },
        ];
        return `
            <div class="workouts-tabs" role="tablist" aria-label="Режим тренировок">
                ${tabs.map(tab => `
                    <button type="button" role="tab"
                            class="workouts-tab"
                            data-workout-tab="${tab.key}"
                            aria-selected="${tab.key === activeTab}">
                        ${tab.label}
                    </button>
                `).join('')}
            </div>
        `;
    },

    renderWorkoutSubTabs(activeSub = 'overview') {
        const tabs = [
            { key: 'overview', label: 'Обзор' },
            { key: 'muscles', label: 'Мышцы' },
            { key: 'history', label: 'История' },
        ];
        return `
            <div class="workouts-subtabs" role="tablist" aria-label="Прогресс">
                ${tabs.map(tab => `
                    <button type="button" role="tab"
                            class="workouts-subtab"
                            data-workout-subtab="${tab.key}"
                            aria-selected="${tab.key === activeSub}">
                        ${tab.label}
                    </button>
                `).join('')}
            </div>
        `;
    },

    /**
     * Draw the sticky header + tabs and return the body host the caller fills
     * with its own content. Re-rendering only the body keeps the tab bar still
     * while data-sets are swapped.
     */
    renderWorkoutFrame(container, app, activeTab, contentHtml, { headerAction = '' } = {}) {
        // Drop any previous explorer map instance/listeners before replacing DOM.
        this.destroyMuscleExplorer?.();
        container.innerHTML = `
            <div class="workouts-page">
                <div class="workouts-sticky-head">
                    <div class="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
                        <h1 class="text-xl font-bold">Тренировки</h1>
                        ${headerAction}
                    </div>
                    <div class="px-4 pb-3">
                        ${this.renderWorkoutTabs(activeTab)}
                    </div>
                </div>
                <div id="workouts-body" class="px-4 pt-4 pb-6">
                    ${contentHtml || ''}
                </div>
            </div>
        `;
        this.bindWorkoutFrame(container, app);
        return container.querySelector('#workouts-body');
    },

    bindWorkoutFrame(container, app) {
        container.querySelectorAll('[data-workout-tab]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const tab = btn.dataset.workoutTab;
                if (tab === this.route?.tab) return;
                const sub = tab === 'progress' ? 'overview' : null;
                this.openWorkoutTab(app, tab, { sub });
            });
        });
        container.querySelectorAll('[data-workout-subtab]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const sub = btn.dataset.workoutSubtab;
                if (sub === (this.route?.sub || 'overview')) return;
                this.openWorkoutTab(app, 'progress', { sub });
            });
        });
    },

    /** Rough duration estimate: work time + the rest each set asks for. */
    estimateTemplateMinutes(template) {
        const seconds = (template?.exercises || []).reduce((sum, ex) => {
            const sets = Math.max(1, ex.target_sets || 1);
            const rest = Number.isFinite(Number(ex.rest_seconds)) ? Number(ex.rest_seconds) : 90;
            // A cardio target already carries its own work time; the generic
            // 30 s per set would report a 30-minute run as a 5-minute plan.
            if ((ex.exercise_type || 'weight_reps') !== 'weight_reps') {
                const perSet = Number(ex.target_duration_seconds) > 0
                    ? Number(ex.target_duration_seconds)
                    : 600;
                return sum + sets * perSet + Math.max(0, sets - 1) * rest;
            }
            return sum + sets * (rest + 30);
        }, 0);
        return Math.max(5, Math.round(seconds / 60 / 5) * 5);
    },

    workoutSkeleton(lines = 3, extraClass = '') {
        return `
            <div class="workout-skeleton ${extraClass}" aria-hidden="true">
                ${Array.from({ length: lines }, (_, index) => `
                    <span class="workout-skeleton__line" style="width: ${index === 0 ? 45 : (70 + (index * 7) % 30)}%"></span>
                `).join('')}
            </div>
        `;
    },

    renderDiarySkeleton() {
        return `
            <div class="space-y-5">
                <div class="glass rounded-2xl p-4">${this.workoutSkeleton(3)}</div>
                <div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>
                <div class="glass rounded-2xl p-4">${this.workoutSkeleton(2)}</div>
            </div>
        `;
    },

    renderProgressSkeleton() {
        return `
            <div class="space-y-4">
                <div class="h-10 rounded-xl bg-surface-100 dark:bg-white/5"></div>
                <div class="grid grid-cols-2 gap-2">
                    ${Array.from({ length: 4 }, () => '<div class="glass rounded-2xl p-4"><div class="workout-skeleton">' + this.workoutSkeleton(2) + '</div></div>').join('')}
                </div>
                <div class="glass rounded-2xl p-4">${this.workoutSkeleton(4)}</div>
            </div>
        `;
    },
};
