"""
E2E tests for authentication and navigation using Playwright.

Run with: pytest tests/e2e/test_auth_and_navigation.py -v
"""

import asyncio
import base64
import json
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import pytest
import pytest_asyncio
from app.core.config import get_settings
from app.models import User, VerificationCode
from app.services.auth import create_access_token, hash_verification_code
from playwright.async_api import BrowserContext, Page, async_playwright
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BASE_URL = "http://localhost:8000"

# A real 8x8 PNG: the upload flow runs `compressImage` first, so the bytes
# have to be decodable or the test would exercise a different fallback path.
TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8EaDBgA0wYRUdtBIA/ygBUMG5Z0IAAAAASUVORK5CYII="
)


@asynccontextmanager
async def fresh_db():
    """A session on its own engine, disposed with its loop.

    pytest-asyncio gives every test its own event loop, while the app's global
    engine pools asyncpg connections bound to the loop that opened them. Reusing
    that pool here raises "attached to a different loop" on the second test, so
    e2e helpers that read/write the DB directly open a throwaway engine.
    """
    engine = create_async_engine(get_settings().DATABASE_URL, echo=False)
    maker = async_sessionmaker(
        engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    try:
        async with maker() as session:
            yield session
    finally:
        await engine.dispose()


async def get_latest_verification_code(email: str) -> str | None:
    """Fetch the most recent unexpired verification code for *email* from the DB.

    The DB stores only a keyed hash of the 6-digit code, so for e2e tests we
    recover the code from the small 10^6 keyspace locally (the test process
    has the same SECRET_KEY as the server).
    """
    async with fresh_db() as db:
        stmt = (
            select(VerificationCode.code)
            .where(
                VerificationCode.email == email,
                VerificationCode.expires_at > func.now(),
            )
            .order_by(VerificationCode.created_at.desc())
            .limit(1)
        )
        result = await db.execute(stmt)
        stored = result.scalar_one_or_none()
    if not stored:
        return None
    if len(stored) == 6 and stored.isdigit():
        return stored  # legacy plaintext row (pre-migration)
    for candidate in range(1_000_000):
        code = f"{candidate:06d}"
        if hash_verification_code(code) == stored:
            return code
    return None


@pytest_asyncio.fixture(scope="function")
async def browser():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        yield browser
        await browser.close()


@pytest_asyncio.fixture(scope="function")
async def context(browser):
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


async def wait_for_app_init(page: Page):
    """Wait for the app to finish initialization (splash screen removed)."""
    await page.wait_for_function(
        "() => !document.getElementById('app-splash')", timeout=10000
    )


async def login(page: Page, email: str, password: str = "Password123!"):
    """Log in with the given credentials."""
    await page.goto(BASE_URL)
    # Wait for splash screen to be completely removed from DOM
    await page.wait_for_selector("#app-splash", state="detached", timeout=15000)
    # Small delay for landing screen to fully render
    await page.wait_for_timeout(500)
    # Wait for landing screen to be visible (no .hidden class)
    await page.wait_for_selector(
        "#screen-landing:not(.hidden)", state="visible", timeout=10000
    )
    # Click via JS to bypass Playwright visibility checks
    await page.evaluate("""() => {
        const btn = document.querySelector('#screen-landing button[data-action="show-auth"]');
        if (btn) btn.click();
    }""")
    # Auth is modal-based: wait for the login form inside the auth modal
    await page.wait_for_selector("#login-form")

    # Fill login form
    await page.fill('#login-form input[type="email"]', email)
    await page.fill('#login-form input[type="password"]', password)

    # Listen for dialogs (alerts) and console errors
    page.on(
        "dialog", lambda dialog: print(f"[ALERT] {dialog.message}") or dialog.accept()
    )
    page.on(
        "console",
        lambda msg: (
            print(f"[CONSOLE] {msg.type}: {msg.text}")
            if msg.type in ["error", "warning"]
            else None
        ),
    )

    # Submit the form (button is outside form, associated via form attribute)
    await page.click('button[type="submit"][form="login-form"]')

    # Wait a bit for response
    await page.wait_for_timeout(3000)

    # Check what screen is visible
    screens = await page.evaluate("""() => {
        return {
            landing: document.getElementById('screen-landing')?.className,
            auth: document.getElementById('screen-auth')?.className,
            main: document.getElementById('screen-main')?.className,
        };
    }""")
    print(f"Screen states after login: {screens}")

    # Check for error toast - use try/except to avoid timeout
    try:
        toast = await page.locator(
            '#toast-container .toast, .toast-error, [role="alert"]'
        ).first.text_content(timeout=1000)
        if toast:
            print(f"Toast: {toast}")
    except Exception:
        pass

    # Wait for main screen
    await page.wait_for_selector("#screen-main:not(.hidden)", timeout=10000)
    # Ensure splash is gone after login
    await page.wait_for_selector("#app-splash", state="detached", timeout=10000)


async def register_new_user(
    page: Page, email: str, password: str = "Password123!", name: str = "Test User"
):
    """Register a new user via two-step verification: submit the registration
    form, then enter the 6-digit code sent to the email to complete registration.
    After verification, the app auto-logs in and transitions to the main dashboard."""
    await page.goto(BASE_URL)
    # Wait for splash screen to be completely removed from DOM
    await page.wait_for_selector("#app-splash", state="detached", timeout=15000)
    # Small delay for landing screen to fully render
    await page.wait_for_timeout(500)
    # Wait for landing screen to be visible (no .hidden class)
    await page.wait_for_selector(
        "#screen-landing:not(.hidden)", state="visible", timeout=10000
    )
    # Click via JS to bypass Playwright visibility checks
    await page.evaluate("""() => {
        const btn = document.querySelector('#screen-landing button[data-action="show-register"]');
        if (btn) btn.click();
    }""")
    # Auth is modal-based: wait for the register form inside the auth modal
    await page.wait_for_selector("#register-form")

    # Fill register form
    await page.fill('#register-form input[name="full_name"]', name)
    await page.fill('#register-form input[type="email"]', email)
    await page.fill('#register-form input[name="password"]', password)
    await page.fill('#register-form input[name="password_confirm"]', password)

    # Listen for dialogs (alerts) and console errors
    page.on(
        "dialog", lambda dialog: print(f"[ALERT] {dialog.message}") or dialog.accept()
    )
    page.on(
        "console",
        lambda msg: (
            print(f"[CONSOLE] {msg.type}: {msg.text}")
            if msg.type in ["error", "warning", "log"]
            else None
        ),
    )

    # Submit the form (step 1: POST /auth/register)
    print(f"Submitting register form for {email}...")
    await page.click('button[type="submit"][form="register-form"]')

    # Wait for the verification code form to appear (step 2)
    await page.wait_for_selector("#verify-code-form", timeout=10000)
    print("Register step 1 submitted, waiting for verification code...")

    # Fetch the verification code from the database
    code = await get_latest_verification_code(email)
    assert code, f"No verification code found for {email}"
    print(f"Verification code: {code}")

    # Enter the code into the 6 individual input cells
    cells = await page.query_selector_all(".auth-modal__code-cell")
    assert len(cells) == 6, f"Expected 6 code cells, found {len(cells)}"
    for i, digit in enumerate(code):
        await cells[i].fill(digit)

    # Submit the verification code (step 2: POST /auth/verify-register)
    await page.click("button[data-auth-verify-submit]")
    print("Verification code submitted...")

    # Wait for response
    await page.wait_for_timeout(3000)

    # Check what screen is visible
    screens = await page.evaluate("""() => {
        return {
            landing: document.getElementById('screen-landing')?.className,
            auth: document.getElementById('screen-auth')?.className,
            main: document.getElementById('screen-main')?.className,
        };
    }""")
    print(f"Screen states after verify: {screens}")

    # Check for error toast - use try/except to avoid timeout
    try:
        toast = await page.locator(
            '#toast-container .toast, .toast-error, [role="alert"]'
        ).first.text_content(timeout=1000)
        if toast:
            print(f"Toast: {toast}")
    except Exception:
        pass

    # After registration the app auto-logs in and transitions to the main screen
    await page.wait_for_selector("#screen-main:not(.hidden)", timeout=10000)
    # Ensure splash is gone
    await page.wait_for_selector("#app-splash", state="detached", timeout=10000)


class TestRegistrationFlow:
    """Test user registration flow."""

    async def test_register_new_user(self, page: Page):
        """Test registration flow for a new user (auto-login after register)."""
        unique_email = f"test_{uuid.uuid4().hex[:8]}@example.com"

        # Register new user - registration now auto-logs in and lands on main screen
        await register_new_user(page, unique_email, "TestPass123!", "Test User")

        # Verify we're on the main app (already logged in after registration)
        await page.wait_for_selector("#screen-main:not(.hidden)", timeout=10000)
        assert await page.locator("#screen-main:not(.hidden)").is_visible()

        # Verify user is on nutrition page
        await page.wait_for_selector("#page-content")
        # Wait for nutrition page to fully render. The carousel is the stable
        # page container; the old h3 title moved into the marketing slides.
        await page.wait_for_selector("#meal-carousel", timeout=10000)
        assert await page.locator("#meal-carousel").count() > 0, (
            "Should be on nutrition page after registration"
        )

        # Verify bottom nav is visible
        bottom_nav = await page.locator("#bottom-nav").is_visible()
        assert bottom_nav, "Bottom navigation should be visible after login"


class TestLoginFlow:
    """Test login flow for seeded test users."""

    async def test_login_free_user(self, page: Page):
        """Test login for free_user@mylofi.test."""
        await login(page, "free_user@mylofi.test")

        # Verify we're on the main app
        await page.wait_for_selector("#page-content")
        assert await page.locator("#screen-main:not(.hidden)").is_visible()

        # Verify user is not premium (check profile or usage)
        await page.click('.nav-item[data-page="profile"]')
        await page.wait_for_selector("#page-content")
        # Free user should not have premium badge
        # This is a basic check - the profile page should render

    async def test_login_premium_user(self, page: Page):
        """Test login for premium_user@mylofi.test."""
        await login(page, "premium_user@mylofi.test")

        # Verify we're on the main app
        await page.wait_for_selector("#page-content")
        assert await page.locator("#screen-main:not(.hidden)").is_visible()

        # Verify user is premium
        await page.click('.nav-item[data-page="profile"]')
        await page.wait_for_selector("#page-content")
        # Premium user should have premium features available


class TestNoAuthFlash:
    """Test that there's no FOUC (Flash of Unauthenticated Content)."""

    async def test_no_auth_flash_on_reload_with_token(
        self, page: Page, context: BrowserContext
    ):
        """Verify no auth flash occurs on page reload when access token is stored."""
        # First, log in
        await login(page, "free_user@mylofi.test")

        # Get the access token from localStorage
        access_token = await page.evaluate("() => localStorage.getItem('access_token')")
        assert access_token, "Access token should be in localStorage after login"

        # Reload the page
        await page.reload()
        await wait_for_app_init(page)

        # Should go directly to main app without showing landing/auth
        await page.wait_for_selector("#screen-main:not(.hidden)", timeout=5000)

        # Landing and auth screens should be hidden
        landing_visible = await page.locator(
            "#screen-landing:not(.hidden)"
        ).is_visible()
        auth_visible = await page.locator("#screen-auth:not(.hidden)").is_visible()

        assert not landing_visible, (
            "Landing screen should not be visible after reload with token"
        )
        assert not auth_visible, (
            "Auth screen should not be visible after reload with token"
        )

    async def test_splash_screen_shows_during_init(self, page: Page):
        """Verify splash screen is shown during app initialization."""

        # On a fast local server the app module removes the splash before
        # the browser can observe it. Hold the module back (module scripts
        # block DOMContentLoaded, so init cannot start) to make the splash
        # deterministically visible during init, then let it load and finish.
        # Stop at "commit" instead of "load": waiting for load also waits for
        # the held module to run, and on a fast local init the splash is
        # already gone by the time goto returns.
        async def hold_app_js(route):
            await asyncio.sleep(2)
            await route.continue_()

        await page.route("**/static/dist/js/app-*.js*", hold_app_js)

        await page.goto(BASE_URL, wait_until="commit")
        await page.wait_for_selector("#app-splash", state="visible", timeout=5000)

        # Splash screen should be visible initially
        splash_visible = await page.locator("#app-splash").is_visible()
        print(f"Splash visible: {splash_visible}")

        # Also check landing screen
        landing_hidden = await page.locator("#screen-landing").get_attribute("class")
        print(f"Landing class: {landing_hidden}")

        assert splash_visible, "Splash screen should be visible on initial load"

        # Wait for app init to complete - splash should be detached
        await page.wait_for_selector("#app-splash", state="detached", timeout=10000)

        # Splash should be gone
        splash_count = await page.locator("#app-splash").count()
        assert splash_count == 0, "Splash screen should be removed after init"


class TestNavigation:
    """Test navigation between tabs."""

    async def test_navigate_to_nutrition_tab(self, page: Page):
        """Test navigation to Nutrition tab."""
        await login(page, "free_user@mylofi.test")

        # Should be on nutrition by default
        await page.wait_for_selector("#page-content")
        await page.wait_for_selector("#meal-carousel", timeout=10000)
        assert await page.locator("#meal-carousel").count() > 0

    async def test_navigate_to_workouts_tab(self, page: Page):
        """Test navigation to the redesigned Workouts home."""
        await login(page, "free_user@mylofi.test")

        await page.click('.nav-item[data-page="workouts"]')
        await page.wait_for_selector("#page-content")

        # The home is a single page: body-map hero on top, no legacy header/tabs.
        await page.wait_for_selector('#page-content [data-muscle-hero]', timeout=10000)
        await page.wait_for_selector('#page-content .workouts-section__title:has-text("Статистика")', timeout=10000)
        assert await page.locator('#page-content h1:has-text("Тренировки")').count() == 0
        assert await page.locator('#page-content .workouts-tabs').count() == 0
        assert await page.locator('#page-content [data-diary-start]').count() == 1
        assert await page.locator('#page-content [data-diary-repeat-last]').count() == 0
        assert await page.locator('#page-content [data-week-strip]').count() == 0
        assert await page.locator('#page-content #muscle-group-list').count() == 0
        assert await page.locator('#page-content .muscle-hero__view-switch').count() == 1
        assert await page.locator('#page-content .workouts-compare').count() == 0
        titles = await page.locator('#page-content .workouts-section__title').all_text_contents()
        assert titles == ["Шаблоны", "История", "Статистика"]

        details_btn = page.locator('#page-content [data-summary-details]')
        if await details_btn.count():
            # Deep progress analytics live on the "Прогресс" subscreen.
            await details_btn.click()
            await page.wait_for_selector('#page-content .progress-details', timeout=10000)
            assert await page.locator('#page-content [data-subscreen-title]').inner_text() == "Прогресс"
        else:
            # A fresh account sees the compact empty summary instead of 0% charts.
            assert await page.locator('#page-content .workouts-empty--summary').count() == 1

    async def test_workouts_muscle_overlay_toggles_on_repeat_tap(self, page: Page):
        """Tapping a muscle shows the in-map info overlay; second tap clears it."""
        await login(page, "free_user@mylofi.test")
        await page.click('.nav-item[data-page="workouts"]')
        await page.wait_for_selector('#page-content #muscle-map-host path[data-region]', timeout=10000)

        muscle_path = page.locator('#page-content #muscle-map-host path[data-region]').first
        await muscle_path.dispatch_event('click')
        await page.wait_for_selector('#page-content #muscle-hero-popover:not([hidden])', timeout=5000)
        overlay = page.locator('#page-content #muscle-hero-popover')
        overlay_text = (await overlay.inner_text()).lower()
        assert "подобрать" in overlay_text
        assert "упражнения" in overlay_text

        # The tooltip always parks left of the silhouette, whichever side was tapped.
        await page.wait_for_timeout(650)  # let the slide/scale transition settle
        layout = await page.evaluate(
            """() => {
                const host = document.querySelector('#page-content #muscle-map-host');
                const tip = document.querySelector('#page-content #muscle-hero-popover');
                const tipRect = tip.getBoundingClientRect();
                const hostRect = host.getBoundingClientRect();
                let bodyLeft = Infinity;
                let bodyRight = -Infinity;
                host.querySelectorAll('path[data-region]:not([data-hit])').forEach((p) => {
                    const r = p.getBoundingClientRect();
                    if (r.width > 0) {
                        bodyLeft = Math.min(bodyLeft, r.left);
                        bodyRight = Math.max(bodyRight, r.right);
                    }
                });
                return {
                    bodyLeft,
                    bodyWidth: bodyRight - bodyLeft,
                    tipRight: tipRect.right,
                    tipHeight: tipRect.height,
                    mapHeight: hostRect.height,
                    open: tip.classList.contains('is-open'),
                };
            }"""
        )
        assert layout["open"] is True
        assert layout["tipRight"] <= layout["bodyLeft"]
        assert layout["mapHeight"] >= 480
        assert layout["tipHeight"] <= 441
        assert layout["bodyWidth"] >= 150

        # Repeated tap on the same selected muscle removes the selection + overlay.
        await muscle_path.dispatch_event('click')
        await page.wait_for_selector('#page-content #muscle-hero-popover', state='hidden', timeout=5000)
        assert await page.locator('#page-content #muscle-map-host path.is-selected').count() == 0

    async def test_workouts_legacy_hash_redirects(self, page: Page):
        """Old deep links redirect to the new views without adding history entries."""
        await login(page, "free_user@mylofi.test")
        await page.click('.nav-item[data-page="workouts"]')
        await page.wait_for_selector('#page-content [data-muscle-hero]', timeout=10000)

        # Old muscles tab is now the hero on the home.
        await page.evaluate("() => { location.hash = '#workouts/progress/muscles'; }")
        await page.wait_for_function("() => location.hash === '#workouts'")
        await page.wait_for_selector('#page-content [data-muscle-hero]', timeout=10000)

        # Old progress scrolls to the progress section on the home.
        await page.evaluate("() => { location.hash = '#statistics'; }")
        await page.wait_for_function("() => location.hash === '#workouts'")
        await page.wait_for_selector('#page-content #workouts-progress', timeout=10000)

        # Old history and templates land on their new sub-screens with a back button.
        await page.evaluate("() => { location.hash = '#history'; }")
        await page.wait_for_function("() => location.hash === '#workouts/history'")
        await page.wait_for_selector('#page-content [data-subscreen-title]:has-text("История")', timeout=10000)
        assert await page.locator('#page-content [data-workouts-back]').count() == 1
        await page.click('#page-content [data-workouts-back]')
        await page.wait_for_selector('#page-content [data-muscle-hero]', timeout=10000)

        await page.evaluate("() => { location.hash = '#templates'; }")
        await page.wait_for_function("() => location.hash === '#workouts/templates'")
        await page.wait_for_selector('#page-content [data-subscreen-title]:has-text("Шаблоны")', timeout=10000)

        # Progress history deep link redirects to the history detail route.
        await page.evaluate("() => { location.hash = '#workouts/progress/history/123'; }")
        await page.wait_for_function("() => location.hash === '#workouts/history/123'")
        await page.wait_for_selector('#page-content [data-subscreen-title]:has-text("Тренировка")', timeout=10000)

    async def test_navigate_to_profile_tab(self, page: Page):
        """Test navigation to Profile tab."""
        await login(page, "free_user@mylofi.test")

        await page.click('.nav-item[data-page="profile"]')
        await page.wait_for_selector("#page-content")

        # Check for profile content (uses h2)
        await page.wait_for_selector('h2:has-text("Профиль")', timeout=10000)
        profile_title = await page.locator('h2:has-text("Профиль")').count()
        assert profile_title > 0

    async def test_navigation_persists_active_tab(self, page: Page):
        """Test that active tab is visually indicated."""
        await login(page, "free_user@mylofi.test")

        # Check nutrition tab is active initially
        nutrition_nav = page.locator('.nav-item[data-page="nutrition"]')
        await nutrition_nav.wait_for()
        assert "active" in await nutrition_nav.get_attribute("class")

        # Switch to workouts
        await page.click('.nav-item[data-page="workouts"]')
        workouts_nav = page.locator('.nav-item[data-page="workouts"]')
        await workouts_nav.wait_for()
        assert "active" in await workouts_nav.get_attribute("class")

        # Switch to profile
        await page.click('.nav-item[data-page="profile"]')
        profile_nav = page.locator('.nav-item[data-page="profile"]')
        await profile_nav.wait_for()
        assert "active" in await profile_nav.get_attribute("class")


class TestTierLimits:
    """A spent Free quota is a product limit, not a dead session."""

    async def test_exhausted_photo_quota_does_not_log_the_user_out(self, page: Page):
        """The 6th photo of the day must show the upgrade prompt, not landing.

        The API answers a spent quota with a structured 403. Before the fix the
        global 403 branch cleared the tokens, so the upload read as a logout.

        The session is seeded straight into localStorage instead of going
        through /auth/login: this test runs late in the file, and the login /
        register rate limiters are per-email-per-minute, so a UI login here
        would be testing the limiter rather than the quota.
        """
        email = f"test_tier_{uuid.uuid4().hex[:8]}@example.com"

        async with fresh_db() as db:
            user = User(
                email=email,
                hashed_password="x",
                is_active=True,
                is_verified=True,
                is_premium=False,
                premium_expires_at=None,
                meal_ai_daily_count=5,
                last_meal_ai_date=datetime.now(timezone.utc).date(),
            )
            db.add(user)
            await db.commit()
            await db.refresh(user)
            token = create_access_token(
                {"sub": str(user.id), "email": user.email}
            )

        await page.context.add_cookies(
            [{"name": "access_token", "value": token, "url": BASE_URL}]
        )
        await page.context.add_init_script(
            "try {"
            f"localStorage.setItem('access_token', {json.dumps(token)});"
            "localStorage.removeItem('logged_out');"
            "} catch (e) {}"
        )
        await page.goto(BASE_URL)
        await page.wait_for_selector("#app-splash", state="detached", timeout=15000)
        await page.wait_for_selector("#screen-main:not(.hidden)", timeout=15000)
        await page.wait_for_selector("#meal-carousel", timeout=15000)

        await page.click('[data-action="open-add-meal-modal"]')
        # The file input is intentionally hidden; opening the sheet is what
        # matters, and `set_input_files` can drive a hidden input.
        await page.wait_for_selector("#new-meal-photo-input", state="attached")
        await page.set_input_files(
            "#new-meal-photo-input",
            files=[
                {
                    "name": "meal.png",
                    "mimeType": "image/png",
                    "buffer": TINY_PNG,
                }
            ],
        )
        await page.click('[data-action="set-new-meal-type"]')
        await page.wait_for_function(
            "() => !document.querySelector('#new-meal-submit')?.disabled",
            timeout=5000,
        )
        await page.click("#new-meal-submit")

        await page.wait_for_selector('h3:has-text("Лимит Free")', timeout=20000)
        # Still signed in: the main screen is up and the landing is not.
        assert await page.locator("#screen-main:not(.hidden)").is_visible()
        assert await page.locator("#screen-landing:not(.hidden)").count() == 0

        await page.click("[data-modal-cancel]")


class TestLogout:
    """Test logout flow."""

    async def test_logout_returns_to_landing(self, page: Page):
        """Test that logout returns user to landing page."""
        await login(page, "free_user@mylofi.test")

        # Go to profile and logout
        await page.click('.nav-item[data-page="profile"]')
        await page.wait_for_selector("#page-content")

        # Click logout button and confirm the dialog
        await page.click('button[data-action="logout"]')
        await page.click("[data-modal-confirm]")

        # Should be back on landing
        await page.wait_for_selector("#screen-landing:not(.hidden)", timeout=5000)
        assert await page.locator("#screen-landing:not(.hidden)").is_visible()


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
