/**
 * Full-height reorder sheet with Pointer Events drag-and-drop.
 *
 * Works on touch and desktop: drag the handle (or long-press a row), move the
 * whole combo block, auto-scroll near the edges, release commits immediately.
 * Up/down buttons remain as an accessible fallback. The sheet only computes a
 * new block order and calls `onCommit(orderedBlockIds, previousBlockIds)`;
 * persisting and DOM updates live in the screen layer.
 */

import { buildReorderBlocks } from './exerciseActions.js';

const LONG_PRESS_MS = 180;
const AUTO_SCROLL_EDGE_PX = 64;
const AUTO_SCROLL_STEP_PX = 10;

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function vibrate(pattern) {
    try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(pattern);
        }
    } catch (error) {
        // Vibration is optional.
    }
}

function blockHtml(block, index, total, activeExerciseId, iconHtml) {
    const isCombo = block.type === 'combo';
    const rows = block.exercises.map((exercise, rowIndex) => {
        const sets = exercise.sets || [];
        const completed = sets.filter((set) => set.is_completed).length;
        const isActive = activeExerciseId != null
            && String(exercise.id) === String(activeExerciseId);
        return `
            <div class="reorder-item${isActive ? ' is-active' : ''}" data-ex-id="${escapeHtml(exercise.id)}">
                <div class="reorder-drag-handle" data-reorder-handle title="Потяните за ручку" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M7 3v2m0 4v2m0 4v2m0 4v2M13 3v2m0 4v2m0 4v2m0 4v2"/>
                    </svg>
                </div>
                <span class="reorder-item-num">${index + 1}${isCombo ? `.${rowIndex + 1}` : ''}</span>
                ${iconHtml ? `<span class="reorder-item-icon">${iconHtml}</span>` : ''}
                <div class="reorder-item-body">
                    <span class="reorder-item-name">${escapeHtml(exercise.name)}</span>
                    <span class="reorder-item-meta">
                        ${completed}/${sets.length} подх.
                        ${isCombo ? `<span class="reorder-combo-badge reorder-combo-badge--${block.group}">Комбо ${block.group}</span>` : ''}
                    </span>
                </div>
            </div>
        `;
    }).join('');
    return `
        <div class="reorder-block${isCombo ? ` reorder-block--combo reorder-combo--${block.group}` : ''}"
             data-block-id="${escapeHtml(block.id)}"
             ${isCombo ? `data-combo-group="${escapeHtml(block.group)}"` : ''}>
            ${rows}
            <div class="reorder-block-actions">
                <button type="button" data-action="reorder-block-move" data-direction="up"
                        aria-label="Переместить выше" ${index === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" data-action="reorder-block-move" data-direction="down"
                        aria-label="Переместить ниже" ${index === total - 1 ? 'disabled' : ''}>↓</button>
            </div>
        </div>
    `;
}

export function openReorderSheet({
    session,
    activeExerciseId = null,
    iconFor = null,
    onCommit = null,
    onClose = null,
    mount = null,
} = {}) {
    if (!session?.exercises?.length) return null;
    const existing = document.getElementById('exerciseReorderSheet');
    if (existing) existing.remove();

    const blocks = buildReorderBlocks(session.exercises);
    const previousOrder = blocks.map((block) => block.id);
    const sheet = document.createElement('div');
    sheet.id = 'exerciseReorderSheet';
    sheet.className = 'reorder-sheet fixed inset-0 z-[80] pointer-events-auto';
    sheet.innerHTML = `
        <div class="reorder-sheet__backdrop absolute inset-0 bg-black/45 dark:bg-black/65" data-reorder-close></div>
        <div class="reorder-sheet__panel absolute bottom-0 left-0 right-0 flex flex-col"
             role="dialog" aria-modal="true" aria-labelledby="reorder-title">
            <div class="reorder-sheet__handle" aria-hidden="true"></div>
            <div class="reorder-sheet__head">
                <div class="min-w-0">
                    <div class="reorder-sheet__eyebrow">Порядок упражнений</div>
                    <div id="reorder-title" class="reorder-sheet__title">Потяните за ручку или используйте стрелки</div>
                </div>
                <button type="button" class="reorder-sheet__close" data-reorder-close aria-label="Закрыть">✕</button>
            </div>
            <div class="reorder-sheet__body" id="reorder-scroll">
                <div class="reorder-sheet__list" id="reorder-items">
                    ${blocks.map((block, index) => blockHtml(
                        block,
                        index,
                        blocks.length,
                        activeExerciseId,
                        iconFor ? iconFor(block.exercises[0]) : '',
                    )).join('')}
                </div>
            </div>
            <div class="reorder-sheet__foot">
                <span class="reorder-sheet__hint">Порядок сохраняется сразу. Комбо двигается целиком.</span>
                <button type="button" class="reorder-sheet__done" data-reorder-close>Готово</button>
            </div>
        </div>
    `;

    const bodyWasLocked = document.body.classList.contains('overflow-hidden');
    let closed = false;
    let cleanupDrag = null;
    let longPressTimer = null;

    const onKeydown = (event) => {
        if (event.key === 'Escape') close();
    };

    const close = () => {
        if (closed) return;
        closed = true;
        if (longPressTimer) clearTimeout(longPressTimer);
        longPressTimer = null;
        cleanupDrag?.();
        cleanupDrag = null;
        document.removeEventListener('keydown', onKeydown);
        if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');
        sheet.remove();
        onClose?.();
    };

    const list = sheet.querySelector('#reorder-items');
    const scrollHost = sheet.querySelector('#reorder-scroll');

    const currentBlockIds = () => [...list.querySelectorAll(':scope > .reorder-block')]
        .map((el) => el.dataset.blockId);

    const commit = (previous = null) => {
        const ordered = currentBlockIds();
        const before = previous || previousOrder;
        if (ordered.join('|') === before.join('|')) return;
        renumber();
        updateButtons();
        try {
            onCommit?.(ordered, before);
        } catch (error) {
            console.warn('[ReorderSheet] onCommit failed:', error);
        }
    };

    const renumber = () => {
        const blockEls = [...list.querySelectorAll(':scope > .reorder-block')];
        blockEls.forEach((blockEl, blockIndex) => {
            const isCombo = blockEl.dataset.comboGroup;
            const rows = blockEl.querySelectorAll('.reorder-item');
            rows.forEach((row, rowIndex) => {
                const num = row.querySelector('.reorder-item-num');
                if (num) num.textContent = isCombo ? `${blockIndex + 1}.${rowIndex + 1}` : String(blockIndex + 1);
            });
        });
    };

    const updateButtons = () => {
        const blockEls = [...list.querySelectorAll(':scope > .reorder-block')];
        blockEls.forEach((blockEl, index) => {
            blockEl.querySelectorAll('[data-action="reorder-block-move"]').forEach((button) => {
                const dir = button.dataset.direction;
                button.disabled = (dir === 'up' && index === 0) || (dir === 'down' && index === blockEls.length - 1);
            });
        });
    };

    list.addEventListener('click', (event) => {
        const moveBtn = event.target.closest('[data-action="reorder-block-move"]');
        if (!moveBtn || moveBtn.disabled) return;
        const blockEl = moveBtn.closest('.reorder-block');
        if (!blockEl) return;
        const before = currentBlockIds();
        const direction = moveBtn.dataset.direction;
        if (direction === 'up') {
            const prev = blockEl.previousElementSibling;
            if (prev) prev.before(blockEl);
        } else {
            const next = blockEl.nextElementSibling;
            if (next) next.after(blockEl);
        }
        vibrate(8);
        commit(before);
    });

    const startDrag = (blockEl, pointerEvent) => {
        if (closed) return;
        const rect = blockEl.getBoundingClientRect();
        const offsetY = pointerEvent.clientY - rect.top;
        const placeholder = document.createElement('div');
        placeholder.className = 'reorder-placeholder';
        placeholder.style.height = `${rect.height}px`;
        blockEl.parentNode.insertBefore(placeholder, blockEl);
        blockEl.classList.add('is-dragging');
        blockEl.style.position = 'fixed';
        blockEl.style.left = `${rect.left}px`;
        blockEl.style.top = `${rect.top}px`;
        blockEl.style.width = `${rect.width}px`;
        blockEl.style.pointerEvents = 'none';
        blockEl.style.zIndex = '1000';
        document.body.style.userSelect = 'none';
        const before = currentBlockIds().filter((id) => id !== blockEl.dataset.blockId);
        vibrate(12);

        let autoScrollFrame = null;
        const autoScroll = () => {
            if (!blockEl.isConnected) return;
            const hostRect = scrollHost.getBoundingClientRect();
            const pointerY = Number(blockEl.dataset.pointerY) || 0;
            let delta = 0;
            if (pointerY < hostRect.top + AUTO_SCROLL_EDGE_PX) delta = -AUTO_SCROLL_STEP_PX;
            else if (pointerY > hostRect.bottom - AUTO_SCROLL_EDGE_PX) delta = AUTO_SCROLL_STEP_PX;
            if (delta) {
                scrollHost.scrollTop += delta;
                autoScrollFrame = requestAnimationFrame(autoScroll);
            } else {
                autoScrollFrame = null;
            }
        };

        const onMove = (event) => {
            const pointerY = event.clientY;
            blockEl.style.top = `${pointerY - offsetY}px`;
            blockEl.dataset.pointerY = String(pointerY);
            // Find insertion point among the other blocks (and the placeholder).
            const candidates = [...list.querySelectorAll(':scope > .reorder-block:not(.is-dragging), :scope > .reorder-placeholder')];
            let inserted = false;
            for (const candidate of candidates) {
                if (candidate === placeholder) continue;
                const box = candidate.getBoundingClientRect();
                if (pointerY < box.top + box.height / 2) {
                    if (placeholder.nextElementSibling !== candidate) {
                        list.insertBefore(placeholder, candidate);
                        vibrate(4);
                    }
                    inserted = true;
                    break;
                }
            }
            if (!inserted && placeholder !== list.lastElementChild) {
                list.appendChild(placeholder);
                vibrate(4);
            }
            if (!autoScrollFrame) autoScrollFrame = requestAnimationFrame(autoScroll);
        };

        const finish = () => {
            if (autoScrollFrame) cancelAnimationFrame(autoScrollFrame);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            blockEl.classList.remove('is-dragging');
            blockEl.style.position = '';
            blockEl.style.left = '';
            blockEl.style.top = '';
            blockEl.style.width = '';
            blockEl.style.pointerEvents = '';
            blockEl.style.zIndex = '';
            document.body.style.userSelect = '';
            placeholder.parentNode.insertBefore(blockEl, placeholder);
            placeholder.remove();
            cleanupDrag = null;
            commit(before);
        };

        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
        cleanupDrag = () => {
            if (autoScrollFrame) cancelAnimationFrame(autoScrollFrame);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
        };
    };

    list.addEventListener('pointerdown', (event) => {
        if (event.button != null && event.button !== 0) return;
        const blockEl = event.target.closest('.reorder-block');
        if (!blockEl) return;
        if (event.target.closest('button')) return;
        const handle = event.target.closest('[data-reorder-handle]');
        if (handle) {
            event.preventDefault();
            startDrag(blockEl, event);
            return;
        }
        // Long press anywhere on a row starts dragging.
        if (longPressTimer) clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
            longPressTimer = null;
            startDrag(blockEl, event);
        }, LONG_PRESS_MS);
        const cancelLongPress = () => {
            if (longPressTimer) clearTimeout(longPressTimer);
            longPressTimer = null;
            window.removeEventListener('pointerup', cancelLongPress);
            window.removeEventListener('pointercancel', cancelLongPress);
            window.removeEventListener('pointermove', cancelLongPress);
        };
        window.addEventListener('pointerup', cancelLongPress);
        window.addEventListener('pointercancel', cancelLongPress);
        window.addEventListener('pointermove', cancelLongPress);
    });

    sheet.addEventListener('click', (event) => {
        if (event.target.closest('[data-reorder-close]')) close();
    });

    document.addEventListener('keydown', onKeydown);
    (mount || document.getElementById('modals') || document.body).appendChild(sheet);
    document.body.classList.add('overflow-hidden');
    return { sheet, close };
}

/** Kept for tests/consumers that just need the same block grouping. */
export { buildReorderBlocks };
