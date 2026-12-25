/**
 * Muscle-zone preview helpers shared by the exercise picker and the exercise
 * creation form. Each generated asset is a mini body map with one group/region
 * highlighted, so an exercise card shows *where* it works instead of a row of
 * isolated muscle shapes.
 *
 * Metadata comes from `/workouts/exercises/meta`
 * (`muscle_icons.groups` / `muscle_icons.regions`, plus the female variants in
 * `muscle_icons_female`). No DOM or API access lives here.
 */
import { normalizeBodyMapGender } from './bodyMapGender.js';

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

export function muscleIconsForGender(meta, gender = 'male') {
    const model = normalizeBodyMapGender(gender);
    if (model === 'female' && meta?.muscle_icons_female) return meta.muscle_icons_female;
    return meta?.muscle_icons || null;
}

export function muscleZoneEntry(target, meta, gender = 'male') {
    const zones = muscleIconsForGender(meta, gender);
    if (!zones || !target) return null;
    const region = target.region || null;
    const group = target.muscle_group || null;
    if (region && zones.regions?.[region]) return zones.regions[region];
    if (group && zones.groups?.[group]) return zones.groups[group];
    return null;
}

export function zoneEntryForExercise(exercise, meta, { matchedTarget = null, gender = 'male' } = {}) {
    const zones = muscleIconsForGender(meta, gender);
    if (!exercise || !zones) return null;
    if (matchedTarget) {
        const matched = muscleZoneEntry(matchedTarget, meta, gender);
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
        const entry = muscleZoneEntry(target, meta, gender);
        if (entry) {
            return { ...entry, role: target?.role === 'secondary' ? 'secondary' : 'primary' };
        }
    }
    const fallback = zones.groups?.[exercise.muscle_group];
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

// Zone SVG texts are shared by the active-workout card and the picker so both
// can highlight the complete target set (all primary + all synergists).
const zoneSvgCache = new Map();
const zoneSvgPending = new Map();

function sanitizeZoneSvg(text) {
    return String(text || '')
        .replace(/<title[\s\S]*?<\/title>\s*/g, '')
        .replace(/\saria-labelledby="[^"]*"/g, '')
        .replace(/role="img"/g, 'role="presentation"')
        .replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
}

export async function preloadMuscleZoneSvgs(exercises, meta, gender = 'male') {
    const sources = new Set();
    for (const exercise of exercises || []) {
        const entry = zoneEntryForExercise(exercise, meta, { gender });
        if (entry?.src && !zoneSvgCache.has(entry.src) && !zoneSvgPending.has(entry.src)) {
            sources.add(entry.src);
        }
    }
    if (!sources.size) return;
    await Promise.all([...sources].map(async (src) => {
        const request = (async () => {
            try {
                const response = await fetch(src, { credentials: 'same-origin' });
                if (!response.ok) return;
                const text = await response.text();
                zoneSvgCache.set(src, sanitizeZoneSvg(text));
            } catch (error) {
                // Keep the static <img> fallback.
            } finally {
                zoneSvgPending.delete(src);
            }
        })();
        zoneSvgPending.set(src, request);
        await request;
    }));
}

function addPathClass(svg, regionId, className) {
    const escaped = String(regionId || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) return svg;
    const regionPattern = new RegExp(`(<path\\b[^>]*\\bdata-region="${escaped}"[^>]*?)(/?>)`, 'g');
    return svg.replace(regionPattern, (match, prefix, end) => {
        if (/class="[^"]*"/.test(prefix)) {
            return `${prefix.replace(/class="([^"]*)"/, `class="$1 ${className}"`)}${end}`;
        }
        return `${prefix} class="${className}"${end}`;
    });
}

function addGroupClass(svg, group, className) {
    const escaped = String(group || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!escaped) return svg;
    const groupPattern = new RegExp(`(<g class="body-map__group)(" data-muscle="${escaped}")`, 'g');
    return svg.replace(groupPattern, `$1 ${className}$2`);
}

export function decorateZoneSvg(svg, targets, meta) {
    let output = svg;
    const decorate = (target, className, groupClass) => {
        if (!target) return;
        if (target.region) {
            const svgRegions = meta?.muscle_regions?.[target.region]?.svg_regions || [target.region];
            svgRegions.forEach((regionId) => {
                output = addPathClass(output, regionId, className);
            });
        } else if (target.muscle_group) {
            output = addGroupClass(output, target.muscle_group, groupClass);
        }
    };
    const targetsList = Array.isArray(targets) ? targets : [];
    const primary = targetsList.filter((t) => (t?.role || 'primary') === 'primary');
    const secondary = targetsList.filter((t) => t?.role === 'secondary');
    primary.forEach((target) => decorate(target, 'mz-primary-path', 'mz-primary-group'));
    secondary.forEach((target) => decorate(target, 'mz-secondary-path', 'mz-secondary-group'));
    return output;
}

export function exerciseZonePreviewHtml(exercise, meta, { matchedTarget = null, className = '', gender = 'male' } = {}) {
    const entry = zoneEntryForExercise(exercise, meta, { matchedTarget, gender });
    if (!entry) return '';
    const targets = Array.isArray(exercise?.muscle_targets) ? exercise.muscle_targets : [];
    const svgTemplate = zoneSvgCache.get(entry.src);
    if (svgTemplate && targets.length) {
        const svg = decorateZoneSvg(svgTemplate, targets, meta);
        const role = entry.role === 'secondary' ? 'secondary' : 'primary';
        const label = entry.label || '';
        return `
            <span class="exercise-zone-preview${className ? ` ${className}` : ''}"
                  role="img" aria-label="${escapeHtml(label)}">
                <span class="muscle-zone-thumb muscle-zone-thumb--${role}" title="${escapeHtml(label)}">
                    ${svg}
                </span>
            </span>
        `;
    }
    return `
        <span class="exercise-zone-preview${className ? ` ${className}` : ''}"
              role="img" aria-label="${escapeHtml(entry.label || '')}">
            ${muscleZoneThumbHtml(entry)}
        </span>
    `;
}

/**
 * Re-frame a zone SVG around every highlighted muscle (primary + synergists).
 *
 * The generated zone icons are full-body 600×1000 SVGs with a tight crop
 * around their own group. That crop misses synergists elsewhere on the body,
 * so we measure the rendered bounds of every highlighted path (through the SVG
 * CTM, which accounts for mirrored left-side paths) and build a zoomed frame
 * that keeps all of them in view while matching the tile's aspect ratio.
 */
const ZONE_MIN_VIEW_HEIGHT = 400;

function zoneHighlightBBox(svg) {
    if (!svg || typeof svg.getBoundingClientRect !== 'function' || typeof svg.createSVGPoint !== 'function') return null;
    const nodes = svg.querySelectorAll('.mz-primary-path, .mz-secondary-path, .mz-primary-group, .mz-secondary-group');
    if (!nodes.length) return null;
    const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    if (!ctm || typeof ctm.inverse !== 'function') return null;
    const inverse = ctm.inverse();
    const toUserSpace = (x, y) => {
        const point = svg.createSVGPoint();
        point.x = x;
        point.y = y;
        return point.matrixTransform(inverse);
    };
    const measure = (node) => {
        let rect = null;
        try {
            rect = node.getBoundingClientRect();
        } catch (error) {
            return null;
        }
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        const a = toUserSpace(rect.left, rect.top);
        const b = toUserSpace(rect.right, rect.bottom);
        const x1 = Math.min(a.x, b.x);
        const x2 = Math.max(a.x, b.x);
        const y1 = Math.min(a.y, b.y);
        const y2 = Math.max(a.y, b.y);
        if (![x1, x2, y1, y2].every(Number.isFinite)) return null;
        return { minX: x1, minY: y1, maxX: x2, maxY: y2 };
    };

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodes.forEach((node) => {
        const bounds = measure(node);
        if (!bounds) return;
        minX = Math.min(minX, bounds.minX);
        minY = Math.min(minY, bounds.minY);
        maxX = Math.max(maxX, bounds.maxX);
        maxY = Math.max(maxY, bounds.maxY);
    });
    if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX <= minX || maxY <= minY) return null;

    // The silhouette gives the full left-to-right body extent (including both
    // arms). The horizontal crop never goes inside it, so an arm is never cut;
    // only the vertical axis is cropped around the focused muscles.
    const silhouette = measure(svg.querySelector('.body-map__base, .body-map__base-layer'));
    return {
        minX,
        minY,
        maxX,
        maxY,
        bodyMinX: silhouette ? Math.min(minX, silhouette.minX) : minX,
        bodyMaxX: silhouette ? Math.max(maxX, silhouette.maxX) : maxX,
    };
}

export function fitZonePreviewSvg(svg) {
    if (!svg || svg.dataset?.zoneFitted === 'true') return;
    const box = zoneHighlightBBox(svg);
    if (!box) {
        // SVG may still be hidden while its container animates in; retry once
        // on the next frame without ever marking it as fitted prematurely.
        if (svg.dataset && svg.dataset.zoneFitRetry !== '1' && typeof requestAnimationFrame === 'function') {
            svg.dataset.zoneFitRetry = '1';
            requestAnimationFrame(() => {
                if (!svg.isConnected) return;
                delete svg.dataset.zoneFitRetry;
                fitZonePreviewSvg(svg);
            });
        }
        return;
    }

    const rect = svg.getBoundingClientRect();
    const targetAspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 0.74;
    const height = box.maxY - box.minY;
    const padY = Math.max(height * 0.18, 26);
    const neededHeight = height + padY * 2;

    // Horizontal frame: the whole silhouette (both arms included) plus a breath
    // of air. The SVG keeps its own aspect, so a wider silhouette simply gives
    // the focused vertical slice a little more room.
    const silhouetteWidth = Math.max(1, box.bodyMaxX - box.bodyMinX);
    const neededWidth = Math.min(600, silhouetteWidth + 36);
    let viewWidth = neededWidth;
    let viewHeight = Math.max(neededHeight, viewWidth / targetAspect);
    if (viewHeight > 1000) {
        viewHeight = 1000;
        viewWidth = Math.min(600, viewHeight * targetAspect);
    }

    const centerX = (box.bodyMinX + box.bodyMaxX) / 2;
    const centerY = (box.minY + box.maxY) / 2;
    const viewX = Math.max(0, Math.min(centerX - viewWidth / 2, 600 - viewWidth));
    const viewY = Math.max(0, Math.min(centerY - viewHeight / 2, 1000 - viewHeight));

    svg.setAttribute('viewBox', `${viewX.toFixed(1)} ${viewY.toFixed(1)} ${viewWidth.toFixed(1)} ${viewHeight.toFixed(1)}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    if (svg.dataset) svg.dataset.zoneFitted = 'true';
}

export function fitZonePreviewSvgs(root) {
    if (!root?.querySelectorAll) return;
    root.querySelectorAll('.exercise-zone-preview svg, .workout-card__muscle--svg svg, .hist-zone-preview svg').forEach((svg) => {
        fitZonePreviewSvg(svg);
    });
}
