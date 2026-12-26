/**
 * Daily recap card: which day it stands for, loading it, watching a background
 * generation finish, the manual "Сформировать итог" trigger and the in-place
 * card swap.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.recapDate` and the date helpers from ./dates.js resolve as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';

export const summaryMethods = {
    /**
     * Day the recap card is about.
     *
     * A recap of today can never exist - the day is still being eaten - so while
     * the header says "Сегодня" the card stands in for the day that *is*
     * finished: yesterday. Any other date the user browses to names itself, which
     * is why this is one lookup and not a flag threaded through the render.
     */
    recapDate() {
        const today = this.todayISO();
        if (this._state.ui.selectedDate && this._state.ui.selectedDate >= today) return this.shiftDate(today, -1);
        return this._state.ui.selectedDate;
    },

    /** True while the card is standing in for yesterday behind a "Сегодня" header. */
    recapIsYesterday() {
        return Boolean(this._state.ui.selectedDate) && this._state.ui.selectedDate >= this.todayISO();
    },

    /** True while the backend is still generating the recap for this day. */
    isDailySummaryGenerating(payload) {
        return Boolean(payload && (
            payload.generating === true
            || payload.reason === 'generating'
            || payload.reason === 'Формируем итог дня...'
        ));
    },

    /**
     * Everything the recap card is rendered with, shared by the page render and
     * the in-place swap after a regeneration: the date it names (concise -
     * "· 7 окт" for the day standing in behind a "Сегодня" header),
     * whether its day is finished enough to generate, the wording of that
     * trigger, and whether the verdict prose is expanded. One place, so the
     * card can never claim a different day than the request it rode on.
     */
    recapCardOptions() {
        const date = this.recapDate();
        const isYesterday = this.recapIsYesterday();
        return {
            dateLabel: this.formatDayMonthISO(date),
            allowGenerate: Boolean(date) && date < this.todayISO(),
            generateLabel: isYesterday ? 'Сформировать итог за вчера' : 'Сформировать итог дня',
            // The recap's goal row must grade the day against the same targets the
            // ring and the meal cards use.
            targets: this.resolveMealTargets(),
        };
    },

    /**
     * Device-local copy of the last recap that actually had a verdict.
     *
     * The read cache already stores the GET answer, but it is a shared,
     * evictable bucket keyed by the full URL; a tz-offset change or a cache
     * sweep would drop the recap and the card would simply vanish offline. A
     * dedicated per-user/per-day snapshot is tiny and outlives both, so the
     * "Итог дня" card keeps its last known verdict while the network is gone.
     */
    dailySummarySnapshotKey(dateISO) {
        const userId = this.app.state.user?.id ?? 'anon';
        return `nutrition_summary_snapshot:${userId}:${dateISO}`;
    },

    saveDailySummarySnapshot(dateISO, data) {
        if (!dateISO || !data || data.available !== true) return;
        try {
            localStorage.setItem(
                this.dailySummarySnapshotKey(dateISO),
                JSON.stringify({ savedAt: Date.now(), data }),
            );
        } catch (error) {
            // A full/blocked localStorage is not worth breaking the page over.
        }
    },

    loadDailySummarySnapshot(dateISO) {
        if (!dateISO) return null;
        try {
            const raw = localStorage.getItem(this.dailySummarySnapshotKey(dateISO));
            if (!raw) return null;
            const entry = JSON.parse(raw);
            if (!entry?.data) return null;
            // A recap is immutable once generated, but a very old snapshot is
            // still treated as stale so a deleted day cannot resurrect forever.
            if (Date.now() - (entry.savedAt || 0) > 30 * 24 * 60 * 60 * 1000) {
                localStorage.removeItem(this.dailySummarySnapshotKey(dateISO));
                return null;
            }
            return entry.data;
        } catch (error) {
            return null;
        }
    },

    /**
     * AI recap of the card's day (yesterday while "Today" is selected).
     *
     * Only the day view asks for it: a recap covers one calendar day, so a week
     * or a month window has no single day to recap and the card is left out
     * entirely. The endpoint generates it on demand for a finished day, and a day
     * without a recap answers with `available: false` plus a reason rather than an
     * error - the card renders that reason, so a failed generation costs the user
     * nothing but a quiet line.
     *
     * Never throws: the nutrition page must render even when the recap cannot be
     * fetched, and it is already reading two other endpoints here.
     */
    async loadDailySummary() {
        if (this._state.ui.selectedPeriod !== 'day') return null;

        const token = this.app.state.tokens.access;
        const dateISO = this.recapDate();
        // A stored recap is immutable for the day: once loaded, a re-render or
        // returning to the page must reuse it instead of querying the endpoint
        // again. Only a missing/generating/failed answer goes back to the API.
        const cached = this._state.cache.dailySummary;
        if (
            cached
            && cached.available === true
            && (typeof cached.date !== 'string' || cached.date === dateISO)
        ) {
            return cached;
        }
        // A watcher belongs to the day it was started for. Once the user moves
        // to another day, its late answer must not be rendered under the new
        // date - it is kept in that day's snapshot instead.
        if (this._dailySummaryWatch && this._dailySummaryWatch.date !== dateISO) {
            this._dailySummaryWatch.cleanup();
            this._dailySummaryWatch = null;
        }
        const endpoint = `/nutrition/daily-summary?date=${encodeURIComponent(dateISO)}`;
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        try {
            const data = await API.dedupeGet(
                this.withTimezone(endpoint), token, { cacheFirst: true },
            );
            let summary = (data && typeof data === 'object') ? data : null;

            if (summary && summary.available === true) {
                // Refresh the local snapshot with the real verdict.
                this.saveDailySummarySnapshot(dateISO, summary);
            } else if (!summary || offline) {
                // Offline and the cached answer is not a verdict: keep the last
                // verdict we saw for this day instead of dropping the card.
                summary = this.loadDailySummarySnapshot(dateISO) || summary;
            }

            this._state.cache.dailySummary = summary;
            // A finished day with no recap is generated in the background now:
            // the card shows a loading state and refreshes on the WS push (or a
            // short fallback re-fetch if the socket is down).
            if (this.isDailySummaryGenerating(summary)) {
                this.watchDailySummaryGenerating(dateISO);
            }
            return summary;
        } catch (error) {
            console.warn('[Nutrition] Daily summary unavailable:', error?.message);
            const snapshot = this.loadDailySummarySnapshot(dateISO);
            this._state.cache.dailySummary = snapshot;
            return snapshot;
        }
    },

    /**
     * Wait for a background daily-summary generation to finish and refresh the
     * card in place. Listens for the `daily_summary_ready` push, with a delayed
     * re-fetch as a fallback when the socket is not connected. Idempotent per
     * day: a second call for the same day reuses the existing watcher.
     */
    watchDailySummaryGenerating(dateISO) {
        if (this._dailySummaryWatch && this._dailySummaryWatch.date === dateISO) return;
        if (this._dailySummaryWatch?.cleanup) this._dailySummaryWatch.cleanup();

        let done = false;
        let inFlight = false;
        let attempts = 0;
        let wsCleanup = null;
        let timer = null;
        // Background generation can spend up to ~2.5 minutes walking model
        // fallbacks, so a single 6s check is not enough: keep listening and
        // re-poll with a cap until the payload stops being "generating".
        const MAX_POLL_ATTEMPTS = 40;

        const cleanup = () => {
            if (wsCleanup) { wsCleanup(); wsCleanup = null; }
            if (timer) { clearTimeout(timer); timer = null; }
        };
        const finish = () => {
            if (done) return;
            done = true;
            cleanup();
            if (this._dailySummaryWatch?.date === dateISO) this._dailySummaryWatch = null;
        };
        const schedule = (delay) => {
            if (done) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(refresh, delay);
        };

        const refresh = async () => {
            if (done || inFlight) return;
            inFlight = true;
            if (timer) { clearTimeout(timer); timer = null; }
            attempts += 1;
            try {
                const token = this.app.state.tokens.access;
                const endpoint = `/nutrition/daily-summary?date=${encodeURIComponent(dateISO)}`;
                API.invalidateReadCache('/nutrition/daily-summary');
                const data = await API.get(this.withTimezone(endpoint), token);
                const payload = (data && typeof data === 'object') ? data : null;
                if (this.isDailySummaryGenerating(payload)) {
                    inFlight = false;
                    if (attempts >= MAX_POLL_ATTEMPTS) finish();
                    else schedule(6000);
                    return;
                }
                finish();
                if (!payload) return;

                // The user may have walked to another day while the recap was
                // being written. The answer stays useful (it is saved for its own
                // day) but it must not be pasted over the card of the day on
                // screen.
                if (this.recapDate() !== dateISO) {
                    this.saveDailySummarySnapshot(dateISO, payload);
                    return;
                }

                // A failed background run answers with a reason and the card's
                // generate button; only a real verdict refreshes the snapshot.
                this._state.cache.dailySummary = payload;
                this.saveDailySummarySnapshot(dateISO, payload);
                this.renderDailySummaryCard(payload);
            } catch (error) {
                console.warn('[Nutrition] Daily summary refresh failed:', error?.message);
                inFlight = false;
                if (attempts >= MAX_POLL_ATTEMPTS) finish();
                else schedule(8000);
                return;
            }
            inFlight = false;
        };

        if (this.app.realtime) {
            const handler = (payload) => {
                if (!payload || !payload.date || payload.date === dateISO) {
                    refresh();
                }
            };
            wsCleanup = this.app.realtime.on('daily_summary_ready', handler);
        }
        // Fallback re-fetch if the push never arrives (socket down / missed).
        timer = setTimeout(refresh, 6000);
        this._dailySummaryWatch = {
            date: dateISO,
            cleanup,
        };
    },

    /**
     * Does a stored recap carry the structured sections? Rows written before
     * they existed only have prose, and the refresh button is the one chance to
     * upgrade such a card in place instead of waiting for a new day.
     */
    hasStructuredSections(payload) {
        const hasList = (value) => Array.isArray(value)
            && value.some((item) => typeof item === 'string' && item.trim());
        if (!payload) return false;
        return hasList(payload.strengths)
            || hasList(payload.attention)
            || hasList(payload.risks)
            || (typeof payload.next_step === 'string' && payload.next_step.trim() !== '');
    },

    /**
     * Manual recap trigger, bound to both actions on the daily-summary
     * card: "Сформировать итог..." on a finished day without a recap, and
     * the refresh glyph on a stored one. Both POST to the regenerate endpoint
     * for the same day the card names, so the day is re-read and the stored
     * row rewritten in place - the card then swaps in the fresh payload
     * without a reload.
     *
     * Never throws: a failed generation toasts and leaves the card as it
     * was, exactly like the read path it rides on.
     */
    async generateDailySummary(isRegeneration = false) {
        if (this._state.flags.dailySummaryLoading) return;
        const container = this.app.elements.pageContent;
        const section = container.querySelector('.daily-summary');
        if (!section) return;

        const cached = this._state.cache.dailySummary;
        // A stored recap is protected from repeat recalculations - except when
        // it predates the structured sections, where one forced pass upgrades
        // the old prose-only card to the current layout.
        if (isRegeneration && cached && cached.available === true && this.hasStructuredSections(cached)) {
            this.app.showToast('Анализ за сегодня уже готов! Повторный перерасчёт будет доступен завтра.', 'info');
            return;
        }

        this._state.flags.dailySummaryLoading = true;
        this.setDailySummaryBusy(section, true);

const token = this.app.state.tokens.access;
        const recapDate = this.recapDate();
        const endpoint = `/nutrition/daily-summary/regenerate?date=${encodeURIComponent(recapDate)}`;
        try {
            // Invalidate cache BEFORE re-fetching so no stale data can be served during the race window
            API.invalidateReadCache('/nutrition/daily-summary');
            const data = await API.postImmediate(this.withTimezone(endpoint), {}, token);
            const payload = (data && typeof data === 'object') ? data : null;
            if (payload?.available === true) {
                // Filed under the day the request was made for, not the day the
                // user may have switched to while the model was writing.
                this.saveDailySummarySnapshot(recapDate, payload);
            }
            this._state.cache.dailySummary = payload;
            if (payload) {
                this.renderDailySummaryCard(payload);
                if (payload.available) {
                    this.app.showToast(
                        payload.regenerated ? 'Итог дня пересчитан' : 'Итог дня сформирован',
                        'success'
                    );
                }
            }
        } catch (error) {
            console.warn('[Nutrition] Daily summary generation failed:', error?.message);
            this.app.showToast('Не удалось сформировать итог дня', 'error');
        } finally {
            this._state.flags.dailySummaryLoading = false;
            const current = container.querySelector('.daily-summary');
            if (current) this.setDailySummaryBusy(current, false);
        }
    },

    /**
     * Swap the daily-summary card for a freshly rendered one in place,
     * so a regenerated recap lands without reloading the page (and
     * without disturbing the carousel or the date the user picked).
     */
    renderDailySummaryCard(payload, cardOptions = {}) {
        if (!payload) return;
        // The answer names the day it belongs to. A late one for another day is
        // dropped here rather than printed under the date on screen.
        if (typeof payload.date === 'string' && payload.date !== this.recapDate()) return;

        const container = this.app.elements.pageContent;
        const section = container.querySelector('.daily-summary');
        if (!section) return;

        const host = document.createElement('div');
        host.innerHTML = Components.dailySummaryCard(payload, {
            ...this.recapCardOptions(),
            ...(cardOptions || {}),
        });
        const fresh = host.firstElementChild;
        if (fresh) {
            section.replaceWith(fresh);
            this.bindDailySummary();
        }
    },

    /**
     * Reload the recap after a card that could not load (offline, a limiter,
     * an upstream error). Unlike the generate trigger this never starts a
     * generation - it just re-reads the day, so the hourly AI budget is not
     * touched. The card stays on screen the whole time; a second failure
     * leaves the same "could not load" state with its button.
     */
    async retryDailySummary() {
        const container = this.app.elements.pageContent;
        const section = container.querySelector('.daily-summary');
        if (!section || this._state.flags.dailySummaryLoading) return;

        this._state.flags.dailySummaryLoading = true;
        this.setDailySummaryBusy(section, true);
        try {
            API.invalidateReadCache('/nutrition/daily-summary');
            const payload = await this.loadDailySummary();
            if (payload) this.renderDailySummaryCard(payload);
        } finally {
            this._state.flags.dailySummaryLoading = false;
            const current = container.querySelector('.daily-summary');
            if (current) this.setDailySummaryBusy(current, false);
        }
    },

    /**
     * Busy state for the card's own triggers: the generate button grows
     * a spinner and its label, the refresh glyph starts spinning. Both
     * are disabled for the duration of the request.
     */
    setDailySummaryBusy(section, busy) {
        // The generate and reload buttons share one look, so they share one
        // swap: keep the idle markup the first time it is hidden and put it
        // back when the request settles.
        const swapLabel = (button, busyHtml) => {
            if (!button) return;
            button.disabled = busy;
            if (busy) {
                button.dataset.idleHtml = button.innerHTML;
                button.innerHTML = busyHtml;
            } else if (button.dataset.idleHtml) {
                button.innerHTML = button.dataset.idleHtml;
                delete button.dataset.idleHtml;
            }
        };
        const spinner = `
                    <svg class="animate-spin daily-summary__generate-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>`;

        swapLabel(
            section.querySelector('[data-action="generate-daily-summary"]'),
            `${spinner}
                    <span>Формируем итог...</span>`,
        );
        swapLabel(
            section.querySelector('[data-action="load-daily-summary"]'),
            `${spinner}
                    <span>Загружаем...</span>`,
        );

        const refresh = section.querySelector('[data-action="regenerate-daily-summary"]');
        if (refresh) {
            refresh.disabled = busy;
            refresh.querySelector('svg')?.classList.toggle('animate-spin', busy);
        }
    },

    /** Every recap trigger on the card: generate, regenerate, reload. */
    bindDailySummary() {
        const container = this.app.elements.pageContent;
        container.querySelectorAll('[data-action="generate-daily-summary"]').forEach((btn) => {
            btn.onclick = () => this.generateDailySummary(false);
        });
        container.querySelectorAll('[data-action="load-daily-summary"]').forEach((btn) => {
            btn.onclick = () => this.retryDailySummary();
        });
        container.querySelectorAll('[data-action="regenerate-daily-summary"]').forEach((btn) => {
            btn.onclick = () => {
                const cached = this._state.cache.dailySummary;
                // Old prose-only recaps are allowed one forced pass; a recap that
                // already has the structured sections stays locked until tomorrow.
                if (cached && cached.available === true && this.hasStructuredSections(cached)) {
                    this.app.showToast('Анализ за сегодня уже готов! Повторный перерасчёт будет доступен завтра.', 'info');
                    return;
                }
                this.generateDailySummary(true);
            };
        });
    },
};
