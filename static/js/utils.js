/**
 * Check if a meal ID is a temporary local ID (temp_...)
 */
export function isTempMealId(mealId) {
    return typeof mealId === 'string' && mealId.startsWith('temp_');
}
export function clientTimezone() {
    let offsetMinutes = null;
    try {
        offsetMinutes = new Date().getTimezoneOffset();
    } catch (error) {
        console.warn('[Utils] Unable to read the timezone offset:', error);
    }
    let timeZone = null;
    try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch (error) {
        console.warn('[Utils] Unable to read the IANA timezone:', error);
    }
    return { offsetMinutes, timeZone };
}

export const Utils = {
    urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - base64String.length % 4) % 4);
        const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
        const rawData = window.atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
        return outputArray;
    },
    formatDate(dateString) {
        // A bare YYYY-MM-DD is a calendar day, not an instant. `new Date()`
        // parses it as UTC midnight, which renders as the previous day for
        // users west of UTC; appending midnight keeps it local.
        const value = typeof dateString === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateString)
            ? `${dateString}T00:00:00`
            : dateString;
        return new Date(value).toLocaleDateString('ru-RU');
    },
    formatDayMonth(date) { return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }); },
    formatTime(dateString) { return new Date(dateString).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); },

    /**
     * Russian plural for a count.
     *
     * `Utils.pluralize(3, 'тренировка', 'тренировки', 'тренировок')` → «3 тренировки».
     * The one/few/many forms are passed explicitly because the rules differ by
     * word (шаблон/шаблона/шаблонов, день/дня/дней) and guessing them in code is
     * how half the app ended up with «5 шаблонов» next to «2 шаблона».
     */
    pluralize(count, one, few, many) {
        const n = Math.abs(Math.trunc(Number(count) || 0));
        const mod100 = n % 100;
        const mod10 = n % 10;
        if (mod100 >= 11 && mod100 <= 14) return many;
        if (mod10 === 1) return one;
        if (mod10 >= 2 && mod10 <= 4) return few;
        return many;
    },

    /** Tonnage in the compact form used across the workout screens. */
    formatTonnage(kg, { forceTons = false } = {}) {
        const value = Math.max(0, Number(kg) || 0);
        if (forceTons || value >= 1000) {
            return `${(value / 1000).toFixed(1).replace('.', ',')} т`;
        }
        return `${Math.round(value)} кг`;
    },

    /** «сегодня», «вчера» or «8 дек» for the diary's recent rows. */
    formatRelativeDate(dateString) {
        if (!dateString) return '';
        const date = new Date(dateString);
        if (isNaN(date.getTime())) return '';
        const today = new Date();
        const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const diffDays = Math.round((startOfToday - startOfDate) / 86400000);
        if (diffDays === 0) return 'сегодня';
        if (diffDays === 1) return 'вчера';
        return this.formatDayMonth(date);
    },
    formatDuration(seconds) {
        const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
        const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
        const s = Math.floor(seconds % 60).toString().padStart(2, '0');
        return `${h}:${m}:${s}`;
    },

    /**
     * Human-readable duration formatting:
     * - < 60 sec → "<1 мин"
     * - < 3600 sec → "N мин"
     * - otherwise → "Ч ч М мин"
     */
    formatDurationHuman(seconds) {
        if (!seconds || seconds <= 0) return '0 мин';
        if (seconds < 60) return '<1 мин';
        if (seconds < 3600) return `${Math.round(seconds / 60)} мин`;
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
    },
    calculateRemainingMacros(consumed, targets) {
        return {
            calories: Math.max(0, (targets.target_calories || 0) - (consumed.total_calories || 0)),
        };
    },

    compressImage(file, maxWidth = 1024, maxHeight = 1024, quality = 0.8) {
        // A photo already under the upload budget gains nothing from a
        // canvas round-trip: re-encoding it can only cost quality, so it
        // travels as the browser captured it. The server-side fallback
        // still normalizes whatever arrives to WebP.
        if (file.size && file.size < 50 * 1024) {
            return Promise.resolve(file);
        }

        return new Promise((resolve, reject) => {
            if (!file || !(file instanceof Blob)) {
                reject(new Error('compressImage: expected a Blob/File'));
                return;
            }

            const image = new Image();
            image.onload = () => {
                let { width, height } = image;
                if (width > height) {
                    if (width > maxWidth) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    }
                } else {
                    if (height > maxHeight) {
                        width = Math.round((width * maxHeight) / height);
                        height = maxHeight;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(image, 0, 0, width, height);

                canvas.toBlob((blob) => {
                    if (!blob) {
                        reject(new Error('compressImage: canvas export failed'));
                        return;
                    }
                    resolve(blob);
                }, 'image/webp', quality);
            };
            image.onerror = (error) => reject(error);
            image.src = URL.createObjectURL(file);
        });
    },

    /**
     * Convert Blob/File to Base64 DataURL string.
     * Uses FileReader.readAsDataURL() which works reliably on iOS Safari.
     */
    async blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    },

    /**
     * Convert Base64 DataURL back to Blob.
     * Handles both "data:image/webp;base64,..." and raw base64 strings.
     */
    base64ToBlob(base64, mimeType = 'image/webp') {
        const base64Data = base64.includes(',') ? base64.split(',')[1] : base64;
        const byteChars = atob(base64Data);
        const byteNumbers = new Array(byteChars.length);
        for (let i = 0; i < byteChars.length; i++) {
            byteNumbers[i] = byteChars.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        return new Blob([byteArray], { type: mimeType });
    },

    fileSizeLabel(bytes) {
        if (!bytes || bytes <= 0) return '0 КБ';
        const units = ['Б', 'КБ', 'МБ', 'ГБ'];
        const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
        const value = parseFloat((bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1));
        return `${value} ${units[i]}`;
    },

    computeMacroCalories(macros) {
        const protein = macros.protein || 0;
        const fat = macros.fat || 0;
        const carbs = macros.carbs || 0;
        return {
            protein: protein * 4,
            fat: fat * 9,
            carbs: carbs * 4,
        };
    },

    computeQualityScore(macros, targetCalories = 0) {
        const calories = macros.calories || 0;
        const protein = macros.protein || 0;
        const fat = macros.fat || 0;
        const carbs = macros.carbs || 0;

        if (!calories && !(protein + fat + carbs)) return null;

        const mc = Utils.computeMacroCalories({ protein, fat, carbs });
        const totalCals = (calories > 0 ? calories : (mc.protein + mc.fat + mc.carbs)) || 0;
        if (totalCals <= 0) return null;

        const pPct = (mc.protein / totalCals) * 100;
        const fPct = (mc.fat / totalCals) * 100;
        const cPct = (mc.carbs / totalCals) * 100;

        const pScore = Math.max(0, 100 - Math.abs(pPct - 20) * 2.5);
        const fScore = Math.max(0, 100 - Math.abs(fPct - 30) * 2.5);
        const cScore = Math.max(0, 100 - Math.abs(cPct - 50) * 2.5);

        return Math.round((pScore + fScore + cScore) / 3);
    },

    /**
     * AI quality score as the integer 1-10 the badge prints, or null when there
     * is nothing to print.
     *
     * The API stores the model's judgement as a float 1.0-10.0. A value below 1
     * can only be the same answer written on a 0.0-1.0 scale, so it is scaled up;
     * the rest is clamped, so an old row can never render as "0.8/10" or "85/10".
     */
    qualityScoreFromAI(raw) {
        const value = Number(raw);
        if (raw === null || raw === undefined || !Number.isFinite(value) || value <= 0) return null;
        const scaled = value < 1 ? value * 10 : value;
        return Math.max(1, Math.min(10, Math.round(scaled)));
    },

    // Mifflin-St Jeor. Mirrors app/services/nutrition_targets.py so the live
    // preview in the Profile sheet matches the targets the API persists.
    ACTIVITY_FACTORS: {
        sedentary: 1.2,
        light: 1.375,
        moderate: 1.55,
        active: 1.725,
        athlete: 1.9,
    },
    GOAL_CALORIE_FACTORS: { lose: 0.85, maintain: 1.0, gain: 1.15 },
    GENDER_BMR_OFFSETS: { male: 5, female: -161 },
    PROTEIN_GRAMS_PER_KG: { lose: 2.0, maintain: 1.8, gain: 1.8 },
    FAT_CALORIE_RATIO: 0.25,
    LIMITS: {
        age: [18, 100],
        height_cm: [100, 250],
        weight_kg: [30, 300],
    },
    // Reference limits beyond KBZhU. Mirrors
    // app/services/nutrition_targets.py: 14 g fibre per 1000 kcal (25 g floor),
    // free sugars at 10% of energy, sodium as a 2000 mg population ceiling.
    REFERENCE_TARGETS: {
        fiberPer1000Kcal: 14,
        fiberMinG: 25,
        freeSugarCalorieRatio: 0.10,
        sodiumMg: 2000,
    },
    MANUAL_REFERENCE_LIMITS: {
        fiber: [1, 200],
        sugar: [1, 300],
        sodium: [1, 10000],
    },

    normalizeActivityLevel(value) {
        return this.ACTIVITY_FACTORS[value] ? value : 'moderate';
    },

    normalizeGoal(value) {
        return this.GOAL_CALORIE_FACTORS[value] ? value : 'maintain';
    },

    /**
     * Daily energy and macro targets from the anthropometrics.
     * Returns null when weight, height, age, or gender is missing/invalid.
     */
    calculateKBZhU({ weight, height, age, gender, activity, goal, target_weight_kg } = {}) {
        const w = parseFloat(weight);
        const h = parseFloat(height);
        const y = parseInt(age, 10);

        if (!Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(y)) return null;
        if (gender !== 'male' && gender !== 'female') return null;
        if (w < this.LIMITS.weight_kg[0] || w > this.LIMITS.weight_kg[1]) return null;
        if (h < this.LIMITS.height_cm[0] || h > this.LIMITS.height_cm[1]) return null;
        if (y < this.LIMITS.age[0] || y > this.LIMITS.age[1]) return null;

        const activityLevel = this.normalizeActivityLevel(activity);
        const target = this.normalizeGoal(goal);

        const bmr = Math.max(10 * w + 6.25 * h - 5 * y + this.GENDER_BMR_OFFSETS[gender], 0);
        const tdee = bmr * this.ACTIVITY_FACTORS[activityLevel];
        // Same 1200 kcal safety floor and coherent macro scaling as the Python
        // mirror in app/services/nutrition_targets.py.
        const calories = Math.max(Math.round(tdee * this.GOAL_CALORIE_FACTORS[target]), 1200);

        const targetWeight = parseFloat(target_weight_kg);
        const proteinBasis = Number.isFinite(targetWeight)
            && targetWeight >= this.LIMITS.weight_kg[0]
            && targetWeight <= this.LIMITS.weight_kg[1]
            ? targetWeight
            : w;
        let protein = Math.round(proteinBasis * this.PROTEIN_GRAMS_PER_KG[target]);
        let fat = Math.round(calories * this.FAT_CALORIE_RATIO / 9);
        const used = protein * 4 + fat * 9;
        const budget = calories * 0.90;
        if (used > budget && used > 0) {
            const scale = budget / used;
            protein = Math.floor(protein * scale);
            fat = Math.floor(fat * scale);
        }
        const carbs = Math.max(Math.round((calories - protein * 4 - fat * 9) / 4), 0);

        return {
            bmr: Math.round(bmr),
            tdee: Math.round(tdee),
            calories,
            protein_g: protein,
            fat_g: fat,
            carbs_g: carbs,
            activity_level: activityLevel,
            goal: target,
        };
    },

    /**
     * Daily fibre, free-sugar and sodium limits for a calorie target.
     *
     * Mirrors calculate_reference_nutrient_targets() in the API. A positive
     * override replaces only that limit; null/zero/NaN falls back to the
     * standard derivation so clearing a manual field restores the auto norm.
     */
    referenceNutrientTargets(calories, overrides = {}) {
        const positive = (value) => {
            if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
            const number = Number(value);
            return Number.isFinite(number) && number > 0 ? number : null;
        };
        const kcal = Number(calories);
        const hasCalories = Number.isFinite(kcal) && kcal > 0;
        const fiberOverride = positive(overrides.fiber_g ?? overrides.target_fiber_g);
        const sugarOverride = positive(overrides.sugar_g ?? overrides.target_sugar_g);
        const sodiumOverride = positive(overrides.sodium_mg ?? overrides.target_sodium_mg);
        const config = this.REFERENCE_TARGETS;
        return {
            fiber_g: fiberOverride ?? (
                hasCalories
                    ? Math.max(Math.round((kcal / 1000) * config.fiberPer1000Kcal), config.fiberMinG)
                    : null
            ),
            sugar_g: sugarOverride ?? (
                hasCalories
                    ? Math.round((kcal * config.freeSugarCalorieRatio) / 4)
                    : null
            ),
            sodium_mg: sodiumOverride ?? config.sodiumMg,
        };
    },
};