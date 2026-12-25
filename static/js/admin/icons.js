/**
 * Small inline icon set for the admin panel.
 *
 * The admin bundle is lazy-loaded, so keeping the icons here (instead of
 * duplicating a dozen <svg> blocks across shell, stats and analytics) keeps the
 * initial admin payload smaller and the visuals consistent.
 */

const icon = (paths, viewBox = '0 0 24 24') => `
    <svg fill="none" stroke="currentColor" viewBox="${viewBox}" stroke-width="1.8"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>
`;

export const AdminIcons = {
    back: icon('<path d="M15 19l-7-7 7-7"/>'),
    refresh: icon('<path d="M20 11a8 8 0 10-2.7 6"/><path d="M20 4v7h-7"/>'),
    search: icon('<path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>'),
    close: icon('<path d="M6 18L18 6M6 6l12 12"/>'),
    users: icon('<path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/>'),
    workout: icon('<path d="M4.2 9.6v4.8M7.6 6.7v10.6M16.4 6.7v10.6M19.8 9.6v4.8M7.6 12h8.8"/>'),
    meal: icon('<path d="M7 3v7a2 2 0 002 2h0V3M9 3v18M17 3c-2 0-3 2-3 5s1 4 3 4h0V3z"/>'),
    ai: icon('<path d="M12 3l1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1L6.5 8.5l4.1-1.4L12 3z"/><path d="M5 14l.8 2.2L8 17l-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14z"/><path d="M19 14l.6 1.9L21 16.5l-1.4.6L19 19l-.6-1.9-1.4-.6 1.4-.6L19 14z"/>'),
    shield: icon('<path d="M12 3l7 3v5c0 4.5-2.9 8.6-7 10-4.1-1.4-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>'),
    feedback: icon('<path d="M21 12c0 4.4-4 8-9 8a9.9 9.9 0 01-4.3-1L3 20l1.4-3.7A7.7 7.7 0 013 12c0-4.4 4-8 9-8s9 3.6 9 8z"/>'),
    chart: icon('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    clock: icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    alert: icon('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/>'),
    chevron: icon('<path d="M9 5l7 7-7 7"/>'),
    image: icon('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>'),
    check: icon('<path d="M5 13l4 4L19 7"/>'),
    rotate: icon('<path d="M4 4v5h.6M20 20v-5h-.6"/><path d="M20 9A8 8 0 006 5.3L4 9M4 15a8 8 0 0014 3.7l2-3.7"/>'),
    plus: icon('<path d="M12 5v14M5 12h14"/>'),
    bolt: icon('<path d="M13 2L4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5z"/>'),
    timer: icon('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.6 1.6M9 2h6"/>'),
    bug: icon('<rect x="8" y="6" width="8" height="14" rx="4"/><path d="M8 10H4M8 14H4M8 18l-3 2M16 10h4M16 14h4M16 18l3 2M9 6L7 4M15 6l2-2M12 10v6"/>'),
    server: icon('<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h5M11 16.5h5"/>'),
    globe: icon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>'),
    copy: icon('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h8"/>'),
    trash: icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
    chevronDown: icon('<path d="M6 9l6 6 6-6"/>'),
    cpu: icon('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2M10 10h4v4h-4z"/>'),
    activity: icon('<path d="M3 12h4l2.5-7 4 14L16 12h5"/>'),
    filter: icon('<path d="M4 5h16l-6 7v6l-4 2v-8L4 5z"/>'),
    layers: icon('<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17.5l9 5 9-5"/>'),
};

/**
 * Render a tiny bar sparkline from a numeric series.
 *
 * The last bar is highlighted so the card still reads as "latest value" even
 * when the absolute numbers are small. An empty series collapses to a muted
 * baseline instead of leaving a hole in the card.
 */
export function renderSparkline(values = [], { className = 'admin-spark' } = {}) {
    const numbers = values.map((value) => Number(value) || 0);
    const max = Math.max(...numbers, 1);
    if (!numbers.length) {
        return `<div class="${className}"><span style="height:2px;opacity:.25"></span></div>`;
    }
    return `
        <div class="${className}" aria-hidden="true">
            ${numbers.map((value, index) => {
                const height = Math.max(2, Math.round((value / max) * 26));
                return `<span class="${index === numbers.length - 1 ? 'is-last' : ''}" style="height:${height}px"></span>`;
            }).join('')}
        </div>
    `;
}

/** Render a full chart, used by the analytics tab. */
export function renderBarChart(values = [], labels = []) {
    const numbers = values.map((value) => Number(value) || 0);
    const max = Math.max(...numbers, 0);
    if (!numbers.length || max === 0) {
        return '<div class="admin-chart__empty">Нет данных за период</div>';
    }
    return `
        <div class="admin-chart" role="img" aria-label="Динамика за период">
            ${numbers.map((value, index) => {
                const height = Math.max(2, Math.round((value / max) * 80));
                const title = `${labels[index] || ''}: ${value}`;
                return `<span class="admin-chart__bar ${index === numbers.length - 1 ? 'is-last' : ''}"
                              style="height:${height}px" title="${title}"></span>`;
            }).join('')}
        </div>
    `;
}
