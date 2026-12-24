/**
 * Semantic colouring for the narrative "Подробный разбор от ИИ".
 *
 * The summary is plain prose with figures like "65 г из 155 г" or
 * "жиры 8 г/83 г". Only metric tokens are highlighted: targets behind
 * "из" / "/" / "норма" stay muted, consumed figures get a tone from their
 * relation to the target, and dates/times/counts stay ordinary text.
 */

const NUMBER_RE = /(\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(\s?(?:ккал|мг|кг|мл|г)(?![а-яё])|\s?%)?/gi;

const GRAM_ALIASES = [
    { metric: 'protein', re: /бел[ок]/i },
    { metric: 'fat', re: /жир/i },
    { metric: 'carbs', re: /углевод/i },
    { metric: 'fiber', re: /клетчат/i },
    { metric: 'sugar', re: /сахар/i },
    { metric: 'sodium', re: /натри/i },
];

function parseNumber(raw) {
    const normalized = String(raw).replace(/[ \u00A0\u202F]/g, '').replace(',', '.');
    const value = Number(normalized);
    return Number.isFinite(value) ? value : NaN;
}

function resolveTarget(kind, targets) {
    if (!targets || typeof targets !== 'object') return 0;
    const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
    const caloriesTarget = num(targets.target_calories);
    const map = {
        calories: targets.target_calories,
        protein: targets.target_protein ?? targets.target_protein_g,
        fat: targets.target_fat ?? targets.target_fat_g,
        carbs: targets.target_carbs ?? targets.target_carbs_g,
        fiber: targets.target_fiber_g ?? targets.target_fiber,
        sugar: targets.target_sugar_g ?? targets.target_sugar,
        sodium: targets.target_sodium_mg ?? targets.target_sodium,
    };
    let target = num(map[kind]);
    if (target > 0) return target;
    if (kind === 'sugar' && caloriesTarget > 0) {
        target = Math.round((caloriesTarget * 0.1) / 4);
    } else if (kind === 'fiber' && caloriesTarget > 0) {
        target = Math.max(Math.round((caloriesTarget / 1000) * 14), 25);
    } else if (kind === 'sodium') {
        target = 2000;
    }
    return target;
}

/**
 * Only two semantic accents exist so the narrative stays readable:
 * green marks an achieved goal (protein/fibre), red marks a real problem
 * (an exceeded limit or a deep deficit); everything else stays lavender.
 */
export function metricTone(kind, value, target) {
    if (!Number.isFinite(value) || !Number.isFinite(target) || target <= 0) return 'neutral';
    const ratio = value / target;
    switch (kind) {
        case 'protein':
            if (ratio >= 0.95) return 'good';
            return ratio < 0.7 ? 'bad' : 'neutral';
        case 'fiber':
            if (ratio >= 0.85) return 'good';
            return ratio < 0.5 ? 'bad' : 'neutral';
        case 'calories':
            if (ratio > 1.001 || ratio < 0.7) return 'bad';
            return 'neutral';
        case 'fat':
        case 'carbs':
        case 'sugar':
        case 'sodium':
            return ratio > 1.001 ? 'bad' : 'neutral';
        default:
            return 'neutral';
    }
}

function isDeltaContext(before) {
    const tail = before
        .split(/[.!?]/)
        .pop()
        .replace(/\s+/g, ' ')
        .trimEnd();
    return /(?:^|\s)на$|(?:^|\s)(?:на|около|примерно)$/i.test(tail);
}

function isTargetContext(before) {
    const tail = before
        .split(/[.!?]/)
        .pop()
        .replace(/\s+/g, ' ')
        .trimEnd();
    const patterns = [
        /\/$/,
        /(?:^|\s)из(?:\s+[а-яё]+){0,3}$/i,
        /(?:^|\s)вместо(?:\s+[а-яё]+){0,2}$/i,
        /(?:^|\s)норм[а-я]*$/i,
        /(?:^|\s)норм[а-я]*(?:\s*[-—–:,]\s*|\s+в\s+)$/i,
        /(?:^|\s)лимит[а-я]*$/i,
        /(?:^|\s)цел[иь]$/i,
        /(?:^|\s)цели\s+в$/i,
    ];
    return patterns.some((pattern) => pattern.test(tail.slice(-40)));
}

function lastMetricIn(text) {
    const tail = text.slice(-70);
    let best = null;
    for (const alias of GRAM_ALIASES) {
        const re = new RegExp(alias.re.source, 'gi');
        const matches = [...tail.matchAll(re)];
        if (!matches.length) continue;
        const last = matches[matches.length - 1];
        const end = last.index + last[0].length;
        const distance = tail.length - end;
        if (!best || distance < best.distance) best = { metric: alias.metric, distance };
    }
    return best;
}

function firstMetricIn(text) {
    const head = text.slice(0, 30).split(/[,.;:!?]/)[0];
    let best = null;
    for (const alias of GRAM_ALIASES) {
        const re = new RegExp(alias.re.source, 'i');
        const match = re.exec(head);
        if (!match) continue;
        const distance = match.index;
        if (!best || distance < best.distance) best = { metric: alias.metric, distance };
    }
    return best;
}

function metricForGram(before, after, targetContext) {
    const beforeSentence = before.split(/[.!?]/).pop();
    const beforeMetric = lastMetricIn(beforeSentence);
    if (targetContext) return beforeMetric?.metric || null;
    const afterMetric = firstMetricIn(after);
    if (beforeMetric && afterMetric) {
        return beforeMetric.distance <= afterMetric.distance
            ? beforeMetric.metric
            : afterMetric.metric;
    }
    return beforeMetric?.metric || afterMetric?.metric || null;
}

/**
 * Split the narrative into text and classified number segments.
 * Returns [{ type: 'text', text } | { type: 'number', text, tone, metric, value }]
 */
export function buildSummaryProseSegments(text, { totals: _totals, targets } = {}) {
    const raw = String(text ?? '');
    if (!raw) return [];
    const segments = [];
    let cursor = 0;
    const re = new RegExp(NUMBER_RE.source, NUMBER_RE.flags);

    for (const match of raw.matchAll(re)) {
        const index = match.index ?? 0;
        const unit = String(match[2] || '').trim().toLowerCase();
        const value = parseNumber(match[1]);
        if (!unit || !Number.isFinite(value)) continue;

        const before = raw.slice(0, index);
        const after = raw.slice(index + match[0].length);
        let metric = null;
        if (unit === 'ккал') metric = 'calories';
        else if (unit === 'мг') metric = 'sodium';
        else if (unit === 'г') metric = metricForGram(before, after, isTargetContext(before));
        if (!metric) continue;

        if (index > cursor) {
            segments.push({ type: 'text', text: raw.slice(cursor, index) });
        }
        const targetContext = isTargetContext(before);
        const target = resolveTarget(metric, targets);
        const tone = targetContext
            ? 'target'
            : (isDeltaContext(before) ? 'neutral' : metricTone(metric, value, target));
        segments.push({
            type: 'number',
            text: match[0],
            tone,
            metric,
            value,
        });
        cursor = index + match[0].length;
    }
    if (cursor < raw.length) {
        segments.push({ type: 'text', text: raw.slice(cursor) });
    }
    return segments;
}
