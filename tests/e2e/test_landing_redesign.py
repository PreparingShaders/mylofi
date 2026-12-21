"""E2E tests for the redesigned public landing page (Playwright).

Run with the app server on http://localhost:8000:
    pytest tests/e2e/test_landing_redesign.py -v
"""

import pytest
import pytest_asyncio
from playwright.async_api import Browser, BrowserContext, Page, async_playwright, expect

BASE_URL = "http://localhost:8000"


@pytest_asyncio.fixture(scope="function")
async def browser():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        yield browser
        await browser.close()


@pytest_asyncio.fixture(scope="function")
async def context(browser: Browser):
    context = await browser.new_context(
        viewport={"width": 390, "height": 844},
        user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
    )
    yield context
    await context.close()


@pytest_asyncio.fixture(scope="function")
async def page(context: BrowserContext):
    page = await context.new_page()
    yield page
    await page.close()


async def wait_for_landing(page: Page) -> None:
    await page.goto(BASE_URL)
    await page.wait_for_selector("#app-splash", state="detached", timeout=15000)
    await page.wait_for_selector("#screen-landing:not(.hidden)", state="visible", timeout=10000)
    await page.wait_for_selector("#screen-landing .landing-page", timeout=10000)
    await page.wait_for_timeout(350)


async def js_click(page: Page, selector: str) -> None:
    await page.evaluate(
        """(selector) => {
            const el = document.querySelector(selector);
            if (!el) throw new Error('Element not found: ' + selector);
            el.click();
        }""",
        selector,
    )


async def close_auth_modal(page: Page) -> None:
    await js_click(page, '.auth-modal button[data-action="close-auth-modal"]')
    await page.wait_for_selector(".auth-modal", state="detached", timeout=5000)


async def close_feedback_modal(page: Page) -> None:
    await js_click(page, '[data-action="close-feedback-modal"]')
    await page.wait_for_selector("#feedback-modal-panel", state="detached", timeout=5000)


@pytest.mark.asyncio
async def test_landing_sections_and_hero_visible_without_auth(page: Page):
    await wait_for_landing(page)

    h1 = page.locator("#landing-hero h1")
    await expect(h1).to_be_visible()
    assert "Форма — в цифрах" in (await h1.inner_text())

    for section_id in (
        "#landing-hero",
        "#landing-before-after",
        "#landing-how",
        "#landing-nutrition",
        "#landing-workouts",
        "#landing-ai-synergy",
        "#landing-pricing",
        "#landing-final-cta",
    ):
        assert await page.locator(section_id).count() == 1, f"Missing section {section_id}"

    footer_text = await page.locator(".landing-footer").inner_text()
    assert "© 2026 MyLofi.live" in footer_text
    assert "Обратная связь" in footer_text

    hero_primary = page.locator('#landing-hero button[data-action="show-register"]')
    assert await hero_primary.count() == 1
    assert "Начать бесплатно" in (await hero_primary.inner_text())
    assert await page.locator('#landing-hero button[data-action="show-auth"]').count() == 1

    text = await page.locator("#screen-landing").inner_text()
    assert "Три шага до понятной картины" in text
    assert "Три инструмента, которые работают вместе" in text
    assert "Бесплатный старт — и PRO в разработке" in text
    assert "Всё начинается с одного приёма пищи" in text
    # Neutral tone: no informal "ты"/"твой" in the landing copy.
    lowered = text.lower()
    for forbidden in (" твой", " твоя", " твоё", " твои", " тебе", " тебя", " сфотографируй", " начни "):
        assert forbidden not in lowered, f"Informal wording found: {forbidden!r}"


@pytest.mark.asyncio
async def test_landing_ctas_open_auth_and_feedback_modals(page: Page):
    await wait_for_landing(page)

    auth_cases = [
        '#screen-landing header button[data-action="show-auth"]',
        '#landing-hero button[data-action="show-auth"]',
        '#landing-final-cta button[data-action="show-auth"]',
    ]
    for selector in auth_cases:
        await js_click(page, selector)
        await page.wait_for_selector("#login-form", state="visible", timeout=5000)
        await close_auth_modal(page)

    register_cases = [
        '#screen-landing header button[data-action="show-register"]',
        '#landing-hero button[data-action="show-register"]',
        '#landing-pricing button[data-action="show-register"]',
        '#landing-final-cta button[data-action="show-register"]',
    ]
    for selector in register_cases:
        await js_click(page, selector)
        await page.wait_for_selector("#register-form", state="visible", timeout=5000)
        await close_auth_modal(page)

    await js_click(page, '#landing-pricing button[data-action="open-feedback-modal"]')
    await page.wait_for_selector("#feedback-modal-panel", state="visible", timeout=5000)
    await close_feedback_modal(page)


@pytest.mark.asyncio
async def test_theme_switcher_updates_class_controls_and_screenshot_theme(browser: Browser):
    context = await browser.new_context(viewport={"width": 1280, "height": 900})
    page = await context.new_page()
    try:
        await wait_for_landing(page)

        await page.click('[data-landing-theme-btn][data-theme="dark"]')
        await page.wait_for_function("() => document.documentElement.classList.contains('dark')")
        hero_src = await page.locator("img[data-hero-image]").get_attribute("src")
        slide_src = await page.locator('img.landing-showcase-screen[data-chapter="0"][data-slide="0"]').get_attribute("src")
        assert "/static/images/Black/" in hero_src
        assert "/static/images/Black/" in slide_src
        dark_btn = page.locator('[data-landing-theme-btn][data-theme="dark"]').first
        assert await dark_btn.get_attribute("aria-pressed") == "true"

        await page.click('[data-landing-theme-btn][data-theme="light"]')
        await page.wait_for_function("() => !document.documentElement.classList.contains('dark')")
        hero_src = await page.locator("img[data-hero-image]").get_attribute("src")
        slide_src = await page.locator('img.landing-showcase-screen[data-chapter="0"][data-slide="0"]').get_attribute("src")
        assert "/static/images/White/" in hero_src
        assert "/static/images/White/" in slide_src
        light_btn = page.locator('[data-landing-theme-btn][data-theme="light"]').first
        assert await light_btn.get_attribute("aria-pressed") == "true"
        assert await page.evaluate("() => document.querySelectorAll('#landing-theme [data-landing-theme-btn]').length") == 3
    finally:
        await context.close()


@pytest.mark.asyncio
async def test_carousel_switches_slides_dots_counter_and_clamps_at_edges(page: Page):
    await wait_for_landing(page)

    def chapter_selector(chapter: int, kind: str) -> str:
        return f'.landing-carousel-arrow[data-action="chapter-carousel-{kind}"][data-chapter="{chapter}"]'

    prev0 = page.locator(chapter_selector(0, "prev"))
    next0 = page.locator(chapter_selector(0, "next"))
    await expect(prev0).to_be_disabled()
    await expect(next0).to_be_enabled()
    assert (await page.locator('[data-carousel-counter="0"]').inner_text()).strip() == "1 / 3"

    await js_click(page, chapter_selector(0, "next"))
    await page.wait_for_timeout(150)
    assert (await page.locator('[data-carousel-counter="0"]').inner_text()).strip() == "2 / 3"
    assert await page.locator('img[data-chapter="0"][data-slide="1"]').get_attribute("aria-hidden") is None
    assert await page.locator('img[data-chapter="0"][data-slide="0"]').get_attribute("aria-hidden") == "true"
    assert await page.locator('.landing-carousel-dot[data-chapter="0"][data-slide="1"]').get_attribute("aria-pressed") == "true"
    await expect(prev0).to_be_enabled()
    await expect(next0).to_be_enabled()

    await js_click(page, chapter_selector(0, "next"))
    await page.wait_for_timeout(150)
    assert (await page.locator('[data-carousel-counter="0"]').inner_text()).strip() == "3 / 3"
    await expect(next0).to_be_disabled()
    assert await page.locator('img[data-chapter="0"][data-slide="2"]').get_attribute("aria-hidden") is None

    await js_click(page, '.landing-carousel-dot[data-chapter="0"][data-slide="0"]')
    await page.wait_for_timeout(150)
    assert (await page.locator('[data-carousel-counter="0"]').inner_text()).strip() == "1 / 3"
    await expect(prev0).to_be_disabled()

    # Workout chapter has four slides.
    assert (await page.locator('[data-carousel-counter="1"]').inner_text()).strip() == "1 / 4"
    for _ in range(3):
        await js_click(page, chapter_selector(1, "next"))
        await page.wait_for_timeout(120)
    assert (await page.locator('[data-carousel-counter="1"]').inner_text()).strip() == "4 / 4"
    await expect(page.locator(chapter_selector(1, "next"))).to_be_disabled()
    assert await page.locator('img[data-chapter="1"][data-slide="3"]').get_attribute("aria-hidden") is None

    assert await page.locator('img.landing-showcase-screen[data-chapter="0"]').count() == 3
    assert await page.locator('img.landing-showcase-screen[data-chapter="1"]').count() == 4
    assert await page.locator('img.landing-showcase-screen[data-chapter="2"]').count() == 3


@pytest.mark.asyncio
async def test_showcase_images_exist_for_both_themes_and_have_alts(page: Page, context: BrowserContext):
    await wait_for_landing(page)

    images = await page.evaluate(
        """() => Array.from(document.querySelectorAll('#screen-landing img[data-chapter][data-slide], #screen-landing img[data-hero-image]'))
            .map(img => ({ src: img.getAttribute('src'), alt: img.getAttribute('alt') || '' }))"""
    )
    assert len(images) == 11  # 10 slides + hero phone
    for image in images:
        assert image["alt"].strip(), f"Missing alt for {image['src']}"
        paths = {image["src"]}
        if "/Black/" in image["src"]:
            paths.add(image["src"].replace("/Black/", "/White/"))
        elif "/White/" in image["src"]:
            paths.add(image["src"].replace("/White/", "/Black/"))
        for path in paths:
            response = await context.request.get(BASE_URL + path)
            assert response.status == 200, f"Image not available ({response.status}): {path}"


@pytest.mark.asyncio
async def test_mobile_menu_navigation_and_focus_management(page: Page):
    await wait_for_landing(page)

    toggle = page.locator('[data-action="toggle-landing-menu"]')
    await toggle.click()
    await page.wait_for_selector("[data-landing-menu-panel].is-open", state="visible", timeout=3000)
    assert await toggle.get_attribute("aria-expanded") == "true"

    for href in ("#landing-nutrition", "#landing-workouts", "#landing-ai-synergy", "#landing-pricing"):
        assert await page.locator(f'#landing-menu-panel a[href="{href}"]').count() == 1
    assert await page.locator('#landing-menu-panel button[data-action="show-register"]').count() == 1
    assert await page.locator('#landing-menu-panel [data-landing-theme-btn]').count() == 3

    await page.click('#landing-menu-panel a[href="#landing-pricing"]')
    await page.wait_for_function(
        "() => document.querySelector('[data-action=\"toggle-landing-menu\"]').getAttribute('aria-expanded') === 'false'"
    )
    await page.wait_for_function(
        """() => {
            const scroller = document.querySelector('.landing-page');
            const section = document.querySelector('#landing-pricing');
            const top = section.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            return top >= 20 && top <= 200;
        }""",
        timeout=5000,
    )
    assert await page.evaluate("() => location.hash") == "#landing-pricing"
    offsets = await page.evaluate(
        """() => {
            const scroller = document.querySelector('.landing-page');
            const section = document.querySelector('#landing-pricing');
            return {
                scrollTop: scroller.scrollTop,
                sectionTop: section.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
            };
        }"""
    )
    assert offsets["scrollTop"] > 100
    assert 20 <= offsets["sectionTop"] <= 200

    await toggle.click()
    await page.wait_for_selector("[data-landing-menu-panel].is-open", state="visible", timeout=3000)
    await page.keyboard.press("Escape")
    await page.wait_for_function(
        "() => document.querySelector('[data-action=\"toggle-landing-menu\"]').getAttribute('aria-expanded') === 'false'"
    )
    await page.wait_for_timeout(120)
    assert await page.evaluate(
        "() => document.activeElement === document.querySelector('[data-action=\"toggle-landing-menu\"]')"
    )


@pytest.mark.asyncio
async def test_pricing_limits_and_pro_coming_soon(page: Page):
    await wait_for_landing(page)
    text = await page.locator("#landing-pricing").inner_text()
    lowered = text.lower()

    for expected in (
        "5 фото блюд в день",
        "1 раз в 7 дней",
        "7 дней ИИ-итогов",
        "ИИ-Синергия",
        "В РАЗРАБОТКЕ",
        "Планируемые возможности",
        "Скоро",
        "Задать вопрос",
    ):
        assert expected.lower() in lowered, f"Pricing is missing: {expected}"

    for forbidden in ("купить", "подключить", "₽", "руб."):
        assert forbidden not in lowered, f"Pricing must not promise purchases/prices: {forbidden}"

    free_cta = page.locator('#landing-pricing [data-action="show-register"]')
    assert await free_cta.count() == 1
    assert "Начать бесплатно" in (await free_cta.inner_text())

    soon = page.locator("#landing-pricing button.landing-btn--disabled")
    assert await soon.count() == 1
    assert (await soon.inner_text()).strip() == "Скоро"
    await expect(soon).to_be_disabled()
    assert await soon.get_attribute("aria-disabled") == "true"
    assert await soon.get_attribute("data-action") is None

    await js_click(page, '#landing-pricing button[data-action="open-feedback-modal"]')
    await page.wait_for_selector("#feedback-modal-panel", state="visible", timeout=5000)
    await close_feedback_modal(page)


@pytest.mark.asyncio
async def test_reduced_motion_shows_content_without_animation(browser: Browser):
    context = await browser.new_context(
        viewport={"width": 390, "height": 844},
        reduced_motion="reduce",
    )
    page = await context.new_page()
    try:
        await wait_for_landing(page)
        state = await page.evaluate(
            """() => {
                const scroller = document.querySelector('.landing-page');
                const reveals = Array.from(document.querySelectorAll('#screen-landing [data-reveal]'));
                const visibleReveals = reveals.filter(el => {
                    const style = getComputedStyle(el);
                    return style.opacity === '1' && style.visibility !== 'hidden';
                }).length;
                const hero = document.querySelector('.landing-hero__title');
                const heroStyle = hero ? getComputedStyle(hero) : null;
                const heroHidden = Array.from(document.querySelectorAll('.landing-hero [data-hero-anim]'))
                    .filter(el => getComputedStyle(el).opacity !== '1').length;
                const floatCard = document.querySelector('.landing-float-card');
                return {
                    total: reveals.length,
                    visibleReveals,
                    heroOpacity: heroStyle ? heroStyle.opacity : null,
                    heroAnimation: heroStyle ? heroStyle.animationName : null,
                    heroHidden,
                    scrollBehavior: getComputedStyle(scroller).scrollBehavior,
                    floatAnimation: floatCard ? getComputedStyle(floatCard).animationName : 'none',
                };
            }"""
        )
        assert state["total"] > 0
        assert state["visibleReveals"] == state["total"], state
        assert state["heroOpacity"] == "1"
        assert state["heroAnimation"] == "none"
        assert state["heroHidden"] == 0
        assert state["scrollBehavior"] == "auto"
        assert state["floatAnimation"] == "none"
    finally:
        await context.close()


@pytest.mark.asyncio
async def test_scroll_reveals_every_section_and_updates_progress(page: Page):
    await wait_for_landing(page)

    result = await page.evaluate(
        """async () => {
            const scroller = document.querySelector('.landing-page');
            const header = document.querySelector('[data-landing-header]');
            const bar = document.querySelector('[data-landing-progress]');
            const before = header.classList.contains('is-scrolled');
            const reveals = Array.from(document.querySelectorAll('#screen-landing [data-reveal]'));
            const seen = new Set();
            scroller.style.scrollBehavior = 'auto';
            for (let y = 0; y <= scroller.scrollHeight; y += 300) {
                scroller.scrollTop = y;
                await new Promise(resolve => setTimeout(resolve, 80));
                reveals.forEach(el => { if (el.classList.contains('is-visible')) seen.add(el); });
            }
            scroller.scrollTop = scroller.scrollHeight;
            await new Promise(resolve => setTimeout(resolve, 600));
            const visibleAtEnd = reveals.filter(el => el.classList.contains('is-visible')).length;

            const finalCta = document.querySelector('#landing-final-cta');
            const finalReveal = finalCta ? finalCta.querySelector('[data-reveal]') : null;
            const finalVisibleAtEnd = !!finalReveal?.classList.contains('is-visible');

            scroller.scrollTop = 0;
            await new Promise(resolve => setTimeout(resolve, 200));
            const finalHiddenAtTop = !!finalReveal && !finalReveal.classList.contains('is-visible');

            scroller.scrollTop = scroller.scrollHeight;
            await new Promise(resolve => setTimeout(resolve, 750));
            const finalRevealedAgain = !!finalReveal?.classList.contains('is-visible');

            return {
                total: reveals.length,
                seen: seen.size,
                visibleAtEnd,
                finalVisibleAtEnd,
                finalHiddenAtTop,
                finalRevealedAgain,
                headerScrolledBefore: before,
                headerScrolledAfter: header.classList.contains('is-scrolled'),
                progressTransform: bar ? bar.style.transform : '',
                scrollHeight: scroller.scrollHeight,
            };
        }"""
    )
    assert result["total"] > 20
    assert result["seen"] == result["total"], result
    assert 0 < result["visibleAtEnd"] < result["total"], result
    assert result["finalVisibleAtEnd"] is True
    assert result["finalHiddenAtTop"] is True
    assert result["finalRevealedAgain"] is True
    assert result["headerScrolledBefore"] is False
    assert result["headerScrolledAfter"] is True
    assert result["progressTransform"].startswith("scaleX(1"), result["progressTransform"]


@pytest.mark.asyncio
async def test_no_horizontal_overflow_on_360px(browser: Browser):
    context = await browser.new_context(viewport={"width": 360, "height": 800})
    page = await context.new_page()
    try:
        await wait_for_landing(page)
        result = await page.evaluate(
            """() => {
                const scroller = document.querySelector('.landing-page');
                const header = document.querySelector('[data-landing-header]');
                return {
                    docScrollWidth: document.documentElement.scrollWidth,
                    windowWidth: window.innerWidth,
                    pageScrollWidth: scroller.scrollWidth,
                    pageClientWidth: scroller.clientWidth,
                    headerButtons: Array.from(document.querySelectorAll('#screen-landing a, #screen-landing button'))
                        .filter(el => {
                            const style = getComputedStyle(el);
                            const rect = el.getBoundingClientRect();
                            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
                        })
                        .filter(el => {
                            const rect = el.getBoundingClientRect();
                            return rect.left < -1 || rect.right > window.innerWidth + 1;
                        })
                        .slice(0, 5)
                        .map(el => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40)),
                    headerRight: header.getBoundingClientRect().right,
                };
            }"""
        )
        assert result["docScrollWidth"] <= result["windowWidth"]
        assert result["pageScrollWidth"] <= result["pageClientWidth"] + 1
        assert result["headerButtons"] == [], result["headerButtons"]
        assert result["headerRight"] <= result["windowWidth"] + 1
    finally:
        await context.close()
