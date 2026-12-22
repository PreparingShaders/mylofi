"""End-to-end flows for the unified builder, manual plans and AI plan badges.

Run with a local server on :8000:
    pytest tests/e2e/test_workout_program_flow.py -v
"""
import json
import uuid
from contextlib import asynccontextmanager

import pytest_asyncio
from app.core.config import get_settings
from app.models import (
    ExerciseCatalog,
    User,
    WorkoutProgram,
    WorkoutTemplate,
    WorkoutTemplateExercise,
)
from app.services.auth import create_access_token
from playwright.async_api import async_playwright
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BASE_URL = "http://localhost:8000"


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
async def page(context):
    page = await context.new_page()
    yield page
    await page.close()


@asynccontextmanager
async def fresh_db():
    engine = create_async_engine(get_settings().DATABASE_URL, echo=False)
    maker = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False, autoflush=False
    )
    try:
        async with maker() as session:
            yield session
    finally:
        await engine.dispose()


async def _create_user() -> tuple[int, str]:
    email = f"test_program_{uuid.uuid4().hex[:8]}@example.com"
    async with fresh_db() as db:
        user = User(
            email=email,
            hashed_password="x",
            is_active=True,
            is_verified=True,
            is_premium=True,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        token = create_access_token({"sub": str(user.id), "email": user.email})
        return user.id, token


async def _signed_in_page(page, token):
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
    await page.click('.nav-item[data-page="workouts"]')
    await page.wait_for_selector("#page-content [data-diary-start]", timeout=15000)


async def _first_chest_exercise(db: AsyncSession, user_id: int) -> int:
    row = await db.scalar(
        select(ExerciseCatalog.id)
        .where(
            ExerciseCatalog.muscle_group == "chest",
            ExerciseCatalog.equipment == "dumbbell",
            ExerciseCatalog.user_id.is_(None),
            ExerciseCatalog.is_active.is_(True),
        )
        .limit(1)
    )
    if row is None:
        row = await db.scalar(
            select(ExerciseCatalog.id)
            .where(
                ExerciseCatalog.muscle_group == "chest",
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.is_active.is_(True),
            )
            .limit(1)
        )
    return row


async def _create_ai_draft_program(user_id: int, exercise_id: int) -> int:
    async with fresh_db() as db:
        program = WorkoutProgram(
            user_id=user_id,
            name="Тонус и общая форма · 1 дн.",
            description="План от ИИ",
            goal="general",
            split_type="full_body",
            days_per_week=1,
            duration_minutes=45,
            source="ai",
            status="draft",
            ai_status="ready",
            generation_mode="ai",
            preferences_json="{}",
            warnings_json="[]",
        )
        db.add(program)
        await db.flush()
        template = WorkoutTemplate(
            user_id=user_id,
            name="Всё тело A",
            description="Грудь, спина, ноги, кор",
            program_id=program.id,
            program_day_index=0,
            source="ai",
        )
        db.add(template)
        await db.flush()
        db.add(
            WorkoutTemplateExercise(
                template_id=template.id,
                name="Жим гантелей лежа",
                catalog_id=exercise_id,
                order=0,
                target_sets=3,
                target_reps=10,
                rest_seconds=90,
                exercise_type="weight_reps",
            )
        )
        await db.commit()
        return program.id


class TestWorkoutProgramFlow:
    async def test_manual_plan_builder_activation_and_start(self, page):
        user_id, token = await _create_user()
        await _signed_in_page(page, token)

        await page.click("[data-diary-start]")
        await page.wait_for_selector("#workout-start-sheet [data-start-manual]", timeout=10000)
        text = await page.locator("#workout-start-sheet").inner_text()
        assert "Составить план тренировок с ИИ" in text
        assert "Собрать самому" in text
        assert "ИИ-тренером" not in text

        await page.click("#workout-start-sheet [data-start-manual]")
        await page.wait_for_selector("#manual-plan-sheet [data-manual-create]", timeout=10000)
        await page.click('#manual-plan-sheet [data-manual-preset="full_body_1"]')
        await page.click("#manual-plan-sheet [data-manual-create]")
        await page.wait_for_selector("#workouts-body [data-program-day-card]", timeout=15000)

        await page.click("[data-program-day-edit]")
        await page.wait_for_selector('#exercise-picker-modal [data-ep-group="chest"]', timeout=10000)
        await page.click('#exercise-picker-modal [data-ep-group="chest"]')
        await page.wait_for_selector("#exercise-picker-modal [data-ex-id]", timeout=10000)
        await page.click("#exercise-picker-modal [data-ex-id]")
        await page.wait_for_timeout(150)
        await page.click('#exercise-picker-modal button:has-text("Настроить")')
        await page.wait_for_selector('#bw-sheet [data-builder-action="save-day"]', timeout=10000)
        assert await page.locator(".cfg-sets").first.input_value() == "3"
        await page.click('[data-builder-action="save-day"]')
        await page.wait_for_selector("#workouts-body [data-program-activate]", timeout=15000)

        await page.click("[data-program-activate]")
        await page.wait_for_timeout(600)
        assert "Активный" in await page.locator("#workouts-body").inner_text()

        await page.click("[data-workouts-back]")
        await page.wait_for_selector("#page-content [data-diary-start]", timeout=15000)
        await page.wait_for_selector("#page-content .my-plan-card", timeout=15000)
        assert "МОЙ ПЛАН" in await page.locator(".my-plan-card").inner_text()

        await page.click("[data-diary-start]")
        await page.wait_for_selector("#workout-start-sheet [data-start-plan-day]", timeout=10000)
        assert "Продолжить план" in await page.locator("#workout-start-sheet").inner_text()
        await page.click("#workout-start-sheet [data-start-plan-day]")
        await page.wait_for_selector("#workout-container", timeout=15000)
        assert "День 1 плана" in await page.locator(".workout-topbar__plan").inner_text()

    async def test_ai_wizard_steps_review_and_draft_return(self, page):
        user_id, token = await _create_user()
        await _signed_in_page(page, token)
        await page.click("[data-diary-start]")
        await page.wait_for_selector("#workout-start-sheet [data-start-ai]", timeout=10000)
        await page.click("#workout-start-sheet [data-start-ai]")
        await page.wait_for_selector("#question-flow-overlay", timeout=10000)

        for expected in (
            "Цель и опыт",
            "Где и с чем тренироваться",
            "График",
            "Здоровье и ограничения",
        ):
            assert await page.locator("#qf-title").inner_text() == expected
            await page.click('[data-qf-action="next"]')
            await page.wait_for_timeout(150)
        assert await page.locator("#qf-title").inner_text() == "Упражнения и акценты"
        await page.click('[data-qf-action="skip"]')
        await page.wait_for_timeout(150)
        assert await page.locator("#qf-title").inner_text() == "Проверьте план"

        await page.click('[data-qf-edit="goal"]')
        await page.wait_for_timeout(150)
        await page.click('[data-qf-choice="goal"][data-value="strength"]')
        await page.click('[data-qf-action="next"]')
        await page.wait_for_timeout(150)
        assert await page.locator("#qf-title").inner_text() == "Проверьте план"
        assert "Стать сильнее" in await page.locator(".qf-review-card").inner_text()

    async def test_ai_template_badge_disclaimer_and_plan_delete_keeps_templates(self, page):
        user_id, token = await _create_user()
        async with fresh_db() as db:
            exercise_id = await _first_chest_exercise(db, user_id)
        await _create_ai_draft_program(user_id, exercise_id)
        await _signed_in_page(page, token)

        await page.wait_for_selector("#page-content .my-plan-card", timeout=15000)
        assert "План готов — проверить" in await page.locator(".my-plan-card").inner_text()
        await page.click("[data-plan-open]")
        await page.wait_for_selector("#workouts-body [data-program-activate]", timeout=15000)
        body = await page.locator("#workouts-body").inner_text()
        assert "ИИ-тренер составил программу" in body
        assert "Тренировка составлена ИИ-тренером" in body

        await page.click("[data-program-delete]")
        await page.wait_for_selector("[data-modal-confirm]", timeout=10000)
        modal_text = await page.locator("[data-modal-confirm]").evaluate(
            "el => el.closest('.glass-strong, .fixed')?.innerText || ''"
        )
        assert "останутся в «Шаблонах»" in modal_text
        await page.click("[data-modal-confirm]")
        await page.wait_for_selector("#page-content [data-diary-start]", timeout=15000)

        # The day template stays in the library with its AI badge.
        await page.goto(f"{BASE_URL}/#workouts/templates")
        await page.wait_for_function(
            "() => document.querySelector('#workouts-body')?.innerText.includes('Всё тело A')",
            timeout=15000,
        )
        templates_text = await page.locator("#workouts-body").inner_text()
        assert "Всё тело A" in templates_text
        assert "От ИИ-тренера" in templates_text
