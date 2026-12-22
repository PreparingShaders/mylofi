"""Offline contract for workouts: train without a network, sync when it returns.

The app promises that a workout can be started, performed and completed with no
connection, then uploaded once the network is back. This test drives the real
browser through that whole path:

1. Load the workouts screen online once, so the exercise catalog is cached in
   IndexedDB (the offline add-exercise picker reads from that cache).
2. Go offline, start an empty workout, add an exercise, log a set, complete it.
3. Assert the session is persisted locally and a completion request is queued.
4. Come back online, flush the queue, and assert the server received the
   session - and that the queue is not left with a stuck pending item.

The flush is triggered with ``App.flushOfflineQueue()`` (the same function the
WebSocket ``open`` event calls) to keep WebSocket reconnect timing out of the
assertion.
"""

import asyncio
import json
import uuid
from contextlib import asynccontextmanager

import pytest_asyncio
from app.core.config import get_settings
from app.models import User, WorkoutSession
from app.services.auth import create_access_token
from playwright.async_api import BrowserContext, Page, async_playwright
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BASE_URL = "http://localhost:8000"

QUEUE_SNAPSHOT_JS = """
async () => {
    const snapshot = await new Promise((resolve, reject) => {
        const request = indexedDB.open('mylofi-offline');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains('sync_queue')) {
                resolve([]);
                return;
            }
            const tx = db.transaction('sync_queue', 'readonly');
            const all = tx.objectStore('sync_queue').getAll();
            tx.oncomplete = () => resolve(all.result);
            tx.onerror = () => reject(tx.error);
        };
    });
    return snapshot.map((item) => ({
        endpoint: item.endpoint,
        status: item.status,
        offlineSessionKey: item.offlineSessionKey ?? null,
    }));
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
    email = f"test_wkout_{uuid.uuid4().hex[:8]}@example.com"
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


async def _server_session_count(user_id: int) -> int:
    async with fresh_db() as db:
        return await db.scalar(
            select(func.count(WorkoutSession.id)).where(
                WorkoutSession.user_id == user_id
            )
        ) or 0


async def _wait_for_server_session(user_id: int, timeout: float = 25.0) -> bool:
    deadline = asyncio.get_running_loop().time() + timeout
    while asyncio.get_running_loop().time() < deadline:
        if await _server_session_count(user_id):
            return True
        await asyncio.sleep(0.5)
    return False


async def _accept_confirm(page: Page):
    """Auto-accept any confirm() dialog the completion flow raises."""
    page.on(
        "dialog",
        lambda dialog: asyncio.ensure_future(dialog.accept()),
    )


class TestOfflineWorkout:
    async def test_offline_workout_syncs_when_the_network_returns(self, page: Page):
        user_id, token = await _create_signed_in_user()
        await _accept_confirm(page)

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

        # ── Warm the exercise catalog cache while online ──────────────────
        await page.click('.nav-item[data-page="workouts"]')
        await page.wait_for_selector('#page-content [data-muscle-hero]', timeout=15000)
        await page.wait_for_selector('#page-content [data-diary-start]', timeout=15000)
        # API/DB are module-scoped, not on window - import them by URL.
        await page.evaluate(
            """async () => {
                const { API } = await import('/static/js/api.js');
                const { DB } = await import('/static/js/db.js');
                const token = window.App.state.tokens.access;
                const [meta, exercises] = await Promise.all([
                    API.get('/workouts/exercises/meta', token),
                    API.get('/workouts/exercises', token),
                ]);
                await DB.saveExerciseCatalog(exercises);
                if (meta) await DB.saveExerciseCatalogMeta(meta);
            }"""
        )

        # ── Train with no network ─────────────────────────────────────────
        await page.context.set_offline(True)
        await page.wait_for_function("() => navigator.onLine === false")

        await page.click('[data-diary-start]')
        await page.wait_for_selector('#workout-start-sheet [data-start-empty]', timeout=10000)
        await page.click('#workout-start-sheet [data-start-empty]')
        await page.wait_for_selector("#workout-container", timeout=10000)

        # Add an exercise from the cached catalog. The picker opens on muscle
        # group tiles; "Все упражнения" then lists the whole catalogue.
        await page.click('[data-action="add-exercise-from-track"]')
        await page.wait_for_selector("#exercise-picker-modal", state="attached", timeout=10000)
        await page.wait_for_selector("#exercise-picker-modal [data-ep-group]", timeout=10000)
        await page.click('#exercise-picker-modal [data-ep-group]')
        await page.wait_for_selector("#exercise-picker-modal [data-ex-id]", timeout=10000)
        # Pick the first exercise row in the list and confirm the multi-select.
        await page.click("#exercise-picker-modal [data-ex-id]")
        await page.click("#exercise-picker-modal #ep-select-btn")
        await page.wait_for_selector("[data-set-id]", timeout=10000)

        # Log the set: a free-form exercise starts with one set - mark it done.
        await page.wait_for_selector("[data-set-id]", timeout=10000)
        await page.click('[data-action="toggle-set"]')
        await page.wait_for_timeout(300)

        # Complete the workout. The flow raises custom confirm modals: the
        # completion prompt (accept) and an optional "save as template?" prompt
        # (decline, so the test does not create a template as a side effect).
        await page.click('[data-action="complete-workout"]')
        for _ in range(4):
            confirm = page.locator("[data-modal-confirm]")
            if await confirm.count() == 0:
                break
            label = (await confirm.first.inner_text()).strip()
            if "шаблон" in label.lower():
                await page.locator("[data-modal-cancel]").first.click()
            else:
                await confirm.first.click()
            await page.wait_for_timeout(400)
        await page.wait_for_selector('#page-content [data-workouts-home]', timeout=10000)
        await page.wait_for_selector('#page-content [data-muscle-hero]', timeout=10000)

        # The completed session must be persisted locally and a completion
        # request must be queued for later replay.
        local_state = await page.evaluate(
            """() => ({
                completed: Object.keys(localStorage)
                    .filter((k) => k.startsWith('completed_session_'))
                    .map((k) => JSON.parse(localStorage.getItem(k))),
                activeRaw: localStorage.getItem('offline_local_session'),
            })"""
        )
        assert local_state["completed"], "Completed workout was not persisted locally"

        queued = await page.evaluate(QUEUE_SNAPSHOT_JS)
        assert queued, "No sync_queue item was created for the offline workout"
        # A free-form offline workout syncs through sync-offline (it has no
        # server session to "complete"); a template workout would queue a
        # placeholder completion instead.
        assert any(
            item["endpoint"].endswith("/sync-offline")
            or item["endpoint"].endswith("/complete")
            for item in queued
        ), queued

        # Offline is not a logout.
        assert await page.locator("#screen-main:not(.hidden)").is_visible()

        # ── The network returns and the queue drains ──────────────────────
        await page.context.set_offline(False)
        await page.wait_for_function("() => navigator.onLine === true")
        await page.evaluate("() => window.App.flushOfflineQueue()")

        assert await _wait_for_server_session(user_id), (
            "The offline workout never reached the server after the network returned"
        )

        # The queue must fully drain: no stuck placeholder, and nothing else
        # left pending behind it (a pending item blocks every later mutation).
        deadline = asyncio.get_running_loop().time() + 10
        final_queue = []
        while asyncio.get_running_loop().time() < deadline:
            final_queue = await page.evaluate(QUEUE_SNAPSHOT_JS)
            if not [i for i in final_queue if i["status"] == "pending"]:
                break
            await page.evaluate("() => window.App.flushOfflineQueue()")
            await asyncio.sleep(0.5)

        pending = [i for i in final_queue if i["status"] == "pending"]
        assert not pending, f"Queue left pending items after reconnect: {pending}"