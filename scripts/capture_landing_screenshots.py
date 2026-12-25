#!/usr/bin/env python3
"""Capture fresh public landing screenshots from the real MyLofi app.

Prerequisites:
    * local server running at http://localhost:8000 (uvicorn app.main:app ...)
    * `python scripts/seed_landing_demo.py` already executed, so the demo PRO
      user has meals, workouts, measurements, templates and an active workout
      session (the active session is deleted by this script after capture)
    * Playwright chromium installed (`playwright install chromium`)
    * Pillow installed (part of the app requirements)

The script logs in as the demo user (credentials are configurable via CLI or
the LANDING_DEMO_EMAIL / LANDING_DEMO_PASSWORD env vars), walks the real mobile
app in dark and light themes and writes WebP files to
`static/images/{Black,White}/{nutrition,workout,sinergy}/<n>.webp`.
Raw PNG frames are kept in a temporary directory for visual review.

The seasonal New Year layer (snow, garland, Santa hat) is explicitly disabled
while capturing, so the screenshots always show the clean product UI.

Screens captured per theme (11 total):
    nutrition/1..3  — day dashboard, meal card, AI day summary
    workout/1..5    — muscle hero map, active workout, templates, progress
                      metrics, AI workout breakdown
    sinergy/1..3    — 7-day AI report, growth points, 30-day comparison

Usage:
    python scripts/capture_landing_screenshots.py
    python scripts/capture_landing_screenshots.py --base-url http://localhost:8000
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import tempfile
import time
from pathlib import Path

from PIL import Image
from playwright.async_api import Browser, BrowserContext, Page, async_playwright

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "static" / "images"

THEMES = [
    {"name": "dark", "folder": "Black", "color_scheme": "dark"},
    {"name": "light", "folder": "White", "color_scheme": "light"},
]

SCREENSHOT_CSS = """
#toast-container, #network-banner, .network-status-banner { display: none !important; }
#ny-snow, .ny-garland, .ny-santa-layer, .ny-santa-hat { display: none !important; }
*, *::before, *::after {
    animation-duration: 0.001s !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001s !important;
    transition-delay: 0s !important;
    caret-color: transparent !important;
}
::-webkit-scrollbar { display: none !important; }
html { scrollbar-width: none !important; }
"""

NO_NEW_YEAR_JSON = json.dumps({"new_year_enabled": False})


def optimize_webp(png_path: Path, webp_path: Path, quality: int = 82) -> int:
    webp_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = webp_path.with_name(webp_path.stem + ".tmp.webp")
    with Image.open(png_path) as img:
        img = img.convert("RGB")
        max_width = 780
        if img.width > max_width:
            height = round(img.height * max_width / img.width)
            img = img.resize((max_width, height), Image.LANCZOS)
        img.save(tmp_path, "WEBP", quality=quality, method=6)
    # Antivirus/thumbnailers on Windows occasionally hold a freshly written
    # file for a moment; retry the atomic replace instead of failing the run.
    last_error: OSError | None = None
    for _ in range(8):
        try:
            os.replace(tmp_path, webp_path)
            break
        except OSError as error:
            last_error = error
            time.sleep(0.25)
    else:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise last_error  # type: ignore[misc]
    return webp_path.stat().st_size


class Shooter:
    def __init__(self, out_dir: Path, png_dir: Path, quality: int = 82):
        self.out_dir = out_dir
        self.png_dir = png_dir
        self.quality = quality
        self.sizes: dict[str, int] = {}

    async def shoot(self, page: Page, theme: dict, folder: str, name: str) -> Path:
        png_path = self.png_dir / theme["name"] / folder / f"{name}.png"
        png_path.parent.mkdir(parents=True, exist_ok=True)
        await page.screenshot(path=str(png_path), full_page=False)
        webp_path = self.out_dir / theme["folder"] / folder / f"{name}.webp"
        size = await asyncio.to_thread(optimize_webp, png_path, webp_path, self.quality)
        key = f"{theme['folder']}/{folder}/{name}.webp"
        self.sizes[key] = size
        print(f"  saved {key} ({size // 1024} KB)")
        return webp_path


async def new_context(browser: Browser, theme: dict) -> BrowserContext:
    context = await browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        locale="ru-RU",
        color_scheme=theme["color_scheme"],
        user_agent=(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        ),
    )
    await context.add_init_script(
        "try {"
        f" localStorage.setItem('theme', {theme['name']!r});"
        " localStorage.setItem('mylofi:new_year_enabled', '0');"
        " localStorage.removeItem('logged_out');"
        " } catch (e) {}"
    )
    await context.route(
        "**/api/v1/features*",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json",
            body=NO_NEW_YEAR_JSON,
        ),
    )
    return context


async def login(page: Page, base_url: str, email: str, password: str) -> str:
    await page.goto(base_url, wait_until="domcontentloaded")
    await page.wait_for_selector("#app-splash", state="detached", timeout=20000)
    await page.wait_for_selector("#screen-landing:not(.hidden)", timeout=15000)
    await page.wait_for_timeout(400)
    await page.evaluate(
        """() => {
            const btn = document.querySelector('#screen-landing button[data-action="show-auth"]');
            if (btn) btn.click();
        }"""
    )
    await page.wait_for_selector("#login-form", timeout=10000)
    await page.fill('#login-form input[type="email"]', email)
    await page.fill('#login-form input[type="password"]', password)
    await page.click('button[type="submit"][form="login-form"]')
    await page.wait_for_selector("#screen-main:not(.hidden)", timeout=20000)
    await page.wait_for_selector("#page-content", timeout=10000)
    await page.wait_for_timeout(1200)
    token = await page.evaluate("() => localStorage.getItem('access_token')")
    if not token:
        raise RuntimeError("Login succeeded but no access token was stored")
    return token


async def prepare_page(page: Page) -> None:
    await page.add_style_tag(content=SCREENSHOT_CSS)
    try:
        await page.evaluate("() => document.fonts && document.fonts.ready")
    except Exception:
        pass
    await page.wait_for_timeout(350)


async def api_json(page: Page, token: str, path: str, method: str = "GET"):
    return await page.evaluate(
        """async ([token, path, method]) => {
            const response = await fetch(path, {
                method,
                headers: { Authorization: 'Bearer ' + token },
            });
            let body = null;
            try { body = await response.json(); } catch (e) {}
            return { status: response.status, body };
        }""",
        [token, path, method],
    )


async def scroll_carousel(page: Page, predicate_text: str | None = None, selector: str | None = None) -> None:
    await page.evaluate(
        """([text, selector]) => {
            const carousel = document.querySelector('#meal-carousel');
            if (!carousel) return;
            let slot = null;
            if (selector) {
                slot = document.querySelector(selector);
            } else if (text) {
                slot = Array.from(carousel.querySelectorAll('.meal-card-slot, .ai-synergy-stack-slot, .meal-action-stack-slot'))
                    .find(el => el.innerText.includes(text));
            }
            if (!slot) return;
            const target = slot.offsetLeft - 12;
            carousel.scrollLeft = Math.max(0, target);
        }""",
        [predicate_text, selector],
    )


async def scroll_page_to(page: Page, selector: str, top: int = 12) -> None:
    await page.evaluate(
        """([selector, top]) => {
            const pc = document.querySelector('#page-content');
            const el = document.querySelector(selector);
            if (!pc || !el) return;
            const pr = pc.getBoundingClientRect();
            const er = el.getBoundingClientRect();
            pc.scrollTop += er.top - pr.top - top;
        }""",
        [selector, top],
    )


async def reset_page_scroll(page: Page) -> None:
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            if (pc) pc.scrollTop = 0;
        }"""
    )


async def capture_nutrition(page: Page, shooter: Shooter, theme: dict) -> None:
    print(f"[{theme['name']}] nutrition")
    await page.wait_for_selector(".nutrition-dashboard", timeout=15000)
    await page.wait_for_selector(".meal-card-slot", timeout=15000)
    await page.wait_for_timeout(900)

    # Slide 1: day dashboard (ring of KBZHU + macros + totals) with the
    # day-summary card peeking from below the fold.
    await reset_page_scroll(page)
    await scroll_carousel(page, selector=".meal-action-stack-slot")
    await page.wait_for_timeout(600)
    await shooter.shoot(page, theme, "nutrition", "1")

    # Slide 2: lunch meal card with a real dish photo, KBZHU and verdict.
    await scroll_carousel(page, predicate_text="Куриная грудка")
    await page.wait_for_timeout(900)
    await reset_page_scroll(page)
    await page.wait_for_timeout(400)
    await shooter.shoot(page, theme, "nutrition", "2")

    # Slide 3: yesterday's AI daily recap with the four mini rings.
    await scroll_carousel(page, selector=".meal-action-stack-slot")
    await page.wait_for_timeout(700)
    await scroll_page_to(page, ".daily-summary", top=12)
    await page.wait_for_timeout(500)
    await shooter.shoot(page, theme, "nutrition", "3")


async def capture_workouts(page: Page, token: str, shooter: Shooter, theme: dict) -> None:
    print(f"[{theme['name']}] workouts")
    # Slide 1: workouts home with the interactive muscle hero map.
    await page.click('.nav-item[data-page="workouts"]')
    await page.wait_for_selector("[data-workouts-home]", timeout=15000)
    await page.wait_for_selector(".muscle-hero .body-map__hit", state="attached", timeout=15000)
    await page.wait_for_timeout(2600)
    await reset_page_scroll(page)
    await page.wait_for_timeout(700)
    await shooter.shoot(page, theme, "workout", "1")

    # Slide 3: templates list.
    await page.evaluate("() => { window.location.hash = '#workouts/templates'; }")
    await page.wait_for_function(
        "() => (document.querySelector('.workouts-subscreen-title')?.innerText || '').includes('Шаблоны')",
        timeout=15000,
    )
    await page.wait_for_timeout(1800)
    await reset_page_scroll(page)
    await page.wait_for_timeout(500)
    await shooter.shoot(page, theme, "workout", "3")

    # Slide 4: progress / metrics screen (load balance, exercise progress, records).
    await page.evaluate("() => { window.location.hash = '#workouts/progress/details'; }")
    await page.wait_for_selector(".progress-card", timeout=15000)
    await page.wait_for_timeout(2200)
    await reset_page_scroll(page)
    await page.wait_for_timeout(500)
    await shooter.shoot(page, theme, "workout", "4")

    # Slide 5: analysed workout with the AI coach breakdown.
    history = await api_json(page, token, "/api/v1/workouts/history?limit=20")
    sessions = (history["body"] or {}).get("sessions") or []
    analyzed = next((session for session in sessions if session.get("has_ai_analysis")), None)
    if analyzed is None:
        print("  warning: no analysed workout found; skipping workout/5")
        return
    await page.evaluate(
        "(id) => { window.location.hash = '#workouts/history/' + id; }",
        analyzed["id"],
    )
    ai_card = page.locator("#ai-workout-detail .ai-workout").first
    await ai_card.wait_for(state="visible", timeout=20000)
    await page.wait_for_timeout(900)
    # The workout frame header is sticky; keep the AI card top just below it.
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            const ai = document.querySelector('#ai-workout-detail .ai-workout');
            if (!pc || !ai) return;
            const pr = pc.getBoundingClientRect();
            const ar = ai.getBoundingClientRect();
            pc.scrollTop += ar.top - pr.top - 96;
        }"""
    )
    await page.wait_for_timeout(550)
    await shooter.shoot(page, theme, "workout", "5")


async def capture_synergy(page: Page, shooter: Shooter, theme: dict) -> None:
    print(f"[{theme['name']}] synergy")
    await page.click('.nav-item[data-page="nutrition"]')
    await page.wait_for_selector(".nutrition-dashboard", timeout=15000)
    await page.wait_for_timeout(1000)
    await reset_page_scroll(page)
    await scroll_carousel(page, selector=".ai-synergy-stack-slot")
    await page.wait_for_timeout(600)
    open_btn = page.locator('#page-content [data-action="open-ai-synergy-modal"]').first
    await open_btn.wait_for(state="visible", timeout=10000)
    await open_btn.click()
    await page.wait_for_selector(".ai-synergy-modal", state="visible", timeout=10000)
    await page.wait_for_timeout(800)

    # Slide 1: 7-day report (score ring, headline and metric tiles).
    await shooter.shoot(page, theme, "sinergy", "1")

    # Slide 2: growth points and recommendations.
    await page.evaluate(
        """() => {
            const body = document.querySelector('.ai-synergy-modal__body');
            if (!body) return;
            const section = Array.from(body.querySelectorAll('.ai-synergy-modal__analysis-section'))
                .find(el => el.innerText.toLowerCase().includes('точки роста'));
            if (!section) return;
            body.scrollTop += section.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
        }"""
    )
    await page.wait_for_timeout(550)
    await shooter.shoot(page, theme, "sinergy", "2")

    # Slide 3: the 30-day comparison report (period tab inside the modal).
    month_tab = page.locator('.ai-synergy-modal__filters [data-action="ai-synergy-period"][data-period="30"]').first
    if await month_tab.count():
        await month_tab.click()
        try:
            await page.wait_for_function(
                """() => {
                    const modal = document.querySelector('.ai-synergy-modal');
                    return !!modal && modal.innerText.includes('За месяц');
                }""",
                timeout=10000,
            )
        except Exception:
            await page.wait_for_timeout(1200)
        await page.wait_for_timeout(600)
        await page.evaluate(
            """() => {
                const body = document.querySelector('.ai-synergy-modal__body');
                if (body) body.scrollTop = 0;
            }"""
        )
        await page.wait_for_timeout(400)
        await shooter.shoot(page, theme, "sinergy", "3")

    # Close the modal so the next capture starts from a clean page.
    close_btn = page.locator('.ai-synergy-modal [data-action="close-ai-synergy-modal"]').first
    if await close_btn.count():
        await close_btn.click()
    else:
        await page.keyboard.press("Escape")
    await page.wait_for_selector(".ai-synergy-modal", state="detached", timeout=5000)


async def capture_active_workout(page: Page, token: str, shooter: Shooter, theme: dict) -> int | None:
    print(f"[{theme['name']}] active workout")
    res = await api_json(page, token, "/api/v1/workouts/sessions/active")
    active = res["body"] if res["status"] == 200 else None
    if not active or not active.get("id"):
        raise RuntimeError(
            "No active workout session found for the demo user. "
            "Run `python scripts/seed_landing_demo.py` right before capturing."
        )
    session_id = active["id"]
    await page.evaluate("(id) => { window.location.hash = '#workouts/session/' + id; }", session_id)
    await page.wait_for_selector(".set-row", timeout=15000)
    await page.wait_for_timeout(1400)
    await reset_page_scroll(page)
    await page.wait_for_timeout(350)
    await shooter.shoot(page, theme, "workout", "2")
    return session_id


async def run(args: argparse.Namespace) -> None:
    out_dir = Path(args.out).resolve()
    png_dir = Path(
        args.png_dir or Path(tempfile.gettempdir()) / "mylofi-landing-shots"
    ).resolve()
    png_dir.mkdir(parents=True, exist_ok=True)
    shooter = Shooter(out_dir, png_dir, quality=args.quality)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)

        # Phase 1: active workout screen. The seeded active session is shared by
        # both themes, so capture it in dark and light before deleting it.
        active_id = None
        for theme in THEMES:
            context = await new_context(browser, theme)
            page = await context.new_page()
            try:
                token = await login(page, args.base_url, args.email, args.password)
                await prepare_page(page)
                active_id = await capture_active_workout(page, token, shooter, theme)
            finally:
                await context.close()

        if active_id is not None:
            context = await new_context(browser, THEMES[0])
            page = await context.new_page()
            try:
                token = await login(page, args.base_url, args.email, args.password)
                res = await api_json(page, token, f"/api/v1/workouts/sessions/{active_id}", method="DELETE")
                print(f"Removed active demo session {active_id}: HTTP {res['status']}")
            finally:
                await context.close()

        # Phase 2: all other screens on a clean account state (no active session).
        for theme in THEMES:
            context = await new_context(browser, theme)
            page = await context.new_page()
            try:
                token = await login(page, args.base_url, args.email, args.password)
                await prepare_page(page)
                await capture_nutrition(page, shooter, theme)
                await capture_workouts(page, token, shooter, theme)
                await capture_synergy(page, shooter, theme)
            finally:
                await context.close()

        await browser.close()

    print("\nSummary (WebP sizes):")
    for theme in THEMES:
        entries = {k: v for k, v in shooter.sizes.items() if k.startswith(f"{theme['folder']}/")}
        total = sum(entries.values())
        print(f"  {theme['folder']}: {len(entries)} images, {total / 1024:.0f} KB total")
    print(f"Raw PNG frames kept in: {png_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default=os.environ.get("LANDING_BASE_URL", "http://localhost:8000"))
    parser.add_argument("--email", default=os.environ.get("LANDING_DEMO_EMAIL", "premium_user@mylofi.test"))
    parser.add_argument("--password", default=os.environ.get("LANDING_DEMO_PASSWORD", "Password123!"))
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--png-dir", default=None)
    parser.add_argument("--quality", type=int, default=82)
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
