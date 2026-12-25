/**
 * Scroll lock for admin overlays (user card, feedback sheet, image lightbox).
 *
 * The app scrolls inside #page-content, not inside <body>. Locking only the
 * body left the real scroll container alive behind the fixed sheet; on mobile
 * Safari a touch landing outside the scrollable body could pan the page (and
 * drag the fixed sheet sideways with it). Locking body + #page-content and
 * disabling touch panning outside the sheet body keeps the background still,
 * while .admin-sheet__body re-enables vertical panning for its own content.
 *
 * Reference-counted so nested overlays (sheet -> image lightbox) restore the
 * exact inline styles only when the last one closes.
 */

let locks = 0;
let saved = null;

export function lockAdminScroll() {
    if (locks === 0) {
        const pageContent = document.getElementById('page-content');
        saved = {
            bodyOverflow: document.body.style.overflow,
            bodyTouchAction: document.body.style.touchAction,
            pageOverflow: pageContent ? pageContent.style.overflow : '',
            pageTouchAction: pageContent ? pageContent.style.touchAction : '',
            pageOverscroll: pageContent ? pageContent.style.overscrollBehavior : '',
        };
        document.body.style.overflow = 'hidden';
        document.body.style.touchAction = 'none';
        if (pageContent) {
            pageContent.style.overflow = 'hidden';
            pageContent.style.touchAction = 'none';
            pageContent.style.overscrollBehavior = 'contain';
        }
    }
    locks += 1;
}

export function unlockAdminScroll() {
    if (locks === 0) return;
    locks -= 1;
    if (locks > 0) return;
    const pageContent = document.getElementById('page-content');
    document.body.style.overflow = saved?.bodyOverflow || '';
    document.body.style.touchAction = saved?.bodyTouchAction || '';
    if (pageContent && saved) {
        pageContent.style.overflow = saved.pageOverflow || '';
        pageContent.style.touchAction = saved.pageTouchAction || '';
        pageContent.style.overscrollBehavior = saved.pageOverscroll || '';
    }
    saved = null;
}
