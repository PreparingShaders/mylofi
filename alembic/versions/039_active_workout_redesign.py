"""active workout redesign: per-exercise rest, supersets and substitutions

Revision ID: 039_active_workout_redesign
Revises: 038_workout_programs
Create Date: 2026-12-21

Adds additive columns required by the redesigned active workout:

* ``workout_session_exercises.rest_seconds`` - per-exercise rest target;
* ``workout_session_exercises.superset_group`` / template counterpart -
  explicit combo (superset) groups;
* ``workout_session_exercises.substituted_for_id`` - replacement chain link;
* ``workout_session_exercises.substitution_request_id`` - replace idempotency.

Existing sessions get a best-effort rest target backfilled from their sets,
falling back to 90 seconds for strength movements and NULL for cardio.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "039_active_workout_redesign"
down_revision = "038_workout_programs"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def _indexes(conn, table_name):
    return {index["name"] for index in inspect(conn).get_indexes(table_name)}


def _has_fk_for_column(conn, table_name, column_name):
    return any(
        column_name in (fk.get("constrained_columns") or [])
        for fk in inspect(conn).get_foreign_keys(table_name)
    )


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "workout_template_exercises" in tables:
        columns = _columns(conn, "workout_template_exercises")
        if "superset_group" not in columns:
            with op.batch_alter_table("workout_template_exercises") as batch:
                batch.add_column(sa.Column("superset_group", sa.String(length=8), nullable=True))

    if "workout_session_exercises" in tables:
        columns = _columns(conn, "workout_session_exercises")
        indexes = _indexes(conn, "workout_session_exercises")
        needs_rest = "rest_seconds" not in columns
        needs_group = "superset_group" not in columns
        needs_sub = "substituted_for_id" not in columns
        needs_req = "substitution_request_id" not in columns
        needs_fk = needs_sub and not _has_fk_for_column(
            conn, "workout_session_exercises", "substituted_for_id"
        )
        if needs_rest or needs_group or needs_sub or needs_req or needs_fk:
            with op.batch_alter_table("workout_session_exercises") as batch:
                if needs_rest:
                    batch.add_column(sa.Column("rest_seconds", sa.Integer(), nullable=True))
                if needs_group:
                    batch.add_column(sa.Column("superset_group", sa.String(length=8), nullable=True))
                if needs_req:
                    batch.add_column(
                        sa.Column("substitution_request_id", sa.String(length=64), nullable=True)
                    )
                if needs_sub:
                    batch.add_column(sa.Column("substituted_for_id", sa.Integer(), nullable=True))
                if needs_fk and "workout_session_exercises" in tables:
                    batch.create_foreign_key(
                        "fk_workout_session_exercises_substituted_for_id",
                        "workout_session_exercises",
                        ["substituted_for_id"],
                        ["id"],
                        ondelete="SET NULL",
                    )
        if "ix_workout_session_exercises_substituted_for_id" not in indexes:
            op.create_index(
                "ix_workout_session_exercises_substituted_for_id",
                "workout_session_exercises",
                ["substituted_for_id"],
            )
        if "ix_workout_session_exercises_substitution_request_id" not in indexes:
            op.create_index(
                "ix_workout_session_exercises_substitution_request_id",
                "workout_session_exercises",
                ["substitution_request_id"],
            )

        # Backfill per-exercise rest for existing sessions: first non-null set
        # rest, otherwise 90 for strength and NULL for cardio.
        if "rest_seconds" in _columns(conn, "workout_session_exercises"):
            rows = conn.execute(
                sa.text(
                    "SELECT id, exercise_type FROM workout_session_exercises "
                    "WHERE rest_seconds IS NULL"
                )
            ).fetchall()
            set_rests = {}
            if "workout_sets" in tables:
                try:
                    set_rows = conn.execute(
                        sa.text(
                            "SELECT exercise_id, rest_seconds FROM workout_sets "
                            "WHERE rest_seconds IS NOT NULL "
                            "ORDER BY exercise_id, set_number"
                        )
                    ).fetchall()
                    for exercise_id, rest_seconds in set_rows:
                        set_rests.setdefault(exercise_id, rest_seconds)
                except Exception:
                    set_rests = {}
            for exercise_id, exercise_type in rows:
                is_cardio = (exercise_type or "weight_reps") in (
                    "duration_only",
                    "duration_distance",
                )
                if is_cardio:
                    continue
                value = set_rests.get(exercise_id, 90)
                conn.execute(
                    sa.text(
                        "UPDATE workout_session_exercises SET rest_seconds = :rest WHERE id = :id"
                    ),
                    {"rest": value, "id": exercise_id},
                )


def downgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "workout_session_exercises" in tables:
        indexes = _indexes(conn, "workout_session_exercises")
        for name in (
            "ix_workout_session_exercises_substitution_request_id",
            "ix_workout_session_exercises_substituted_for_id",
        ):
            if name in indexes:
                op.drop_index(name, table_name="workout_session_exercises")
        columns = _columns(conn, "workout_session_exercises")
        to_drop = [
            name
            for name in (
                "rest_seconds",
                "superset_group",
                "substituted_for_id",
                "substitution_request_id",
            )
            if name in columns
        ]
        if to_drop:
            with op.batch_alter_table("workout_session_exercises") as batch:
                for name in to_drop:
                    batch.drop_column(name)

    if "workout_template_exercises" in tables:
        columns = _columns(conn, "workout_template_exercises")
        if "superset_group" in columns:
            with op.batch_alter_table("workout_template_exercises") as batch:
                batch.drop_column("superset_group")
