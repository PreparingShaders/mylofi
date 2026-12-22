/**
 * Landing screen: the public marketing view shown when no live session exists.
 *
 * The showcase data, the per-chapter phone carousels, the public theme
 * switcher and the landing scroll-reveal / motion layer live here. Every
 * entry point takes the App instance because the landing root is cached on
 * `app.elements`, while the carousel, theme and motion state stays on this
 * module so it survives re-renders.
 */
import { Theme } from './theme.js';

// Screenshot assets — three (or four for workouts) slides per chapter.
// Paths are theme-aware: `imageSrc` rewrites them to the Black or White set.
// `alt` is meaningful per slide so the carousel reads as real product screens.
const SHOWCASE_IMAGES = [
    {
        folder: 'nutrition',
        alt: 'Дневник питания MyLofi',
        slides: [
            { black: '1.webp', white: '1.webp', alt: 'Дневник питания: кольцо калорий и БЖУ, итоги дня и ИИ-Синергия' },
            { black: '2.webp', white: '2.webp', alt: 'Карточка блюда: фото, КБЖУ и вердикт ИИ-нутрициолога' },
            { black: '3.webp', white: '3.webp', alt: 'Итог дня от ИИ: оценка 8.8 из 10, что получилось и план на завтра' },
        ],
    },
    {
        folder: 'workout',
        alt: 'Дневник тренировок MyLofi',
        slides: [
            { black: '1.webp', white: '1.webp', alt: 'Тренировки: дневник недели, тоннаж и шаблоны' },
            { black: '2.webp', white: '2.webp', alt: 'Активная тренировка: подходы, вес, повторы, RPE и таймер отдыха' },
            { black: '3.webp', white: '3.webp', alt: 'Прогресс: график тоннажа за неделю и личные рекорды' },
            { black: '4.webp', white: '4.webp', alt: 'ИИ-разбор тренировки: оценка 8.6 из 10, нагрузка по группам и рекомендации' },
        ],
    },
    {
        folder: 'sinergy',
        alt: 'ИИ-Синергия MyLofi',
        slides: [
            { black: '1.webp', white: '1.webp', alt: 'ИИ-Синергия: отчёт за 7 дней с оценкой 8.6 из 10 и ключевыми выводами' },
            { black: '2.webp', white: '2.webp', alt: 'ИИ-Синергия: точки роста, факторы риска и рекомендации' },
            { black: '3.webp', white: '3.webp', alt: 'ИИ-Синергия: отчёт за 30 дней с динамикой веса и силовых' },
        ],
    },
];

// Hero phone uses the best nutrition day screenshot (same asset as slide 1).
const HERO_IMAGE = {
    folder: 'nutrition',
    slide: SHOWCASE_IMAGES[0].slides[0],
    alt: 'Экран питания в MyLofi: кольцо калорий, БЖУ и ИИ-Синергия',
};

const showcaseChapters = [
    {
        id: 'landing-nutrition',
        index: 0,
        tag: 'ПИТАНИЕ',
        title: 'Фото блюда — и КБЖУ уже в дневнике',
        text: 'На фото блюда ИИ распознаёт состав, оценивает порцию и считает калории с белками, жирами и углеводами. Состав можно уточнить комментарием или поправить в пару касаний.',
        points: [
            'Калории, БЖУ и клетчатка — автоматически, без ручного поиска продуктов.',
            'Вердикт ИИ-нутрициолога: что хорошо, а что стоит поправить.',
            'Дневник по дням, неделям и месяцам с наглядными графиками.',
        ],
        chips: [
            { text: '5 фото в день бесплатно' },
            { text: 'безлимит в PRO' },
        ],
    },
    {
        id: 'landing-workouts',
        index: 1,
        tag: 'ТРЕНИРОВКИ',
        title: 'Рабочие веса, прогресс и история — под рукой',
        text: 'Тренировка собирается из шаблона или каталога упражнений; подходы, вес и повторы записываются по ходу сессии. Приложение посчитает тоннаж, покажет личные рекорды и разберёт тренировку вместе с ИИ.',
        points: [
            'Подходы, повторы, RPE и таймер отдыха в одном экране.',
            'Графики силы и тоннажа: видно, где растёт результат, а где начинается плато.',
            'ИИ-план перед тренировкой и разбор после неё.',
        ],
        chips: [
            { text: 'Шаблоны и свои упражнения' },
            { text: 'Офлайн-режим' },
        ],
    },
    {
        id: 'landing-ai-synergy',
        index: 2,
        tag: 'ИИ-СИНЕРГИЯ',
        title: 'Как еда и сон влияют на силовые',
        text: 'ИИ связывает рацион, тренировки, сон и цель: показывает, где нехватка белка или калорий тормозит восстановление, и подсказывает конкретные шаги, чтобы выйти из плато.',
        points: [
            'Причинно-следственные связи между питанием, сном и силовыми.',
            'Понятные точки роста без общих советов.',
            'Один сводный отчёт за 14, 30 дней или свой период.',
        ],
        badge: 'PRO · доступен',
        plannedNote: 'Возможности PRO:',
        chips: [
            { text: 'Безлимитный ручной пересчёт' },
            { text: 'Полная история отчётов' },
        ],
    },
];

const beforeAfterRows = [
    {
        before: 'Поиск продукта в базе и ручной ввод граммов',
        after: 'Фото блюда → состав, вес и КБЖУ через ИИ',
    },
    {
        before: 'Записи о весах теряются в заметках',
        after: 'Журнал тренировок с весами, повторами и историей',
    },
    {
        before: 'Еда и спорт живут отдельно, выводов нет',
        after: 'ИИ-Синергия показывает, как рацион влияет на силовые',
    },
    {
        before: 'Без интернета данных нет',
        after: 'Офлайн-режим и синхронизация при возвращении сети',
    },
];

const steps = [
    {
        number: '01',
        icon: 'camera',
        title: 'Фото блюда',
        text: 'Камера или галерея. Можно добавить комментарий: «без масла», «двойная порция» — ИИ учтёт детали.',
    },
    {
        number: '02',
        icon: 'sparkles',
        title: 'Разбор от ИИ',
        text: 'Калории, белки, жиры, углеводы и оценка качества блюда. Всё попадает в дневник автоматически.',
    },
    {
        number: '03',
        icon: 'chart',
        title: 'Динамика и выводы',
        text: 'Графики питания, тоннаж и силовые, ИИ-выводы и подсказки, что скорректировать на следующей неделе.',
    },
];

const pricingTiers = [
    {
        id: 'free',
        name: 'Free',
        badge: null,
        description: 'Чтобы попробовать и войти в ритм',
        features: [
            '5 фото блюд в день (лимит обновляется по UTC)',
            'Дневник питания и тренировок',
            'Шаблоны и история тренировок',
            'ИИ-разбор тренировки — 1 раз в 7 дней',
            'Ручной пересчёт ИИ-итога дня — 1 раз в 7 дней',
            'Последние 7 дней ИИ-итогов дня',
        ],
        planNote: null,
        cta: 'register',
    },
    {
        id: 'pro',
        name: 'PRO',
        badge: 'Доступен',
        description: 'Безлимиты и ИИ-Синергия',
        features: [
            'Безлимитные фото блюд',
            'Безлимитный ИИ-разбор тренировок',
            'Безлимитный ручной пересчёт ИИ-итогов',
            'Полная история ИИ-итогов дня',
            'ИИ-Синергия: питание + тренировки',
            'Всё из тарифа Free',
        ],
        planNote: 'PRO уже доступен в приложении — оформить можно через поддержку.',
        cta: 'register',
        ctaLabel: 'Выбрать PRO',
    },
];

const ICONS = {
    camera: `
        <path d="M4 8.5A2.5 2.5 0 016.5 6h1.2l.9-1.5h6.8l.9 1.5h1.2A2.5 2.5 0 0120 8.5v8A2.5 2.5 0 0117.5 19h-11A2.5 2.5 0 014 16.5v-8Z"/>
        <circle cx="12" cy="12.5" r="3.2"/>`,
    sparkles: `
        <path d="M12 3.5l1.4 3.7 3.7 1.4-3.7 1.4L12 13.7l-1.4-3.7L6.9 8.6l3.7-1.4L12 3.5Z"/>
        <path d="M18.5 14l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8.8-2.1Z"/>
        <path d="M5.5 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z"/>`,
    chart: `
        <path d="M4 19h16"/>
        <path d="M6.5 16V9.5"/>
        <path d="M11 16V6.5"/>
        <path d="M15.5 16v-4.5"/>
        <path d="M20 16V8"/>`,
    dumbbell: `
        <path d="M4.2 9.6v4.8"/>
        <path d="M7.6 6.7v10.6"/>
        <path d="M16.4 6.7v10.6"/>
        <path d="M19.8 9.6v4.8"/>
        <path d="M7.6 12h8.8"/>`,
    check: `<path d="M5 13l4 4L19 7"/>`,
    close: `<path d="M6 6l12 12M18 6L6 18"/>`,
    arrowRight: `<path d="M5 12h14M13 6l6 6-6 6"/>`,
    arrowLeft: `<path d="M19 12H5M11 18l-6-6 6-6"/>`,
    feedback: `
        <path d="M4.5 6.5A2.5 2.5 0 017 4h10a2.5 2.5 0 012.5 2.5v7A2.5 2.5 0 0117 16h-4.2L9 19.5V16H7a2.5 2.5 0 01-2.5-2.5v-7Z"/>`,
    shield: `
        <path d="M12 3.5l7 3v5.2c0 4.4-2.8 7.5-7 8.8-4.2-1.3-7-4.4-7-8.8V6.5l7-3Z"/>
        <path d="M9 12.2l2.1 2.1L15.2 10"/>`,
    offline: `
        <path d="M5 12.5a10 10 0 0114 0"/>
        <path d="M8.2 15.7a5.5 5.5 0 017.6 0"/>
        <circle cx="12" cy="19" r="1"/>`,
};

const icon = (name, className = 'h-5 w-5') => `
    <svg class="${className}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>
`;

const getChapterSlides = (chapterIndex) => SHOWCASE_IMAGES?.[chapterIndex]?.slides || [];

const prefersReducedMotion = () =>
    !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export const Landing = {
    state: { carousel: {}, theme: { mode: 'system', dark: false } },
    _themeListener: null,
    _carouselListener: null,
    _revealObserver: null,
    _motion: null,
    _menuReturnFocus: null,

    render(app) {
        console.log('[Landing] Rendering landing...');
        const root = app.elements.screens.landing;
        if (!root) return;

        this._clearReveal();
        this._clearMotion();

        root.innerHTML = `
            <div class="landing-page h-full w-full overflow-y-auto overflow-x-hidden">
                <div class="landing-shell relative min-h-full flex flex-col">
                    <div class="landing-bg" aria-hidden="true">
                        <div class="landing-grid-bg"></div>
                        <div class="landing-orb landing-orb--one"></div>
                        <div class="landing-orb landing-orb--two"></div>
                        <div class="landing-orb landing-orb--three"></div>
                    </div>

                    ${this.renderHeader()}

                    ${this.renderMobileMenu()}

                    <main class="relative z-10 flex-1 w-full">
                        ${this.renderHero()}
                        ${this.renderBeforeAfter()}
                        ${this.renderSteps()}
                        ${this.renderShowcase()}
                        ${this.renderPricing()}
                        ${this.renderFinalCta()}
                    </main>

                    ${this.renderFooter()}
                </div>
            </div>
        `;

        this.initShowcase(app);
        this.initTheme(app);
        this.initReveal(app);
        this.initMotion(app);
    },

    /* ============ Section renderers ============ */

    themeSwitcher(id) {
        const modes = [
            {
                mode: 'light',
                label: 'Светлая тема',
                path: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.36 6.36l-.7-.7M6.34 6.34l-.7-.7m12.72 0l-.7.7M6.34 17.66l-.7.7M16 12a4 4 0 11-8 0 4 4 0 018 0z"/>',
            },
            {
                mode: 'dark',
                label: 'Тёмная тема',
                path: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/>',
            },
            {
                mode: 'system',
                label: 'Системная тема',
                path: '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/>',
            },
        ];
        return `
            <div id="${id}" class="landing-theme-switch flex items-center gap-0.5 p-1 rounded-xl" role="group" aria-label="Тема оформления">
                ${modes.map(({ mode, label, path }) => `
                    <button type="button" data-action="set-theme" data-theme="${mode}" data-landing-theme-btn
                            aria-label="${label}" aria-pressed="false"
                            class="landing-theme-btn w-9 h-9 flex items-center justify-center rounded-lg">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>
                    </button>
                `).join('')}
            </div>
        `;
    },

    renderHeader() {
        const logo = `
            <a href="#landing-hero" class="landing-logo flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500/70" aria-label="MyLofi.live — на главную">
                <span class="landing-logo-mark relative flex items-center justify-center w-10 h-10 rounded-xl">
                    <svg class="w-5 h-5 text-lime-500 dark:text-lime-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8.4C11.2 7.3 9.8 6.9 8.6 7.4C6.4 8.2 4.9 10.2 4.9 12.6C4.9 16.4 7.4 19.7 10.2 20.3C11 20.5 11.8 20.2 12 19.6C12.2 20.2 13 20.5 13.8 20.3C16.6 19.7 19.1 16.4 19.1 12.6C19.1 10.2 17.6 8.2 15.4 7.4C14.2 6.9 12.8 7.3 12 8.4Z"></path>
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 8.4C12 7.3 12.1 6.3 12.3 5.5"></path>
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12.4 5.7C12.9 4.1 14.6 3.2 16.3 3.6C15.9 5.2 14.5 6.3 12.9 6.2Z"></path>
                    </svg>
                    <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-lime-500 animate-pulse-lime shadow-lg shadow-lime-500/50" aria-hidden="true"></span>
                </span>
                <span class="text-lg sm:text-xl font-bold tracking-tight text-surface-900 dark:text-zinc-100">MyLofi.live</span>
            </a>
        `;

        return `
            <header class="landing-header sticky top-0 z-40" data-landing-header>
                <div class="max-w-6xl mx-auto w-full px-5 sm:px-6">
                    <div class="flex items-center justify-between h-16 gap-3">
                        ${logo}

                        <div class="hidden lg:flex items-center gap-2">
                            <nav class="landing-nav flex items-center gap-0.5 mr-1" aria-label="Разделы лендинга">
                                <a href="#landing-nutrition" class="landing-nav__link">Питание</a>
                                <a href="#landing-workouts" class="landing-nav__link">Тренировки</a>
                                <a href="#landing-ai-synergy" class="landing-nav__link">ИИ-Синергия</a>
                                <a href="#landing-pricing" class="landing-nav__link">Тарифы</a>
                            </nav>
                            ${this.themeSwitcher('landing-theme')}
                            <button type="button" data-action="open-feedback-modal" data-category="question" class="landing-btn landing-btn--ghost landing-btn--sm">
                                Обратная связь
                            </button>
                            <button type="button" data-action="show-auth" class="landing-btn landing-btn--secondary landing-btn--sm">
                                Войти
                            </button>
                            <button type="button" data-action="show-register" class="landing-btn landing-btn--primary landing-btn--sm">
                                Начать
                            </button>
                        </div>

                        <button type="button" data-action="toggle-landing-menu" aria-label="Открыть меню" aria-expanded="false" aria-controls="landing-menu-panel"
                                class="landing-menu-toggle lg:hidden w-11 h-11 flex items-center justify-center rounded-xl border border-surface-200 dark:border-zinc-800 text-surface-600 dark:text-zinc-300 hover:text-lime-600 dark:hover:text-lime-400 transition-colors">
                            <svg class="landing-menu-icon-bars w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 7h16M4 12h16M4 17h16"></path>
                            </svg>
                            <svg class="landing-menu-icon-close w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"></path>
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="landing-progress" aria-hidden="true"><div class="landing-progress__bar" data-landing-progress></div></div>
            </header>
        `;
    },

    renderMobileMenu() {
        const linkClass = 'landing-menu__link flex items-center min-h-[48px] px-4 py-3 rounded-xl text-sm font-medium text-surface-600 dark:text-zinc-300 hover:text-surface-900 dark:hover:text-zinc-100 hover:bg-surface-100 dark:hover:bg-zinc-900 transition-colors';
        return `
            <div data-landing-menu class="lg:hidden" aria-hidden="true">
                <div data-landing-menu-backdrop data-action="close-landing-menu" class="landing-menu-backdrop fixed inset-0 z-40" aria-hidden="true"></div>
                <div id="landing-menu-panel" data-landing-menu-panel role="dialog" aria-modal="true" aria-label="Меню" aria-hidden="true"
                     class="landing-menu fixed left-0 right-0 top-0 z-50 pt-safe-top">
                    <div class="flex items-center justify-between h-16 px-5 sm:px-6">
                        <span class="text-lg font-bold text-surface-900 dark:text-zinc-100">MyLofi.live</span>
                        <button type="button" data-action="close-landing-menu" aria-label="Закрыть меню"
                                class="w-11 h-11 flex items-center justify-center rounded-xl border border-surface-200 dark:border-zinc-800 text-surface-500 dark:text-zinc-300 hover:text-lime-600 dark:hover:text-lime-400 transition-colors">
                            ${icon('close', 'w-5 h-5')}
                        </button>
                    </div>
                    <nav class="px-5 sm:px-6 pb-6 flex flex-col gap-1" aria-label="Мобильная навигация">
                        <a data-action="close-landing-menu" href="#landing-nutrition" class="${linkClass}">Питание</a>
                        <a data-action="close-landing-menu" href="#landing-workouts" class="${linkClass}">Тренировки</a>
                        <a data-action="close-landing-menu" href="#landing-ai-synergy" class="${linkClass}">ИИ-Синергия</a>
                        <a data-action="close-landing-menu" href="#landing-pricing" class="${linkClass}">Тарифы</a>
                        <button type="button" data-action="open-feedback-modal" data-category="question" class="${linkClass} w-full text-left">
                            Обратная связь
                        </button>
                        <div class="flex items-center justify-between gap-3 px-1 py-2.5">
                            <span class="text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-zinc-400">Тема</span>
                            ${this.themeSwitcher('landing-theme-mobile')}
                        </div>
                        <div class="h-px bg-surface-200 dark:bg-zinc-800 my-2"></div>
                        <button type="button" data-action="show-auth" class="landing-btn landing-btn--secondary w-full">
                            Войти
                        </button>
                        <button type="button" data-action="show-register" class="landing-btn landing-btn--primary w-full">
                            Начать бесплатно
                        </button>
                    </nav>
                </div>
            </div>
        `;
    },

    sectionHeading({ eyebrow, title, subtitle, id }) {
        return `
            <div class="landing-section-head text-center mb-12 sm:mb-16">
                <span class="landing-eyebrow" data-reveal="fade">${eyebrow}</span>
                <h2 id="${id}-title" class="landing-section-title" data-reveal="fade" style="--reveal-delay:70ms">${title}</h2>
                ${subtitle ? `<p class="landing-section-sub" data-reveal="fade" style="--reveal-delay:140ms">${subtitle}</p>` : ''}
            </div>
        `;
    },

    phoneFrame(screenMarkup) {
        const statusIcons = `
            <span class="landing-phone-status__icons" aria-hidden="true">
                <svg width="14" height="10" viewBox="0 0 14 10" fill="currentColor" aria-hidden="true">
                    <rect x="0" y="6.5" width="2.6" height="3.5" rx="0.8"></rect>
                    <rect x="3.8" y="4.5" width="2.6" height="5.5" rx="0.8"></rect>
                    <rect x="7.6" y="2.3" width="2.6" height="7.7" rx="0.8"></rect>
                    <rect x="11.4" y="0" width="2.6" height="10" rx="0.8"></rect>
                </svg>
                <svg width="15" height="10" viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
                    <path d="M1.5 3.7a9.4 9.4 0 0 1 13 0"></path>
                    <path d="M4.1 6.4a5.7 5.7 0 0 1 7.8 0"></path>
                    <circle cx="8" cy="9.3" r="1.1" fill="currentColor" stroke="none"></circle>
                </svg>
                <svg width="21" height="10" viewBox="0 0 24 11" fill="none" aria-hidden="true">
                    <rect x="0.6" y="0.6" width="19.8" height="9.8" rx="3" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"></rect>
                    <rect x="2.4" y="2.4" width="14.6" height="6.2" rx="1.5" fill="currentColor"></rect>
                    <path d="M22 3.7v3.6c1.1-.35 1.7-1 1.7-1.8s-.6-1.45-1.7-1.8Z" fill="currentColor" fill-opacity="0.5"></path>
                </svg>
            </span>
        `;

        return `
            <div class="landing-phone-frame mx-auto">
                <span class="landing-phone-key landing-phone-key--action" aria-hidden="true"></span>
                <span class="landing-phone-key landing-phone-key--vol-up" aria-hidden="true"></span>
                <span class="landing-phone-key landing-phone-key--vol-down" aria-hidden="true"></span>
                <span class="landing-phone-key landing-phone-key--power" aria-hidden="true"></span>
                <div class="landing-phone-body">
                    <div class="landing-phone-inner">
                        <div class="landing-phone-display">
                            <div class="landing-phone-status" aria-hidden="true">
                                <span class="landing-phone-status__time">9:41</span>
                                <span class="landing-phone-status__island"></span>
                                ${statusIcons}
                            </div>
                            <div class="landing-phone-viewport">
                                ${screenMarkup}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    renderHero() {
        const heroSrc = this.imageSrc(HERO_IMAGE.folder, HERO_IMAGE.slide);
        return `
            <section id="landing-hero" class="landing-hero landing-section relative max-w-6xl mx-auto w-full px-5 sm:px-6 pt-10 sm:pt-16 lg:pt-20 pb-14 sm:pb-20 lg:pb-24">
                <div class="grid lg:grid-cols-12 gap-12 lg:gap-8 items-center">
                    <div class="lg:col-span-7 text-center lg:text-left">
                        <span class="landing-eyebrow landing-hero__badge" data-hero-anim style="--hero-delay:0ms">
                            ${icon('sparkles', 'w-3.5 h-3.5')}
                            Питание + тренировки + ИИ
                        </span>
                        <h1 class="landing-hero__title" data-hero-anim style="--hero-delay:60ms">
                            Форма — в цифрах,<br class="hidden sm:block"> а не в догадках
                        </h1>
                        <p class="landing-hero__sub" data-hero-anim style="--hero-delay:140ms">
                            Фото блюда — и ИИ посчитает калории и БЖУ. Записанные подходы покажут, как растут силовые. Один сервис вместо блокнота, таблиц и калькулятора.
                        </p>
                        <div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 sm:gap-4" data-hero-anim style="--hero-delay:220ms">
                            <button type="button" data-action="show-register" class="landing-btn landing-btn--primary landing-btn--lg">
                                Начать бесплатно
                                ${icon('arrowRight', 'w-4 h-4 landing-btn__arrow')}
                            </button>
                            <button type="button" data-action="show-auth" class="landing-btn landing-btn--secondary landing-btn--lg">
                                Уже есть аккаунт
                            </button>
                        </div>
                        <p class="landing-hero__trust" data-hero-anim style="--hero-delay:290ms">
                            Бесплатно · Без карты · Работает офлайн
                        </p>
                        <div class="landing-hero__chips flex flex-wrap items-center justify-center lg:justify-start gap-2" data-hero-anim style="--hero-delay:350ms">
                            <span class="landing-chip">${icon('camera', 'w-3.5 h-3.5')}Фото → КБЖУ за секунды</span>
                            <span class="landing-chip">${icon('dumbbell', 'w-3.5 h-3.5')}Дневник тренировок</span>
                            <span class="landing-chip">${icon('sparkles', 'w-3.5 h-3.5')}ИИ-Синергия</span>
                        </div>
                    </div>

                    <div class="lg:col-span-5" data-hero-anim style="--hero-delay:240ms">
                        <div class="landing-phone-stage landing-phone-stage--hero">
                            <div class="landing-phone-halo" aria-hidden="true"></div>
                            <div class="landing-phone-dots" aria-hidden="true"></div>
                            <div class="landing-phone-tilt">
                                ${this.phoneFrame(`
                                    <img data-hero-image src="${heroSrc}" alt="${HERO_IMAGE.alt}"
                                         class="landing-showcase-screen landing-phone-screen landing-phone-parallax landing-hero-screen is-active"
                                         width="780" height="1695" decoding="async" fetchpriority="high" />
                                `)}
                            </div>

                            <div class="landing-float-card landing-float-card--one" aria-hidden="true">
                                <span class="landing-float-card__icon">${icon('camera', 'w-4 h-4')}</span>
                                <span class="landing-float-card__body">
                                    <span class="landing-float-card__value">520 ккал · белок 28 г</span>
                                    <span class="landing-float-card__label">Обед распознан по фото</span>
                                </span>
                            </div>
                            <div class="landing-float-card landing-float-card--two" aria-hidden="true">
                                <span class="landing-float-card__icon">${icon('dumbbell', 'w-4 h-4')}</span>
                                <span class="landing-float-card__body">
                                    <span class="landing-float-card__value">Жим лёжа +5 кг</span>
                                    <span class="landing-float-card__label">Личный рекорд за месяц</span>
                                </span>
                            </div>
                            <div class="landing-float-card landing-float-card--three" aria-hidden="true">
                                <span class="landing-float-card__icon">${icon('sparkles', 'w-4 h-4')}</span>
                                <span class="landing-float-card__body">
                                    <span class="landing-float-card__value">ИИ-разбор: 8/10</span>
                                    <span class="landing-float-card__label">Питание и силовые</span>
                                </span>
                            </div>
                        </div>

                        <div class="landing-hero-mobile-chips sm:hidden" aria-hidden="true">
                            <span class="landing-chip">520 ккал · белок 28 г</span>
                            <span class="landing-chip">Жим лёжа +5 кг</span>
                            <span class="landing-chip">ИИ-разбор: 8/10</span>
                        </div>
                    </div>
                </div>
            </section>
        `;
    },

    renderBeforeAfter() {
        return `
            <section id="landing-before-after" class="landing-section relative max-w-6xl mx-auto w-full px-5 sm:px-6 py-14 sm:py-20 lg:py-28">
                ${this.sectionHeading({
                    id: 'landing-before-after',
                    eyebrow: 'Почему это работает',
                    title: 'Меньше рутины — больше результата',
                    subtitle: 'MyLofi убирает то, что обычно съедает мотивацию.',
                })}
                <div class="grid md:grid-cols-2 gap-4 sm:gap-6 items-stretch">
                    <div class="landing-card landing-compare landing-compare--before" data-reveal="left">
                        <div class="landing-compare__head">
                            <span class="landing-compare__dot landing-compare__dot--muted" aria-hidden="true">${icon('close', 'w-4 h-4')}</span>
                            <h3 class="landing-compare__title">Раньше</h3>
                        </div>
                        <ul class="landing-compare__list">
                            ${beforeAfterRows.map((row, i) => `
                                <li class="landing-compare__row landing-compare__row--before" data-reveal="fade" style="--reveal-delay:${i * 70}ms">
                                    <span class="landing-compare__marker landing-compare__marker--before" aria-hidden="true"></span>
                                    <span>${row.before}</span>
                                </li>
                            `).join('')}
                        </ul>
                    </div>

                    <div class="landing-card landing-compare landing-compare--after" data-reveal="right">
                        <div class="landing-compare__head">
                            <span class="landing-compare__dot landing-compare__dot--lime" aria-hidden="true">${icon('sparkles', 'w-4 h-4')}</span>
                            <h3 class="landing-compare__title">С MyLofi</h3>
                        </div>
                        <ul class="landing-compare__list">
                            ${beforeAfterRows.map((row, i) => `
                                <li class="landing-compare__row landing-compare__row--after" data-reveal="fade" style="--reveal-delay:${i * 70}ms">
                                    <span class="landing-compare__marker landing-compare__marker--after" aria-hidden="true">${icon('check', 'w-3.5 h-3.5')}</span>
                                    <span>${row.after}</span>
                                </li>
                            `).join('')}
                        </ul>
                    </div>
                </div>
            </section>
        `;
    },

    renderSteps() {
        return `
            <section id="landing-how" class="landing-section relative max-w-6xl mx-auto w-full px-5 sm:px-6 py-14 sm:py-20 lg:py-28">
                ${this.sectionHeading({
                    id: 'landing-how',
                    eyebrow: 'Как это работает',
                    title: 'Три шага до понятной картины',
                    subtitle: 'Никаких таблиц и сложных настроек — всё начинается с первого фото.',
                })}
                <div class="landing-steps-grid relative grid md:grid-cols-3 gap-4 sm:gap-6">
                    <div class="landing-steps-connector" data-reveal="line" aria-hidden="true"></div>
                    ${steps.map((step, i) => `
                        <article class="landing-card landing-step" data-reveal="fade" style="--reveal-delay:${i * 100}ms">
                            <div class="landing-step__top">
                                <span class="landing-step__number" aria-hidden="true">${step.number}</span>
                                <span class="landing-step__icon" aria-hidden="true">${icon(step.icon, 'w-5 h-5')}</span>
                            </div>
                            <h3 class="landing-step__title">${step.title}</h3>
                            <p class="landing-step__text">${step.text}</p>
                        </article>
                    `).join('')}
                </div>
            </section>
        `;
    },

    showcaseSlides(chapterIndex) {
        const chapter = SHOWCASE_IMAGES[chapterIndex];
        if (!chapter) return '';
        const slides = getChapterSlides(chapterIndex);
        return slides.map((slide, i) => `
            <img data-chapter="${chapterIndex}" data-slide="${i}" src="${this.imageSrc(chapter.folder, slide)}"
                 alt="${slide.alt || chapter.alt}"
                 class="landing-showcase-screen landing-phone-screen landing-phone-parallax absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ease-in-out ${i === 0 ? 'opacity-100 is-active' : 'opacity-0 pointer-events-none'}"
                 width="780" height="1695" decoding="async" loading="lazy"
                 ${i === 0 ? '' : 'aria-hidden="true"'} />
        `).join('');
    },

    chapterBlock(chapter) {
        const chapterIndex = chapter.index;
        const totalSlides = getChapterSlides(chapterIndex).length;
        const hasMultiple = totalSlides > 1;
        const isMirrored = chapter.index % 2 === 1;

        const dots = hasMultiple
            ? Array.from({ length: totalSlides }, (_, i) => `
                <button type="button" data-action="chapter-carousel-dot" data-chapter="${chapterIndex}" data-slide="${i}"
                        aria-label="Скриншот ${i + 1} из ${totalSlides}" aria-pressed="${i === 0}"
                        class="landing-carousel-dot ${i === 0 ? 'is-active-dot' : ''}">
                    <span class="landing-carousel-dot__inner" aria-hidden="true"></span>
                </button>
            `).join('')
            : '';

        const controls = hasMultiple ? `
            <div class="landing-carousel-controls" data-carousel-controls="${chapterIndex}">
                <button type="button" data-action="chapter-carousel-prev" data-chapter="${chapterIndex}" aria-label="Предыдущий скриншот" disabled
                        class="landing-carousel-arrow chapter-carousel-prev">
                    ${icon('arrowLeft', 'w-4 h-4')}
                </button>
                <div class="landing-carousel-dots" role="group" aria-label="Слайды главы ${chapterIndex + 1}">
                    ${dots}
                </div>
                <span class="landing-carousel-counter tabular-nums" data-carousel-counter="${chapterIndex}" aria-live="polite">1 / ${totalSlides}</span>
                <button type="button" data-action="chapter-carousel-next" data-chapter="${chapterIndex}" aria-label="Следующий скриншот"
                        class="landing-carousel-arrow chapter-carousel-next">
                    ${icon('arrowRight', 'w-4 h-4')}
                </button>
            </div>
        ` : '';

        const chips = chapter.chips?.length ? `
            <div class="landing-chapter__chips">
                ${chapter.badge ? `<span class="landing-chip landing-chip--pro">${chapter.badge}</span>` : ''}
                ${chapter.plannedNote ? `<span class="landing-chapter__note">${chapter.plannedNote}</span>` : ''}
                ${chapter.chips.map(chip => `<span class="landing-chip">${chip.text}</span>`).join('')}
            </div>
        ` : '';

        return `
            <div id="${chapter.id}" data-chapter-index="${chapter.index}"
                 class="landing-chapter flex flex-col md:flex-row items-center gap-10 md:gap-12 lg:gap-16 py-8 md:py-10">
                <div class="${isMirrored ? 'md:order-last ' : ''}landing-chapter__copy max-w-xl w-full">
                    <span class="landing-tag" data-reveal="fade">
                        <span class="landing-tag__dot" aria-hidden="true"></span>
                        ${chapter.tag}
                    </span>
                    <h3 class="landing-chapter__title" data-reveal="fade" style="--reveal-delay:60ms">${chapter.title}</h3>
                    <p class="landing-chapter__text" data-reveal="fade" style="--reveal-delay:120ms">${chapter.text}</p>
                    <ul class="landing-chapter__points">
                        ${chapter.points.map((point, i) => `
                            <li class="landing-chapter__point" data-reveal="fade" style="--reveal-delay:${160 + i * 70}ms">
                                <span class="landing-chapter__check" aria-hidden="true">${icon('check', 'w-3.5 h-3.5')}</span>
                                <span>${point}</span>
                            </li>
                        `).join('')}
                    </ul>
                    ${chips}
                </div>

                <div class="w-full flex flex-col items-center">
                    <div class="landing-phone-stage" data-reveal="scale" style="--reveal-delay:100ms">
                        <div class="landing-phone-halo" aria-hidden="true"></div>
                        <div class="landing-phone-tilt">
                            ${this.phoneFrame(`
                                <div class="absolute inset-0" data-chapter-slides="${chapter.index}">
                                    ${this.showcaseSlides(chapterIndex)}
                                </div>
                            `)}
                        </div>
                    </div>
                    ${controls}
                </div>
            </div>
        `;
    },

    renderShowcase() {
        return `
            <section id="landing-showcase" class="landing-section relative max-w-6xl mx-auto w-full px-5 sm:px-6 py-14 sm:py-20 lg:py-28">
                ${this.sectionHeading({
                    id: 'landing-showcase',
                    eyebrow: 'Возможности',
                    title: 'Три инструмента, которые работают вместе',
                    subtitle: 'Каждый закрывает свою задачу — а вместе они дают полную картину.',
                })}
                <div class="landing-showcase-list space-y-10 md:space-y-16">
                    ${showcaseChapters.map(chapter => this.chapterBlock(chapter)).join('')}
                </div>
            </section>
        `;
    },

    renderPricing() {
        const tierCard = (tier, i) => {
            const isPro = tier.id === 'pro';
            const features = tier.features.map((feature, fi) => `
                <li class="landing-tier__feature" data-reveal="fade" style="--reveal-delay:${i * 90 + fi * 55}ms">
                    <span class="landing-tier__check ${isPro ? 'landing-tier__check--pro' : ''}" aria-hidden="true">${icon('check', 'w-3.5 h-3.5')}</span>
                    <span>${feature}</span>
                </li>
            `).join('');

            return `
                <div class="${isPro ? 'landing-tier-wrap landing-tier-wrap--pro' : 'landing-tier-wrap'}" data-reveal="fade" style="--reveal-delay:${i * 120}ms">
                    <article class="landing-card landing-tier ${isPro ? 'landing-tier--pro' : 'landing-tier--free'}" aria-labelledby="landing-tier-${tier.id}-title">
                        ${isPro ? '<div class="landing-tier__glow" aria-hidden="true"></div>' : ''}
                        <div class="landing-tier__head">
                            <div class="landing-tier__name-row">
                                <h3 id="landing-tier-${tier.id}-title" class="landing-tier__name">${tier.name}</h3>
                                ${tier.badge ? `<span class="landing-badge landing-badge--soon">${tier.badge}</span>` : ''}
                            </div>
                            <p class="landing-tier__description">${tier.description}</p>
                        </div>
                        <ul class="landing-tier__features">
                            ${features}
                        </ul>
                        ${tier.planNote ? `<p class="landing-tier__note">${tier.planNote}</p>` : ''}
                        <div class="landing-tier__cta">
                            ${tier.cta === 'register' ? `
                                <button type="button" data-action="show-register" class="landing-btn landing-btn--primary w-full">
                                    ${tier.ctaLabel || 'Начать бесплатно'}
                                    ${icon('arrowRight', 'w-4 h-4 landing-btn__arrow')}
                                </button>
                            ` : `
                                <button type="button" disabled aria-disabled="true" class="landing-btn landing-btn--disabled w-full">
                                    Скоро
                                </button>
                                <button type="button" data-action="open-feedback-modal" data-category="question" class="landing-tier__question">
                                    Задать вопрос
                                </button>
                            `}
                        </div>
                    </article>
                </div>
            `;
        };

        return `
            <section id="landing-pricing" class="landing-section relative max-w-6xl mx-auto w-full px-5 sm:px-6 py-14 sm:py-20 lg:py-28">
                ${this.sectionHeading({
                    id: 'landing-pricing',
                    eyebrow: 'Тарифы',
                    title: 'Бесплатный старт — и PRO без лимитов',
                    subtitle: 'Основные функции доступны сразу и бесплатно. PRO с безлимитами и ИИ-Синергией уже доступен в приложении.',
                })}
                <div class="grid md:grid-cols-2 gap-5 sm:gap-6 max-w-4xl mx-auto items-stretch">
                    ${pricingTiers.map(tierCard).join('')}
                </div>
            </section>
        `;
    },

    renderFinalCta() {
        return `
            <section id="landing-final-cta" class="landing-section relative max-w-5xl mx-auto w-full px-5 sm:px-6 py-14 sm:py-20 lg:py-24">
                <div class="landing-cta landing-card" data-reveal="scale">
                    <div class="landing-cta__glow" aria-hidden="true"></div>
                    <div class="landing-cta__grid" aria-hidden="true"></div>
                    <div class="landing-cta__orbit landing-cta__orbit--one" aria-hidden="true"></div>
                    <div class="landing-cta__orbit landing-cta__orbit--two" aria-hidden="true"></div>
                    <div class="landing-cta__content">
                        <span class="landing-eyebrow">Один аккаунт для всего</span>
                        <h2 class="landing-cta__title">Всё начинается с одного приёма пищи</h2>
                        <p class="landing-cta__text">
                            Одно фото сегодняшнего обеда — и ИИ с графиками покажут, куда движется рацион и силовые. Один аккаунт для питания, тренировок и прогресса.
                        </p>
                        <div class="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
                            <button type="button" data-action="show-register" class="landing-btn landing-btn--primary landing-btn--lg w-full sm:w-auto">
                                Начать бесплатно
                                ${icon('arrowRight', 'w-4 h-4 landing-btn__arrow')}
                            </button>
                            <button type="button" data-action="show-auth" class="landing-btn landing-btn--ghost landing-btn--lg">
                                Уже с нами? Войти
                            </button>
                        </div>
                        <div class="landing-cta__chips">
                            <span class="landing-chip">${icon('offline', 'w-3.5 h-3.5')}Работает офлайн</span>
                            <span class="landing-chip">${icon('shield', 'w-3.5 h-3.5')}PWA-приложение</span>
                        </div>
                    </div>
                </div>
            </section>
        `;
    },

    renderFooter() {
        const footerLink = 'landing-footer__link';
        return `
            <footer class="landing-footer relative z-10 mt-auto">
                <div class="max-w-6xl mx-auto w-full px-5 sm:px-6 py-8">
                    <div class="flex flex-col items-center gap-5 md:flex-row md:items-center md:justify-between">
                        <span class="text-sm font-medium text-surface-600 dark:text-zinc-400">© 2026 MyLofi.live</span>
                        <nav class="landing-footer__nav flex flex-wrap items-center justify-center gap-x-1 gap-y-1" aria-label="Навигация в подвале">
                            <a href="#landing-nutrition" class="${footerLink}">Питание</a>
                            <a href="#landing-workouts" class="${footerLink}">Тренировки</a>
                            <a href="#landing-ai-synergy" class="${footerLink}">ИИ-Синергия</a>
                            <a href="#landing-pricing" class="${footerLink}">Тарифы</a>
                            <button type="button" data-action="open-feedback-modal" data-category="question" class="${footerLink}">Обратная связь</button>
                        </nav>
                    </div>
                </div>
            </footer>
        `;
    },

    /* ============ Theme ============ */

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
     * Re-writes every landing screenshot <img> src to match the current theme
     * and refreshes the theme-switcher highlight. Safe to call repeatedly.
     */
    applyTheme(app) {
        const root = app.elements.screens.landing;
        if (!root) return;

        const dark = document.documentElement.classList.contains('dark');
        this.state.theme = { mode: Theme.getMode(), dark };

        root.querySelectorAll('img.landing-showcase-screen[data-chapter][data-slide]').forEach(img => {
            const ci = Number(img.dataset.chapter);
            const chapter = SHOWCASE_IMAGES[ci];
            if (!chapter) return;
            const slide = chapter.slides[Number(img.dataset.slide)];
            if (!slide) return;
            img.src = this.imageSrc(chapter.folder, slide);
        });

        root.querySelectorAll('img[data-hero-image]').forEach(img => {
            img.src = this.imageSrc(HERO_IMAGE.folder, HERO_IMAGE.slide);
        });

        this.updateControls(Theme.getMode());
    },

    /**
     * Initialise the public theme switcher rendered inside the landing
     * header and mobile menu: sync the active highlight, and listen for theme
     * changes (manual toggle or system change routed through Theme) so the
     * screenshots flip too.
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
            btn.setAttribute('aria-pressed', String(isActive));
        });
    },

    /* ============ Showcase carousel ============ */

    /**
     * Landing showcase: every chapter owns an independent phone with its own
     * slide carousel (prev/next arrows and pagination dots). Each chapter's
     * controls are scoped via `data-chapter` so flipping slides in one chapter
     * never affects another. A single delegated listener on the landing root
     * keeps the handlers working across re-renders without re-binding.
     */
    initShowcase(app) {
        const root = app.elements.screens.landing;
        if (this._carouselListener && root) {
            root.removeEventListener('click', this._carouselListener);
            this._carouselListener = null;
        }
        if (!root) return;

        if (!this.state.carousel) this.state.carousel = {};

        const getSlidesFor = (chapterIndex) =>
            Array.from(root.querySelectorAll(`img[data-chapter="${chapterIndex}"][data-slide]`));

        const updateCarouselSlide = (chapterIndex, slideIndex) => {
            const totalSlides = getChapterSlides(chapterIndex).length;
            if (!totalSlides) return;

            const domSlides = getSlidesFor(chapterIndex);
            let idx = Number(slideIndex);
            if (!Number.isFinite(idx)) idx = 0;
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

            const dots = Array.from(root.querySelectorAll(`.landing-carousel-dot[data-chapter="${chapterIndex}"]`));
            dots.forEach((dot, i) => {
                const active = i === idx;
                dot.classList.toggle('is-active-dot', active);
                dot.setAttribute('aria-pressed', String(active));
            });

            const counter = root.querySelector(`[data-carousel-counter="${chapterIndex}"]`);
            if (counter) counter.textContent = `${idx + 1} / ${totalSlides}`;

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

        Array.from(root.querySelectorAll('[data-chapter-index]')).forEach(chapterEl => {
            const ci = Number(chapterEl.dataset.chapterIndex);
            if (root.querySelector(`.landing-carousel-arrow[data-chapter="${ci}"]`)) {
                const initial = this.state.carousel[ci] || 0;
                this.state.carousel[ci] = initial;
                updateCarouselSlide(ci, initial);
            }
        });
    },

    /* ============ Scroll reveal / motion ============ */

    _clearReveal() {
        if (this._revealObserver) {
            this._revealObserver.disconnect();
            this._revealObserver = null;
        }
    },

    _clearMotion() {
        const motion = this._motion;
        if (!motion) return;
        motion.cleanups?.forEach(fn => {
            try { fn(); } catch (error) { console.warn('[Landing] Motion cleanup failed:', error); }
        });
        if (motion.raf) cancelAnimationFrame(motion.raf);
        if (motion.focusTimer) clearTimeout(motion.focusTimer);
        this._motion = null;
    },

    initReveal(app) {
        const root = app.elements.screens.landing;
        if (!root) return;
        const scroller = root.querySelector('.landing-page');
        const hero = root.querySelector('#landing-hero');
        const reveals = Array.from(root.querySelectorAll('[data-reveal]'));
        if (!reveals.length && !hero) return;

        root.classList.add('js-reveal');

        if (prefersReducedMotion() || !('IntersectionObserver' in window) || !scroller) {
            reveals.forEach(el => el.classList.add('is-visible'));
            hero?.classList.add('is-hero-visible');
            return;
        }

        // Reveal is re-playable: when an element leaves the scroll viewport
        // completely we drop `is-visible` off-screen, so scrolling back to it
        // replays the entrance instead of freezing after the first pass.
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                const el = entry.target;
                if (el === hero) {
                    el.classList.toggle('is-hero-visible', entry.isIntersecting);
                    return;
                }
                el.classList.toggle('is-visible', entry.isIntersecting && entry.intersectionRatio >= 0.08);
            });
        }, {
            root: scroller,
            threshold: [0, 0.08],
            rootMargin: '0px 0px -4% 0px',
        });

        reveals.forEach(el => {
            // Elements hidden on the current breakpoint (e.g. the desktop
            // connector on mobile) can never intersect; show them upfront so
            // no reveal element stays permanently pending.
            if (!el.getClientRects().length) {
                el.classList.add('is-visible');
                return;
            }
            observer.observe(el);
        });

        if (hero?.getClientRects().length) observer.observe(hero);
        this._revealObserver = observer;
    },

    initMotion(app) {
        const root = app.elements.screens.landing;
        if (!root) return;
        const scroller = root.querySelector('.landing-page');
        const header = root.querySelector('[data-landing-header]');
        const progressBar = root.querySelector('[data-landing-progress]');
        if (!scroller) return;

        const motion = {
            raf: null,
            focusTimer: null,
            cleanups: [],
            pendingTilt: null,
            activeStage: null,
        };
        this._motion = motion;

        const reduced = prefersReducedMotion();
        const finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
        const phoneStages = Array.from(root.querySelectorAll('.landing-phone-stage'));

        const updateScrollState = () => {
            const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
            const ratio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
            if (progressBar) progressBar.style.transform = `scaleX(${ratio})`;
            if (header) header.classList.toggle('is-scrolled', scroller.scrollTop > 14);

            if (!reduced && phoneStages.length && window.innerWidth >= 768) {
                const scrollerRect = scroller.getBoundingClientRect();
                phoneStages.forEach(stage => {
                    const rect = stage.getBoundingClientRect();
                    const viewportCenter = scrollerRect.top + scrollerRect.height / 2;
                    const stageCenter = rect.top + rect.height / 2;
                    const offset = Math.max(-8, Math.min(8, (stageCenter - viewportCenter) / 70));
                    stage.style.setProperty('--parallax-y', `${offset.toFixed(2)}px`);
                });
            }
        };

        const scheduleScroll = () => {
            if (motion.raf) return;
            motion.raf = requestAnimationFrame(() => {
                motion.raf = null;
                updateScrollState();
            });
        };

        scroller.addEventListener('scroll', scheduleScroll, { passive: true });
        motion.cleanups.push(() => scroller.removeEventListener('scroll', scheduleScroll));

        const onResize = () => scheduleScroll();
        window.addEventListener('resize', onResize, { passive: true });
        motion.cleanups.push(() => window.removeEventListener('resize', onResize));

        if (!reduced && finePointer) {
            const setTilt = (stage, x, y) => {
                const tilt = stage?.querySelector('.landing-phone-tilt');
                if (!tilt) return;
                const max = 2;
                tilt.style.transform = `perspective(1000px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg)`;
            };
            const resetTilt = (stage) => {
                const tilt = stage?.querySelector('.landing-phone-tilt');
                if (tilt) tilt.style.transform = '';
            };
            const onPointerMove = (e) => {
                const stage = e.target.closest?.('.landing-phone-stage');
                if (!stage) {
                    if (motion.activeStage) resetTilt(motion.activeStage);
                    motion.activeStage = null;
                    return;
                }
                if (motion.activeStage && motion.activeStage !== stage) resetTilt(motion.activeStage);
                motion.activeStage = stage;
                const rect = stage.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
                const y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
                setTilt(stage, Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
            };
            const onPointerLeave = () => {
                if (motion.activeStage) resetTilt(motion.activeStage);
                motion.activeStage = null;
            };
            root.addEventListener('pointermove', onPointerMove, { passive: true });
            root.addEventListener('pointerleave', onPointerLeave, { passive: true });
            motion.cleanups.push(() => {
                root.removeEventListener('pointermove', onPointerMove);
                root.removeEventListener('pointerleave', onPointerLeave);
                if (motion.activeStage) resetTilt(motion.activeStage);
            });
        }

        updateScrollState();
    },

    /* ============ Mobile menu ============ */

    toggleMenu(app, force) {
        const root = app.elements.screens.landing;
        if (!root) return;
        const toggleBtn = root.querySelector('[data-action="toggle-landing-menu"]');
        const backdrop = root.querySelector('[data-landing-menu-backdrop]');
        const panel = root.querySelector('[data-landing-menu-panel]');
        const wrapper = root.querySelector('[data-landing-menu]');
        const scroller = root.querySelector('.landing-page');
        if (!toggleBtn || !backdrop || !panel) return;

        const wasOpen = panel.classList.contains('is-open');
        const isOpen = force ?? !wasOpen;
        panel.classList.toggle('is-open', isOpen);
        backdrop.classList.toggle('is-open', isOpen);
        toggleBtn.classList.toggle('is-open', isOpen);
        toggleBtn.setAttribute('aria-expanded', String(isOpen));
        toggleBtn.setAttribute('aria-label', isOpen ? 'Закрыть меню' : 'Открыть меню');
        panel.setAttribute('aria-hidden', String(!isOpen));
        if (wrapper) wrapper.setAttribute('aria-hidden', String(!isOpen));
        if (scroller) scroller.classList.toggle('landing-menu-open', isOpen);

        if (isOpen && !wasOpen) {
            this._menuReturnFocus = toggleBtn;
            const target = panel.querySelector('[data-action="close-landing-menu"], a, button');
            if (this._motion) {
                if (this._motion.focusTimer) clearTimeout(this._motion.focusTimer);
                this._motion.focusTimer = setTimeout(() => {
                    if (panel.classList.contains('is-open') && target?.isConnected) {
                        target.focus({ preventScroll: true });
                    }
                }, 30);
            } else if (target) {
                target.focus({ preventScroll: true });
            }
        } else if (!isOpen && wasOpen) {
            const returnTarget = this._menuReturnFocus || toggleBtn;
            if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
            this._menuReturnFocus = null;
        }
    },

    /**
     * Detach the delegated listeners, observer and motion listeners from the
     * landing root. Called from App.destroy() and before a fresh render.
     */
    destroy(app) {
        this._clearReveal();
        this._clearMotion();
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
