/**
 * Meal card interactions: carousel navigation and scrolling, the composition
 * expand/collapse, the edit/delete card actions, failed-sync retry/delete and
 * the per-meal analysis retry.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.updateCarouselInPlace` and the sibling handlers resolve as before.
 */
import { API } from '../api.js';
import { DB } from '../db.js';
import { SyncEngine } from '../sync.js';
import { Components } from '../components.js';
import { isTempMealId } from '../utils.js';

export const mealCardMethods = {
    /** Direct slide elements of the carousel, in scroll order. */
    carouselSlides(carousel) {
        if (!carousel) return [];
        return [...carousel.children].filter((slide) => (
            slide.matches('.ai-synergy-stack-slot, .meal-action-stack-slot, .nut-habits-slot, .meal-card-slot, .meal-empty-slot')
        ));
    },

    /**
     * Wire the meal-nav bar to the carousel:
     * - every slide (analysis, action stack, meal cards) gets a dot
     * - clicking a dot scrolls to that slide
     * - scrolling marks the active dot and highlights "Анализ" or
     *   "Приёмы пищи" depending on which section is centred
     * - clicking a section label scrolls to the first slide of that section
     * Call this after every render / carousel swap, since the carousel
     * element is recreated each time.
     */
    bindMealNav() {
        const container = this.app?.elements?.pageContent;
        if (!container) return;
        if (typeof this._mealNavCleanup === 'function') {
            this._mealNavCleanup();
            this._mealNavCleanup = null;
        }
        const carousel = container.querySelector('#meal-carousel');
        if (!carousel) return;
        const slides = this.carouselSlides(carousel);
        if (!slides.length) return;
        const nav = container.querySelector('#meal-nav');
        const dotsWrap = container.querySelector('#meal-nav-dots');
        if (!nav || !dotsWrap) {
            // Empty state: no nav bar, but the centred slide still stays full
            // size instead of being treated as an inactive neighbour.
            slides.forEach((slide, i) => {
                slide.classList.toggle('is-active-slide', i === 0);
            });
            return;
        }

        dotsWrap.innerHTML = slides.map((_, i) =>
            `<button type="button" class="meal-nav__dot" data-meal-index="${i}" aria-label="Перейти к карточке ${i + 1} из ${slides.length}"></button>`
        ).join('');
        const dots = [...dotsWrap.querySelectorAll('.meal-nav__dot')];
        const tabs = [...nav.querySelectorAll('[data-meal-section]')];
        const sectionOf = (slide) => (
            slide.matches('.meal-card-slot, .meal-empty-slot') ? 'meals' : 'analysis'
        );

        let rafId = 0;
        const setActiveByScroll = () => {
            rafId = 0;
            const carouselBox = carousel.getBoundingClientRect();
            const carouselCenter = carouselBox.left + carouselBox.width / 2;
            let nearest = 0;
            let nearestDist = Infinity;
            slides.forEach((slide, i) => {
                const box = slide.getBoundingClientRect();
                const center = box.left + box.width / 2;
                const dist = Math.abs(center - carouselCenter);
                if (dist < nearestDist) {
                    nearestDist = dist;
                    nearest = i;
                }
            });
            slides.forEach((slide, i) => {
                slide.classList.toggle('is-active-slide', i === nearest);
            });
            dots.forEach((dot, i) => {
                const active = i === nearest;
                dot.classList.toggle('is-active', active);
                if (active) dot.setAttribute('aria-current', 'true');
                else dot.removeAttribute('aria-current');
            });
            const activeSection = sectionOf(slides[nearest]);
            tabs.forEach((tab) => {
                const active = tab.dataset.mealSection === activeSection;
                tab.classList.toggle('is-active', active);
                tab.setAttribute('aria-pressed', String(active));
            });
        };
        const onScroll = () => {
            if (rafId) return;
            rafId = requestAnimationFrame(setActiveByScroll);
        };

        dots.forEach((dot, i) => {
            dot.onclick = () => {
                const slide = slides[i];
                if (slide) this.scrollCarouselToSlot(slide, 'smooth');
            };
        });
        tabs.forEach((tab) => {
            tab.onclick = () => {
                const section = tab.dataset.mealSection;
                const target = section === 'meals'
                    ? (slides.find((slide) => slide.matches('.meal-card-slot'))
                        || slides.find((slide) => slide.matches('.meal-empty-slot')))
                    : (slides.find((slide) => slide.matches('.ai-synergy-stack-slot'))
                        || slides.find((slide) => slide.matches('.meal-action-stack-slot'))
                        || slides[0]);
                if (target) this.scrollCarouselToSlot(target, 'smooth');
            };
        });

        carousel.addEventListener('scroll', onScroll, { passive: true });
        // A user touch or wheel takes over from a programmatic slide animation.
        const cancelOnUserScroll = () => this.cancelCarouselAnimation(carousel);
        carousel.addEventListener('touchstart', cancelOnUserScroll, { passive: true });
        carousel.addEventListener('wheel', cancelOnUserScroll, { passive: true });
        this._mealNavCleanup = () => {
            carousel.removeEventListener('scroll', onScroll);
            carousel.removeEventListener('touchstart', cancelOnUserScroll);
            carousel.removeEventListener('wheel', cancelOnUserScroll);
        };
        setActiveByScroll();
    },

    /** Stop an in-flight eased carousel scroll and restore native snapping. */
    cancelCarouselAnimation(carousel) {
        if (!carousel) return;
        const animation = carousel._slideAnimation;
        if (animation) {
            cancelAnimationFrame(animation.raf);
            carousel._slideAnimation = null;
        }
        carousel.style.scrollSnapType = '';
    },

    /**
     * Centre a carousel slot without disturbing the rest of the layout.
     *
     * Programmatic moves use a slow eased animation (easeInOutCubic, ~0.5-0.95s)
     * instead of the browser's quick scroll-behavior so the cards glide into
     * place; snapping is paused for its duration and restored afterwards. A
     * swipe or wheel gesture cancels it immediately. Reduced-motion users get
     * the plain jump.
     */
    scrollCarouselToSlot(slot, behavior = 'smooth') {
        const carousel = slot?.closest('.meal-carousel');
        if (!slot || !carousel) return;

        // Rect deltas rather than offsetLeft: the carousel is not a positioned
        // ancestor, so offsetLeft would be measured against a further ancestor.
        const carouselBox = carousel.getBoundingClientRect();
        const slotBox = slot.getBoundingClientRect();
        const centered = carousel.scrollLeft
            + (slotBox.left - carouselBox.left)
            - (carousel.clientWidth - slotBox.width) / 2;
        const max = Math.max(0, carousel.scrollWidth - carousel.clientWidth);
        const target = Math.max(0, Math.min(centered, max));

        this.cancelCarouselAnimation(carousel);
        const reduceMotion = typeof window !== 'undefined'
            && typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (
            behavior !== 'smooth'
            || reduceMotion
            || typeof requestAnimationFrame !== 'function'
            || typeof performance === 'undefined'
        ) {
            carousel.scrollLeft = target;
            return;
        }

        const start = carousel.scrollLeft;
        const delta = target - start;
        if (Math.abs(delta) < 1) return;
        const duration = Math.min(950, Math.max(520, Math.abs(delta) * 0.55));
        const startedAt = performance.now();
        const ease = (t) => (t < 0.5
            ? 4 * t * t * t
            : 1 - Math.pow(-2 * t + 2, 3) / 2);
        carousel.style.scrollSnapType = 'none';
        const step = (now) => {
            const progress = Math.min(1, (now - startedAt) / duration);
            carousel.scrollLeft = start + delta * ease(progress);
            if (progress < 1) {
                const raf = requestAnimationFrame(step);
                carousel._slideAnimation = { raf };
            } else {
                carousel._slideAnimation = null;
                carousel.style.scrollSnapType = '';
            }
        };
        const raf = requestAnimationFrame(step);
        carousel._slideAnimation = { raf };
    },

    /**
     * Put the carousel where it belongs after a re-render.
     *
     * The carousel element is recreated by every render - including each poll
     * tick - so without this the user's place is lost every few seconds while a
     * meal is being analysed. A pending target (the meal just added, whose id
     * only the server knows) wins over the remembered offset and is consumed on
     * use, so it scrolls exactly once.
     */
    settleCarouselScroll(previousLeft) {
        const carousel = this.app.elements.pageContent.querySelector('#meal-carousel');
        if (!carousel) return;

        const targetId = this._state.flags.scrollTargetMealId;
        this._state.flags.scrollTargetMealId = null;
        if (targetId !== null && targetId !== undefined) {
            const slot = carousel.querySelector(`.meal-card-slot[data-meal-id="${targetId}"]`);
            if (slot) {
                this.scrollCarouselToSlot(slot);
                return;
            }
        }

        if (previousLeft === null || previousLeft === undefined || previousLeft === 0) {
            const addSlot = carousel.querySelector('.meal-action-stack-slot');
            if (addSlot) {
                this.scrollCarouselToSlot(addSlot, 'instant');
                return;
            }
        }

        const max = Math.max(0, carousel.scrollWidth - carousel.clientWidth);
        carousel.scrollLeft = Math.max(0, Math.min(previousLeft || 0, max));
    },

bindFailedItems() {
        const container = this.app.elements.pageContent;

        // Individual retry buttons for each failed sync item
        container.querySelectorAll('[data-action="retry-failed-sync-item"]').forEach((btn) => {
            btn.onclick = async () => {
                const itemId = btn.dataset.syncItemId;
                if (!itemId) return;
                btn.disabled = true;
                btn.innerHTML = `<svg class="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>`;
                try {
                    // Reset the item status to PENDING so it gets picked up by processQueue
                    await DB.updateSyncQueue(Number(itemId), {
                        status: DB.SYNC_STATUS.PENDING,
                        retryCount: 0,
                        error: null,
                        updatedAt: Date.now(),
                    });
                    await SyncEngine.processQueue();
                } catch (e) {
                    console.error('[Nutrition] Retry failed sync item:', e);
                }
                await this.updateCarouselInPlace();
            };
        });

        // Individual delete buttons for each failed sync item
        container.querySelectorAll('[data-action="delete-failed-sync-item"]').forEach((btn) => {
            btn.onclick = async () => {
                const itemId = btn.dataset.syncItemId;
                if (!itemId) return;
                try {
                    // Read before deleting: after delete the record is gone and
                    // its tempId could no longer be used to clean up the local meal.
                    const item = await DB.get('sync_queue', Number(itemId));
                    await DB.deleteSyncQueue(Number(itemId));
                    if (item?.tempId) {
                        await DB.deleteMeal(item.tempId);
                    }
                } catch (e) {
                    console.error('[Nutrition] Delete failed sync item:', e);
                }
                await this.updateCarouselInPlace();
            };
        });

        const retryBtn = container.querySelector('#retry-failed');
        if (retryBtn) {
            retryBtn.onclick = async () => {
                retryBtn.disabled = true;
                retryBtn.textContent = 'Синхронизация...';
                try {
                    await SyncEngine.processQueue();
                } catch (e) {
                    console.error('[Nutrition] Retry failed:', e);
                }
                await this.updateCarouselInPlace();
            };
        }

        const clearBtn = container.querySelector('#clear-failed');
        if (clearBtn) {
            clearBtn.onclick = async () => {
                const failed = await DB.getSyncQueueFailed();
                if (!failed.length) return;
                const confirmed = await Components.confirmModal({
                    title: 'Очистить ошибки синхронизации?',
                    message: `Будут удалены только неудавшиеся записи (${failed.length}). Неотправленные, но ещё ожидающие операции останутся в очереди.`,
                    confirmText: 'Очистить ошибки',
                    confirmClass: 'bg-red-600 hover:bg-red-700 text-white font-semibold',
                    cancelText: 'Отмена',
                });
                if (!confirmed) return;
                try {
                    await SyncEngine.clearFailedQueue();
                } catch (e) {
                    console.error('[Nutrition] Clear failed queue error:', e);
                }
                await this.updateCarouselInPlace();
            };
        }
    },

    /**
     * Expand or collapse one composition list.
     *
     * The list attribute is the whole state: the CSS rules reveal the overflow
     * items and pick the control's wording, so no card content is rebuilt and
     * the carousel keeps its scroll position.
     */
    setCompositionExpanded(list, expanded) {
        if (!list) return;
        list.dataset.expanded = String(expanded);
        list.querySelectorAll('[data-composition-toggle]').forEach((toggle) => {
            toggle.setAttribute('aria-expanded', String(expanded));
        });
    },

    /**
     * Expand or collapse the AI dish description.
     *
     * The paragraph starts folded by CSS and `data-expanded` is the whole state,
     * exactly like the composition list, so expanding does not rebuild the card
     * or move the carousel.
     */
    setDescriptionExpanded(text, expanded) {
        if (!text) return;
        text.dataset.expanded = String(expanded);
        const section = text.closest('[data-meal-description-section]');
        const toggle = section?.querySelector('[data-description-toggle]');
        if (toggle) {
            toggle.setAttribute('aria-expanded', String(expanded));
            toggle.hidden = false;
        }
        if (!expanded) this.syncDescriptionToggle(text);
    },

    /**
     * Expand or collapse the photo breakdown panel (calorie components + the
     * three extra nutrients). Like the description disclosure, the layer's
     * `data-expanded` attribute is the whole state, so no card content is
     * rebuilt and the carousel keeps its scroll position.
     */
    setBreakdownExpanded(layer, expanded) {
        if (!layer) return;
        layer.dataset.expanded = String(expanded);
        layer.querySelectorAll('[data-breakdown-toggle]').forEach((toggle) => {
            toggle.setAttribute('aria-expanded', String(expanded));
        });
    },

    /**
     * Keep the composition disclosure on screen whenever a description exists.
     *
     * The body now starts folded, so there is no clamped overflow to measure:
     * the row is the only control for the text and must stay visible even while
     * the text itself is collapsed.
     */
    syncDescriptionToggle(text) {
        if (!text) return;
        const section = text.closest('[data-meal-description-section]');
        const toggle = section?.querySelector('[data-description-toggle]');
        if (!toggle) return;
        toggle.hidden = false;
    },

    /**
     * Edit/delete handlers for every card action button. The meal card is one
     * monolithic block, so both handlers keep the default action intact and
     * only stop the click from bubbling any further.
     */
    bindMealActions() {
        const container = this.app.elements.pageContent;

        // Every render rebuilds the cards, the poll loop included, so an open
        // composition would snap shut while the user is reading it. The open
        // meal ids are restored right after the handlers are attached.
        container.querySelectorAll('[data-composition]').forEach((list) => {
            const mealId = list.closest('[data-meal-id]')?.dataset.mealId;
            if (mealId && this._state.flags.expandedCompositions.has(String(mealId))) {
                this.setCompositionExpanded(list, true);
            }
        });

        container.querySelectorAll('[data-composition-toggle]').forEach((btn) => {
            btn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const list = btn.closest('[data-composition]');
                if (!list) return;
                const expanded = list.dataset.expanded !== 'true';
                this.setCompositionExpanded(list, expanded);

                const mealId = list.closest('[data-meal-id]')?.dataset.mealId;
                if (mealId) {
                    const id = String(mealId);
                    if (expanded) this._state.flags.expandedCompositions.add(id);
                    else this._state.flags.expandedCompositions.delete(id);
                }
            };
        });

        // Same restore rule for an open AI description: a background poll
        // rebuilds the card and must not collapse what the user is reading.
        container.querySelectorAll('[data-meal-description]').forEach((text) => {
            const mealId = text.closest('[data-meal-id]')?.dataset.mealId;
            if (mealId && this._state.flags.expandedDescriptions.has(String(mealId))) {
                this.setDescriptionExpanded(text, true);
            } else {
                this.syncDescriptionToggle(text);
            }
        });

        container.querySelectorAll('[data-description-toggle]').forEach((btn) => {
            btn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const section = btn.closest('[data-meal-description-section]');
                const text = section?.querySelector('[data-meal-description]');
                if (!text) return;
                const expanded = text.dataset.expanded !== 'true';
                this.setDescriptionExpanded(text, expanded);

                const mealId = text.closest('[data-meal-id]')?.dataset.mealId;
                if (mealId) {
                    const id = String(mealId);
                    if (expanded) this._state.flags.expandedDescriptions.add(id);
                    else this._state.flags.expandedDescriptions.delete(id);
                }
            };
        });

        // Same restore rule for the photo breakdown panel: a background poll
        // rebuilds the card and must not close the panel the user is reading.
        if (!this._state.flags.expandedBreakdowns) {
            this._state.flags.expandedBreakdowns = new Set();
        }
        container.querySelectorAll('[data-breakdown-section]').forEach((layer) => {
            const mealId = layer.closest('[data-meal-id]')?.dataset.mealId;
            if (mealId && this._state.flags.expandedBreakdowns.has(String(mealId))) {
                this.setBreakdownExpanded(layer, true);
            }
        });

        container.querySelectorAll('[data-breakdown-toggle]').forEach((btn) => {
            btn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const layer = btn.closest('[data-breakdown-section]');
                if (!layer) return;
                const expanded = layer.dataset.expanded !== 'true';
                this.setBreakdownExpanded(layer, expanded);

                const mealId = layer.closest('[data-meal-id]')?.dataset.mealId;
                if (mealId) {
                    const id = String(mealId);
                    if (expanded) this._state.flags.expandedBreakdowns.add(id);
                    else this._state.flags.expandedBreakdowns.delete(id);
                }
            };
        });

        container.querySelectorAll('[data-action="edit-meal"]').forEach((btn) => {
            btn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const mealId = btn.dataset.mealId;
                this.openEditMealModal(mealId);
            };
        });

        container.querySelectorAll('[data-action="delete-meal"]').forEach((btn) => {
            btn.onclick = async (e) => {
                e.stopPropagation();
                e.preventDefault();
                const mealId = btn.dataset.mealId;
                const confirmed = await Components.confirmModal({
                    title: 'Удалить блюдо?',
                    message: 'Это действие нельзя отменить.',
                    confirmText: 'Удалить',
                    confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                    cancelText: 'Отмена',
                });
                if (confirmed) {
                    try {
                        const token = this.app.state.tokens.access;

                        // NEW: Handle temp IDs locally - no network request
                        if (isTempMealId(mealId)) {
                            console.log('[Nutrition] Deleting local temp meal:', mealId);
                            // Delete from meals store
                            await DB.deleteMeal(mealId);
                            // Delete any pending sync queue items for this temp ID
                            const queueItems = await DB.getAll('sync_queue');
                            for (const item of queueItems) {
                                if (item.tempId === mealId && item.status === DB.SYNC_STATUS.PENDING) {
                                    await DB.deleteSyncQueue(item.id);
                                    console.log('[Nutrition] Deleted pending sync queue item for temp meal:', item.id);
                                }
                            }
                            this.app.showToast('Блюдо удалено', 'success');
                            await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
                            return;
                        }

                        // Real ID - send to backend (with timezone so only the
                        // affected local day's AI recap is invalidated)
                        await API.delete(this.withTimezone(`/nutrition/meals/${mealId}`), token);
                        this.clearCalendarCache();
                        await this.loadData({ cacheFirst: false });
                        this.render(this.app.elements.pageContent, this.app);
                    } catch (error) {
                        if (error?.offlineQueued) {
                            // DELETE is queued for replay when the network returns.
                            this.app.showToast('Удаление сохранено локально и выполнится при появлении связи', 'info');
                            await this.render(this.app.elements.pageContent, this.app, this._state.ui.selectedDate);
                            return;
                        }
                        console.error('[Nutrition] Delete error:', error);
                        this.app.showToast('Ошибка удаления', 'error');
                    }
                }
            };
        });

        container.querySelectorAll('[data-action="retry-analysis"]').forEach((btn) => {
            btn.onclick = async (e) => {
                e.stopPropagation();
                e.preventDefault();
                const mealId = btn.dataset.mealId;
                await this.retryMealAnalysis(mealId, btn);
            };
        });
    },

    async retryMealAnalysis(mealId, btnEl) {
        // NEW: Temp IDs can't retry analysis - not synced yet
        if (isTempMealId(mealId)) {
            this.app.showToast('Блюдо ещё не синхронизировано. Дождитесь загрузки.', 'info');
            return;
        }

        const token = this.app.state.tokens.access;
        const disabled = (v) => {
            if (btnEl) {
                btnEl.disabled = v;
                btnEl.innerHTML = v
                    ? `${Components.mealActionIcon('retry')}<span class="animate-spin border-2 border-white/20 border-t-white rounded-full w-3 h-3"></span>`
                    : Components.mealActionIcon('retry');
            }
        };
        disabled(true);
        try {
            const endpoint = this.withTimezone(`/nutrition/meals/${mealId}/retry-analysis`);
            await API.post(endpoint, {}, token);
            this.app.showToast('Анализ запущен повторно', 'success');
            this.render(this.app.elements.pageContent, this.app);
        } catch (error) {
            if (error?.isNetworkError) {
                this.app.showToast('Нет связи. Попробуйте снова', 'error');
            } else {
                this.app.showToast(error?.data?.detail || 'Ошибка повторного запуска', 'error');
            }
            console.error('[Nutrition] Retry analysis error:', error);
        } finally {
            disabled(false);
        }
    },
};
