/**
 * Admin errors tab: the collected application, network and AI error log.
 * Data comes from `GET /admin/errors` with source/kind/search/days filters.
 *
 * Methods are mixed into the `Admin` singleton.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { escapeHtml } from '../html.js';
import { AdminIcons } from './icons.js';
import {
    dateTimeShort,
    fullDate,
    kindLabel,
    number,
    relativeTime,
    sourceLabel,
} from './format.js';

const SOURCE_TONES = {
    client: 'info',
    network: 'warning',
    ai: 'violet',
    server: 'danger',
};

const SOURCE_ICONS = {
    client: AdminIcons.globe,
    network: AdminIcons.globe,
    ai: AdminIcons.ai,
    server: AdminIcons.server,
};

const listSkeleton = () => `
    <div class="admin-surface">
        ${[0, 1, 2].map(() => `
            <div class="admin-error-card admin-error-card--skeleton" aria-hidden="true">
                <span class="admin-skeleton" style="width:34%;height:12px"></span>
                <span class="admin-skeleton" style="width:82%;height:14px;margin-top:10px"></span>
                <span class="admin-skeleton" style="width:55%;height:10px;margin-top:8px"></span>
            </div>
        `).join('')}
    </div>
`;

const prettyDetails = (raw) => {
    if (!raw) return null;
    const text = String(raw).trim();
    if (!text) return null;
    try {
        return JSON.stringify(JSON.parse(text), null, 2);
    } catch (error) {
        return text;
    }
};

const shortAgent = (agent) => {
    const text = String(agent || '').trim();
    if (!text) return '';
    return text.length > 46 ? `${text.slice(0, 46)}…` : text;
};

export const errorLogMethods = {
    buildErrorsQuery() {
        const params = new URLSearchParams();
        if (this.state.errorsSearch) params.set('search', this.state.errorsSearch);
        if (this.state.errorsSource) params.set('source', this.state.errorsSource);
        if (this.state.errorsKind) params.set('kind', this.state.errorsKind);
        if (this.state.errorsDays) params.set('days', String(this.state.errorsDays));
        params.set('page', String(this.state.errorsPage));
        params.set('page_size', String(this.state.page_size));
        return params.toString();
    },

    syncErrorsFilterUI() {
        if (!this.container) return;
        const source = this.container.querySelector('#admin-errors-filter-source');
        const kind = this.container.querySelector('#admin-errors-filter-kind');
        const days = this.container.querySelector('#admin-errors-filter-days');
        const searchInput = this.container.querySelector('#admin-errors-search');
        const clearBtn = this.container.querySelector('[data-action="admin-errors-search-clear"]');
        if (source) source.value = this.state.errorsSource || '';
        if (kind) kind.value = this.state.errorsKind || '';
        if (days) days.value = this.state.errorsDays || '';
        if (searchInput && searchInput.value !== (this.state.errorsSearch || '')) {
            searchInput.value = this.state.errorsSearch || '';
        }
        if (clearBtn) clearBtn.classList.toggle('hidden', !(searchInput ? searchInput.value : this.state.errorsSearch));
    },

    async loadErrors() {
        const listEl = this.container?.querySelector('#admin-errors-list');
        if (!listEl) return;
        this._errorDetailsText = new Map();
        if (!this.state.errorsData) listEl.innerHTML = listSkeleton();

        try {
            const query = this.buildErrorsQuery();
            const data = await API.get(`/admin/errors?${query}`, this.app.state.tokens.access);
            // Deleting the last item of a page can leave the requested page
            // past the end; step back to the now-last page instead of showing
            // an empty list next to a non-zero counter.
            if (!data.items?.length && data.total > 0 && this.state.errorsPage > 1) {
                this.state.errorsPage = Math.max(1, Math.ceil(data.total / data.page_size));
                return this.loadErrors();
            }
            this.state.errorsData = data;
            this.state.errorsTotal = data.total;
            this.state.errorsTotalPages = Math.max(1, Math.ceil(data.total / data.page_size));
            this.syncErrorsFilterUI();
            this.renderErrorsSummary(data);
            this.renderErrorsList(data);
            this.renderErrorsPagination();
        } catch (error) {
            console.error('[Admin] Errors load error:', error);
            listEl.innerHTML = Components.errorState('Не удалось загрузить журнал ошибок');
            this.renderErrorsPagination();
        }
    },

    renderErrorsSummary(data) {
        const el = this.container?.querySelector('#admin-errors-summary');
        if (!el) return;
        const bySource = Array.isArray(data.by_source) ? data.by_source : [];
        const byKind = Array.isArray(data.by_kind) ? data.by_kind : [];
        const activeSource = this.state.errorsSource || '';

        el.innerHTML = `
            <div class="admin-errors-summary">
                <div class="admin-error-stat">
                    <span class="admin-error-stat__label">Всего в журнале</span>
                    <strong class="admin-error-stat__value">${number(data.total_all)}</strong>
                </div>
                <div class="admin-error-stat">
                    <span class="admin-error-stat__label">За 24 часа</span>
                    <strong class="admin-error-stat__value ${Number(data.last_24h) > 0 ? 'is-danger' : ''}">${number(data.last_24h)}</strong>
                </div>
                <div class="admin-error-stat admin-error-stat--chips">
                    <span class="admin-error-stat__label">Источники</span>
                    <div class="admin-chip-row" role="group" aria-label="Фильтр по источнику">
                        <button type="button" data-action="admin-errors-source-chip" data-source=""
                                class="admin-chip ${!activeSource ? 'is-active' : ''}">
                            Все <b>${number(bySource.reduce((sum, item) => sum + Number(item.count || 0), 0))}</b>
                        </button>
                        ${bySource.map((bucket) => `
                            <button type="button" data-action="admin-errors-source-chip" data-source="${escapeHtml(bucket.key)}"
                                    class="admin-chip admin-chip--${SOURCE_TONES[bucket.key] || 'muted'} ${activeSource === bucket.key ? 'is-active' : ''}">
                                ${escapeHtml(sourceLabel(bucket.key))} <b>${number(bucket.count)}</b>
                            </button>
                        `).join('')}
                    </div>
                </div>
            </div>
            ${byKind.length ? `
                <div class="admin-kind-chips" aria-label="Частые типы ошибок">
                    ${byKind.map((bucket) => `
                        <button type="button" data-action="admin-errors-kind-chip" data-kind="${escapeHtml(bucket.key)}"
                                class="admin-kind-chip ${this.state.errorsKind === bucket.key ? 'is-active' : ''}">
                            ${escapeHtml(kindLabel(bucket.key))} <b>${number(bucket.count)}</b>
                        </button>
                    `).join('')}
                </div>
            ` : ''}
        `;
    },

    renderErrorsList(data) {
        const listEl = this.container?.querySelector('#admin-errors-list');
        if (!listEl) return;
        const items = Array.isArray(data.items) ? data.items : [];

        if (!items.length) {
            listEl.innerHTML = `
                <div class="admin-surface">
                    <div class="admin-empty">
                        ${AdminIcons.check}
                        <p>Ошибок не найдено</p>
                        <span>${this.state.errorsSearch || this.state.errorsSource || this.state.errorsKind || this.state.errorsDays
                            ? 'Попробуйте изменить фильтры или поиск.'
                            : 'Журнал пуст — новые ошибки клиента, сервера и ИИ появятся здесь.'}</span>
                    </div>
                </div>
            `;
            return;
        }

        listEl.innerHTML = `
            <div class="admin-error-list">
                ${items.map((item) => this.renderErrorCard(item)).join('')}
            </div>
        `;
    },

    renderErrorCard(item) {
        const tone = SOURCE_TONES[item.source] || 'muted';
        const icon = SOURCE_ICONS[item.source] || AdminIcons.bug;
        const detailsText = prettyDetails(item.details);
        if (detailsText) this._errorDetailsText?.set(item.id, detailsText);
        const expanded = this.state.expandedErrors?.has(item.id);
        const requestLine = [item.method, item.path].filter(Boolean).join(' ');

        return `
            <article class="admin-error-card admin-error-card--${escapeHtml(tone)}" data-error-card="${item.id}">
                <div class="admin-error-card__top">
                    <div class="admin-error-card__tags">
                        <span class="admin-badge admin-badge--${tone}">${icon} ${escapeHtml(sourceLabel(item.source))}</span>
                        <span class="admin-badge admin-badge--muted">${escapeHtml(kindLabel(item.kind))}</span>
                        ${Number(item.occurrences) > 1 ? `
                            <span class="admin-badge admin-badge--warning" title="Столько раз встречалась эта ошибка">
                                ×${number(item.occurrences)}
                            </span>
                        ` : ''}
                    </div>
                    <div class="admin-error-card__top-right">
                        <time class="admin-error-card__time" title="${escapeHtml(fullDate(item.created_at))}"
                              datetime="${escapeHtml(item.created_at || '')}">${escapeHtml(relativeTime(item.created_at))}</time>
                        <button type="button" data-action="delete-error" data-error-id="${item.id}"
                                class="admin-row-btn admin-row-btn--danger admin-row-btn--icon"
                                title="Удалить запись" aria-label="Удалить запись об ошибке">
                            ${AdminIcons.trash}
                        </button>
                    </div>
                </div>

                <p class="admin-error-card__message">${escapeHtml(item.message)}</p>

                <div class="admin-error-card__meta">
                    ${requestLine ? `<span class="admin-error-meta-chip admin-error-meta-chip--mono">${escapeHtml(requestLine)}</span>` : ''}
                    ${item.status_code ? `<span class="admin-error-meta-chip admin-error-meta-chip--status">HTTP ${number(item.status_code)}</span>` : ''}
                    ${item.user_email ? `<span class="admin-error-meta-chip">${escapeHtml(item.user_email)}</span>` : (item.user_id ? `<span class="admin-error-meta-chip">ID ${item.user_id}</span>` : '')}
                    ${item.user_agent ? `<span class="admin-error-meta-chip admin-error-meta-chip--agent" title="${escapeHtml(item.user_agent)}">${escapeHtml(shortAgent(item.user_agent))}</span>` : ''}
                </div>

                ${detailsText ? `
                    <button type="button" data-action="toggle-error-details" data-error-id="${item.id}"
                            class="admin-error-card__toggle" aria-expanded="${expanded ? 'true' : 'false'}">
                        ${AdminIcons.chevronDown}
                        <span data-label>${expanded ? 'Скрыть детали' : 'Показать детали'}</span>
                    </button>
                    <div class="admin-error-card__details ${expanded ? 'is-open' : ''}" data-error-details="${item.id}">
                        <div class="admin-error-card__details-head">
                            <span>${escapeHtml(dateTimeShort(item.created_at))} · ${escapeHtml(kindLabel(item.kind))}</span>
                            <button type="button" data-action="copy-error-details" data-error-id="${item.id}" class="admin-row-btn">
                                ${AdminIcons.copy} Копировать
                            </button>
                        </div>
                        <pre class="admin-error-card__pre">${escapeHtml(detailsText)}</pre>
                    </div>
                ` : ''}
            </article>
        `;
    },

    toggleErrorDetails(errorId) {
        const card = this.container?.querySelector(`[data-error-card="${errorId}"]`);
        if (!card) return;
        const details = card.querySelector(`[data-error-details="${errorId}"]`);
        const button = card.querySelector('[data-action="toggle-error-details"]');
        if (!details || !button) return;
        const isOpen = details.classList.toggle('is-open');
        button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        const label = button.querySelector('[data-label]');
        if (label) label.textContent = isOpen ? 'Скрыть детали' : 'Показать детали';
        if (!this.state.expandedErrors) this.state.expandedErrors = new Set();
        if (isOpen) this.state.expandedErrors.add(Number(errorId));
        else this.state.expandedErrors.delete(Number(errorId));
    },

    async copyErrorDetails(errorId) {
        const text = this._errorDetailsText?.get(Number(errorId)) || this._errorDetailsText?.get(String(errorId));
        if (!text) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const area = document.createElement('textarea');
                area.value = text;
                area.style.position = 'fixed';
                area.style.opacity = '0';
                document.body.appendChild(area);
                area.select();
                document.execCommand('copy');
                area.remove();
            }
            this.app.showToast('Детали ошибки скопированы', 'success');
        } catch (error) {
            this.app.showToast('Не удалось скопировать', 'error');
        }
    },

    async applyErrorsFilter(filter, value) {
        if (filter === 'source') this.state.errorsSource = value || '';
        else if (filter === 'kind') this.state.errorsKind = value || '';
        else if (filter === 'days') this.state.errorsDays = value || '';
        this.state.errorsPage = 1;
        await this.loadErrors();
    },

    async setErrorsSource(source) {
        this.state.errorsSource = this.state.errorsSource === source ? '' : source;
        this.state.errorsPage = 1;
        await this.loadErrors();
    },

    async setErrorsKind(kind) {
        this.state.errorsKind = this.state.errorsKind === kind ? '' : kind;
        this.state.errorsPage = 1;
        await this.loadErrors();
    },

    async resetErrorFilters() {
        this.state.errorsSearch = '';
        this.state.errorsSource = '';
        this.state.errorsKind = '';
        this.state.errorsDays = '';
        this.state.errorsPage = 1;
        this.syncErrorsFilterUI();
        await this.loadErrors();
    },

    async clearErrorsSearch() {
        this.state.errorsSearch = '';
        this.state.errorsPage = 1;
        this.syncErrorsFilterUI();
        await this.loadErrors();
    },

    async deleteError(errorId) {
        const confirmed = await Components.confirmModal({
            title: 'Удалить запись об ошибке?',
            message: 'Запись исчезнет из журнала без возможности восстановления.',
            confirmText: 'Удалить',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
            cancelText: 'Отмена',
        });
        if (!confirmed) return;
        try {
            await API.delete(`/admin/errors/${errorId}`, this.app.state.tokens.access);
            this.state.expandedErrors?.delete(Number(errorId));
            this.app.showToast('Запись удалена', 'success');
            await Promise.all([this.loadErrors(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Delete error log entry failed:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Не удалось удалить запись', 'error');
            }
        }
    },

    async clearOldErrors() {
        const confirmed = await Components.confirmModal({
            title: 'Очистить старые ошибки?',
            message: 'Будут удалены все записи журнала старше 30 дней. Свежие ошибки останутся.',
            confirmText: 'Очистить',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
            cancelText: 'Отмена',
        });
        if (!confirmed) return;
        try {
            const result = await API.delete('/admin/errors?older_than_days=30', this.app.state.tokens.access);
            this.app.showToast(`Удалено записей: ${number(result?.deleted || 0)}`, 'success');
            await Promise.all([this.loadErrors(), this.loadStats()]);
        } catch (error) {
            console.error('[Admin] Clear old error logs failed:', error);
            if (error?.status !== 401 && error?.status !== 403) {
                this.app.showToast(error?.data?.detail || error?.message || 'Не удалось очистить журнал', 'error');
            }
        }
    },
};
