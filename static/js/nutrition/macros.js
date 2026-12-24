/**
 * Shared macro/calorie arithmetic for the meal edit sheet.
 *
 * Energy uses the standard Atwater factors (4 kcal per gram of protein or
 * carbs, 9 kcal per gram of fat) and mirrors the validation the backend runs
 * on analysed meals.
 */
function toNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function macroCalories(protein, fat, carbs) {
    return (
        toNumber(protein) * 4
        + toNumber(fat) * 9
        + toNumber(carbs) * 4
    );
}

/**
 * Scale protein/fat/carbs proportionally so their energy matches `targetCalories`.
 * Returns null when there is no macro energy to scale from or the target is
 * invalid, so the caller can leave the fields untouched.
 */
export function scaleMacrosToCalories(protein, fat, carbs, targetCalories) {
    const p = toNumber(protein);
    const f = toNumber(fat);
    const c = toNumber(carbs);
    const base = macroCalories(p, f, c);
    const target = Number(targetCalories);
    if (base <= 0 || !Number.isFinite(target) || target < 0) return null;
    const factor = target / base;
    const round1 = (value) => Math.round(value * 10) / 10;
    return {
        protein: round1(p * factor),
        fat: round1(f * factor),
        carbs: round1(c * factor),
    };
}
