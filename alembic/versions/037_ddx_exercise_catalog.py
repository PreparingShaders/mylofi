"""DDX Fitness exercise catalog expansion

Revision ID: 037_ddx_exercise_catalog
Revises: 036_body_map_muscle_targets
Create Date: 2026-12-20

Adds the DDX Fitness strength stations (Technogym/Matrix machines, plate-loaded
levers, cable stations, free-weight benches, functional zone) and the cardio
Skill line (Skillmill, SkiErg, air bike, horizontal bike, step mill intervals).
Also replaces the coarse group-only targets created by 036 with the curated
region-level targets for every global row that has them, and runs the same
target sync for the new rows. Cardio rows stay target-less by contract.
"""
from sqlalchemy import inspect, text

from alembic import op
from app.services.exercise_data import (
    DDX_CARDIO_EXERCISES,
    DDX_STRENGTH_EXERCISES,
)
from app.services.exercise_muscles import EXERCISE_MUSCLE_OVERRIDES

# revision identifiers, used by Alembic.
revision = "037_ddx_exercise_catalog"
down_revision = "036_body_map_muscle_targets"
branch_labels = None
depends_on = None

DDX_ROWS = DDX_STRENGTH_EXERCISES + DDX_CARDIO_EXERCISES


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _upsert_catalog_rows(conn) -> None:
    if "exercise_catalog" not in _tables(conn):
        return
    for item in DDX_ROWS:
        params = {
            "name": item["name"],
            "muscle_group": item["muscle_group"],
            "equipment": item["equipment"],
            "is_compound": item.get("is_compound", False),
            "exercise_type": item.get("exercise_type", "weight_reps"),
        }
        conn.execute(
            text(
                """
                INSERT INTO exercise_catalog
                    (name, muscle_group, equipment, is_compound, exercise_type,
                     is_active, created_at, updated_at)
                VALUES
                    (:name, :muscle_group, :equipment, :is_compound, :exercise_type,
                     true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT (name) WHERE user_id IS NULL DO NOTHING
                """
            ),
            params,
        )
        conn.execute(
            text(
                """
                UPDATE exercise_catalog
                SET muscle_group = :muscle_group,
                    equipment = :equipment,
                    is_compound = :is_compound,
                    exercise_type = :exercise_type,
                    is_active = true,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id IS NULL AND name = :name
                """
            ),
            params,
        )


def _sync_targets(conn) -> None:
    if "exercise_catalog" not in _tables(conn):
        return
    if "exercise_muscle_targets" not in _tables(conn):
        return

    for name, targets in EXERCISE_MUSCLE_OVERRIDES.items():
        row = conn.execute(
            text(
                "SELECT id, muscle_group FROM exercise_catalog "
                "WHERE user_id IS NULL AND name = :name"
            ),
            {"name": name},
        ).fetchone()
        if row is None:
            continue
        exercise_id = row[0]
        conn.execute(
            text("DELETE FROM exercise_muscle_targets WHERE exercise_id = :id"),
            {"id": exercise_id},
        )
        if row[1] == "cardio":
            continue
        for target in targets:
            conn.execute(
                text(
                    """
                    INSERT INTO exercise_muscle_targets
                        (exercise_id, muscle_group, region, role, created_at, updated_at)
                    VALUES
                        (:exercise_id, :muscle_group, :region, :role,
                         CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """
                ),
                {
                    "exercise_id": exercise_id,
                    "muscle_group": target["muscle_group"],
                    "region": target["region"],
                    "role": target["role"],
                },
            )

    # Cardio exercises never carry muscle targets.
    conn.execute(
        text(
            """
            DELETE FROM exercise_muscle_targets
            WHERE exercise_id IN (
                SELECT id FROM exercise_catalog
                WHERE user_id IS NULL AND muscle_group = 'cardio'
            )
            """
        )
    )


def upgrade() -> None:
    conn = op.get_bind()
    _upsert_catalog_rows(conn)
    _sync_targets(conn)


def downgrade() -> None:
    conn = op.get_bind()
    if "exercise_catalog" in _tables(conn):
        # Soft archive like previous catalog migrations: history keeps resolving
        # archived rows by name.
        for item in DDX_ROWS:
            conn.execute(
                text(
                    """
                    UPDATE exercise_catalog
                    SET is_active = false, updated_at = CURRENT_TIMESTAMP
                    WHERE user_id IS NULL AND name = :name
                    """
                ),
                {"name": item["name"]},
            )
