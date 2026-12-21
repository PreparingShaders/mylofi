"""recalculate stale formula-mode KBZhU targets

Revision ID: 041_sync_formula_targets
Revises: 040_chest_three_heads
Create Date: 2026-12-21

Formula-mode users (``targets_manual = false``) store a cache of the
Mifflin-St Jeor calculation. Older seeds and weight updates could leave that
cache out of sync with the profile, so the Profile card showed 2000 kcal while
the anthropometrics sheet calculated 2786 kcal from the very same parameters.
This data migration recalculates every formula-mode user whose body inputs are
complete; manual norms are left untouched.
"""
from __future__ import annotations

from sqlalchemy import inspect, text

from alembic import op
from app.services.nutrition_targets import calculate_macro_targets

# revision identifiers, used by Alembic.
revision = "041_sync_formula_targets"
down_revision = "040_chest_three_heads"
branch_labels = None
depends_on = None

_COLUMNS = (
    "id",
    "gender",
    "age",
    "height_cm",
    "weight_kg",
    "activity_level",
    "goal",
    "targets_manual",
    "target_calories",
    "target_protein_g",
    "target_fat_g",
    "target_carbs_g",
)


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    if "users" not in _tables(conn):
        return
    columns = _columns(conn, "users")
    if not {"gender", "age", "height_cm", "weight_kg", "target_calories"}.issubset(columns):
        return

    manual_col = "targets_manual" if "targets_manual" in columns else "false"
    rows = conn.execute(
        text(
            f"SELECT id, gender, age, height_cm, weight_kg, activity_level, goal, "
            f"{manual_col} AS targets_manual, target_calories, target_protein_g, "
            f"target_fat_g, target_carbs_g FROM users"
        )
    ).mappings().all()

    for row in rows:
        if row.get("targets_manual"):
            continue
        formula = calculate_macro_targets(
            weight_kg=row.get("weight_kg"),
            height_cm=row.get("height_cm"),
            age=row.get("age"),
            gender=row.get("gender"),
            activity_level=row.get("activity_level"),
            goal=row.get("goal"),
        )
        if formula is None:
            continue
        current = (
            row.get("target_calories"),
            row.get("target_protein_g"),
            row.get("target_fat_g"),
            row.get("target_carbs_g"),
        )
        desired = (formula.calories, formula.protein_g, formula.fat_g, formula.carbs_g)
        if any(
            old is None or new is None or abs(float(old) - float(new)) > 1e-6
            for old, new in zip(current, desired)
        ):
            conn.execute(
                text(
                    "UPDATE users SET target_calories = :calories, "
                    "target_protein_g = :protein, target_fat_g = :fat, "
                    "target_carbs_g = :carbs WHERE id = :id"
                ),
                {
                    "id": row["id"],
                    "calories": formula.calories,
                    "protein": formula.protein_g,
                    "fat": formula.fat_g,
                    "carbs": formula.carbs_g,
                },
            )


def downgrade() -> None:
    # Data repair: the previous stale values cannot be reconstructed and are
    # not needed to run the older schema.
    pass
