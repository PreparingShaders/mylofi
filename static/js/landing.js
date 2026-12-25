/**
 * Landing screen: the public marketing view shown when no live session exists.
 *
 * The showcase data, the per-chapter phone swipe tracks, the hero phone swipe
 * track, the public theme switcher and the landing scroll-reveal / motion
 * layer live here. Every entry point takes the App instance because the
 * landing root is cached on `app.elements`, while the swipe, theme and motion
 * state stays on this module so it survives re-renders.
 */
import { Theme } from './theme.js';

// Screenshot assets — three slides for nutrition and synergy, five for
// workouts (muscle hero map, active session, templates, progress metrics and
// the AI workout breakdown). Paths are theme-aware: `imageSrc` rewrites them
// to the Black or White set. `alt` is meaningful per slide so the swipe track
// reads as real product screens.
const SHOWCASE_IMAGES = [
    {
        folder: 'nutrition',
        alt: 'Дневник питания MyLofi',
        slides: [
            { black: '1.webp', white: '1.webp', alt: 'Дневник питания: кольцо калорий и БЖУ, итоги дня и ИИ-оценка' },
            { black: '2.webp', white: '2.webp', alt: 'Карточка блюда: фото, КБЖУ и вердикт ИИ-нутрициолога' },
            { black: '3.webp', white: '3.webp', alt: 'Итог дня от ИИ: оценка 8.8 из 10, что получилось и план на завтра' },
        ],
    },
    {
        folder: 'workout',
        alt: 'Дневник тренировок MyLofi',
        slides: [
            { black: '1.webp', white: '1.webp', alt: 'Карта мышц: нагрузка за неделю и быстрый старт тренировки' },
            { black: '2.webp', white: '2.webp', alt: 'Активная тренировка: подходы, вес, повторы, RPE и таймер отдыха' },
            { black: '3.webp', white: '3.webp', alt: 'Шаблоны тренировок: готовые программы с упражнениями и стартом в один тап' },
            { black: '4.webp', white: '4.webp', alt: 'Прогресс: баланс нагрузки, рост силы по упражнениям и личные рекорды' },
            { black: '5.webp', white: '5.webp', alt: 'ИИ-разбор тренировки: оценка 8.6 из 10, выводы и советы тренера' },
        ],
    },
    {
        folder: 'sinergy',
        alt: 'ИИ-Синергия MyLofi',
        slides: [
            { black: '1.webp', white: '1.webp', alt: 'ИИ-Синергия: отчёт за неделю с оценкой 8.6 из 10 и ключевыми выводами' },
            { black: '2.webp', white: '2.webp', alt: 'ИИ-Синергия: точки роста, факторы риска и рекомендации' },
            { black: '3.webp', white: '3.webp', alt: 'ИИ-Синергия: отчёт за 30 дней с динамикой веса и силовых' },
        ],
    },
];

// Hero phone: the best nutrition day screen, the muscle hero map and the
// 7-day AI synergy report — swiped left/right right inside the phone.
const HERO_SLIDES = [
    {
        folder: 'nutrition',
        slide: SHOWCASE_IMAGES[0].slides[0],
        alt: 'Экран питания MyLofi: кольцо калорий, БЖУ и ИИ-оценка дня',
    },
    {
        folder: 'workout',
        slide: SHOWCASE_IMAGES[1].slides[0],
        alt: 'Экран тренировок MyLofi: карта мышц и нагрузка за неделю',
    },
    {
        folder: 'sinergy',
        slide: SHOWCASE_IMAGES[2].slides[0],
        alt: 'Экран ИИ-Синергии MyLofi: отчёт о питании и силовых с оценкой 8.6 из 10',
    },
];

const showcaseChapters = [
    {
        id: 'landing-nutrition',
        index: 0,
        tag: 'ПИТАНИЕ',
        title: 'Фото блюда — и КБЖУ уже в дневнике',
        text: 'На фото блюда ИИ распознаёт состав, оценивает порцию и считает калории с белками, жирами и углеводами. Состав можно уточнить комментарием или поправить в пару касаний — фото, вес и итог дня всегда под рукой.',
        points: [
            'Калории, БЖУ, клетчатка, сахар и натрий — автоматически, без ручного поиска продуктов.',
            'Вердикт ИИ-нутрициолога: что получилось, а что стоит поправить в следующем приёме пищи.',
            'Дневник по дням, неделям и месяцам с наглядными графиками и итогом дня от ИИ.',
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
        title: 'От карты мышц до личного рекорда',
        text: 'Живая карта мышц показывает нагрузку, восстановление и баланс за неделю. Шаблоны собирают тренировку в один тап, подходы и веса записываются по ходу сессии, а прогресс, тоннаж и личные рекорды всегда перед глазами.',
        points: [
            'Карта мышц: видно, какие группы получили нагрузку, а какие ещё восстанавливаются.',
            'Шаблоны, каталог упражнений, подходы, повторы, RPE и таймер отдыха в одном экране.',
            'Графики силы и тоннажа, личные рекорды и ИИ-разбор тренировки после неё.',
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
            'Один сводный отчёт за неделю, 14, 30 дней или свой период.',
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
        before: 'Записи о весах теряются в заметках и таблицах',
        after: 'Карта мышц, шаблоны и журнал подходов в одном месте',
    },
    {
        before: 'Еда и спорт живут отдельно, выводов нет',
        after: 'ИИ-Синергия показывает, как рацион влияет на силовые',
    },
    {
        before: 'Без интернета данные теряются',
        after: 'Офлайн-режим и синхронизация при возвращении сети',
    },
];

const steps = [
    {
        number: '01',
        icon: 'camera',
        title: 'Фото блюда',
        text: 'Камера или галерея. Комментарий вроде «без масла» или «двойная порция» поможет ИИ точнее оценить состав.',
    },
    {
        number: '02',
        icon: 'sparkles',
        title: 'Разбор от ИИ',
        text: 'Калории, белки, жиры, углеводы, клетчатка и оценка качества блюда — всё само попадает в дневник.',
    },
    {
        number: '03',
        icon: 'chart',
        title: 'Динамика и выводы',
        text: 'Карта мышц, графики тоннажа и силовых, ИИ-Синергия и подсказки, что скорректировать на следующей неделе.',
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

// Three arc segments of the nutrition ring: mint, amber and cyan on a soft
// graphite track. Used in the header, mobile header and splash screen.
const LOGO_RING_PATHS = `
    <circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="7"></circle>
    <path d="M9.58 19.87A15 15 0 0 1 24.52 9.01" fill="none" stroke="#6ee7a8" stroke-width="7" stroke-linecap="round"></path>
    <path d="M34.79 13.58A15 15 0 0 1 36.72 31.95" fill="none" stroke="#f6a04d" stroke-width="7" stroke-linecap="round"></path>
    <path d="M27.63 38.55A15 15 0 0 1 10.76 31.04" fill="none" stroke="#5ec8e8" stroke-width="7" stroke-linecap="round"></path>
`;

const logoRing = (className = 'w-8 h-8') => `
    <svg class="landing-logo-ring ${className}" viewBox="0 0 48 48" aria-hidden="true" focusable="false">${LOGO_RING_PATHS}</svg>
`;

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
    swipe: `
        <path d="M4 12h16"/>
        <path d="M8.5 8L4.5 12l4 4"/>
        <path d="M15.5 8l4 4-4 4"/>`,
};

const icon = (name, className = 'h-5 w-5') => `
    <svg class="${className}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>
`;

const getChapterSlides = (chapterIndex) => SHOWCASE_IMAGES?.[chapterIndex]?.slides || [];

const prefersReducedMotion = () =>
    !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export const Landing = {
    state: { carousel: {}, hero: 0, theme: { mode: 'system', dark: false } },
    _themeListener: null,
    _carouselListener: null,
    _revealObserver: null,
    _motion: null,
    _swipes: [],

    render(app) {
        console.log('[Landing] Rendering landing...');
        const root = app.elements.screens.landing;
        if (!root) return;

        this._clearReveal();
        this._clearMotion();
        this._clearSwipes();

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

    renderLogo(extraClass = '') {
        return `
            <a href="#landing-hero" class="landing-logo flex items-center gap-2.5 rounded-xl ${extraClass}" aria-label="MyLofi.live — на главную">
                ${logoRing('w-8 h-8 sm:w-9 sm:h-9')}
                <span class="landing-logo__text text-lg sm:text-xl font-bold tracking-tight text-surface-900 dark:text-zinc-100">MyLofi.live</span>
            </a>
        `;
    },

    renderHeader() {
        const navLinks = [
            { href: '#landing-nutrition', label: 'Питание' },
            { href: '#landing-workouts', label: 'Тренировки' },
            { href: '#landing-ai-synergy', label: 'ИИ-Синергия' },
            { href: '#landing-pricing', label: 'Тарифы' },
        ];

        return `
            <header class="landing-header sticky top-0 z-40" data-landing-header>
                <div class="max-w-6xl mx-auto w-full px-4 sm:px-6">
                    <div class="landing-desktop-head items-center justify-between h-16 gap-3">
                        ${this.renderLogo()}

                        <div class="flex items-center gap-2">
                            <nav class="landing-nav flex items-center gap-0.5 mr-1" aria-label="Разделы лендинга">
                                ${navLinks.map(link => `<a href="${link.href}" class="landing-nav__link">${link.label}</a>`).join('')}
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
                    </div>

                    <!-- Mobile / tablet header: always expanded instead of a collapsed burger menu -->
                    <div class="landing-mobile-head lg:hidden" data-landing-mobile-head>
                        <div class="landing-mobile-head__top">
                            ${this.renderLogo('landing-logo--compact')}
                            <div class="landing-mobile-head__tools">
                                <button type="button" data-action="open-feedback-modal" data-category="question"
                                        aria-label="Обратная связь" title="Обратная связь"
                                        class="landing-mobile-icon-btn">
                                    ${icon('feedback', 'w-[18px] h-[18px]')}
                                </button>
                                ${this.themeSwitcher('landing-theme-mobile')}
                            </div>
                        </div>

                        <nav class="landing-mobile-nav" aria-label="Разделы лендинга">
                            ${navLinks.map(link => `<a href="${link.href}" class="landing-mobile-nav__link">${link.label}</a>`).join('')}
                        </nav>

                        <div class="landing-mobile-head__cta">
                            <button type="button" data-action="show-auth" class="landing-btn landing-btn--secondary landing-btn--sm landing-mobile-head__login">
                                Войти
                            </button>
                            <button type="button" data-action="show-register" class="landing-btn landing-btn--primary landing-btn--sm landing-mobile-head__register">
                                Начать бесплатно
                                ${icon('arrowRight', 'w-4 h-4 landing-btn__arrow')}
                            </button>
                        </div>
                    </div>
                </div>
                <div class="landing-progress" aria-hidden="true"><div class="landing-progress__bar" data-landing-progress></div></div>
            </header>
        `;
    },

    sectionHeading({ eyebrow, title, subtitle, id }) {
        return `
            <div class="landing-section-head text-center mb-12 sm:mb-16">
                <span class="landing-eyebrow" data-reveal="fade">${eyebrow}</span>
                <h2 id="${id}-title" class="landing-section-title" data-reveal="fade" style="--reveal-delay:120ms">${title}</h2>
                ${subtitle ? `<p class="landing-section-sub" data-reveal="fade" style="--reveal-delay:240ms">${subtitle}</p>` : ''}
            </div>
        `;
    },

    phoneFrame(screenMarkup, { label = 'Скриншоты приложения', viewportClass = '' } = {}) {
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
                            <div class="landing-phone-viewport ${viewportClass}" data-swipe-viewport tabindex="0" role="group"
                                 aria-roledescription="карусель" aria-label="${label}">
                                ${screenMarkup}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    },

    swipeControls({ key, count, labels, hint = 'листайте свайпом', action = null, chapter = null }) {
        const actionName = action || `${key}-slide-dot`;
        const controlsAttr = chapter != null
            ? `data-carousel-controls="${chapter}"`
            : `data-swipe-controls="${key}"`;
        const counterAttr = chapter != null
            ? `data-carousel-counter="${chapter}"`
            : `data-swipe-counter="${key}"`;
        const chapterAttr = chapter != null ? ` data-chapter="${chapter}"` : '';
        const dots = Array.from({ length: count }, (_, i) => `
            <button type="button" data-action="${actionName}"${chapterAttr} data-slide="${i}"
                    aria-label="${labels[i] || `Слайд ${i + 1} из ${count}`}" aria-pressed="${i === 0}"
                    class="landing-carousel-dot ${i === 0 ? 'is-active-dot' : ''}">
                <span class="landing-carousel-dot__inner" aria-hidden="true"></span>
            </button>
        `).join('');

        return `
            <div class="landing-swipe-controls" ${controlsAttr}>
                <div class="landing-carousel-dots" role="group" aria-label="Слайды">
                    ${dots}
                </div>
                <span class="landing-swipe-hint" aria-hidden="true">${icon('swipe', 'w-3.5 h-3.5')}${hint}</span>
                <span class="landing-carousel-counter tabular-nums" ${counterAttr} aria-live="polite">1 / ${count}</span>
            </div>
        `;
    },

    renderHero() {
        const heroSlides = HERO_SLIDES.map((item, i) => `
            <img data-hero-slide="${i}" src="${this.imageSrc(item.folder, item.slide)}" alt="${item.alt}"
                 class="landing-phone-screen landing-hero-screen" width="780" height="1695" decoding="async"
                 draggable="false" ${i === 0 ? 'fetchpriority="high"' : ''} ${i === 0 ? '' : 'aria-hidden="true"'} />
        `).join('');

        return `
            <section id="landing-hero" class="landing-hero landing-section relative max-w-6xl mx-auto w-full px-5 sm:px-6 pt-10 sm:pt-16 lg:pt-20 pb-14 sm:pb-20 lg:pb-24">
                <div class="grid lg:grid-cols-12 gap-12 lg:gap-8 items-center">
                    <div class="lg:col-span-7 text-center lg:text-left">
                        <span class="landing-eyebrow landing-hero__badge" data-hero-anim style="--hero-delay:0ms">
                            ${icon('sparkles', 'w-3.5 h-3.5')}
                            Питание + тренировки + ИИ
                        </span>
                        <h1 class="landing-hero__title" data-hero-anim style="--hero-delay:100ms">
                            Форма — в цифрах,<br class="hidden sm:block"> а не в догадках
                        </h1>
                        <p class="landing-hero__sub" data-hero-anim style="--hero-delay:230ms">
                            Фото блюда — и ИИ посчитает калории и БЖУ. Подходы, веса и карта мышц покажут, как растут силовые. Один сервис вместо блокнота, таблиц и калькулятора.
                        </p>
                        <div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 sm:gap-4" data-hero-anim style="--hero-delay:360ms">
                            <button type="button" data-action="show-register" class="landing-btn landing-btn--primary landing-btn--lg">
                                Начать бесплатно
                                ${icon('arrowRight', 'w-4 h-4 landing-btn__arrow')}
                            </button>
                            <button type="button" data-action="show-auth" class="landing-btn landing-btn--secondary landing-btn--lg">
                                Уже есть аккаунт
                            </button>
                        </div>
                        <p class="landing-hero__trust" data-hero-anim style="--hero-delay:470ms">
                            Бесплатно · Без карты · Работает офлайн
                        </p>
                        <div class="landing-hero__chips flex flex-wrap items-center justify-center lg:justify-start gap-2" data-hero-anim style="--hero-delay:560ms">
                            <span class="landing-chip">${icon('camera', 'w-3.5 h-3.5')}Фото → КБЖУ за секунды</span>
                            <span class="landing-chip">${icon('dumbbell', 'w-3.5 h-3.5')}Карта мышц и тренировки</span>
                            <span class="landing-chip">${icon('sparkles', 'w-3.5 h-3.5')}ИИ-Синергия</span>
                        </div>
                    </div>

                    <div class="lg:col-span-5" data-hero-anim style="--hero-delay:300ms">
                        <div class="landing-phone-stage landing-phone-stage--hero">
                            <div class="landing-phone-halo" aria-hidden="true"></div>
                            <div class="landing-phone-dots" aria-hidden="true"></div>
                            <div class="landing-phone-tilt">
                                ${this.phoneFrame(`
                                    <div class="landing-phone-track" data-track="hero">
                                        ${heroSlides}
                                    </div>
                                `, { label: 'Экраны MyLofi: питание, тренировки и ИИ-Синергия — листайте свайпом', viewportClass: 'landing-phone-viewport--hero' })}
                            </div>

                            <div class="landing-float-card landing-float-card--one" aria-hidden="true">
                                <span class="landing-float-card__icon">${icon('camera', 'w-4 h-4')}</span>
                                <span class="landing-float-card__body">
                                    <span class="landing-float-card__value">580 ккал · белок 46 г</span>
                                    <span class="landing-float-card__label">Обед распознан по фото</span>
                                </span>
                            </div>
                            <div class="landing-float-card landing-float-card--two" aria-hidden="true">
                                <span class="landing-float-card__icon">${icon('dumbbell', 'w-4 h-4')}</span>
                                <span class="landing-float-card__body">
                                    <span class="landing-float-card__value">Жим лёжа 85 кг × 8</span>
                                    <span class="landing-float-card__label">Новый личный рекорд</span>
                                </span>
                            </div>
                            <div class="landing-float-card landing-float-card--three" aria-hidden="true">
                                <span class="landing-float-card__icon">${icon('sparkles', 'w-4 h-4')}</span>
                                <span class="landing-float-card__body">
                                    <span class="landing-float-card__value">ИИ-разбор: 8.6/10</span>
                                    <span class="landing-float-card__label">Питание и силовые</span>
                                </span>
                            </div>
                        </div>

                        ${this.swipeControls({
                            key: 'hero',
                            count: HERO_SLIDES.length,
                            labels: HERO_SLIDES.map(item => item.alt),
                            hint: 'листайте экраны свайпом',
                        })}

                        <div class="landing-hero-mobile-chips sm:hidden" aria-hidden="true">
                            <span class="landing-chip">580 ккал · белок 46 г</span>
                            <span class="landing-chip">Жим лёжа 85 кг × 8</span>
                            <span class="landing-chip">ИИ-разбор: 8.6/10</span>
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
                                <li class="landing-compare__row landing-compare__row--before" data-reveal="fade" style="--reveal-delay:${i * 110}ms">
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
                                <li class="landing-compare__row landing-compare__row--after" data-reveal="fade" style="--reveal-delay:${140 + i * 110}ms">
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
                        <article class="landing-card landing-step" data-reveal="fade" style="--reveal-delay:${i * 150}ms">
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
                 alt="${slide.alt || chapter.alt}" draggable="false"
                 class="landing-phone-screen landing-showcase-screen"
                 width="780" height="1695" decoding="async" loading="lazy"
                 ${i === 0 ? '' : 'aria-hidden="true"'} />
        `).join('');
    },

    chapterBlock(chapter) {
        const chapterIndex = chapter.index;
        const slides = getChapterSlides(chapterIndex);
        const totalSlides = slides.length;
        const hasMultiple = totalSlides > 1;
        const isMirrored = chapter.index % 2 === 1;

        const controls = hasMultiple ? this.swipeControls({
            key: 'chapter-carousel',
            count: totalSlides,
            labels: slides.map((slide, i) => `Скриншот ${i + 1} из ${totalSlides}: ${slide.alt || chapter.alt}`),
            hint: 'листайте свайпом',
            action: 'chapter-carousel-dot',
            chapter: chapterIndex,
        }) : '';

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
                    <h3 class="landing-chapter__title" data-reveal="fade" style="--reveal-delay:110ms">${chapter.title}</h3>
                    <p class="landing-chapter__text" data-reveal="fade" style="--reveal-delay:220ms">${chapter.text}</p>
                    <ul class="landing-chapter__points">
                        ${chapter.points.map((point, i) => `
                            <li class="landing-chapter__point" data-reveal="fade" style="--reveal-delay:${300 + i * 110}ms">
                                <span class="landing-chapter__check" aria-hidden="true">${icon('check', 'w-3.5 h-3.5')}</span>
                                <span>${point}</span>
                            </li>
                        `).join('')}
                    </ul>
                    ${chips}
                </div>

                <div class="w-full flex flex-col items-center">
                    <div class="landing-phone-stage" data-reveal="scale" style="--reveal-delay:160ms">
                        <div class="landing-phone-halo" aria-hidden="true"></div>
                        <div class="landing-phone-tilt">
                            ${this.phoneFrame(`
                                <div class="landing-phone-track" data-track="chapter-${chapterIndex}">
                                    ${this.showcaseSlides(chapterIndex)}
                                </div>
                            `, { label: `Скриншоты раздела «${chapter.tag}» — листайте свайпом` })}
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
                    subtitle: 'Карта мышц, фото еды и ИИ-выводы — каждый закрывает свою задачу, а вместе они дают полную картину.',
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
                <li class="landing-tier__feature" data-reveal="fade" style="--reveal-delay:${120 + i * 140 + fi * 70}ms">
                    <span class="landing-tier__check ${isPro ? 'landing-tier__check--pro' : ''}" aria-hidden="true">${icon('check', 'w-3.5 h-3.5')}</span>
                    <span>${feature}</span>
                </li>
            `).join('');

            return `
                <div class="${isPro ? 'landing-tier-wrap landing-tier-wrap--pro' : 'landing-tier-wrap'}" data-reveal="fade" style="--reveal-delay:${i * 160}ms">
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
     * Theme-aware screenshot paths for the landing swipe tracks.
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

        root.querySelectorAll('img[data-hero-slide]').forEach(img => {
            const item = HERO_SLIDES[Number(img.dataset.heroSlide)];
            if (!item) return;
            img.src = this.imageSrc(item.folder, item.slide);
        });

        this.updateControls(Theme.getMode());
    },

    /**
     * Initialise the public theme switcher rendered inside the landing
     * header and mobile header: sync the active highlight, and listen for
     * theme changes (manual toggle or system change routed through Theme) so
     * the screenshots flip too.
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

    /* ============ Swipe tracks (hero + showcase phones) ============ */

    _clearSwipes() {
        this._swipes.forEach(fn => {
            try { fn(); } catch (error) { console.warn('[Landing] Swipe cleanup failed:', error); }
        });
        this._swipes = [];
    },

    _setTrack(track, index, dx = 0, animate = true) {
        if (!track) return;
        if (animate) track.classList.remove('is-dragging');
        track.style.transform = `translate3d(calc(${-index * 100}% + ${dx}px), 0, 0)`;
    },

    /**
     * Pointer/touch drag + keyboard arrows for a phone swipe track. Slides are
     * flex children of `.landing-phone-track`; a horizontal drag past ~16% of
     * the phone width (or 36px) commits to the neighbouring slide, edges apply
     * light resistance. Vertical gestures fall through to page scrolling.
     */
    _bindSwipe(viewport, { track, count, getIndex, setIndex }) {
        if (!viewport || !track || count <= 1) return;

        const drag = { id: null, startX: 0, startY: 0, axis: null, dx: 0 };

        const onDown = (e) => {
            if (drag.id !== null) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            drag.id = e.pointerId;
            drag.startX = e.clientX;
            drag.startY = e.clientY;
            drag.axis = null;
            drag.dx = 0;
        };

        const onMove = (e) => {
            if (drag.id !== e.pointerId) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            if (!drag.axis) {
                if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                if (Math.abs(dx) > Math.abs(dy) * 1.1) {
                    drag.axis = 'x';
                    track.classList.add('is-dragging');
                    try { viewport.setPointerCapture(e.pointerId); } catch (error) { /* noop */ }
                } else {
                    drag.axis = 'y';
                    return;
                }
            }
            if (drag.axis !== 'x') return;
            if (e.cancelable) e.preventDefault();

            const index = getIndex();
            const atStart = index <= 0 && dx > 0;
            const atEnd = index >= count - 1 && dx < 0;
            drag.dx = dx;
            this._setTrack(track, index, (atStart || atEnd) ? dx * 0.32 : dx, false);
        };

        const finish = (e) => {
            if (drag.id !== e.pointerId) return;
            const { axis, dx } = drag;
            drag.id = null;
            drag.axis = null;
            if (axis !== 'x') return;

            const index = getIndex();
            const width = viewport.clientWidth || 1;
            const threshold = Math.max(36, Math.min(90, width * 0.16));
            let next = index;
            if (e.type !== 'pointercancel') {
                if (dx <= -threshold) next = Math.min(count - 1, index + 1);
                else if (dx >= threshold) next = Math.max(0, index - 1);
            }
            track.classList.remove('is-dragging');
            setIndex(next);
        };

        const onKey = (e) => {
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                setIndex(Math.min(count - 1, getIndex() + 1));
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setIndex(Math.max(0, getIndex() - 1));
            }
        };

        const onDragStart = (e) => e.preventDefault();

        viewport.addEventListener('pointerdown', onDown);
        viewport.addEventListener('pointermove', onMove);
        viewport.addEventListener('pointerup', finish);
        viewport.addEventListener('pointercancel', finish);
        viewport.addEventListener('keydown', onKey);
        viewport.addEventListener('dragstart', onDragStart);

        this._swipes.push(() => {
            viewport.removeEventListener('pointerdown', onDown);
            viewport.removeEventListener('pointermove', onMove);
            viewport.removeEventListener('pointerup', finish);
            viewport.removeEventListener('pointercancel', finish);
            viewport.removeEventListener('keydown', onKey);
            viewport.removeEventListener('dragstart', onDragStart);
        });
    },

    /* ============ Showcase + hero carousels ============ */

    /**
     * Landing showcase: every chapter owns an independent phone with a swipe
     * track (drag left/right or use arrow keys), pagination dots and a
     * counter. The hero phone is the same component with three best screens.
     * A single delegated click listener on the landing root handles the dots.
     */
    initShowcase(app) {
        const root = app.elements.screens.landing;
        if (this._carouselListener && root) {
            root.removeEventListener('click', this._carouselListener);
            this._carouselListener = null;
        }
        this._clearSwipes();
        if (!root) return;

        if (!this.state.carousel) this.state.carousel = {};

        const heroSlides = Array.from(root.querySelectorAll('img[data-hero-slide]'));
        const heroTrack = root.querySelector('[data-track="hero"]');
        const heroViewport = heroTrack?.closest('[data-swipe-viewport]');
        const heroCount = HERO_SLIDES.length;

        const updateHero = (slideIndex, animate = true) => {
            if (!heroTrack || !heroCount) return;
            let idx = Number(slideIndex);
            if (!Number.isFinite(idx)) idx = 0;
            idx = Math.max(0, Math.min(heroCount - 1, idx));
            this.state.hero = idx;

            this._setTrack(heroTrack, idx, 0, animate);

            heroSlides.forEach(slide => {
                const active = Number(slide.dataset.heroSlide) === idx;
                slide.classList.toggle('is-active', active);
                if (active) slide.removeAttribute('aria-hidden');
                else slide.setAttribute('aria-hidden', 'true');
            });

            root.querySelectorAll('[data-action="hero-slide-dot"]').forEach(dot => {
                const active = Number(dot.dataset.slide) === idx;
                dot.classList.toggle('is-active-dot', active);
                dot.setAttribute('aria-pressed', String(active));
            });

            const counter = root.querySelector('[data-swipe-counter="hero"]');
            if (counter) counter.textContent = `${idx + 1} / ${heroCount}`;
        };

        const chapterState = new Map();

        const setupChapter = (chapterIndex) => {
            const chapter = SHOWCASE_IMAGES[chapterIndex];
            if (!chapter) return;
            const slides = getChapterSlides(chapterIndex);
            const totalSlides = slides.length;
            if (totalSlides <= 1) return;
            const track = root.querySelector(`[data-track="chapter-${chapterIndex}"]`);
            const viewport = track?.closest('[data-swipe-viewport]');
            const domSlides = Array.from(root.querySelectorAll(`img[data-chapter="${chapterIndex}"][data-slide]`));

            const update = (slideIndex, animate = true) => {
                let idx = Number(slideIndex);
                if (!Number.isFinite(idx)) idx = 0;
                idx = Math.max(0, Math.min(totalSlides - 1, idx));
                this.state.carousel[chapterIndex] = idx;

                this._setTrack(track, idx, 0, animate);

                domSlides.forEach(slide => {
                    const active = Number(slide.dataset.slide) === idx;
                    slide.classList.toggle('is-active', active);
                    if (active) slide.removeAttribute('aria-hidden');
                    else slide.setAttribute('aria-hidden', 'true');
                });

                root.querySelectorAll(`[data-action="chapter-carousel-dot"][data-chapter="${chapterIndex}"]`).forEach(dot => {
                    const active = Number(dot.dataset.slide) === idx;
                    dot.classList.toggle('is-active-dot', active);
                    dot.setAttribute('aria-pressed', String(active));
                });

                const counter = root.querySelector(`[data-carousel-counter="${chapterIndex}"]`);
                if (counter) counter.textContent = `${idx + 1} / ${totalSlides}`;
            };

            chapterState.set(chapterIndex, update);
            update(this.state.carousel[chapterIndex] || 0, false);

            if (viewport && track) {
                this._bindSwipe(viewport, {
                    track,
                    count: totalSlides,
                    getIndex: () => this.state.carousel[chapterIndex] || 0,
                    setIndex: (next) => update(next),
                });
            }
        };

        const carouselListener = (e) => {
            const heroDot = e.target.closest('[data-action="hero-slide-dot"]');
            if (heroDot) {
                e.preventDefault();
                updateHero(Number(heroDot.dataset.slide));
                return;
            }
            const dotBtn = e.target.closest('[data-action="chapter-carousel-dot"]');
            if (dotBtn) {
                e.preventDefault();
                const ci = Number(dotBtn.dataset.chapter);
                const update = chapterState.get(ci);
                if (update) update(Number(dotBtn.dataset.slide));
            }
        };

        root.addEventListener('click', carouselListener);
        this._carouselListener = carouselListener;

        updateHero(this.state.hero || 0, false);
        if (heroViewport && heroTrack) {
            this._bindSwipe(heroViewport, {
                track: heroTrack,
                count: heroCount,
                getIndex: () => this.state.hero || 0,
                setIndex: (next) => updateHero(next),
            });
        }

        Array.from(root.querySelectorAll('[data-chapter-index]')).forEach(chapterEl => {
            setupChapter(Number(chapterEl.dataset.chapterIndex));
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
                // While dragging a swipe track the phone should stay still.
                if (e.buttons === 1) return;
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

    /* ============ Mobile header (always expanded) ============ */

    /**
     * Kept for backwards compatibility with App.toggleLandingMenu(): the
     * mobile navigation now lives permanently inside the header, so there is
     * no collapsible panel to toggle.
     */
    toggleMenu() {},

    /**
     * Detach the delegated listeners, observer and motion listeners from the
     * landing root. Called from App.destroy() and before a fresh render.
     */
    destroy(app) {
        this._clearReveal();
        this._clearMotion();
        this._clearSwipes();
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
