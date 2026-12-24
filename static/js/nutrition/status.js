/**
 * Nutrition day/period status for the dashboard aura.
 *
 * A pure helper so the card never has to guess: the tone is derived from the
 * same totals and targets the ring already renders.
 *
 * - `over`  — at least one limit (calories, fat, carbs, sugar, sodium) exceeded.
 * - `warn`  — no overrun, but a limit is close (>=85%) or intake is clearly
 *             low (protein/fibre below target, calories in a deep deficit).
 * - `good`  — all tracked values are within the targets.
 * - `neutral` — there is no logged data to judge.
 *
 * Protein over the target is never a negative: it is not part of the overrun
 * check, exactly like the rest of the nutrition surfaces.
 */
export function nutritionDashboardTone(summary = {}, targets = {}, hasData = true) {
    if (!hasData) return 'neutral';
    const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

    const caloriesTarget = num(targets.target_calories);
    const fatTarget = num(targets.target_fat ?? targets.target_fat_g);
    const carbsTarget = num(targets.target_carbs ?? targets.target_carbs_g);
    const proteinTarget = num(targets.target_protein ?? targets.target_protein_g);
    const sugarTarget = num(targets.target_sugar_g ?? targets.target_sugar)
        || (caloriesTarget > 0 ? Math.round((caloriesTarget * 0.1) / 4) : 0);
    const sodiumTarget = num(targets.target_sodium_mg ?? targets.target_sodium) || 2000;
    const fiberTarget = num(targets.target_fiber_g ?? targets.target_fiber)
        || (caloriesTarget > 0 ? Math.max(Math.round((caloriesTarget / 1000) * 14), 25) : 0);

    const calories = num(summary.calories);
    const protein = num(summary.protein ?? summary.protein_g);
    const fat = num(summary.fat ?? summary.fat_g);
    const carbs = num(summary.carbs ?? summary.carbs_g);
    const fiber = num(summary.fiber ?? summary.fiber_g);
    const sugar = num(summary.sugar ?? summary.sugar_g);
    const sodium = num(summary.sodium ?? summary.sodium_mg);

    const limits = [
        { key: 'calories', value: calories, target: caloriesTarget },
        { key: 'fat', value: fat, target: fatTarget },
        { key: 'carbs', value: carbs, target: carbsTarget },
        { key: 'sugar', value: sugar, target: sugarTarget },
        { key: 'sodium', value: sodium, target: sodiumTarget },
    ].filter((item) => item.target > 0);

    if (limits.some((item) => item.value > item.target * 1.001)) return 'over';

    const near = limits.some((item) => (
        item.key !== 'calories' && item.value >= item.target * 0.85
    ));
    const proteinLow = proteinTarget > 0 && protein < proteinTarget * 0.7;
    const fiberLow = fiberTarget > 0 && fiber < fiberTarget * 0.6;
    const caloriesLow = caloriesTarget > 0 && calories < caloriesTarget * 0.7;
    if (near || proteinLow || fiberLow || caloriesLow) return 'warn';

    return 'good';
}
