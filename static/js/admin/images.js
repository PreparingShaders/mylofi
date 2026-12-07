/**
 * Admin image viewer: the full-screen overlay with prev/next navigation.
 *
 * Methods are mixed into the `Admin` singleton.
 */

export const imageMethods = {
    openFullScreenImage(url, images) {
        const host = document.getElementById('modals') || document.body;

        const backdrop = document.createElement('div');
        backdrop.className = 'fixed inset-0 z-50 bg-black/90 opacity-0 transition-opacity duration-200 pointer-events-auto';

        const panel = document.createElement('div');
        panel.className = 'fixed inset-0 z-[60] flex items-center justify-center pointer-events-auto';
        panel.style.maxWidth = '100%';
        panel.style.maxHeight = '100%';

        let currentIndex = images.findIndex(img => img.url === url);
        if (currentIndex === -1) currentIndex = 0;

        panel.innerHTML = `
            <button data-action="close-fullscreen-image" class="absolute top-4 right-4 z-10 min-w-[44px] min-h-[44px] p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center justify-center" aria-label="Закрыть">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
            </button>
            ${images.length > 1 ? `
            <button data-action="prev-fullscreen-image" class="absolute left-4 z-10 min-w-[44px] min-h-[44px] p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center justify-center" aria-label="Предыдущее">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
            </button>
            <button data-action="next-fullscreen-image" class="absolute right-4 z-10 min-w-[44px] min-h-[44px] p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors flex items-center justify-center" aria-label="Следующее">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path></svg>
            </button>
            ` : ''}
            <img src="${url}" alt="Fullscreen image" class="max-w-[90vw] max-h-[90vh] object-contain">
        `;

        backdrop.appendChild(panel);
        host.appendChild(backdrop);

        document.body.classList.add('overflow-hidden');

        const closeFn = () => {
            backdrop.classList.add('opacity-0');
            setTimeout(() => backdrop.remove(), 200);
            document.body.classList.remove('overflow-hidden');
            backdrop.removeEventListener('click', backdropClickFn);
            document.removeEventListener('keydown', keydownFn);
        };

        const backdropClickFn = (e) => {
            if (e.target === backdrop) closeFn();
        };
        backdrop.addEventListener('click', backdropClickFn);

        const keydownFn = (e) => {
            if (e.key === 'Escape') closeFn();
            if (e.key === 'ArrowLeft' && images.length > 1) showImage((currentIndex - 1 + images.length) % images.length);
            if (e.key === 'ArrowRight' && images.length > 1) showImage((currentIndex + 1) % images.length);
        };
        document.addEventListener('keydown', keydownFn);

        const showImage = (index) => {
            const img = panel.querySelector('img');
            if (img) {
                img.src = images[index].url;
            }
            currentIndex = index;
        };

        // Add click handlers for nav buttons
        const prevBtn = panel.querySelector('[data-action="prev-fullscreen-image"]');
        const nextBtn = panel.querySelector('[data-action="next-fullscreen-image"]');
        if (prevBtn) prevBtn.addEventListener('click', () => showImage((currentIndex - 1 + images.length) % images.length));
        if (nextBtn) nextBtn.addEventListener('click', () => showImage((currentIndex + 1) % images.length));

        setTimeout(() => backdrop.classList.remove('opacity-0'), 10);
    },
};
