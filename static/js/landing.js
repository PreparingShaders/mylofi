/**
 * Landing screen: the public marketing view shown when no live session exists.
 *
 * The showcase data, the per-chapter phone carousels and the public theme
 * switcher live here. Every entry point takes the App instance because the
 * landing root is cached on `app.elements`, while the carousel and theme
 * state stays on this module so it survives re-renders.
 */
import { Theme } from './theme.js';

// Screenshot assets — one primary slide per chapter, plus optional extra
// slides for the chapters that already have several screenshots on disk.
// The phone carousel cross-fades between the slides of the active chapter.
//
// Declared at module scope (not inside render) so the theme-aware helpers
// `imageSrc` / `applyTheme` can read it after a theme toggle fires from
// `handleAction` — a closure over a local `const` inside render would throw
// ReferenceError on every subsequent toggle.
const SHOWCASE_IMAGES = [
    {
        folder: 'nutrition',
        alt: 'Питание',
        slides: [
            { black: '1.webp', white: '1.webp' },
            { black: '2.webp', white: '2.webp' },
            { black: '3.webp', white: '3.webp' },
            { black: '4.webp', white: '4.webp' },
            { black: '5.webp', white: '5.webp' },
        ],
    },
    {
        folder: 'workout',
        alt: 'Тренировки',
        slides: [
            { black: '1.webp', white: '1.webp' },
            { black: '2.webp', white: '2.webp' },
            { black: '3.webp', white: '3.webp' },
            { black: '4.webp', white: '4.webp' },
            { black: '5.webp', white: '5.webp' },
            { black: '6.webp', white: '6.webp' },
        ],
    },
    {
        folder: 'sinergy',
        alt: 'ИИ-Синергия',
        slides: [
            { black: '1.webp', white: '1.webp' },
            { black: '2.webp', white: '2.webp' },
        ],
    },
];

const getChapterSlides = (chapterIndex) => SHOWCASE_IMAGES?.[chapterIndex]?.slides || [];

export const Landing = {
    state: { carousel: {}, theme: { mode: 'system', dark: false } },
    _themeListener: null,
    _carouselListener: null,

    render(app) {
        console.log('[Landing] Rendering landing...');

        /* ============ Landing showcase data (per-chapter phones) ============ */

// Three chapters: nutrition, workouts, and the AI Synergy promo block.
        // The 3rd chapter is a fully-realised section with a live phone
        // carousel served from the sinergy screenshot folder.
        const showcaseChapters = [
            {
                id: 'landing-nutrition',
                index: 0,
                tag: 'ПИТАНИЕ',
                title: 'Разбор еды по фото за секунды',
                text: 'Сфотографируй блюдо — ИИ определит состав, вес порции и КБЖУ, учтёт твой комментарий и оценит качество рациона. Состав правится в пару касаний.',
                points: [
                    'Фото вместо таблиц: калории, белки, жиры и углеводы попадают в дневник автоматически.',
                    'Динамика веса и калорий за неделю и месяц — видно, куда движется рацион.',
                    'Комментарий важнее догадок: уточни состав или скрытое масло — ИИ пересчитает.',
                ],
            },
            {
                id: 'landing-workouts',
                index: 1,
                tag: 'ТРЕНИРОВКИ',
                title: 'Рабочие веса и история — под рукой',
                text: 'Собери тренировку из шаблона или добавь свои упражнения. После сессии ИИ разберёт объём и тоннаж, оценит прогресс и подскажет, когда менять нагрузку.',
                points: [
                    'Журнал подходов: веса, повторы и история без бумажных блокнотов.',
                    'Графики силы и тоннажа за неделю и месяц.',
                    'Понятные выводы по восстановлению и прогрессии нагрузки.',
                ],
            },
            {
                id: 'landing-ai-synergy',
                index: 2,
                tag: 'ИИ-СИНЕРГИЯ',
                title: 'Как питание влияет на твои силовые',
                text: 'ИИ связывает рацион и тренировки: показывает, как нехватка белка или калорий тормозит восстановление и рост силы, и что изменить, чтобы выйти из плато.',
                points: [
                    'Причинно-следственные связи между едой, сном и силовыми.',
                    'Конкретные точки роста без общих советов.',
                    'Сводный разбор питания и тренировок в одном отчёте.',
                ],
            },
        ];

        // Device shell wrapping each chapter's slide stack. aspect-[9/19.5]
        // matches the iPhone 17 Pro Max screen proportions (780x1695 screenshots)
        // so the mockup stays undistorted. Arrows are positioned outside this
        // frame by the chapter markup.
        //
        // The physical body (bezel, Dynamic Island cutout, rounded frame) is
        // ALWAYS graphite-black — it is hardware, not UI. Only the screenshot
        // content inside the screen reacts to the active theme, so the mockup
        // keeps its dark bezel even in light mode.
        const phoneFrame = (screenMarkup) => `
    <div class="landing-phone-frame mx-auto w-[280px] sm:w-[300px]">
        <div class="relative w-full aspect-[9/19.5] rounded-[33px] bg-zinc-950 overflow-hidden border border-black/80 shadow-[0_20px_50px_-10px_rgba(0,0,0,0.6)]">
            <!-- Dynamic Island cutout -->
            <div class="absolute top-2 left-1/2 -translate-x-1/2 w-24 h-5 bg-zinc-950 rounded-full z-30 pointer-events-none border border-black/80"></div>
            ${screenMarkup}
        </div>
    </div>
`;

        // Chapter copy. Each chapter renders its own independent phone block
        // alongside the text in a two-column flex layout: the text and the
        // phone sit side by side on desktop (md:flex-row) and stack vertically
        // on mobile (flex-col). Odd-indexed chapters mirror the order on
        // desktop via md:order-last so the phone leads left on those blocks,
        // creating the Zig-Zag pattern. Arrows sit outside the phone frame so
        // they never overlap the screen.
        const chapterBlock = (chapter) => {
            const chapterIndex = chapter.index;
            const slides = showcaseSlides(chapterIndex);
            const totalSlides = getChapterSlides(chapterIndex).length;
            const hasMultiple = totalSlides > 1;

            const dots = hasMultiple
                ? Array.from({ length: totalSlides }, (_, i) => `
                    <button data-action="chapter-carousel-dot" data-chapter="${chapterIndex}" data-slide="${i}"
                            class="landing-carousel-dot h-1.5 w-1.5 rounded-full bg-surface-400/70 dark:bg-zinc-600/70 transition-all duration-200 hover:bg-lime-400/80 ${i === 0 ? 'opacity-100' : 'opacity-60'}"
                            aria-label="Скриншот ${i + 1} из ${totalSlides}"></button>
                `).join('')
                : '';

            const isMirrored = chapter.index % 2 === 1;

            return `
        <div id="${chapter.id}" data-chapter-index="${chapter.index}"
             class="landing-chapter scroll-mt-20 flex flex-col md:flex-row items-center gap-12 lg:gap-20 py-8 md:py-12">
            <div class="${isMirrored ? 'md:order-last ' : ''}max-w-xl w-full text-left">
                     <span class="mb-4 inline-flex items-center gap-1.5 self-start rounded-full border border-lime-500/20 bg-lime-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-lime-700 dark:text-lime-400">
                        <span class="h-1.5 w-1.5 rounded-full bg-lime-400"></span>
                        ${chapter.tag}
                    </span>
                    <h3 class="mb-4 text-2xl font-bold leading-tight tracking-tight text-surface-900 dark:text-zinc-100 sm:text-3xl">
                        ${chapter.title}
                    </h3>
                    <p class="mb-6 text-sm leading-relaxed text-surface-600 dark:text-zinc-400 sm:text-base">
                        ${chapter.text}
                    </p>
                    <ul class="space-y-2.5">
                        ${chapter.points.map(point => `
                            <li class="flex items-start gap-2.5 text-sm text-surface-500 dark:text-zinc-300">
                                <svg class="mt-0.5 h-4 w-4 flex-shrink-0 text-lime-400" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"></path></svg>
                                <span>${point}</span>
                            </li>
                        `).join('')}
                    </ul>
                </div>

                <div class="w-full flex justify-center">
                    <div class="relative inline-block">
                        ${phoneFrame(`
                            <div class="absolute inset-0" data-chapter-slides="${chapter.index}">
                                ${slides}
                            </div>
                        `)}
                        ${hasMultiple ? `
                        <!-- Navigation arrows, positioned strictly outside the phone frame -->
                        <button data-action="chapter-carousel-prev" data-chapter="${chapter.index}" aria-label="Предыдущий скриншот"
                                class="landing-carousel-arrow chapter-carousel-prev absolute -left-10 sm:-left-12 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full flex items-center justify-center text-surface-900/90 dark:text-zinc-100/90 hover:text-lime-400 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"></path></svg>
                        </button>
                        <button data-action="chapter-carousel-next" data-chapter="${chapter.index}" aria-label="Следующий скриншот"
                                class="landing-carousel-arrow chapter-carousel-next absolute -right-10 sm:-right-12 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full flex items-center justify-center text-surface-900/90 dark:text-zinc-100/90 hover:text-lime-400 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                            <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"></path></svg>
                        </button>
                        <!-- Pagination dots, below the phone frame -->
                        <div class="landing-carousel-dots absolute -bottom-3 left-0 right-0 flex justify-center pointer-events-none">
                            <div class="flex items-center justify-center gap-1.5">
                                ${dots}
                            </div>
                        </div>
                        ` : ''}
                    </div>
                </div>
            </div>
            `;
        };

        // Renders the slide stack for a chapter's phone frame. Each slide is
        // absolutely positioned so the cross-fade is a pure opacity toggle.
        // Paths are theme-aware: they are rewritten by imageSrc() so the
        // carousel always serves the Black or White screenshot set.
        const showcaseSlides = (chapterIndex) => {
            const chapter = SHOWCASE_IMAGES[chapterIndex];
            if (!chapter) return '';
            const slides = getChapterSlides(chapterIndex);
            return slides.map((slide, i) => `
                <img data-chapter="${chapterIndex}" data-slide="${i}" src="${this.imageSrc(chapter.folder, slide)}" alt="${chapter.alt}"
                     class="landing-showcase-screen absolute inset-0 w-full h-full object-contain transition-opacity duration-500 ease-in-out ${i === 0 ? 'opacity-100' : 'opacity-0 pointer-events-none'}"
                     ${i === 0 ? '' : 'aria-hidden="true"'} />
            `).join('');
        };

        app.elements.screens.landing.innerHTML = `
            <div class="landing-page h-full w-full overflow-y-auto overflow-x-hidden">
                <div class="relative min-h-full flex flex-col text-surface-900 dark:text-zinc-100 font-sans">
                    <!-- Ambient glow blobs -->
                    <div class="absolute -top-20 -left-24 w-80 h-80 bg-gradient-to-br from-lime-500 to-emerald-600 opacity-[0.04] dark:opacity-[0.08] landing-glow rounded-full pointer-events-none"></div>
                    <div class="absolute -bottom-20 -right-24 w-80 h-80 bg-gradient-to-tl from-lime-400 to-emerald-600 opacity-[0.04] dark:opacity-[0.06] landing-glow rounded-full pointer-events-none"></div>

                    <!-- Sticky header -->
                    <header class="sticky top-0 z-40 border-b border-surface-200 dark:border-zinc-800/60 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md">
                        <div class="max-w-5xl mx-auto w-full px-6">
                            <div class="flex items-center justify-between h-16">
                                <div class="flex items-center gap-3">
                                    <div class="relative flex items-center justify-center w-10 h-10 rounded-xl bg-lime-500/10 border border-lime-500/20 shadow-[0_0_20px_rgba(132,204,22,0.18)]">
                                        <svg class="w-5 h-5 text-lime-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8.4C11.2 7.3 9.8 6.9 8.6 7.4C6.4 8.2 4.9 10.2 4.9 12.6C4.9 16.4 7.4 19.7 10.2 20.3C11 20.5 11.8 20.2 12 19.6C12.2 20.2 13 20.5 13.8 20.3C16.6 19.7 19.1 16.4 19.1 12.6C19.1 10.2 17.6 8.2 15.4 7.4C14.2 6.9 12.8 7.3 12 8.4Z"></path>
                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8.4C12 7.3 12.1 6.3 12.3 5.5"></path>
                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12.4 5.7C12.9 4.1 14.6 3.2 16.3 3.6C15.9 5.2 14.5 6.3 12.9 6.2Z"></path>
                                        </svg>
                                        <div class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-lime-500 animate-pulse-lime shadow-lg shadow-lime-500/50"></div>
                                    </div>
                                    <span class="text-lg sm:text-xl font-bold text-surface-900 dark:text-zinc-100">MyLofi.live</span>
                                </div>

                                <!-- Desktop navigation -->
                                <div class="hidden md:flex items-center gap-3">
                                    <nav class="flex items-center gap-1 mr-2">
                                        <a href="#landing-nutrition" class="px-3 py-2 text-sm font-medium text-surface-600 dark:text-zinc-400 hover:text-surface-900 dark:hover:text-zinc-100 transition-colors">Питание</a>
                                        <a href="#landing-workouts" class="px-3 py-2 text-sm font-medium text-surface-600 dark:text-zinc-400 hover:text-surface-900 dark:hover:text-zinc-100 transition-colors">Тренировки</a>
                                        <a href="#landing-ai-synergy" class="px-3 py-2 text-sm font-medium text-surface-600 dark:text-zinc-400 hover:text-surface-900 dark:hover:text-zinc-100 transition-colors">ИИ-Синергия</a>
                                    </nav>
                                    <!-- Public theme switcher (Light / Dark / System) -->
                                    <div id="landing-theme" class="flex items-center gap-1 p-1 rounded-xl bg-surface-100 dark:bg-zinc-800/60 border border-surface-200 dark:border-white/5">
                                        <button type="button" data-action="set-theme" data-theme="light" data-landing-theme-btn aria-label="Светлая тема" class="landing-theme-btn w-8 h-8 flex items-center justify-center rounded-lg transition-all">
                                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
                                        </button>
                                        <button type="button" data-action="set-theme" data-theme="dark" data-landing-theme-btn aria-label="Тёмная тема" class="landing-theme-btn w-8 h-8 flex items-center justify-center rounded-lg transition-all">
                                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
                                        </button>
                                        <button type="button" data-action="set-theme" data-theme="system" data-landing-theme-btn aria-label="Системная тема" class="landing-theme-btn w-8 h-8 flex items-center justify-center rounded-lg transition-all">
                                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                                        </button>
                                    </div>
                                    <button data-action="open-feedback-modal" data-category="question"
                                            class="px-4 py-2.5 rounded-xl text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-lime-500 dark:hover:text-lime-400 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-all">
                                        Обратная связь
                                    </button>
                                    <button data-action="show-auth" class="px-5 py-2.5 rounded-xl border border-surface-200 dark:border-zinc-800 text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-surface-900 dark:hover:text-zinc-100 hover:border-surface-300 dark:hover:border-zinc-700 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-all">
                                        Войти
                                    </button>
                                    <button data-action="show-register" class="px-5 py-2.5 rounded-xl bg-lime-500 text-zinc-950 text-sm font-semibold shadow-[0_0_20px_rgba(132,204,22,0.25)] hover:bg-lime-400 transition-all btn-press">
                                        Начать
                                    </button>
                                </div>

                                <!-- Mobile hamburger -->
                                <button data-action="toggle-landing-menu" aria-label="Открыть меню" aria-expanded="false" class="md:hidden w-10 h-10 flex items-center justify-center rounded-xl border border-surface-200 dark:border-zinc-800 text-surface-500 dark:text-zinc-300 hover:text-lime-400 hover:border-surface-300 dark:hover:border-zinc-700 transition-colors">
                                    <svg class="landing-menu-icon-bars w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16M4 12h16M4 17h16"></path>
                                    </svg>
                                    <svg class="landing-menu-icon-close w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"></path>
                                    </svg>
                                </button>
                            </div>
                        </div>
                    </header>

                    <!-- Mobile menu overlay -->
                    <div data-landing-menu class="md:hidden">
                        <div data-landing-menu-backdrop data-action="close-landing-menu" class="landing-menu-backdrop fixed inset-0 z-40 bg-surface-50/70 dark:bg-zinc-950/70 backdrop-blur-sm"></div>
                        <div data-landing-menu-panel class="landing-menu fixed left-0 right-0 top-0 z-50 pt-safe-top bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl border-b border-surface-200 dark:border-zinc-800 shadow-xl dark:shadow-[0_20px_40px_-20px_rgba(0,0,0,0.9)]">
                            <div class="flex items-center justify-between h-16 px-6">
                                <span class="text-lg font-bold text-surface-900 dark:text-zinc-100">MyLofi.live</span>
                                <button data-action="close-landing-menu" aria-label="Закрыть меню" class="w-10 h-10 flex items-center justify-center rounded-xl border border-surface-200 dark:border-zinc-800 text-surface-500 dark:text-zinc-300 hover:text-lime-400 hover:border-surface-300 dark:hover:border-zinc-700 transition-colors">
                                    <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"></path>
                                    </svg>
                                </button>
                            </div>
                            <nav class="px-6 pb-6 flex flex-col gap-1">
                                <a data-action="close-landing-menu" href="#landing-nutrition" class="px-4 py-3 rounded-xl text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-surface-900 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-colors">Питание</a>
                                <a data-action="close-landing-menu" href="#landing-workouts" class="px-4 py-3 rounded-xl text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-surface-900 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-colors">Тренировки</a>
                                <a data-action="close-landing-menu" href="#landing-ai-synergy" class="px-4 py-3 rounded-xl text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-surface-900 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-colors">ИИ-Синергия</a>
                                <button data-action="open-feedback-modal" data-category="question"
                                        class="px-4 py-3 rounded-xl text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-lime-500 dark:hover:text-lime-400 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-colors text-left w-full">
                                    Обратная связь
                                </button>
                                <div class="flex items-center justify-between gap-3 px-1 py-2">
                                    <span class="text-xs font-semibold uppercase tracking-wider text-surface-400 dark:text-zinc-500">Тема</span>
                                    <div id="landing-theme-mobile" class="flex items-center gap-1 p-1 rounded-xl bg-surface-100 dark:bg-zinc-800/60 border border-surface-200 dark:border-white/5">
                                        <button type="button" data-action="set-theme" data-theme="light" data-landing-theme-btn aria-label="Светлая тема" class="landing-theme-btn w-8 h-8 flex items-center justify-center rounded-lg transition-all">
                                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
                                        </button>
                                        <button type="button" data-action="set-theme" data-theme="dark" data-landing-theme-btn aria-label="Тёмная тема" class="landing-theme-btn w-8 h-8 flex items-center justify-center rounded-lg transition-all">
                                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
                                        </button>
                                        <button type="button" data-action="set-theme" data-theme="system" data-landing-theme-btn aria-label="Системная тема" class="landing-theme-btn w-8 h-8 flex items-center justify-center rounded-lg transition-all">
                                            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                                        </button>
                                    </div>
                                </div>
                                <div class="h-px bg-surface-200 dark:bg-zinc-800 my-3"></div>
                                <button data-action="show-auth" class="w-full px-4 py-3 rounded-xl border border-surface-200 dark:border-zinc-800 text-sm font-medium text-surface-500 dark:text-zinc-300 hover:text-surface-900 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-colors">
                                    Войти
                                </button>
                                <button data-action="show-register" class="w-full px-4 py-3 rounded-xl bg-lime-500 text-zinc-950 text-sm font-semibold shadow-[0_0_20px_rgba(132,204,22,0.25)] hover:bg-lime-400 transition-all btn-press">
                                    Начать
                                </button>
                            </nav>
                        </div>
                    </div>

                    <!-- Page body -->
                    <div class="relative z-10 flex-1 w-full">

                        <!-- Hero -->
                        <section class="max-w-5xl mx-auto w-full px-6 pt-16 pb-20 sm:pt-24 sm:pb-24 flex flex-col items-center text-center">
                            <span class="text-xs font-semibold text-lime-700 dark:text-lime-400 uppercase tracking-wider bg-lime-500/10 border border-lime-500/20 px-3 py-1 rounded-full mb-8">
                                Питание и тренировки в одной системе
                            </span>

                            <h1 class="text-3xl sm:text-4xl lg:text-5xl font-bold text-surface-900 dark:text-zinc-100 tracking-tight leading-tight mb-6 max-w-3xl">
                                Питание и тренировки в цифрах, а не в догадках
                            </h1>

                            <p class="text-sm sm:text-base text-surface-600 dark:text-zinc-400 leading-relaxed max-w-2xl mb-10">
                                Сфотографируй еду — ИИ разберёт состав и КБЖУ. Записывай рабочие веса и смотри динамику. Без ручного подсчёта и таблиц.
                            </p>

                            <div class="flex flex-col sm:flex-row gap-4">
                                <button data-action="show-register" class="px-6 sm:px-8 py-3.5 rounded-xl bg-lime-500 text-zinc-950 font-semibold shadow-[0_0_20px_rgba(132,204,22,0.25)] hover:bg-lime-400 transition-all btn-press">
                                    Начать использовать
                                </button>
                                <button data-action="show-auth" class="px-6 sm:px-8 py-3.5 rounded-xl border border-surface-200 dark:border-zinc-800 text-surface-300 dark:text-zinc-200 font-medium hover:bg-surface-100 dark:bg-zinc-900 hover:border-surface-300 dark:hover:border-zinc-700 transition-all btn-press">
                                    Уже есть аккаунт
                                </button>
                            </div>
                        </section>

                        <!-- How it works: three text-only steps -->
                        <section class="max-w-5xl mx-auto w-full px-6 pb-8 sm:pb-12">
                            <div class="text-center mb-16 sm:mb-20">
                                <span class="mb-4 inline-block rounded-full border border-lime-500/20 bg-lime-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-lime-700 dark:text-lime-400">
                                    Как это работает
                                </span>
                                <h2 class="mx-auto max-w-2xl text-2xl font-bold leading-tight tracking-tight text-surface-900 dark:text-zinc-100 sm:text-3xl lg:text-4xl">
                                    Три шага от фото до понятной картины
                                </h2>
                                <p class="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-surface-600 dark:text-zinc-400 sm:text-base">
                                    Ничего лишнего: загрузка, автоматический разбор, наглядная динамика.
                                </p>
                            </div>
                            <div class="landing-steps grid sm:grid-cols-3 gap-6">
                                <div>
                                    <div class="text-2xl font-bold text-lime-500 mb-2">01</div>
                                    <h3 class="font-semibold text-surface-900 dark:text-zinc-100 mb-1">Сфотографируй приём пищи</h3>
                                    <p class="text-sm text-surface-500 dark:text-zinc-400">камера или галерея.</p>
                                </div>
                                <div>
                                    <div class="text-2xl font-bold text-lime-500 mb-2">02</div>
                                    <h3 class="font-semibold text-surface-900 dark:text-zinc-100 mb-1">ИИ считает КБЖУ и белок</h3>
                                    <p class="text-sm text-surface-500 dark:text-zinc-400">с поправкой на твой комментарий.</p>
                                </div>
                                <div>
                                    <div class="text-2xl font-bold text-lime-500 mb-2">03</div>
                                    <h3 class="font-semibold text-surface-900 dark:text-zinc-100 mb-1">Смотри динамику</h3>
                                    <p class="text-sm text-surface-500 dark:text-zinc-400">вес, калории, силовые и выводы.</p>
                                </div>
                            </div>
                        </section>

                        <!-- Zig-Zag two-column showcase: text and phone alternate per chapter -->
                        <section class="relative max-w-6xl mx-auto w-full px-6 space-y-16 md:space-y-24">
                            <div class="text-center mb-16 sm:mb-20">
                                <span class="mb-4 inline-block rounded-full border border-lime-500/20 bg-lime-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-lime-700 dark:text-lime-400">
                                    Возможности
                                </span>
                                <h2 class="mx-auto max-w-2xl text-2xl font-bold leading-tight tracking-tight text-surface-900 dark:text-zinc-100 sm:text-3xl lg:text-4xl">
                                    Что внутри
                                </h2>
                                <p class="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-surface-600 dark:text-zinc-400 sm:text-base">
                                    Три инструмента, которые работают вместе.
                                </p>
                            </div>

                            ${showcaseChapters.map(chapterBlock).join('')}
                        </section>

                        <!-- Final CTA -->
                        <section class="max-w-5xl mx-auto w-full px-6 py-16 sm:py-20">
                            <div class="landing-glass rounded-3xl p-8 sm:p-12 text-center shadow-sm dark:shadow-none">
                                <h2 class="text-2xl sm:text-3xl font-bold text-surface-900 dark:text-zinc-100 tracking-tight mb-3 max-w-2xl mx-auto">
                                    Начни с одного приёма пищи
                                </h2>
                                <p class="text-sm sm:text-base text-surface-600 dark:text-zinc-400 leading-relaxed max-w-xl mx-auto mb-8">
                                    Один аккаунт — дневник питания, журнал тренировок и ИИ-анализ, работающие вместе.
                                </p>
                                <button data-action="show-register" class="px-6 sm:px-8 py-3.5 rounded-xl bg-lime-500 text-zinc-950 font-semibold shadow-[0_0_20px_rgba(132,204,22,0.25)] hover:bg-lime-400 transition-all btn-press">
                                    Начать использовать
                                </button>
                            </div>
                        </section>
                    </div>

                    <!-- Footer -->
                    <footer class="relative z-10 text-center py-6 px-6 text-xs text-surface-600 dark:text-zinc-500">
                        <div class="flex flex-col sm:flex-row items-center justify-center gap-4">
                            <span>© mylofi.live</span>
                            <button data-action="open-feedback-modal" data-category="question"
                                    class="text-surface-400 dark:text-zinc-600 hover:text-lime-500 dark:hover:text-lime-400 transition-colors font-medium text-xs">
                                Обратная связь
                            </button>
                        </div>
                    </footer>
                </div>
            </div>
        `;

        this.initShowcase(app);
        this.initTheme(app);
    },

    /**
     * Theme-aware screenshot paths for the landing carousels.
     *
     * The phone mockups are exported twice: a dark-graphite set under
     * static/images/Black/<folder>/... and a light one under
     * static/images/White/<folder>/.... The source of truth for the active
     * theme is the `dark` class on <html> (kept in sync by Theme.apply()),
     * so we read it directly from the DOM instead of trusting a cached flag.
     */
    imageSrc(folder, slide) {
        const dark = document.documentElement.classList.contains('dark');
        const set = dark ? 'Black' : 'White';
        const filename = slide && typeof slide === 'object'
            ? (dark ? slide.black : slide.white)
            : slide;
        return `/static/images/${set}/${folder}/${filename}`;
    },

    /**
     * Re-writes every landing carousel <img> src to match the current theme
     * and refreshes the theme-switcher highlight. Safe to call repeatedly.
     */
    applyTheme(app) {
        const root = app.elements.screens.landing;
        if (!root) return;

        const dark = document.documentElement.classList.contains('dark');
        this.state.theme = { mode: Theme.getMode(), dark };

        root.querySelectorAll('img.landing-showcase-screen').forEach(img => {
            const ci = Number(img.dataset.chapter);
            const chapter = SHOWCASE_IMAGES[ci];
            if (!chapter) return;
            const slide = chapter.slides[Number(img.dataset.slide)];
            if (!slide) return;
            img.src = this.imageSrc(chapter.folder, slide);
        });

        this.updateControls(Theme.getMode());
    },

    /**
     * Initialise the public theme switcher rendered inside the landing header:
     * sync the active highlight, and listen for theme changes (manual toggle
     * or system change routed through Theme) so the screenshots flip too.
     */
    initTheme(app) {
        this.applyTheme(app);

        if (!this._themeListener) {
            const handler = () => this.applyTheme(app);
            this._themeListener = handler;
            document.addEventListener('themechange', handler);
        }
    },

    updateControls(mode) {
        document.querySelectorAll('[data-landing-theme-btn]').forEach(btn => {
            const isActive = btn.dataset.theme === mode;
            btn.classList.toggle('landing-theme-btn-active', isActive);
            btn.classList.toggle('bg-surface-200', isActive);
            btn.classList.toggle('dark:bg-zinc-800', isActive);
            btn.classList.toggle('text-surface-900', isActive);
            btn.classList.toggle('dark:text-zinc-100', isActive);
            btn.classList.toggle('shadow-sm', isActive);
            btn.classList.toggle('text-surface-400', !isActive);
            btn.classList.toggle('dark:text-zinc-500', !isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });
    },

    /**
     * Landing showcase: every chapter owns an independent phone with its own
     * slide carousel (prev/next arrows and pagination dots). Each chapter's
     * controls are scoped via `data-chapter` so flipping slides in one chapter
     * never affects another. A single delegated listener on the landing root
     * keeps the handlers working across re-renders without re-binding.
     */
    initShowcase(app) {
        if (this._carouselListener && app.elements.screens.landing) {
            app.elements.screens.landing.removeEventListener('click', this._carouselListener);
            this._carouselListener = null;
        }

        const root = app.elements.screens.landing;
        if (!root) return;

        // Per-chapter slide index, persisted across re-renders so a manual flip
        // survives a re-render.
        if (!this.state.carousel) this.state.carousel = {};

        const getSlidesFor = (chapterIndex) =>
            Array.from(root.querySelectorAll(`[data-chapter="${chapterIndex}"][data-slide]`));

        const updateCarouselSlide = (chapterIndex, slideIndex) => {
            // The array length is the single source of truth for every bound
            // below, so the carousel can never outrun the available slides.
            const totalSlides = getChapterSlides(chapterIndex).length;
            if (!totalSlides) return;

            const domSlides = getSlidesFor(chapterIndex);
            let idx = Number(slideIndex);
            if (!Number.isFinite(idx)) idx = 0;
            // Clamp to the real slide count so we never land on an index with
            // no <img> behind it (which would render a blank phone screen).
            // totalSlides - 1 is the last valid index.
            idx = Math.max(0, Math.min(totalSlides - 1, idx));

            this.state.carousel[chapterIndex] = idx;

            domSlides.forEach(slide => {
                const active = Number(slide.dataset.slide) === idx;
                slide.classList.toggle('opacity-100', active);
                slide.classList.toggle('opacity-0', !active);
                slide.classList.toggle('pointer-events-none', !active);
                slide.classList.toggle('is-active', active);
                if (active) slide.removeAttribute('aria-hidden');
                else slide.setAttribute('aria-hidden', 'true');
            });

            // Sync the pagination dots' active highlight to the current slide.
            // The number of dots was rendered from totalSlides at render time,
            // so here we only flip the highlight per dot.
            const dots = Array.from(root.querySelectorAll(`.landing-carousel-dot[data-chapter="${chapterIndex}"]`));
            dots.forEach((dot, i) => {
                const active = i === idx;
                dot.classList.toggle('is-active-dot', active);
                dot.setAttribute('aria-pressed', String(active));
            });

            const prevBtn = root.querySelector(`.landing-carousel-arrow[data-action="chapter-carousel-prev"][data-chapter="${chapterIndex}"]`);
            const nextBtn = root.querySelector(`.landing-carousel-arrow[data-action="chapter-carousel-next"][data-chapter="${chapterIndex}"]`);
            if (prevBtn) prevBtn.disabled = idx === 0;
            if (nextBtn) nextBtn.disabled = idx >= totalSlides - 1;
        };

        const carouselListener = (e) => {
            const prevBtn = e.target.closest('[data-action="chapter-carousel-prev"]');
            const nextBtn = e.target.closest('[data-action="chapter-carousel-next"]');
            const dotBtn = e.target.closest('[data-action="chapter-carousel-dot"]');
            if (prevBtn) {
                e.preventDefault();
                const ci = Number(prevBtn.dataset.chapter);
                const current = this.state.carousel[ci] || 0;
                if (current > 0) updateCarouselSlide(ci, current - 1);
            } else if (nextBtn) {
                e.preventDefault();
                const ci = Number(nextBtn.dataset.chapter);
                const totalSlides = getChapterSlides(ci).length;
                const current = this.state.carousel[ci] || 0;
                if (current < totalSlides - 1) updateCarouselSlide(ci, current + 1);
            } else if (dotBtn) {
                e.preventDefault();
                const ci = Number(dotBtn.dataset.chapter);
                const si = Number(dotBtn.dataset.slide);
                updateCarouselSlide(ci, si);
            }
        };

        root.addEventListener('click', carouselListener);
        this._carouselListener = carouselListener;

        // Initialise every chapter's carousel at slide 0.
        Array.from(root.querySelectorAll('[data-chapter-index]')).forEach(chapterEl => {
            const ci = Number(chapterEl.dataset.chapterIndex);
            if (root.querySelector(`.landing-carousel-arrow[data-chapter="${ci}"]`)) {
                this.state.carousel[ci] = 0;
                updateCarouselSlide(ci, 0);
            }
        });
    },

    toggleMenu(app, force) {
        const root = app.elements.screens.landing;
        if (!root) return;
        const toggleBtn = root.querySelector('[data-action="toggle-landing-menu"]');
        const backdrop = root.querySelector('[data-landing-menu-backdrop]');
        const panel = root.querySelector('[data-landing-menu-panel]');
        if (!toggleBtn || !backdrop || !panel) return;

        const isOpen = force ?? !panel.classList.contains('is-open');
        panel.classList.toggle('is-open', isOpen);
        backdrop.classList.toggle('is-open', isOpen);
        toggleBtn.classList.toggle('is-open', isOpen);
        toggleBtn.setAttribute('aria-expanded', String(isOpen));
    },

    /**
     * Detach the delegated listeners from the landing root. Called from
     * App.destroy(); the showcase markup itself is discarded with the app.
     */
    destroy(app) {
        if (this._themeListener) {
            document.removeEventListener('themechange', this._themeListener);
            this._themeListener = null;
        }
        if (this._carouselListener && app.elements.screens.landing) {
            app.elements.screens.landing.removeEventListener('click', this._carouselListener);
            this._carouselListener = null;
        }
    },
};
