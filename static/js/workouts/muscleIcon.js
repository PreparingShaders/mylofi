/**
 * Muscle-zone preview helpers shared by the exercise picker and the exercise
 * creation form. Each generated asset is a mini body map with one group/region
 * highlighted, so an exercise card shows *where* it works instead of a row of
 * isolated muscle shapes.
 *
 * Metadata comes from `/workouts/exercises/meta`
 * (`muscle_icons.groups` / `muscle_icons.regions`). No DOM or API access lives
 * here.
 */

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

export function muscleZoneEntry(target, meta) {
    const zones = meta?.muscle_icons;
    if (!zones || !target) return null;
    const region = target.region || null;
    const group = target.muscle_group || null;
    if (region && zones.regions?.[region]) return zones.regions[region];
    if (group && zones.groups?.[group]) return zones.groups[group];
    return null;
}

export function zoneEntryForExercise(exercise, meta, { matchedTarget = null } = {}) {
    if (!exercise || !meta?.muscle_icons) return null;
    if (matchedTarget) {
        const matched = muscleZoneEntry(matchedTarget, meta);
        if (matched) {
            return {
                ...matched,
                role: matchedTarget.role === 'secondary' ? 'secondary' : 'primary',
            };
        }
    }
    const targets = Array.isArray(exercise.muscle_targets) ? exercise.muscle_targets : [];
    const ranked = [...targets].sort((a, b) => {
        const roleDiff = (a?.role === 'primary' ? 0 : 1) - (b?.role === 'primary' ? 0 : 1);
        if (roleDiff !== 0) return roleDiff;
        return 0;
    });
    for (const target of ranked) {
        const entry = muscleZoneEntry(target, meta);
        if (entry) {
            return { ...entry, role: target?.role === 'secondary' ? 'secondary' : 'primary' };
        }
    }
    const fallback = meta.muscle_icons.groups?.[exercise.muscle_group];
    return fallback ? { ...fallback, role: 'primary' } : null;
}

export function muscleZoneThumbHtml(entry, { className = '' } = {}) {
    if (!entry?.src) return '';
    const role = entry.role === 'secondary' ? 'secondary' : 'primary';
    const label = entry.label || '';
    return `
        <span class="muscle-zone-thumb muscle-zone-thumb--${role}${className ? ` ${className}` : ''}"
              title="${escapeHtml(label)}" aria-hidden="true">
            <img src="${escapeHtml(entry.src)}" alt="" loading="lazy" decoding="async">
        </span>
    `;
}

export function exerciseZonePreviewHtml(exercise, meta, { matchedTarget = null, className = '' } = {}) {
    const entry = zoneEntryForExercise(exercise, meta, { matchedTarget });
    if (!entry) return '';
    return `
        <span class="exercise-zone-preview${className ? ` ${className}` : ''}"
              role="img" aria-label="${escapeHtml(entry.label || '')}">
            ${muscleZoneThumbHtml(entry)}
        </span>
    `;
}
