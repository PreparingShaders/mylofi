/**
 * Workout entry point and the small pieces shared by the three modes: record
 * normalisation, the free-form start and the record list.
 *
 * The screens themselves live in ./home.js, ./templates.js, ./history.js and
 * ./progress.js; all of them are mixed into the `Workouts` singleton.
 */
import { Utils } from '../utils.js';

export const dashboardMethods = {
    async render(container, app) {
        this.app = app;
        const route = this.normalizeRoute ? this.normalizeRoute(this.route || {}) : (this.route || { view: 'home' });
        this.stopWorkoutTimer();
        this.closeTonnageFiltersSheet();

        switch (route.view) {
            case 'templates':
            case 'template':
                this.destroyHome?.();
                return this.renderTemplatesScreen(container, app);
            case 'history':
            case 'history-detail':
            case 'history-stats':
                this.destroyHome?.();
                return this.renderHistory(container, app);
            case 'progress-details':
                this.destroyHome?.();
                return this.renderProgressDetails(container, app);
            case 'records':
                this.destroyHome?.();
                return this.renderPersonalRecords(container, app);
            case 'exercise':
                this.destroyHome?.();
                return this.renderExerciseProgress(container, app, route.exercise);
            case 'program':
                this.destroyHome?.();
                return this.renderProgramScreen(container, app, route.id);
            default:
                this.setCurrentSession(null);
                return this.renderHome(container, app);
        }
    },

    getPersonalRecords(sessions) {
        const best = new Map();

        (sessions || []).forEach(session => {
            (session.exercises || []).forEach(ex => {
                (ex.sets || []).forEach(set => {
                    const weight = set.weight_kg || 0;
                    if (!set.is_completed || weight <= 0 || !set.reps) return;
                    const key = ex.name.trim().toLowerCase();
                    // Epley: оценочный максимум на 1 повтор
                    const e1rm = weight * (1 + set.reps / 30);
                    const current = best.get(key);
                    if (!current || e1rm > current.e1rm) {
                        best.set(key, {
                            name: ex.name,
                            weight_kg: weight,
                            reps: set.reps,
                            e1rm,
                            date: session.completed_at || session.started_at || null,
                        });
                    }
                });
            });
        });

        return [...best.values()].sort((a, b) => b.e1rm - a.e1rm);
    },

    /**
     * Normalise one personal-record row to the shape the UI renders.
     *
     * `GET /workouts/statistics` answers with `best_reps` / `best_weight_kg` /
     * `best_e1rm` / `achieved_at`, while the offline fallback in
     * `getPersonalRecords` builds `reps` / `weight_kg` / `e1rm` / `date`. Reading
     * only one of the two shapes is what produced the "undefined повт. undefined
     * кг ≈NaN кг" card, so both are accepted and coerced to numbers here.
     */
    normalizePersonalRecord(record = {}) {
        const reps = Number(record.reps ?? record.best_reps);
        const weight = Number(record.weight_kg ?? record.best_weight_kg);
        const safeReps = Number.isFinite(reps) && reps > 0 ? reps : 0;
        const safeWeight = Number.isFinite(weight) && weight > 0 ? weight : 0;
        const rawE1rm = Number(record.e1rm ?? record.best_e1rm);
        // Epley is a safe fallback when the server did not ship an estimate.
        const e1rm = Number.isFinite(rawE1rm) && rawE1rm > 0
            ? rawE1rm
            : safeWeight * (1 + safeReps / 30);
        return {
            name: record.name || 'Упражнение',
            reps: Math.round(safeReps),
            weight_kg: Math.round(safeWeight * 10) / 10,
            e1rm: Number.isFinite(e1rm) ? e1rm : 0,
            date: record.date ?? record.achieved_at ?? null,
        };
    },

    async startEmptyWorkout(app) {
        this.app = app;
        if (this.getActiveLocalSession()) {
            app.showToast('Сначала завершите активную тренировку', 'info');
            return;
        }
        this.stopWorkoutTimer();

        // Create empty local session immediately (no network needed)
        const session = this.buildEmptyLocalSession();
        this.saveLocalSession(session);

        // Open workout screen directly
        await this.renderWorkoutScreen(app.elements.pageContent, app, session.key);
    },

    async renderStatisticsScreen(container, app) {
        // Kept for direct calls: statistics now live on the workout home as a
        // section, so redirect there and scroll to the progress section.
        this.setRoute({ view: 'home', scrollTo: '#workouts-progress' });
        return this.render(container, app);
    },
};
