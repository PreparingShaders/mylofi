/**
 * Resolve which body-map model (male / female) should be shown for a user.
 *
 * The profile stores a gender string, but legacy/imported values may use short
 * or Russian variants, so normalise defensively and fall back to the neutral
 * male model when the profile has no recognized value.
 */

export function normalizeBodyMapGender(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (!raw) return 'male';
    if (
        raw === 'female'
        || raw === 'f'
        || raw === 'woman'
        || raw.startsWith('жен')
    ) {
        return 'female';
    }
    return 'male';
}

export function bodyMapGenderForUser(user) {
    return normalizeBodyMapGender(user?.gender);
}

export function resolveBodyMapGender(app) {
    const user = app?.state?.user;
    if (user) return bodyMapGenderForUser(user);
    try {
        if (typeof localStorage !== 'undefined') {
            const cached = JSON.parse(localStorage.getItem('user') || 'null');
            if (cached) return bodyMapGenderForUser(cached);
        }
    } catch (error) {
        // Ignore malformed local cache; use the default model.
    }
    return 'male';
}

export function bodyMapFileSuffix(gender) {
    return normalizeBodyMapGender(gender) === 'female' ? '-female' : '';
}
