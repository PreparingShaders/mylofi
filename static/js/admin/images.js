/**
 * Admin image viewer: the full-screen overlay with prev/next navigation.
 *
 * Methods are mixed into the `Admin` singleton. The close button is wired
 * through the same delegated action router as every other control, so it cannot
 * become a dead icon again.
 */
import { AdminIcons } from './icons.js';
import { escapeHtml } from '../html.js';

export const imageMethods = {
    openFullScreenImage(url, images = []) {
        const list = (Array.isArray(images) ? images : [])
            .map((image) => (typeof image === 'string' ? { url: image } : image))
            .filter((image) => image && image.url);
        if (!list.length) return;

        // Replacing an already-open viewer must not unlock body scroll when the
        // old overlay's close timeout fires: the new viewer is still open.
        if (this.imageViewer) {
            document.removeEventListener('keydown', this._imageViewerKeydown);
            this.imageViewer.remove();
            this.imageViewer = null;
            this._imageViewerKeydown = null;
        }

        let index = list.findIndex((image) => image.url === url);
        if (index === -1) index = 0;

        const host = document.getElementById('modals') || document.body;
        const viewer = document.createElement('div');
        viewer.className = 'admin-lightbox';
        viewer.tabIndex = -1;
        viewer.setAttribute('role', 'dialog');
        viewer.setAttribute('aria-modal', 'true');
        viewer.setAttribute('aria-label', 'Просмотр изображения');

        viewer.innerHTML = `
            <button type="button" data-action="close-fullscreen-image" class="admin-lightbox__close" aria-label="Закрыть">
                ${AdminIcons.close}
            </button>
            ${list.length > 1 ? `
                <button type="button" data-action="prev-fullscreen-image" class="admin-lightbox__nav admin-lightbox__nav--prev" aria-label="Предыдущее изображение">
                    ${AdminIcons.back}
                </button>
                <button type="button" data-action="next-fullscreen-image" class="admin-lightbox__nav admin-lightbox__nav--next" aria-label="Следующее изображение">
                    ${AdminIcons.chevron}
                </button>
            ` : ''}
            <div class="admin-lightbox__stage">
                <img src="${escapeHtml(list[index].url)}" alt="Изображение обращения" class="admin-lightbox__image">
                ${list.length > 1 ? `<span class="admin-lightbox__counter">${index + 1} / ${list.length}</span>` : ''}
            </div>
        `;

        host.appendChild(viewer);
        this.imageViewer = viewer;
        this._imageViewerOpener = document.activeElement;
        this._imageViewerState = { images: list, index };
        document.body.classList.add('overflow-hidden');

        this._imageViewerBackdropClick = (event) => {
            if (event.target === viewer) this.closeFullScreenImage();
        };
        viewer.addEventListener('click', this._imageViewerBackdropClick);

        this._imageViewerKeydown = (event) => {
            if (event.key === 'Escape') this.closeFullScreenImage();
            if (event.key === 'ArrowLeft') this.stepFullScreenImage(-1);
            if (event.key === 'ArrowRight') this.stepFullScreenImage(1);
        };
        document.addEventListener('keydown', this._imageViewerKeydown);

        setTimeout(() => {
            viewer.classList.add('is-open');
            viewer.focus?.();
        }, 10);
    },

    stepFullScreenImage(direction) {
        const state = this._imageViewerState;
        if (!state || state.images.length < 2) return;
        state.index = (state.index + direction + state.images.length) % state.images.length;
        const image = state.images[state.index];
        const img = this.imageViewer?.querySelector('.admin-lightbox__image');
        if (img) img.src = image.url;
        const counter = this.imageViewer?.querySelector('.admin-lightbox__counter');
        if (counter) counter.textContent = `${state.index + 1} / ${state.images.length}`;
    },

    closeFullScreenImage() {
        const viewer = this.imageViewer;
        if (!viewer) return;
        viewer.classList.remove('is-open');
        setTimeout(() => {
            if (this.imageViewer === viewer) {
                viewer.remove();
                this.imageViewer = null;
            }
            if (!this.userModal && !this.feedbackModal) {
                document.body.classList.remove('overflow-hidden');
            }
            if (this._imageViewerKeydown) {
                document.removeEventListener('keydown', this._imageViewerKeydown);
                this._imageViewerKeydown = null;
            }
            if (this._imageViewerBackdropClick) {
                viewer.removeEventListener('click', this._imageViewerBackdropClick);
                this._imageViewerBackdropClick = null;
            }
            this._imageViewerOpener?.focus?.();
            this._imageViewerOpener = null;
            this._imageViewerState = null;
        }, 160);
    },
};
