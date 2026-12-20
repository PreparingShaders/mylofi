/**
 * Isolated muscle icon helpers shared by the exercise picker and the exercise
 * creation form. Icons metadata comes from `/workouts/exercises/meta`
 * (`muscle_icons.groups` / `muscle_icons.regions`) and points at the generated
 * static SVG files. No DOM or API access lives here.
 */

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

export function muscleIconEntry(target, meta) {
    const icons = meta?.muscle_icons;
    if (!icons || !target) return null;
    const region = target.region || null;
    const group = target.muscle_group || null;
    if (region && icons.regions?.[region]) return icons.regions[region];
    if (group && icons.groups?.[group]) return icons.groups[group];
    return null;
}

export function iconsForExercise(exercise, meta, { limit = 4 } = {}) {
    if (!exercise || !meta?.muscle_icons) return [];
    const targets = Array.isArray(exercise.muscle_targets) ? exercise.muscle_targets : [];
    const ranked = [...targets].sort((a, b) => {
        const roleDiff = (a?.role === 'primary' ? 0 : 1) - (b?.role === 'primary' ? 0 : 1);
        if (roleDiff !== 0) return roleDiff;
        return 0;
    });
    const entries = [];
    const seen = new Set();
    for (const target of ranked) {
        const entry = muscleIconEntry(target, meta);
        if (!entry) continue;
        const key = entry.kind === 'region' ? `region:${entry.region}` : `group:${entry.group}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({ ...entry, role: target?.role === 'secondary' ? 'secondary' : 'primary' });
        if (entries.length >= limit) break;
    }
    if (!entries.length) {
        const fallback = meta.muscle_icons.groups?.[exercise.muscle_group];
        if (fallback) entries.push({ ...fallback, role: 'primary' });
    }
    return entries;
}

export function muscleIconThumbHtml(entry, { className = '' } = {}) {
    if (!entry?.src) return '';
    const role = entry.role === 'secondary' ? 'secondary' : 'primary';
    return `
        <span class="muscle-icon-thumb muscle-icon-thumb--${role}${className ? ` ${className}` : ''}" aria-hidden="true">
            <img src="${escapeHtml(entry.src)}" alt="" loading="lazy" decoding="async">
        </span>
    `;
}

export function exerciseMuscleIconsHtml(exercise, meta, { limit = 3, className = '' } = {}) {
    const entries = iconsForExercise(exercise, meta, { limit });
    if (!entries.length) return '';
    const labels = entries.map((entry) => entry.label).filter(Boolean).join(', ');
    return `
        <span class="exercise-muscle-icons${className ? ` ${className}` : ''}" role="img" aria-label="${escapeHtml(labels)}">
            ${entries.map((entry) => muscleIconThumbHtml(entry)).join('')}
        </span>
    `;
}
