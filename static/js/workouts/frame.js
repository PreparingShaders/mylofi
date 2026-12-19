/**
 * Shared workout shell: route normalisation, the common subscreen frame with a
 * back button, and the block skeletons every screen renders while data is in
 * flight.
 *
 * Methods are mixed into the `Workouts` singleton, so the buttons can call
 * `app.openWorkoutRoute()` without importing the App module.
 */
const ROUTE_VIEWS = ['home', 'templates', 'template', 'history', 'history-detail', 'records', 'exercise'];

export const frameMethods = {
    route: { view: 'home', id: null, exercise: null, scrollTo: null },

    normalizeRoute(route = {}) {
        let view = route.view;
        let id = route.id == null || route.id === '' ? null : route.id;
        let exercise = route.exercise == null || route.exercise === '' ? null : route.exercise;

        if (!isRouteView(view)) {
            const tab = route.tab || 'diary';
            if (tab === 'templates') {
                view = id != null ? 'template' : 'templates';
            } else if (tab === 'progress') {
                if (route.sub === 'history') {
                    view = id != null ? 'history-detail' : 'history';
                } else if (route.sub === 'muscles') {
                    view = 'home';
                } else if (route.sub === 'records') {
                    view = 'records';
                } else if (route.sub === 'exercise') {
                    view = 'exercise';
                    exercise = exercise || route.name || null;
                } else {
                    view = 'home';
                }
            } else {
                view = 'home';
            }
        }

        // Canonicalise shorthand combinations.
        if (view === 'templates' && id != null) view = 'template';
        if (view === 'history' && id != null) view = 'history-detail';
        if (view === 'exercise') {
            exercise = exercise || route.name || (id != null ? String(id) : null);
            id = null;
        }
        if (!ROUTE_VIEWS.includes(view)) view = 'home';

        return {
            view,
            id,
            exercise,
            scrollTo: route.scrollTo || null,
        };
    },

    setRoute(route = {}) {
        this.route = this.normalizeRoute(route);
        return this.route;
    },

    /**
     * Open a new-style workout view through the app router.
     */
    openWorkoutView(app, view, options = {}) {
        app.openWorkoutRoute({ view, ...options });
    },

    /**
     * Compatibility wrapper for the previous tab based API.
     */
    openWorkoutTab(app, tab, { sub = null, id = null, ...rest } = {}) {
        app.openWorkoutRoute({ tab, sub, id, ...rest });
    },

    /**
     * Common frame for sub-screens (templates, history, records, exercise
     * progress): a single header row with a back button, title and optional
     * trailing action. Returns the body host the caller fills.
     */
    renderWorkoutsSubscreen(container, app, { title = '', action = '', body = '', backView = 'home', backId = null } = {}) {
        // Drop any previous explorer map instance/listeners before replacing DOM.
        this.destroyHome?.();
        if (this.destroyMuscleHero) this.destroyMuscleHero();
        else this.destroyMuscleExplorer?.();
        container.innerHTML = `
            <div class="workouts-page workouts-subscreen">
                <div class="workouts-subscreen-head">
                    <button type="button" class="workouts-back-btn" data-workouts-back aria-label="Назад" title="Назад">
                        <span aria-hidden="true">←</span>
                    </button>
                    <h1 class="workouts-subscreen-title" data-subscreen-title>${this.escapeHtml(title)}</h1>
                    <div class="workouts-subscreen-action" data-subscreen-action>${action || ''}</div>
                </div>
                <div id="workouts-body" class="workouts-subscreen-body">
                    ${body || ''}
                </div>
            </div>
        `;
        container.querySelector('[data-workouts-back]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openWorkoutView(app, backView, backId != null ? { id: backId } : {});
        });
        return container.querySelector('#workouts-body');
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

function isRouteView(value) {
    return typeof value === 'string' && ROUTE_VIEWS.includes(value);
}
