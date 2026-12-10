"""cardio metrics for workout sets and templates

Revision ID: 028_cardio_metrics
Revises: 027_russian_exercise_names
Create Date: 2026-12-10

Adds the duration-based exercise type and the raw cardio measurements. The
existing rows keep ``exercise_type = 'weight_reps'``, so every historical
workout, template, tonnage figure and AI join behaves exactly as before.

The 14 cardio rows are inserted here because this is the release that can
display them. ``CARDIO_EXERCISES`` is a separate list from
``NEW_BASE_EXERCISES``: migration 026 imports the latter, and it must keep
inserting only the 15 strength movements it shipped with.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

from app.services.exercise_data import (
    CARDIO_EXERCISES,
    DURATION_ONLY_EXERCISES,
)

# revision identifiers, used by Alembic.
revision = "028_cardio_metrics"
down_revision = "027_russian_exercise_names"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {c["name"] for c in inspect(conn).get_columns(table_name)}


def _add_columns(conn, table_name, columns) -> None:
    if table_name not in _tables(conn):
        return
    existing = _columns(conn, table_name)
    for name, column in columns:
        if name not in existing:
            op.add_column(table_name, column)


def _drop_columns(conn, table_name, names) -> None:
    if table_name not in _tables(conn):
        return
    existing = _columns(conn, table_name)
    for name in names:
        if name in existing:
            op.drop_column(table_name, name)


def upgrade() -> None:
    conn = op.get_bind()

    _add_columns(
        conn,
        "exercise_catalog",
        [
            (
                "exercise_type",
                sa.Column(
                    "exercise_type",
                    sa.String(length=32),
                    nullable=False,
                    server_default=text("'weight_reps'"),
                ),
            ),
        ],
    )
    _add_columns(
        conn,
        "workout_session_exercises",
        [
            (
                "exercise_type",
                sa.Column(
                    "exercise_type",
                    sa.String(length=32),
                    nullable=False,
                    server_default=text("'weight_reps'"),
                ),
            ),
            ("equipment", sa.Column("equipment", sa.String(length=50), nullable=True)),
        ],
    )
    _add_columns(
        conn,
        "workout_template_exercises",
        [
            (
                "exercise_type",
                sa.Column(
                    "exercise_type",
                    sa.String(length=32),
                    nullable=False,
                    server_default=text("'weight_reps'"),
                ),
            ),
            ("target_duration_seconds", sa.Column("target_duration_seconds", sa.Integer(), nullable=True)),
            ("target_distance_m", sa.Column("target_distance_m", sa.Float(), nullable=True)),
        ],
    )
    _add_columns(
        conn,
        "workout_sets",
        [
            ("duration_seconds", sa.Column("duration_seconds", sa.Integer(), nullable=True)),
            ("distance_m", sa.Column("distance_m", sa.Float(), nullable=True)),
            ("incline_percent", sa.Column("incline_percent", sa.Float(), nullable=True)),
            ("resistance_level", sa.Column("resistance_level", sa.Integer(), nullable=True)),
            ("calories", sa.Column("calories", sa.Integer(), nullable=True)),
            ("avg_heart_rate", sa.Column("avg_heart_rate", sa.Integer(), nullable=True)),
        ],
    )

    # Cardio sets have no repetitions. Existing rows are untouched.
    if "workout_sets" in _tables(conn):
        conn.execute(text("ALTER TABLE workout_sets ALTER COLUMN reps DROP NOT NULL"))
    if "workout_template_exercises" in _tables(conn):
        conn.execute(
            text("ALTER TABLE workout_template_exercises ALTER COLUMN target_reps DROP NOT NULL")
        )

    # Cardio rows. ON CONFLICT keeps a repeated upgrade idempotent.
    if "exercise_catalog" in _tables(conn):
        for item in CARDIO_EXERCISES:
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
                {
                    "name": item["name"],
                    "muscle_group": item["muscle_group"],
                    "equipment": item["equipment"],
                    "is_compound": item.get("is_compound", False),
                    "exercise_type": item["exercise_type"],
                },
            )
            conn.execute(
                text(
                    """
                    UPDATE exercise_catalog
                    SET exercise_type = :exercise_type,
                        muscle_group = :muscle_group,
                        equipment = :equipment,
                        is_active = true,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id IS NULL AND name = :name
                    """
                ),
                {
                    "name": item["name"],
                    "muscle_group": item["muscle_group"],
                    "equipment": item["equipment"],
                    "exercise_type": item["exercise_type"],
                },
            )
        for name in DURATION_ONLY_EXERCISES:
            conn.execute(
                text(
                    """
                    UPDATE exercise_catalog
                    SET exercise_type = 'duration_only', updated_at = CURRENT_TIMESTAMP
                    WHERE user_id IS NULL AND name = :name
                    """
                ),
                {"name": name},
            )

    # Snapshot the type/equipment on exercises that already exist. Anything not
    # found in the catalog stays weight_reps, which is the safe default.
    if "workout_session_exercises" in _tables(conn) and "exercise_catalog" in _tables(conn):
        conn.execute(
            text(
                """
                UPDATE workout_session_exercises AS e
                SET exercise_type = c.exercise_type,
                    equipment = COALESCE(e.equipment, c.equipment)
                FROM exercise_catalog AS c
                WHERE c.user_id IS NULL AND c.name = e.name
                """
            )
        )
    if "workout_template_exercises" in _tables(conn) and "exercise_catalog" in _tables(conn):
        conn.execute(
            text(
                """
                UPDATE workout_template_exercises AS t
                SET exercise_type = c.exercise_type
                FROM exercise_catalog AS c
                WHERE c.user_id IS NULL AND c.name = t.name
                """
            )
        )


def downgrade() -> None:
    conn = op.get_bind()

    # The archive is soft: cardio rows stay in the table so a session that used
    # them still resolves its muscle group. They are simply hidden again.
    if "exercise_catalog" in _tables(conn):
        for item in CARDIO_EXERCISES:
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

    if "workout_sets" in _tables(conn):
        conn.execute(text("UPDATE workout_sets SET reps = 0 WHERE reps IS NULL"))
        conn.execute(text("ALTER TABLE workout_sets ALTER COLUMN reps SET NOT NULL"))
    if "workout_template_exercises" in _tables(conn):
        conn.execute(
            text("UPDATE workout_template_exercises SET target_reps = 10 WHERE target_reps IS NULL")
        )
        conn.execute(
            text("ALTER TABLE workout_template_exercises ALTER COLUMN target_reps SET NOT NULL")
        )

    _drop_columns(
        conn,
        "workout_sets",
        [
            "duration_seconds",
            "distance_m",
            "incline_percent",
            "resistance_level",
            "calories",
            "avg_heart_rate",
        ],
    )
    _drop_columns(
        conn,
        "workout_template_exercises",
        ["exercise_type", "target_duration_seconds", "target_distance_m"],
    )
    _drop_columns(conn, "workout_session_exercises", ["exercise_type", "equipment"])
    _drop_columns(conn, "exercise_catalog", ["exercise_type"])
