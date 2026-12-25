#!/usr/bin/env python3
"""Seed a deterministic demo profile used for the landing screenshots.

Creates/updates a test PRO user (default: premium_user@mylofi.test /
Password123!) with:

* 5 weeks of realistic nutrition (4 meals a day, 2000-2600 kcal, 130-160 g
  protein), food photos copied from the local uploads folder (or generated
  placeholders if the source photos are absent);
* body measurements every two days for the last five weeks;
* 12 completed strength workouts spread across the month, 3 templates and an
  active workout session started ~18 minutes ago for the workout screen;
* one analysed workout (AI coach breakdown);
* a fresh 7-day AI Synergy report (score 8.6/10) and yesterday's daily recap.

This is demo data only: it resets the chosen demo account's meals, workouts,
templates, body measurements, period/daily summaries and synergy events before
seeding. Never point it at a real user account.

Usage:
    python scripts/seed_landing_demo.py
    python scripts/seed_landing_demo.py --email premium_user@mylofi.test --password Password123!
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import sys
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw
from sqlalchemy import delete, select

# Allow running as `python scripts/seed_landing_demo.py` from the repo root.
ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.db.session import async_session_maker, init_db  # noqa: E402
from app.models import (  # noqa: E402
    BodyMeasurement,
    DailySummary,
    Meal,
    MealStatus,
    PeriodSummary,
    SynergyEvent,
    User,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
    WorkoutTemplate,
    WorkoutTemplateExercise,
)
from app.services.auth import get_password_hash  # noqa: E402

LOCAL_TZ = datetime.now().astimezone().tzinfo
UPLOAD_DIR = ROOT / "uploads"
THUMB_DIR = UPLOAD_DIR / "thumbnails"

# Real food photos already present in the local uploads folder (test
# fixtures). They are copied under deterministic `landing-demo-*` names so the
# demo account does not reference another user's media rows; if a file is
# missing (fresh checkout without uploads), a simple placeholder is drawn.
DEMO_PHOTOS = {
    "eggs_toast": {
        "source": "61abef72aa5d48e89dc448cbd65624ca.webp",
        "colors": ((250, 242, 228), (214, 160, 86)),
    },
    "chicken_rice": {
        "source": "85b25a55feb147b5a177507d0415d747.webp",
        "colors": ((244, 238, 222), (176, 132, 82)),
    },
    "chicken_salad": {
        "source": "742c27d741fc4913ace502161b4d80eb.webp",
        "colors": ((236, 244, 226), (104, 148, 78)),
    },
    "plov": {
        "source": "5862232e5ab547cd9f094653821276de.webp",
        "colors": ((250, 238, 214), (196, 120, 56)),
    },
    "chicken_pumpkin": {
        "source": "86c472f9c2c64ae0a872a08c44e59145.webp",
        "colors": ((252, 240, 220), (232, 152, 48)),
    },
    "breakfast_bowl": {
        "source": "78e08211cf344ab4a365dcfdfab44d96.webp",
        "colors": ((248, 242, 232), (206, 128, 96)),
    },
}

DISHES = {
    "eggs_toast": {
        "name": "Яйца с авокадо на тостах",
        "photo": "eggs_toast",
        "calories": 520,
        "protein": 26,
        "fat": 30,
        "carbs": 38,
        "fiber": 8,
        "sugar": 3,
        "sodium": 520,
        "score": 9,
        "tags": ["завтрак", "яйца", "авокадо", "тост", "белок"],
        "summary": "Плотный белковый старт: яйца и авокадо надолго насыщают, а цельнозерновой тост даёт энергию до обеда.",
        "description": "Порция выглядит сбалансированной: около 26 г белка, полезные жиры авокадо и умеренная калорийность.",
        "recommendation": "К такому завтраку хорошо добавить горсть зелени или огурец — это прибавит клетчатки без лишних калорий.",
    },
    "chicken_rice": {
        "name": "Куриная грудка с рисом и овощным салатом",
        "photo": "chicken_rice",
        "calories": 580,
        "protein": 46,
        "fat": 18,
        "carbs": 60,
        "fiber": 6,
        "sugar": 5,
        "sodium": 480,
        "score": 9,
        "tags": ["обед", "курица", "рис", "салат", "белок"],
        "summary": "Сбалансированный обед: куриная грудка и рис дают белок и медленные углеводы, а свежий салат — клетчатку.",
        "description": "В порции около 46 г белка, много овощей и зелени; заправка выглядит умеренной.",
        "recommendation": "Отличный выбор для дня с тренировкой — при желании можно добавить ещё 30–40 г курицы для белка.",
    },
    "chicken_salad": {
        "name": "Куриное филе с зелёным салатом",
        "photo": "chicken_salad",
        "calories": 380,
        "protein": 40,
        "fat": 16,
        "carbs": 14,
        "fiber": 4,
        "sugar": 3,
        "sodium": 360,
        "score": 9,
        "tags": ["перекус", "курица", "салат", "белок"],
        "summary": "Лёгкий белковый перекус: филе на гриле и зелёный салат не перегружают желудок перед тренировкой.",
        "description": "Блюдо подходит для перекуса или лёгкого ужина: 40 г белка, минимум углеводов и понятный состав.",
        "recommendation": "Можно добавить помидоры или болгарский перец, чтобы увеличить объём порции и клетчатку.",
    },
    "plov": {
        "name": "Плов с курицей и свежими овощами",
        "photo": "plov",
        "calories": 780,
        "protein": 32,
        "fat": 24,
        "carbs": 104,
        "fiber": 6,
        "sugar": 6,
        "sodium": 560,
        "score": 8,
        "tags": ["ужин", "курица", "рис", "овощи"],
        "summary": "Сытный ужин после тренировки: рис с курицей восполняют углеводы, а свежие овощи добавляют клетчатки.",
        "description": "Порция крупная, но сбалансированная: 32 г белка, умеренное количество жиров и овощи рядом.",
        "recommendation": "Если цель — небольшой дефицит, оставьте рис в порции до половины и добавьте больше овощей.",
    },
    "chicken_pumpkin": {
        "name": "Куриное филе с тыквой и огурцом",
        "photo": "chicken_pumpkin",
        "calories": 480,
        "protein": 42,
        "fat": 14,
        "carbs": 42,
        "fiber": 6,
        "sugar": 6,
        "sodium": 420,
        "score": 9,
        "tags": ["обед", "ужин", "курица", "тыква", "овощи"],
        "summary": "Лёгкое и сытное блюдо: куриное филе даёт белок, а тыква — клетчатку и витамины.",
        "description": "Сбалансированная порция с высоким белком и минимумом лишних жиров; овощи приготовлены без панировки.",
        "recommendation": "Хорошо сочетается с цельнозерновым гарниром, если день получился с высокой нагрузкой.",
    },
    "breakfast_bowl": {
        "name": "Завтрак-боул с авокадо, яйцом и тостами",
        "photo": "breakfast_bowl",
        "calories": 520,
        "protein": 22,
        "fat": 26,
        "carbs": 48,
        "fiber": 9,
        "sugar": 12,
        "sodium": 380,
        "score": 9,
        "tags": ["завтрак", "авокадо", "яйцо", "тост", "клетчатка"],
        "summary": "Красивый и сбалансированный завтрак: яйцо и авокадо дают белок и полезные жиры, а тост — энергию.",
        "description": "В порции много клетчатки, витаминов и умеренное количество белка; отличный вариант для спокойного утра.",
        "recommendation": "Чтобы усилить белковую часть, можно добавить к боулу порцию творога или ещё одно яйцо.",
    },
}

# Four meals per day, rotated to keep the average around 2300 kcal and 140 g
# of protein. Today's set matches the landing hero copy:
# breakfast eggs_toast (520 kcal), lunch chicken_rice (580 kcal / 46 g protein),
# snack chicken_salad (380 kcal), dinner plov (780 kcal) => 2260 kcal / 144 g protein.
DAY_ROTATION = [
    ("eggs_toast", "chicken_rice", "chicken_salad", "plov"),
    ("eggs_toast", "chicken_pumpkin", "chicken_salad", "chicken_rice"),
    ("breakfast_bowl", "chicken_pumpkin", "chicken_salad", "plov"),
    ("breakfast_bowl", "chicken_rice", "chicken_salad", "chicken_pumpkin"),
    ("eggs_toast", "plov", "chicken_salad", "chicken_rice"),
]

MEAL_TIMES = [
    (7, 35, "завтрак"),
    (12, 15, "обед"),
    (14, 45, "перекус"),
    (15, 20, "ужин"),
]

# Workout day offsets (0 = today) and session type. The list is ordered oldest
# to newest; the most recent session (yesterday) is upper body and carries the
# bench press personal record + AI analysis.
WORKOUT_PLAN = [
    (28, "upper"),
    (26, "legs"),
    (23, "back"),
    (20, "upper"),
    (18, "legs"),
    (15, "back"),
    (12, "upper"),
    (10, "legs"),
    (8, "back"),
    (4, "upper"),
    (3, "legs"),
    (1, "upper"),
]

TEMPLATES = {
    "upper": {
        "title": "Верх тела",
        "exercises": [
            ("Жим штанги лежа", 4, 8, 120, "barbell"),
            ("Тяга штанги в наклоне", 4, 10, 90, "barbell"),
            ("Жим гантелей сидя", 3, 10, 90, "dumbbell"),
            ("Разгибания рук с канатом на верхнем блоке", 3, 12, 60, "cable"),
        ],
    },
    "legs": {
        "title": "Ноги",
        "exercises": [
            ("Гакк-приседания", 4, 10, 120, "machine"),
            ("Жим ногами в тренажере", 4, 12, 120, "machine"),
            ("Разгибание ног сидя в тренажере", 3, 12, 75, "machine"),
            ("Сгибание ног лежа в тренажере", 3, 12, 75, "machine"),
        ],
    },
    "back": {
        "title": "Спина и плечи",
        "exercises": [
            ("Становая тяга со штангой", 4, 6, 150, "barbell"),
            ("Тяга верхнего блока к груди", 4, 10, 90, "cable"),
            ("Тяга горизонтального блока к поясу", 3, 10, 90, "cable"),
            ("Махи гантелями в стороны", 3, 12, 60, "dumbbell"),
        ],
    },
}


def _local_dt(day: date, hour: int, minute: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute), tzinfo=LOCAL_TZ).astimezone(timezone.utc)


def ensure_demo_photos() -> dict[str, str]:
    """Copy/generate the six demo food photos, returning filename per key."""
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    result: dict[str, str] = {}
    for key, meta in DEMO_PHOTOS.items():
        filename = f"landing-demo-{key}.webp"
        dest = UPLOAD_DIR / filename
        thumb = THUMB_DIR / filename
        source = UPLOAD_DIR / meta["source"]
        if not dest.exists():
            if source.exists():
                shutil.copyfile(source, dest)
            else:
                top, bottom = meta["colors"]
                img = Image.new("RGB", (900, 900), top)
                draw = ImageDraw.Draw(img)
                for i in range(900):
                    t = i / 899
                    color = tuple(int(top[c] + (bottom[c] - top[c]) * t) for c in range(3))
                    draw.line([(0, i), (900, i)], fill=color)
                draw.ellipse((210, 210, 690, 690), fill=tuple(min(255, c + 28) for c in top))
                img.save(dest, "WEBP", quality=82)
        if not thumb.exists():
            try:
                img = Image.open(dest).convert("RGB")
                img.thumbnail((480, 480))
                img.save(thumb, "WEBP", quality=80)
            except Exception:
                shutil.copyfile(dest, thumb)
        result[key] = filename
    return result


async def reset_demo_data(db, user_id: int) -> None:
    await db.execute(delete(WorkoutSession).where(WorkoutSession.user_id == user_id))
    await db.execute(delete(WorkoutTemplate).where(WorkoutTemplate.user_id == user_id))
    await db.execute(delete(Meal).where(Meal.user_id == user_id))
    await db.execute(delete(BodyMeasurement).where(BodyMeasurement.user_id == user_id))
    await db.execute(delete(PeriodSummary).where(PeriodSummary.user_id == user_id))
    await db.execute(delete(DailySummary).where(DailySummary.user_id == user_id))
    await db.execute(delete(SynergyEvent).where(SynergyEvent.user_id == user_id))
    await db.flush()


async def seed_meals(db, user, local_today: date, photo_files: dict[str, str]) -> None:
    for day_offset in range(35):
        day = local_today - timedelta(days=day_offset)
        rotation = DAY_ROTATION[day_offset % len(DAY_ROTATION)]
        if day_offset == 0:
            rotation = ("eggs_toast", "chicken_rice", "chicken_salad", "plov")
        for idx, dish_key in enumerate(rotation):
            dish = DISHES[dish_key]
            hour, minute, meal_time_label = MEAL_TIMES[idx]
            # Today's last meal is at 15:20 local; older days keep the same
            # afternoon schedule so "today" is always fully logged once it is
            # afternoon in the local timezone used for the capture.
            filename = photo_files[dish["photo"]]
            details = {
                "summary": dish["summary"],
                "description": dish["description"],
                "recommendation": dish["recommendation"],
                "prompt_version": "dish-2026-12-18.1",
            }
            tags = list(dish["tags"])
            if meal_time_label not in tags:
                tags.insert(0, meal_time_label)
            # Small per-day variation keeps the graphs alive without breaking
            # the target range (roughly +/- 5%).
            drift = 0 if day_offset == 0 else ((day_offset * 7 + idx * 3) % 5 - 2) * 0.02
            calories = round(dish["calories"] * (1 + drift))
            macro_factor = 1 + drift * 0.6
            protein = round(dish["protein"] * macro_factor, 1)
            fat = round(dish["fat"] * macro_factor, 1)
            carbs = round(dish["carbs"] * macro_factor, 1)
            fiber = round(dish["fiber"] * macro_factor, 1)
            sugar = round(dish["sugar"] * macro_factor, 1)
            sodium = round(dish["sodium"] * macro_factor)
            db.add(Meal(
                user_id=user.id,
                photo_path=f"./uploads{os.sep}{filename}",
                photo_thumbnail_path=f"./uploads{os.sep}thumbnails{os.sep}{filename}",
                calories=calories,
                protein_g=protein,
                fat_g=fat,
                carbs_g=carbs,
                fiber_g=fiber,
                sugar_g=sugar,
                sodium_mg=sodium,
                dish_name=dish["name"],
                tags=json.dumps(tags, ensure_ascii=False),
                notes=None,
                status=MealStatus.COMPLETED,
                quality_score=dish["score"],
                quality_reason="Сбалансированная порция с достаточным количеством белка.",
                ai_insight=dish["summary"],
                ai_details_json=json.dumps(details, ensure_ascii=False),
                ai_persona="kind",
                eaten_at=_local_dt(day, hour, minute),
            ))
    await db.flush()


async def seed_measurements(db, user, local_today: date) -> None:
    # Every two days, 35 days back: enough for 7/14/30 day readiness windows.
    for day_offset in range(0, 36, 2):
        day = local_today - timedelta(days=day_offset)
        weight = round(78.4 - day_offset * 0.035, 1)
        db.add(BodyMeasurement(
            user_id=user.id,
            measured_on=day,
            measured_at=_local_dt(day, 7, 40),
            weight_kg=weight,
            direction=None,
            is_approximate=False,
            source="manual",
        ))
    await db.flush()


def workout_spec(kind: str, day_offset: int) -> list[dict]:
    """Progressively loaded exercises for one completed strength session."""
    progress = max(0.0, min(1.0, (28 - day_offset) / 28.0))
    if kind == "upper":
        bench = 80 + round(5 * progress)
        row = round((62.5 + 5 * progress) * 2) / 2
        press = 22 + round(4 * progress)
        return [
            {"name": "Жим штанги лежа", "equipment": "barbell", "sets": [
                {"weight": bench, "reps": 8, "rpe": 8},
                {"weight": bench, "reps": 8, "rpe": 8},
                {"weight": bench, "reps": 7, "rpe": 8.5},
                {"weight": bench, "reps": 6, "rpe": 9},
            ], "rest": 120},
            {"name": "Тяга штанги в наклоне", "equipment": "barbell", "sets": [
                {"weight": row, "reps": 10, "rpe": 8},
                {"weight": row, "reps": 10, "rpe": 8},
                {"weight": row, "reps": 9, "rpe": 8},
                {"weight": row, "reps": 9, "rpe": 8.5},
            ], "rest": 90},
            {"name": "Жим гантелей сидя", "equipment": "dumbbell", "sets": [
                {"weight": press, "reps": 10, "rpe": 8},
                {"weight": press, "reps": 10, "rpe": 8},
                {"weight": press, "reps": 9, "rpe": 8.5},
            ], "rest": 90},
            {"name": "Разгибания рук с канатом на верхнем блоке", "equipment": "cable", "sets": [
                {"weight": 28, "reps": 12, "rpe": 8},
                {"weight": 28, "reps": 12, "rpe": 8},
                {"weight": 30, "reps": 12, "rpe": 8.5},
            ], "rest": 60},
        ]
    if kind == "legs":
        hack = 125 + round(15 * progress)
        press = 150 + round(20 * progress)
        return [
            {"name": "Гакк-приседания", "equipment": "machine", "sets": [
                {"weight": hack, "reps": 10, "rpe": 8},
                {"weight": hack, "reps": 10, "rpe": 8},
                {"weight": hack, "reps": 10, "rpe": 8.5},
                {"weight": hack, "reps": 9, "rpe": 8.5},
            ], "rest": 120},
            {"name": "Жим ногами в тренажере", "equipment": "machine", "sets": [
                {"weight": press, "reps": 12, "rpe": 8},
                {"weight": press, "reps": 12, "rpe": 8},
                {"weight": press, "reps": 12, "rpe": 8.5},
                {"weight": press, "reps": 11, "rpe": 8.5},
            ], "rest": 120},
            {"name": "Разгибание ног сидя в тренажере", "equipment": "machine", "sets": [
                {"weight": 52.5, "reps": 12, "rpe": 8},
                {"weight": 52.5, "reps": 12, "rpe": 8},
                {"weight": 55, "reps": 12, "rpe": 8.5},
            ], "rest": 75},
            {"name": "Сгибание ног лежа в тренажере", "equipment": "machine", "sets": [
                {"weight": 37.5, "reps": 12, "rpe": 8},
                {"weight": 37.5, "reps": 12, "rpe": 8},
                {"weight": 40, "reps": 12, "rpe": 8.5},
            ], "rest": 75},
        ]
    dead = 100 + round(15 * progress)
    lat = 60 + round(7.5 * progress)
    return [
        {"name": "Становая тяга со штангой", "equipment": "barbell", "sets": [
            {"weight": dead, "reps": 6, "rpe": 8},
            {"weight": dead, "reps": 6, "rpe": 8},
            {"weight": dead, "reps": 6, "rpe": 8.5},
            {"weight": dead, "reps": 5, "rpe": 8.5},
        ], "rest": 150},
        {"name": "Тяга верхнего блока к груди", "equipment": "cable", "sets": [
            {"weight": lat, "reps": 10, "rpe": 8},
            {"weight": lat, "reps": 10, "rpe": 8},
            {"weight": lat, "reps": 10, "rpe": 8},
            {"weight": lat, "reps": 9, "rpe": 8.5},
        ], "rest": 90},
        {"name": "Тяга горизонтального блока к поясу", "equipment": "cable", "sets": [
            {"weight": 52.5, "reps": 10, "rpe": 8},
            {"weight": 52.5, "reps": 10, "rpe": 8},
            {"weight": 55, "reps": 10, "rpe": 8.5},
        ], "rest": 90},
        {"name": "Махи гантелями в стороны", "equipment": "dumbbell", "sets": [
            {"weight": 12, "reps": 12, "rpe": 8},
            {"weight": 12, "reps": 12, "rpe": 8},
            {"weight": 12, "reps": 12, "rpe": 8.5},
        ], "rest": 60},
    ]


async def create_session(
    db,
    user,
    *,
    name: str,
    started_at: datetime,
    status: WorkoutSessionStatus,
    exercises: list[dict],
    duration_seconds: int | None = None,
    completed_at: datetime | None = None,
    completed_upto: dict[int, int] | None = None,
) -> WorkoutSession:
    session = WorkoutSession(
        user_id=user.id,
        name=name,
        status=status,
        started_at=started_at,
        completed_at=completed_at,
        duration_seconds=duration_seconds,
    )
    db.add(session)
    await db.flush()
    for order, spec in enumerate(exercises):
        exercise = WorkoutSessionExercise(
            session_id=session.id,
            name=spec["name"],
            order=order,
            exercise_type="weight_reps",
            equipment=spec.get("equipment"),
        )
        db.add(exercise)
        await db.flush()
        completed_count = (completed_upto or {}).get(order, len(spec["sets"]))
        for idx, set_spec in enumerate(spec["sets"], start=1):
            done = idx <= completed_count
            db.add(WorkoutSet(
                exercise_id=exercise.id,
                set_number=idx,
                weight_kg=set_spec["weight"],
                reps=set_spec["reps"],
                rpe=set_spec.get("rpe"),
                is_completed=done,
                rest_seconds=spec.get("rest", 90),
                rest_time_seconds=(spec.get("rest", 90) - 5 if done else None),
                completed_at=(started_at + timedelta(minutes=order * 18 + idx * 3)) if done else None,
            ))
    await db.flush()
    return session


async def seed_workouts(db, user, local_today: date) -> tuple[WorkoutSession, WorkoutSession]:
    template_ids: dict[str, int] = {}
    for kind, meta in TEMPLATES.items():
        template = WorkoutTemplate(
            user_id=user.id,
            name=meta["title"],
            description="Демо-шаблон для публичных скриншотов",
            is_default=False,
        )
        db.add(template)
        await db.flush()
        for order, (name, sets, reps, rest, _equipment) in enumerate(meta["exercises"]):
            db.add(WorkoutTemplateExercise(
                template_id=template.id,
                name=name,
                order=order,
                target_sets=sets,
                target_reps=reps,
                target_weight_kg=None,
                exercise_type="weight_reps",
                rest_seconds=rest,
            ))
        template_ids[kind] = template.id
    await db.flush()

    analyzed_session: WorkoutSession | None = None
    for day_offset, kind in WORKOUT_PLAN:
        day = local_today - timedelta(days=day_offset)
        started_at = _local_dt(day, 18, 30)
        duration = 3420 + ((day_offset * 37) % 6) * 180
        session = await create_session(
            db,
            user,
            name=TEMPLATES[kind]["title"],
            started_at=started_at,
            status=WorkoutSessionStatus.COMPLETED,
            exercises=workout_spec(kind, day_offset),
            duration_seconds=duration,
            completed_at=started_at + timedelta(seconds=duration),
        )
        if day_offset == 1:
            analyzed_session = session

    if analyzed_session is not None:
        analyzed_session.ai_summary = (
            "Сильная тренировка верха тела: жим штанги лежа вышел на новый личный рекорд 85 кг, "
            "а нагрузка равномерно распределена между грудью, спиной и плечами. Темп и отдых между подходами "
            "выдержаны, к следующей сессии можно аккуратно добавить 2,5 кг в жиме."
        )
        analyzed_session.ai_recommendations_json = json.dumps({
            "overall_score": 8.6,
            "recovery_advice": "Восстановление идёт по плану: следующие 24 часа достаточно сна 7–8 часов и обычного белка в рационе.",
            "highlights": [
                "Жим штанги лежа вырос до 85 кг — личный рекорд за месяц.",
                "Объём равномерно распределён между грудью, спиной и плечами.",
                "Рабочие подходы выполнены в целевом диапазоне повторений.",
            ],
            "recommendations": [
                {
                    "title": "Добавить 2,5 кг в жиме",
                    "text": "На следующей тренировке верха попробуйте 87,5 кг на 6–8 повторений в первых двух подходах.",
                },
                {
                    "title": "Сохранить отдых 2 минуты",
                    "text": "В базовых упражнениях отдых 90–120 секунд помогает удерживать технику на последних повторах.",
                },
            ],
            "intensity_conclusions": "Интенсивность умеренно высокая: RPE 8–9 в базовых упражнениях без потери техники.",
            "balance_analysis": "Баланс нагрузки хороший: спина и грудь проработаны примерно в равном объёме, плечи — чуть легче.",
            "next_workout_focus": [
                "Жим штанги лежа — 87,5 кг × 6–8",
                "Тяга штанги в наклоне — 67,5 кг × 10",
            ],
        }, ensure_ascii=False)
        analyzed_session.analyzed_at = _local_dt(local_today - timedelta(days=1), 20, 5)
        analyzed_session.ai_persona = "kind"

    # Active session for the "workout in progress" screenshot. Started 17
    # minutes before seeding; the first three sets of the first exercise are
    # completed, so the screen shows progress, set weights, RPE and rest time.
    legs_exercises = workout_spec("legs", 3)
    for index, spec in enumerate(legs_exercises):
        if index == 0:
            spec["sets"] = [
                {"weight": 140, "reps": 10, "rpe": 8},
                {"weight": 140, "reps": 10, "rpe": 8},
                {"weight": 145, "reps": 9, "rpe": 8.5},
                {"weight": 145, "reps": 9, "rpe": 8.5},
            ]
    active_started_at = datetime.now(timezone.utc) - timedelta(minutes=17, seconds=24)
    active_session = await create_session(
        db,
        user,
        name=TEMPLATES["legs"]["title"],
        started_at=active_started_at,
        status=WorkoutSessionStatus.ACTIVE,
        exercises=legs_exercises,
        duration_seconds=None,
        completed_at=None,
        completed_upto={0: 3, 1: 1, 2: 0, 3: 0},
    )
    await db.flush()
    return analyzed_session, active_session


async def seed_synergy_and_recap(
    db,
    user,
    local_today: date,
) -> None:
    now = datetime.now(timezone.utc)
    start_date = local_today - timedelta(days=6)
    payload = {
        "success": True,
        "status": "ready",
        "readiness": 100,
        "confidence": 94,
        "prompt_version": "synergy-2026-12-18.1",
        "analyzed_at": now.isoformat(),
        "period_days": 7,
        "period_type": "week",
        "start_date": start_date.isoformat(),
        "end_date": local_today.isoformat(),
        "metrics_snapshot": {
            "avg_calories": 2320,
            "avg_protein": 135,
            "total_workouts": 3,
            "tonnage_trend": "+6.4%",
        },
        "data_quality": {"nutrition_coverage": 0.96},
        "weight": {
            "points": 4,
            "exact_points": 4,
            "direction_points": 0,
            "start_kg": 78.2,
            "end_kg": 78.4,
            "trend_kg_week": 0.24,
            "qualitative_trend": "up",
            "adaptive_tdee": 2630.0,
            "weight_confidence": 1.0,
        },
        "verdict": {
            "headline": "Сбалансированный рацион и уверенный прогресс в силовых",
            "overall_score": 8.6,
            "key_findings": [
                {
                    "text": "Средний белок 135 г в день — 90% от цели, хорошая база для роста мышц.",
                    "tone": "success",
                },
                {
                    "text": "Три силовые тренировки за неделю с ростом тоннажа на 6,4% — стабильный прогресс.",
                    "tone": "success",
                },
                {
                    "text": "Калорийность держится около 2320 ккал — комфортный умеренный профицит без резких скачков.",
                    "tone": "success",
                },
            ],
            "growth_points": [
                {
                    "text": "Добавить 25–30 г белка в дни ног: например, порцию творога или протеина после тренировки.",
                    "tone": "warning",
                },
                {
                    "text": "Сохранить взвешивания два раза в неделю, чтобы точнее видеть динамику веса.",
                    "tone": "success",
                },
            ],
            "risk_factors": [
                {
                    "text": "В дни с плотным ужином свободные сахара подходят близко к верхней границе — стоит оставить десерт только к чаю.",
                    "tone": "warning",
                },
            ],
            "nutrition_adjustment": (
                "Оставить тот же ритм приёмов пищи и добавить 25–30 г белка в дни тяжёлых тренировок; "
                "овощи и клетчатку держать не ниже текущего уровня."
            ),
            "workout_adjustment": (
                "Продолжать прогрессию в базовых упражнениях по 2,5 кг раз в неделю и сохранять отдых 90–120 секунд "
                "в жиме и тяге."
            ),
            "ai_persona": "kind",
        },
    }
    db.add(PeriodSummary(
        user_id=user.id,
        period_type="week",
        start_date=start_date,
        end_date=local_today,
        summary_text=payload["verdict"]["headline"],
        overall_score=payload["verdict"]["overall_score"],
        payload_json=json.dumps(payload, ensure_ascii=False),
        ai_persona="kind",
        period_days=7,
        readiness=100,
        confidence=94,
        created_at=now,
    ))

    # A second, 30-day report powers the period-comparison screen on the landing.
    month_start = local_today - timedelta(days=29)
    month_payload = {
        "success": True,
        "status": "ready",
        "readiness": 100,
        "confidence": 96,
        "prompt_version": "synergy-2026-12-18.1",
        "analyzed_at": now.isoformat(),
        "period_days": 30,
        "period_type": "month",
        "start_date": month_start.isoformat(),
        "end_date": local_today.isoformat(),
        "metrics_snapshot": {
            "avg_calories": 2340,
            "avg_protein": 134,
            "total_workouts": 12,
            "tonnage_trend": "+18.2%",
        },
        "data_quality": {"nutrition_coverage": 0.95},
        "weight": {
            "points": 15,
            "exact_points": 15,
            "direction_points": 0,
            "start_kg": 77.2,
            "end_kg": 78.4,
            "trend_kg_week": 0.28,
            "qualitative_trend": "up",
            "adaptive_tdee": 2610.0,
            "weight_confidence": 1.0,
        },
        "verdict": {
            "headline": "За месяц — стабильный рост силы и ровный рацион",
            "overall_score": 8.8,
            "key_findings": [
                {
                    "text": "12 силовых тренировок за месяц, тоннаж вырос на 18,2% — уверенная прогрессия.",
                    "tone": "success",
                },
                {
                    "text": "Средний белок 134 г и калорийность 2340 ккал держатся в комфортном коридоре.",
                    "tone": "success",
                },
                {
                    "text": "Вес вырос с 77,2 до 78,4 кг — плавный набор без резких скачков.",
                    "tone": "success",
                },
            ],
            "growth_points": [
                {
                    "text": "Добавить кардио раз в неделю для выносливости и восстановления.",
                    "tone": "warning",
                },
                {
                    "text": "Сохранить две тренировки ног в неделю при росте силовых.",
                    "tone": "success",
                },
            ],
            "risk_factors": [
                {
                    "text": "В отдельные дни недобор белка до 20 г — стоит держать перекус с творогом под рукой.",
                    "tone": "warning",
                },
            ],
            "nutrition_adjustment": (
                "Держать средний белок 135–140 г в день и добавить овощи к ужину в дни силовых тренировок."
            ),
            "workout_adjustment": (
                "Продолжать линейную прогрессию в базовых движениях и добавить одно лёгкое кардио в неделю."
            ),
            "ai_persona": "kind",
        },
    }
    db.add(PeriodSummary(
        user_id=user.id,
        period_type="month",
        start_date=month_start,
        end_date=local_today,
        summary_text=month_payload["verdict"]["headline"],
        overall_score=month_payload["verdict"]["overall_score"],
        payload_json=json.dumps(month_payload, ensure_ascii=False),
        ai_persona="kind",
        period_days=30,
        readiness=100,
        confidence=96,
        created_at=now,
    ))

    yesterday = local_today - timedelta(days=1)
    details = {
        "strengths": [
            "Белок держится около цели — 136 г за день.",
            "В каждом основном приёме есть овощи и сложные углеводы.",
        ],
        "attention": [
            "Добавить больше зелени и овощей к ужину — это поможет насыщению.",
        ],
        "risks": [],
        "next_step": "На завтра: добавить порцию овощей к ужину и сохранить тот же ритм приёмов пищи.",
    }
    db.add(DailySummary(
        user_id=user.id,
        date=yesterday,
        summary_text=(
            "День получился ровным и сбалансированным: калорийность в цели, белок около 136 г, "
            "а приёмы пищи распределены равномерно. Осталось добавить больше овощей к ужину и сохранить этот ритм."
        ),
        overall_score=8.8,
        details_json=json.dumps(details, ensure_ascii=False),
        ai_persona="kind",
        prompt_version="daily-2026-12-18.1",
    ))
    await db.flush()


async def seed(args: argparse.Namespace) -> None:
    await init_db()
    local_today = datetime.now().astimezone().date()
    photo_files = ensure_demo_photos()

    async with async_session_maker() as db:
        result = await db.execute(select(User).where(User.email == args.email))
        user = result.scalar_one_or_none()
        if user is None:
            user = User(
                email=args.email,
                hashed_password=get_password_hash(args.password),
                full_name="Алексей Смирнов",
                is_premium=True,
                is_active=True,
                is_verified=True,
            )
            db.add(user)
            await db.flush()
            print(f"Created demo user {args.email} (id={user.id})")
        else:
            user.hashed_password = get_password_hash(args.password)
            user.is_active = True
            user.is_verified = True
            print(f"Updated existing demo user {args.email} (id={user.id})")

        user.full_name = "Алексей Смирнов"
        user.height_cm = 182.0
        user.weight_kg = 78.4
        user.birth_date = datetime(1996, 4, 12, tzinfo=timezone.utc)
        user.age = 30
        user.gender = "male"
        user.activity_level = "moderate"
        user.goal = "gain"
        user.target_weight_kg = 82.0
        user.target_calories = 2700
        user.target_protein_g = 150.0
        user.target_fat_g = 110.0
        user.target_carbs_g = 280.0
        user.targets_manual = True
        user.ai_persona = "kind"
        user.ai_address_style = "formal"
        user.ai_response_length = "normal"
        user.is_premium = True
        user.premium_expires_at = datetime.now(timezone.utc) + timedelta(days=30)
        user.meal_ai_daily_count = 4
        user.last_meal_ai_date = local_today
        user.last_workout_ai_analysis_at = _local_dt(local_today - timedelta(days=1), 20, 5)
        user.last_nutrition_ai_analysis_at = _local_dt(local_today, 9, 0)
        user.created_workouts_count = len(WORKOUT_PLAN)
        await db.flush()

        await reset_demo_data(db, user.id)
        await seed_meals(db, user, local_today, photo_files)
        await seed_measurements(db, user, local_today)
        analyzed, active = await seed_workouts(db, user, local_today)
        await seed_synergy_and_recap(db, user, local_today)
        await db.commit()
        print(
            "Seeded landing demo:",
            f"meals={35 * 4},",
            f"measurements={18},",
            f"workouts={len(WORKOUT_PLAN)},",
            f"templates={len(TEMPLATES)},",
            f"active_session={active.id},",
            f"analyzed_session={analyzed.id if analyzed else None},",
            f"local_today={local_today}",
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", default="premium_user@mylofi.test")
    parser.add_argument("--password", default="Password123!")
    args = parser.parse_args()
    asyncio.run(seed(args))


if __name__ == "__main__":
    main()
