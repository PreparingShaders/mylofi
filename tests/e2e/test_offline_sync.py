"""Offline contract: a photo taken without a network is not lost.

The app promises that a meal photo can be queued offline and uploaded once the
connection returns. That promise spans four layers (UI -> IndexedDB -> replay
-> HTTP) and is easy to break silently, so this test drives the real browser:
it goes offline, submits the photo, inspects the IndexedDB queue, comes back
online and checks that the server received the meal.

The sync flush is triggered explicitly with ``App.flushOfflineQueue()``. In
production the WebSocket ``open`` event calls the same function; invoking it
directly removes the WebSocket reconnect timing from the assertion without
touching the code path under test.
"""

import asyncio
import base64
import json
import uuid
from contextlib import asynccontextmanager

import pytest_asyncio
from app.core.config import get_settings
from app.models import Meal, User
from app.services.auth import create_access_token
from playwright.async_api import BrowserContext, Page, async_playwright
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BASE_URL = "http://localhost:8000"

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8EaDBgA0wYRUdtBIA/ygBUMG5Z0IAAAAASUVORK5CYII="
)

QUEUE_SNAPSHOT_JS = """
async () => {
    const snapshot = await new Promise((resolve, reject) => {
        const request = indexedDB.open('mylofi-offline');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains('sync_queue')) {
                resolve({ queue: [], meals: [] });
                return;
            }
            const tx = db.transaction(['sync_queue', 'meals'], 'readonly');
            const queue = tx.objectStore('sync_queue').getAll();
            const meals = tx.objectStore('meals').getAll();
            tx.oncomplete = () => resolve({ queue: queue.result, meals: meals.result });
            tx.onerror = () => reject(tx.error);
        };
    });
    return {
        queue: snapshot.queue.map((item) => ({
            endpoint: item.endpoint,
            status: item.status,
            mealId: item.mealId ?? null,
            tempId: item.tempId ?? null,
        })),
        meals: snapshot.meals.map((meal) => ({
            id: meal.id,
            status: meal.status,
            syncStatus: meal.sync_status,
        })),
    };
}
"""


@asynccontextmanager
async def fresh_db():
    """A session on its own engine, disposed with the event loop that owns it."""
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


async def _create_signed_in_user() -> tuple[int, str]:
    email = f"test_offline_{uuid.uuid4().hex[:8]}@example.com"
    async with fresh_db() as db:
        user = User(
            email=email,
            hashed_password="x",
            is_active=True,
            is_verified=True,
            is_premium=False,
            premium_expires_at=None,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        token = create_access_token({"sub": str(user.id), "email": user.email})
        return user.id, token


async def _wait_for_server_meal(user_id: int, timeout: float = 20.0) -> bool:
    deadline = asyncio.get_running_loop().time() + timeout
    while asyncio.get_running_loop().time() < deadline:
        async with fresh_db() as db:
            count = await db.scalar(
                select(func.count(Meal.id)).where(Meal.user_id == user_id)
            )
        if count:
            return True
        await asyncio.sleep(0.5)
    return False


class TestOfflinePhotoQueue:
    async def test_offline_photo_syncs_when_the_network_returns(self, page: Page):
        user_id, token = await _create_signed_in_user()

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

        # ── Take the photo with no network ────────────────────────────────
        await page.context.set_offline(True)
        await page.wait_for_function("() => navigator.onLine === false")

        await page.click('[data-action="open-add-meal-modal"]')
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
        # Record the confirmation overlay while the submit runs: it lives for
        # about a second, so a selector wait afterwards would race it.
        await page.evaluate("""() => {
            window.__sentSeen = false;
            const observer = new MutationObserver(() => {
                if (document.querySelector('.sent-overlay')) window.__sentSeen = true;
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }""")

        await page.click("#new-meal-submit")

        # The offline branch must park the photo and put the user back on the
        # day view: the sheet closes and a short "saved" confirmation shows
        # instead of a request that cannot leave the device and a stopwatch
        # over an analysis nobody can start yet.
        await page.wait_for_selector(".drum-sheet-panel", state="detached", timeout=10000)
        assert await page.evaluate("() => window.__sentSeen === true"), (
            "the sent confirmation never appeared"
        )

        await page.wait_for_function(
            """async () => {
                const snapshot = %s;
                return snapshot().then((state) => state.queue.length === 1);
            }""" % QUEUE_SNAPSHOT_JS,
            timeout=10000,
        )
        queued = await page.evaluate(QUEUE_SNAPSHOT_JS)
        assert queued["queue"][0]["endpoint"] == "/nutrition/photos"
        assert queued["queue"][0]["status"] == "pending"
        assert queued["meals"] and queued["meals"][0]["status"] == "pending"
        # Offline is not a logout: the shell is still on the main screen.
        assert await page.locator("#screen-main:not(.hidden)").is_visible()
        assert await page.locator("#screen-landing:not(.hidden)").count() == 0

        # ── The network returns and the queue drains ──────────────────────
        await page.context.set_offline(False)
        await page.wait_for_function("() => navigator.onLine === true")
        await page.evaluate("() => window.App.flushOfflineQueue()")

        assert await _wait_for_server_meal(user_id), (
            "The queued photo never reached the server after the network returned"
        )

        # The uploaded item is either finalized (analysis done) or waiting for
        # the background analysis; what must never survive is a pending item.
        await page.wait_for_function(
            """async () => {
                const snapshot = %s;
                const state = await snapshot();
                return state.queue.every((item) => item.status !== 'pending');
            }""" % QUEUE_SNAPSHOT_JS,
            timeout=20000,
        )

        final_state = await page.evaluate(QUEUE_SNAPSHOT_JS)
        statuses = {item["status"] for item in final_state["queue"]}
        assert "failed" not in statuses, final_state
        assert await page.locator("#screen-main:not(.hidden)").is_visible()
