"""Snapshot and wiring tests for the versioned prompt registry.

PR-1 moved the prompt text out of the service modules without changing a word.
These tests freeze that baseline: each builder is rendered from a fixed context
and compared with a committed snapshot. A deliberate wording change updates the
snapshot with `python tests/test_prompt_registry.py`; an accidental one fails.

The wrappers are checked too, because every caller still imports `build_prompt`,
`build_daily_summary_prompt`, `build_synergy_prompt` and the two coach builders
from the service modules. A wrapper that drifts from its builder would change
production behaviour while the builder snapshots stayed green.
"""

import sys
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.models import Meal, User  # noqa: E402
from app.prompts import (  # noqa: E402
    DAILY_PROMPT_VERSION,
    DISH_CLARIFY_PROMPT_VERSION,
    DISH_PROMPT_VERSION,
    DISH_REFINE_PROMPT_VERSION,
    HABIT_INSIGHT_PROMPT_VERSION,
    SYNERGY_PROMPT_VERSION,
    WORKOUT_PREVIEW_PROMPT_VERSION,
    WORKOUT_PROGRAM_PROMPT_VERSION,
    WORKOUT_SUMMARY_PROMPT_VERSION,
)
from app.prompts.nutrition import (  # noqa: E402
    build_clarification_prompt,
    build_dish_prompt,
    build_insight_prompt,
    build_synergy_prompt as build_synergy_text,
)
from app.prompts.workout import (  # noqa: E402
    build_workout_preview_prompt as build_preview_text,
    build_workout_summary_prompt as build_summary_text,
)
import app.services.ai_summary as ai_summary  # noqa: E402
import app.services.ai_synergy_service as ai_synergy  # noqa: E402
import app.services.ai_vision as ai_vision  # noqa: E402
import app.services.ai_workout_service as ai_workout  # noqa: E402

SNAPSHOT_DIR = Path(__file__).resolve().parent / "snapshots"

MEAL = Meal(
    dish_name="Овсянка с ягодами",
    calories=350.0,
    protein_g=12.0,
    fat_g=6.0,
    carbs_g=58.0,
    eaten_at=datetime(2026, 12, 11, 8, 30, tzinfo=timezone.utc),
)

TOTALS = {
    "meals_count": 2,
    "calories": 2410.0,
    "protein_g": 164.0,
    "fat_g": 78.0,
    "carbs_g": 251.0,
    "fiber_g": 26.0,
    "sugar_g": 54.0,
    "sodium_mg": 3120.0,
}

TARGETS = {
    "target_calories": 2600,
    "target_protein_g": 170,
    "target_fat_g": 80,
    "target_carbs_g": 300,
}

EXERCISES = [
    {"name": "Приседания со штангой", "sets": 4, "reps": 6, "weight_kg": 80},
    {"name": "Жим лёжа", "sets": 4, "reps": 8},
    {"name": "Тяга в наклоне", "sets": 3, "reps": 10, "weight_kg": 50.5},
]

PERFORMANCE = [
    "- Приседания со штангой: прошлый рабочий вес 80 кг на 6; 80x6, 80x5",
    "- Жим лёжа: история пуста",
]

METRICS = {
    "duration_seconds": 4200,
    "tonnage_kg": 5210.5,
    "completed_sets": 11,
    "sets_count": 12,
    "reps": 95,
    "top_weight_kg": 90,
}

AGGREGATED = {
    "user_profile": {"goal": "gain", "weight_kg": 82.0, "target_calories": 2800},
    "period_summary": {
        "days_analyzed": 14,
        "nutrition": {"avg_daily_calories": 2600.0, "avg_daily_protein_g": 150.0},
        "workouts": {"total_workouts": 8, "tonnage_trend_pct": 3.5},
        "lifestyle": {"avg_sleep_hours": 7.5},
    },
}


def _user(persona="kind", custom=None):
    return User(ai_persona=persona, ai_persona_custom_text=custom)


def _cases():
    """The fixed contexts whose rendered prompts are frozen."""
    return {
        "dish_default": lambda: build_dish_prompt(),
        "dish_goal_targets": lambda: build_dish_prompt(
            user_goal="gain", targets=TARGETS,
            current_balance={"calories": 900, "protein_g": 70, "fat_g": 25, "carbs_g": 80},
            user_notes="  большая\nпорция, много масла  ", meal_type="dinner",
        ),
        "dish_persona_strict": lambda: build_dish_prompt(
            user_goal="lose", targets=TARGETS, persona="strict",
        ),
        "dish_persona_custom": lambda: build_dish_prompt(
            persona="custom", persona_custom_text="говори как пират",
        ),
        "dish_manner": lambda: build_dish_prompt(
            persona="jarvis", address_style="name", response_length="detailed",
            humor_enabled=False, user_name="Иван Петров",
        ),
        "dish_tones": lambda: build_dish_prompt(
            persona="sarcastic", address_style="ty", response_length="short",
            tone_kindness=55, tone_directness=60, tone_humor=60, tone_sarcasm=70,
        ),
        "dish_day_context": lambda: build_dish_prompt(
            user_goal="gain", targets=TARGETS,
            current_balance={"calories": 900, "protein_g": 70, "fat_g": 70,
                             "carbs_g": 80, "fiber_g": 8, "sugar_g": 10, "sodium_mg": 1200},
            meal_type="dinner",
            today_meals=[
                {"time": "08:30", "dish_name": "Овсянка с ягодами",
                 "calories": 350, "protein_g": 12, "fat_g": 6, "carbs_g": 58},
                {"time": "13:10", "dish_name": "Куриная грудка с рисом",
                 "calories": 520, "protein_g": 45, "fat_g": 12, "carbs_g": 60},
            ],
            trends={
                "windows": {
                    7: {
                        "days": 7, "days_with_meals": 5,
                        "avg_calories": 2400, "avg_protein_g": 132,
                        "avg_fat_g": 101, "avg_carbs_g": 240,
                        "avg_fiber_g": 18, "avg_sugar_g": 38, "avg_sodium_mg": 2900,
                        "days_over_fat": 4, "days_over_calories": 3,
                        "days_over_carbs": 1, "days_over_sugar": 2,
                        "days_over_sodium": 3, "days_under_protein": 2,
                        "days_under_fiber": 4,
                    }
                }
            },
        ),
        "dish_clarification": lambda: build_dish_prompt(
            user_goal="lose", targets=TARGETS, meal_type="breakfast",
            enable_clarification=True,
        ),
        "dish_habits": lambda: build_dish_prompt(
            user_goal="lose", targets=TARGETS, enable_clarification=True,
            habit_context=(
                "Привычные продукты пользователя (по подтверждённой истории):\n"
                "- Творог — обычно жирность — 5% (подтверждено 4 раз)"
            ),
        ),
        "dish_refine": lambda: build_dish_prompt(
            user_goal="lose", targets=TARGETS, meal_type="dinner",
            previous_analysis={
                "dish_name": "Котлета по-киевски",
                "calories": 410.0, "protein_g": 24.0, "fat_g": 27.0, "carbs_g": 18.0,
            },
            clarification_note=(
                "Вопрос пользователю: Внутри котлеты масло или сыр?\n"
                "Ответ пользователя: Сыр"
            ),
        ),
        "clarify_kiev": lambda: build_clarification_prompt(
            dish={
                "dish_name": "Котлета по-киевски с зеленым горошком",
                "dish_key": "котлета по киевски",
                "portion_g": 220.0,
                "calories": 480.0, "protein_g": 26.0, "fat_g": 32.0, "carbs_g": 22.0,
                "dish_attributes": {
                    "cooking": "deep_fried", "hidden_fat": "butter",
                    "protein_source": "poultry", "vegetables": True,
                    "whole_grain": False, "processed": True,
                },
                "tags": ["котлета", "ужин", "птица"],
                "dish_description": "Не должно попасть в промпт: модель описала допущение как факт.",
            },
        ),
        "clarify_tvorog_habits": lambda: build_clarification_prompt(
            dish={
                "dish_name": "Творог", "dish_key": "творог", "portion_g": 200.0,
                "calories": 240.0, "protein_g": 32.0, "fat_g": 10.0, "carbs_g": 6.0,
                "dish_attributes": {"cooking": "raw", "protein_source": "dairy", "processed": False},
                "tags": ["творог", "завтрак"],
            },
            user_notes="  с ягодами  ",
            habit_context="Привычные продукты пользователя:\n- Творог — обычно жирность — 5% (подтверждено 4 раз)",
        ),
        "insight_positive": lambda: build_insight_prompt(
            kind="positive",
            evidence_lines=[
                "За последние 14 дней было 4 таких ужинов (в 4 днях): нежирный белок и овощи, в среднем 34 г белка и 510 ккал.",
                "Чаще всего это блюдо: «Курица на пару с гречкой и салатом».",
            ],
            goal="lose",
        ),
        "insight_corrective": lambda: build_insight_prompt(
            kind="corrective",
            evidence_lines=[
                "За последние 14 дней блюдо «Бутерброд с колбасой и майонезом» встречалось в 6 полных днях (6 приёмов пищи) — на него пришлось 42% жира в эти дни, и в 6 из 6 дней его вклада хватало, чтобы превысить норму.",
                "В дни с ним жиры были выше нормы (60 г) в 6 из 6 дней (в среднем 66 г), а в дни без него превышений не было (0 из 6, в среднем 46 г).",
                "Средняя порция: 430 ккал, 28 г жиров (59% калорий), 14 г белка, 35 г углеводов, 4 г сахара, 2 г клетчатки.",
                "Свойства блюда по данным анализа: переработанный продукт, скрытый жир — майонез, заправка — майонез, источник белка — переработанное мясо.",
                "Приём пищи: завтрак.",
                "Теги блюда: завтрак, бутерброд.",
            ],
            goal="lose", persona="strict",
        ),
        "daily_default": lambda: ai_summary.build_daily_summary_prompt(
            target_date=date(2026, 12, 11), totals=TOTALS, meals=[MEAL],
            tz_offset_minutes=180, user_goal=None, targets=None,
        ),
        "daily_persona": lambda: ai_summary.build_daily_summary_prompt(
            target_date=date(2026, 12, 11), totals=TOTALS, meals=[MEAL],
            tz_offset_minutes=-120, user_goal="gain", targets=TARGETS,
            persona="sarcastic",
        ),
        "daily_tones": lambda: ai_summary.build_daily_summary_prompt(
            target_date=date(2026, 12, 11), totals=TOTALS, meals=[MEAL],
            tz_offset_minutes=180, user_goal="lose", targets=TARGETS,
            persona="strict", address_style="ty", response_length="short",
            tone_kindness=20, tone_directness=90, tone_humor=5, tone_sarcasm=10,
        ),
        "daily_partial_day": lambda: ai_summary.build_daily_summary_prompt(
            target_date=date(2026, 12, 11), totals={
                "meals_count": 1, "calories": 420.0, "protein_g": 5.0, "fat_g": 22.0,
                "carbs_g": 48.0, "fiber_g": 2.0, "sugar_g": 30.0, "sodium_mg": 310.0,
            },
            meals=[MEAL], tz_offset_minutes=180, user_goal="lose", targets=TARGETS,
            completeness_block=(
                "Полнота дневника: день выглядит неполным — записано 1 приём(ов) пищи на 420 ккал; "
                "обычно пользователь записывает 4 приём(ов) пищи и около 1900 ккал. "
                "Мягко скажи, что данных мало."
            ),
        ),
        "synergy_default": lambda: build_synergy_text(
            aggregated=AGGREGATED, avg_sleep_hours=7.5,
        ),
        "synergy_persona_custom": lambda: build_synergy_text(
            aggregated=AGGREGATED, avg_sleep_hours=None,
            persona="custom", persona_custom_text="говори как пират",
        ),
        "synergy_tones": lambda: build_synergy_text(
            aggregated=AGGREGATED, avg_sleep_hours=7.5,
            persona="custom", persona_custom_text="говори как пират",
            address_style="vy", response_length="detailed",
            tone_kindness=70, tone_directness=80, tone_humor=30, tone_sarcasm=35,
        ),
        "preview_default": lambda: build_preview_text(EXERCISES),
        "preview_context": lambda: build_preview_text(
            EXERCISES, session_name="Ноги+жим", goal="strength",
            athlete_line="Атлет: 82 кг.\n", performance_lines=PERFORMANCE,
        ),
        "preview_reduce_persona": lambda: build_preview_text(
            EXERCISES, persona="sarcastic", reduce=True,
        ),
        "preview_tones": lambda: build_preview_text(
            EXERCISES, persona="motivator",
            tone_kindness=80, tone_directness=65, tone_humor=45, tone_sarcasm=5,
        ),
        "summary_default": lambda: build_summary_text(
            session_name="Ноги+жим", metrics=METRICS,
            muscle_lines=["- Квадрицепс: 10 подходов"],
        ),
        "summary_context": lambda: build_summary_text(
            session_name="Ноги+жим", metrics=METRICS, muscle_lines=[],
            performance_lines=PERFORMANCE,
            exercise_lines=["- Приседания со штангой: выполнено 4 из 4 подходов, рабочие подходы: 80x6, 80x6, тоннаж 960 кг."],
            load_context_note="Цель пользователя: набор мышц (гипертрофия); активная программа: «Ноги+жим», сплит: верх / низ.",
            load_balance_lines=["- Квадрицепс: 7 дней — 10 стимул-подходов (цель 8–16 — в пределах цели); 28 дней — 36 (цель 32–64 — в пределах цели)."],
            notes="  тяжело\nшло  ",
            goal="hypertrophy", athlete_line="Атлет: 82 кг. ",
            rest_stats={"avg_rest_seconds": 120, "max_rest_seconds": 240, "min_rest_seconds": 90, "samples": 4},
        ),
        "summary_tones": lambda: build_summary_text(
            session_name="Ноги+жим", metrics=METRICS,
            muscle_lines=["- Квадрицепс: 10 подходов"],
            persona="jarvis",
            tone_kindness=45, tone_directness=75, tone_humor=35, tone_sarcasm=40,
        ),
    }


def _normalise(text):
    return text.replace("\r\n", "\n")


@pytest.mark.parametrize("name", sorted(_cases()))
def test_prompt_snapshot(name):
    path = SNAPSHOT_DIR / f"{name}.txt"
    assert path.exists(), f"missing snapshot {path}; run python tests/test_prompt_registry.py"
    expected = _normalise(path.read_text(encoding="utf-8"))
    assert _normalise(_cases()[name]()) == expected


def test_prompt_versions_are_set_and_distinct():
    versions = [
        DISH_PROMPT_VERSION,
        DISH_CLARIFY_PROMPT_VERSION,
        DISH_REFINE_PROMPT_VERSION,
        HABIT_INSIGHT_PROMPT_VERSION,
        DAILY_PROMPT_VERSION,
        SYNERGY_PROMPT_VERSION,
        WORKOUT_PREVIEW_PROMPT_VERSION,
        WORKOUT_SUMMARY_PROMPT_VERSION,
        WORKOUT_PROGRAM_PROMPT_VERSION,
    ]
    assert all(isinstance(v, str) and v.strip() for v in versions)
    assert len(set(versions)) == len(versions)


def test_workout_program_prompt_builder_is_registered():
    from app.prompts.workout import build_workout_program_prompt
    from app.schemas import ProgramPreferencesPayload
    from app.services.workout_program import build_program_blueprint, catalog_to_prompt_dicts

    pool = [
        {"catalog_id": 1, "name": "Отжимания от пола", "muscle_group": "chest", "equipment": "bodyweight", "is_compound": True, "exercise_type": "weight_reps"},
        {"catalog_id": 2, "name": "Скручивания на полу", "muscle_group": "abs", "equipment": "bodyweight", "is_compound": False, "exercise_type": "weight_reps"},
    ]
    prefs = ProgramPreferencesPayload(
        goal="general",
        experience="novice",
        location="home",
        available_equipment=["bodyweight"],
        days_per_week=1,
        duration_minutes=30,
    )
    blueprint = build_program_blueprint(prefs, pool)
    # ORM-like objects are not required for the prompt dictionary path.
    from types import SimpleNamespace
    rows = [SimpleNamespace(id=item["catalog_id"], **{k: v for k, v in item.items() if k != "catalog_id"}) for item in pool]
    prompt = build_workout_program_prompt({}, [], prefs, blueprint, catalog_to_prompt_dicts(rows))
    assert isinstance(prompt, str) and "catalog_id" in prompt
    assert WORKOUT_PROGRAM_PROMPT_VERSION in {"workout-program-2026-12-21.1"} or WORKOUT_PROGRAM_PROMPT_VERSION.startswith("workout-program-")


def test_service_wrappers_delegate_to_the_registry():
    assert ai_vision.build_prompt(user_goal="lose") == build_dish_prompt(user_goal="lose")

    daily_kwargs = dict(
        target_date=date(2026, 12, 11),
        totals=TOTALS,
        meals=[MEAL],
        tz_offset_minutes=180,
        user_goal="gain",
        targets=TARGETS,
        persona="strict",
    )
    # The daily wrapper owns the SQL-derived lines; its full text is frozen by the
    # snapshot above, so here it only has to keep reaching the registry builder.
    wrapper_prompt = ai_summary.build_daily_summary_prompt(**daily_kwargs)
    assert "Ты — нутрициолог." in wrapper_prompt
    assert "Персонализация: Ты — строгий нутрициолог-тренер." in wrapper_prompt

    user = _user("strict")
    assert ai_synergy.build_synergy_prompt(user, AGGREGATED, 7.5) == build_synergy_text(
        aggregated=AGGREGATED, avg_sleep_hours=7.5,
        persona="strict", persona_custom_text=None,
    )

    assert ai_workout.build_workout_preview_prompt(EXERCISES) == build_preview_text(EXERCISES)
    assert ai_workout.build_workout_summary_prompt(
        session_name="Ноги+жим", metrics=METRICS,
        muscle_lines=["- Квадрицепс: 10 подходов"],
    ) == build_summary_text(
        session_name="Ноги+жим", metrics=METRICS,
        muscle_lines=["- Квадрицепс: 10 подходов"],
    )


def regenerate():
    SNAPSHOT_DIR.mkdir(exist_ok=True)
    for name, build in _cases().items():
        (SNAPSHOT_DIR / f"{name}.txt").write_text(_normalise(build()), encoding="utf-8")
    print(f"wrote {len(_cases())} snapshots to {SNAPSHOT_DIR}")


if __name__ == "__main__":
    regenerate()
