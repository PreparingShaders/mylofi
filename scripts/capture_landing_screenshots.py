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

Usage:
    python scripts/capture_landing_screenshots.py
    python scripts/capture_landing_screenshots.py --base-url http://localhost:8000
"""

from __future__ import annotations

import argparse
import asyncio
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
        "try { localStorage.setItem('theme', %r); localStorage.removeItem('logged_out'); } catch (e) {}"
        % theme["name"]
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
            const cb = carousel.getBoundingClientRect();
            const sb = slot.getBoundingClientRect();
            const target = carousel.scrollLeft + (sb.left - cb.left) - (carousel.clientWidth - slot.clientWidth) / 2;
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


async def scroll_page_to_text(page: Page, text: str, top: int = 12) -> None:
    await page.evaluate(
        """([text, top]) => {
            const pc = document.querySelector('#page-content');
            if (!pc) return;
            const el = Array.from(pc.querySelectorAll('.meal-card-slot')).find(node => node.innerText.includes(text));
            if (!el) return;
            const pr = pc.getBoundingClientRect();
            const er = el.getBoundingClientRect();
            pc.scrollTop += er.top - pr.top - top;
        }""",
        [text, top],
    )


async def capture_nutrition(page: Page, shooter: Shooter, theme: dict) -> None:
    print(f"[{theme['name']}] nutrition")
    await page.wait_for_selector(".nutrition-dashboard", timeout=15000)
    await page.wait_for_selector(".meal-card-slot", timeout=15000)
    await page.wait_for_timeout(600)

    # Slide 1: day dashboard (ring of KBZHU + totals).
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            if (pc) pc.scrollTop = 0;
            const carousel = document.querySelector('#meal-carousel');
            if (carousel) carousel.scrollLeft = 0;
        }"""
    )
    await page.wait_for_timeout(400)
    await shooter.shoot(page, theme, "nutrition", "1")

    # Slide 2: bowl meal card with photo, KBZHU and nutritionist verdict.
    await scroll_carousel(page, predicate_text="Боул с курицей")
    await page.wait_for_timeout(700)
    await scroll_page_to_text(page, "Боул с курицей", top=8)
    await page.wait_for_timeout(500)
    await shooter.shoot(page, theme, "nutrition", "2")

    # Slide 3: yesterday's AI daily recap.
    await scroll_carousel(page, selector=".meal-action-stack-slot")
    await page.wait_for_timeout(600)
    await scroll_page_to(page, ".daily-summary", top=12)
    await page.wait_for_timeout(450)
    await shooter.shoot(page, theme, "nutrition", "3")


async def capture_synergy(page: Page, shooter: Shooter, theme: dict) -> None:
    print(f"[{theme['name']}] synergy")
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            if (pc) pc.scrollTop = 0;
        }"""
    )
    await scroll_carousel(page, selector=".ai-synergy-stack-slot")
    await page.wait_for_timeout(500)
    open_btn = page.locator('#page-content [data-action="open-ai-synergy-modal"]').first
    await open_btn.wait_for(state="visible", timeout=10000)
    await open_btn.click()
    await page.wait_for_selector(".ai-synergy-modal", state="visible", timeout=10000)
    await page.wait_for_timeout(700)

    await shooter.shoot(page, theme, "sinergy", "1")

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
    await page.wait_for_timeout(450)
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
        await page.wait_for_timeout(500)
        # Close and reopen the modal once readiness for the 30-day window has
        # settled, so the footer reflects the ready state instead of a race.
        close_btn = page.locator('.ai-synergy-modal [data-action="close-ai-synergy-modal"]').first
        if await close_btn.count():
            await close_btn.click()
            await page.wait_for_selector(".ai-synergy-modal", state="detached", timeout=5000)
        await page.wait_for_timeout(700)
        reopen_btn = page.locator('#page-content [data-action="open-ai-synergy-modal"]').first
        await reopen_btn.wait_for(state="visible", timeout=8000)
        await reopen_btn.click()
        await page.wait_for_selector(".ai-synergy-modal", state="visible", timeout=10000)
        await page.wait_for_timeout(600)
        await page.evaluate(
            """() => {
                const body = document.querySelector('.ai-synergy-modal__body');
                if (body) body.scrollTop = 0;
            }"""
        )
        await page.wait_for_timeout(350)
        await shooter.shoot(page, theme, "sinergy", "3")

    # Close the modal so the subsequent navigation starts from a clean page.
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
    await page.wait_for_timeout(900)
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            if (pc) pc.scrollTop = 0;
        }"""
    )
    await page.wait_for_timeout(250)
    await shooter.shoot(page, theme, "workout", "2")
    return session_id


async def capture_workouts(page: Page, token: str, shooter: Shooter, theme: dict) -> None:
    print(f"[{theme['name']}] workouts")
    # Diary (default workouts tab).
    await page.click('.nav-item[data-page="workouts"]')
    await page.wait_for_selector("#workouts-body", timeout=15000)
    await page.wait_for_timeout(1800)
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            if (pc) pc.scrollTop = 0;
        }"""
    )
    await page.wait_for_timeout(350)
    await shooter.shoot(page, theme, "workout", "1")

    # Progress overview with weekly tonnage + personal records.
    progress_tab = page.locator('[data-workout-tab="progress"]').first
    await progress_tab.click()
    await page.wait_for_selector(".workout-kpi-card", timeout=15000)
    await page.wait_for_timeout(1500)
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            if (pc) pc.scrollTop = 0;
        }"""
    )
    await page.wait_for_timeout(350)
    await shooter.shoot(page, theme, "workout", "3")

    # Analysed workout history detail (AI coach breakdown).
    history = await api_json(page, token, "/api/v1/workouts/history?limit=20")
    sessions = (history["body"] or {}).get("sessions") or []
    analyzed = next((s for s in sessions if s.get("has_ai_analysis")), None)
    if analyzed is None:
        print("  warning: no analysed workout found; skipping workout/4")
        return
    await page.evaluate(
        "(id) => { window.location.hash = '#workouts/progress/history/' + id; }",
        analyzed["id"],
    )
    ai_card = page.locator("#ai-workout-detail .ai-workout").first
    await ai_card.wait_for(state="visible", timeout=20000)
    await page.wait_for_timeout(700)
    # The workout frame header is sticky; keep the AI card top just below it.
    await page.evaluate(
        """() => {
            const pc = document.querySelector('#page-content');
            const ai = document.querySelector('#ai-workout-detail .ai-workout');
            if (!pc || !ai) return;
            const pr = pc.getBoundingClientRect();
            const ar = ai.getBoundingClientRect();
            const targetTop = 148;
            pc.scrollTop += ar.top - pr.top - targetTop;
        }"""
    )
    await page.wait_for_timeout(450)
    await shooter.shoot(page, theme, "workout", "4")


async def run(args: argparse.Namespace) -> None:
    out_dir = Path(args.out).resolve()
    png_dir = Path(
        args.png_dir or Path(tempfile.gettempdir()) / "mylofi-landing-shots"
    ).resolve()
    png_dir.mkdir(parents=True, exist_ok=True)
    shooter = Shooter(out_dir, png_dir, quality=args.quality)

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)

        # Phase 1: active workout screen (the seeded active session is shared
        # by both themes, so capture it before deleting it).
        phase1: dict[str, dict] = {}
        active_id = None
        for theme in THEMES:
            context = await new_context(browser, theme)
            page = await context.new_page()
            token = await login(page, args.base_url, args.email, args.password)
            await prepare_page(page)
            active_id = await capture_active_workout(page, token, shooter, theme)
            phase1[theme["name"]] = {"context": context, "page": page, "token": token}

        # Delete the active demo session so the diary/progress screens are clean.
        if active_id is not None:
            dark_page = phase1["dark"]["page"]
            dark_token = phase1["dark"]["token"]
            res = await api_json(dark_page, dark_token, f"/api/v1/workouts/sessions/{active_id}", method="DELETE")
            print(f"Removed active demo session {active_id}: HTTP {res['status']}")

        for entry in phase1.values():
            await entry["context"].close()

        # Phase 2: all other screens on a clean account state.
        for theme in THEMES:
            context = await new_context(browser, theme)
            page = await context.new_page()
            try:
                token = await login(page, args.base_url, args.email, args.password)
                await prepare_page(page)
                await capture_nutrition(page, shooter, theme)
                await capture_synergy(page, shooter, theme)
                await capture_workouts(page, token, shooter, theme)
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
