"""body map muscle targets, catalog links and exercise target snapshots

Revision ID: 036_body_map_muscle_targets
Revises: 035_ai_style_traits
Create Date: 2026-12-19

Adds the ExerciseMuscleTarget table and the session/template catalog link +
versioned snapshot column. Existing exercises in one of the 11 body groups get
one group-only primary target; ``full_body`` and ``cardio`` are deliberately left
without invented targets and legacy history is not backfilled by name.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

from app.services.muscle_map import BODY_MUSCLE_GROUPS

# revision identifiers, used by Alembic.
revision = "036_body_map_muscle_targets"
down_revision = "035_ai_style_traits"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {c["name"] for c in inspect(conn).get_columns(table_name)}


def _indexes(conn, table_name):
    return {i["name"] for i in inspect(conn).get_indexes(table_name)}


def _foreign_keys(conn, table_name):
    return list(inspect(conn).get_foreign_keys(table_name))


def _has_fk_for_column(conn, table_name, column_name):
    return any(column_name in (fk.get("constrained_columns") or []) for fk in _foreign_keys(conn, table_name))


def _backfill_group_only_targets(conn):
    if "exercise_catalog" not in _tables(conn):
        return
    groups = ", ".join(f"'{group}'" for group in BODY_MUSCLE_GROUPS)
    conn.execute(
        sa.text(
            f"""
            INSERT INTO exercise_muscle_targets
                (exercise_id, muscle_group, region, role, created_at, updated_at)
            SELECT c.id, c.muscle_group, NULL, 'primary',
                   CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            FROM exercise_catalog AS c
            WHERE c.muscle_group IN ({groups})
              AND NOT EXISTS (
                  SELECT 1 FROM exercise_muscle_targets AS t
                  WHERE t.exercise_id = c.id
                    AND t.region IS NULL
                    AND t.muscle_group = c.muscle_group
              )
            """
        )
    )


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "exercise_muscle_targets" not in tables:
        op.create_table(
            "exercise_muscle_targets",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("exercise_id", sa.Integer(), nullable=False),
            sa.Column("muscle_group", sa.String(length=50), nullable=False),
            sa.Column("region", sa.String(length=64), nullable=True),
            sa.Column("role", sa.String(length=16), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("CURRENT_TIMESTAMP"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("CURRENT_TIMESTAMP"),
                nullable=False,
            ),
            sa.PrimaryKeyConstraint("id", name=op.f("pk_exercise_muscle_targets")),
            sa.ForeignKeyConstraint(
                ["exercise_id"],
                ["exercise_catalog.id"],
                name=op.f("fk_exercise_muscle_targets_exercise_id_exercise_catalog"),
                ondelete="CASCADE",
            ),
            sa.CheckConstraint(
                "role IN ('primary', 'secondary')",
                name="ck_exercise_muscle_targets_role",
            ),
        )

    target_indexes = _indexes(conn, "exercise_muscle_targets") if "exercise_muscle_targets" in _tables(conn) else set()
    if "ix_exercise_muscle_targets_exercise_id" not in target_indexes:
        op.create_index(
            "ix_exercise_muscle_targets_exercise_id",
            "exercise_muscle_targets",
            ["exercise_id"],
        )
    if "ix_exercise_muscle_targets_muscle_exercise" not in target_indexes:
        op.create_index(
            "ix_exercise_muscle_targets_muscle_exercise",
            "exercise_muscle_targets",
            ["muscle_group", "exercise_id"],
        )
    if "ix_exercise_muscle_targets_region_exercise" not in target_indexes:
        op.create_index(
            "ix_exercise_muscle_targets_region_exercise",
            "exercise_muscle_targets",
            ["region", "exercise_id"],
        )
    if "ux_exercise_muscle_targets_exercise_region" not in target_indexes:
        op.create_index(
            "ux_exercise_muscle_targets_exercise_region",
            "exercise_muscle_targets",
            ["exercise_id", "region"],
            unique=True,
            postgresql_where=sa.text("region IS NOT NULL"),
            sqlite_where=sa.text("region IS NOT NULL"),
        )
    if "ux_exercise_muscle_targets_exercise_group" not in target_indexes:
        op.create_index(
            "ux_exercise_muscle_targets_exercise_group",
            "exercise_muscle_targets",
            ["exercise_id", "muscle_group"],
            unique=True,
            postgresql_where=sa.text("region IS NULL"),
            sqlite_where=sa.text("region IS NULL"),
        )

    tables = _tables(conn)
    if "workout_session_exercises" in tables:
        columns = _columns(conn, "workout_session_exercises")
        indexes = _indexes(conn, "workout_session_exercises")
        needs_column = "catalog_id" not in columns
        needs_snapshot = "muscle_targets_json" not in columns
        needs_fk = needs_column and not _has_fk_for_column(
            conn, "workout_session_exercises", "catalog_id"
        )
        if needs_column or needs_snapshot or needs_fk:
            with op.batch_alter_table("workout_session_exercises") as batch:
                if needs_column:
                    batch.add_column(sa.Column("catalog_id", sa.Integer(), nullable=True))
                if needs_snapshot:
                    batch.add_column(sa.Column("muscle_targets_json", sa.Text(), nullable=True))
                if needs_fk:
                    batch.create_foreign_key(
                        "fk_workout_session_exercises_catalog_id_exercise_catalog",
                        "exercise_catalog",
                        ["catalog_id"],
                        ["id"],
                        ondelete="SET NULL",
                    )
        if "ix_workout_session_exercises_catalog_id" not in indexes:
            op.create_index(
                "ix_workout_session_exercises_catalog_id",
                "workout_session_exercises",
                ["catalog_id"],
            )

    if "workout_template_exercises" in tables:
        columns = _columns(conn, "workout_template_exercises")
        indexes = _indexes(conn, "workout_template_exercises")
        needs_column = "catalog_id" not in columns
        needs_fk = needs_column and not _has_fk_for_column(
            conn, "workout_template_exercises", "catalog_id"
        )
        if needs_column or needs_fk:
            with op.batch_alter_table("workout_template_exercises") as batch:
                if needs_column:
                    batch.add_column(sa.Column("catalog_id", sa.Integer(), nullable=True))
                if needs_fk:
                    batch.create_foreign_key(
                        "fk_workout_template_exercises_catalog_id_exercise_catalog",
                        "exercise_catalog",
                        ["catalog_id"],
                        ["id"],
                        ondelete="SET NULL",
                    )
        if "ix_workout_template_exercises_catalog_id" not in indexes:
            op.create_index(
                "ix_workout_template_exercises_catalog_id",
                "workout_template_exercises",
                ["catalog_id"],
            )

    # Minimal set-type compatibility needed by body-map warmup exclusion. The
    # dedicated workout-set-types plan can build on this column later.
    if "workout_sets" in _tables(conn):
        set_columns = _columns(conn, "workout_sets")
        if "set_type" not in set_columns:
            op.add_column(
                "workout_sets",
                sa.Column(
                    "set_type",
                    sa.String(length=16),
                    nullable=False,
                    server_default=sa.text("'normal'"),
                ),
            )

    _backfill_group_only_targets(conn)


def downgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "workout_template_exercises" in tables:
        columns = _columns(conn, "workout_template_exercises")
        indexes = _indexes(conn, "workout_template_exercises")
        if "ix_workout_template_exercises_catalog_id" in indexes:
            op.drop_index("ix_workout_template_exercises_catalog_id", table_name="workout_template_exercises")
        if "catalog_id" in columns:
            with op.batch_alter_table("workout_template_exercises") as batch:
                if _has_fk_for_column(conn, "workout_template_exercises", "catalog_id"):
                    for fk in _foreign_keys(conn, "workout_template_exercises"):
                        if "catalog_id" in (fk.get("constrained_columns") or []) and fk.get("name"):
                            batch.drop_constraint(fk["name"], type_="foreignkey")
                batch.drop_column("catalog_id")

    if "workout_session_exercises" in tables:
        columns = _columns(conn, "workout_session_exercises")
        indexes = _indexes(conn, "workout_session_exercises")
        if "ix_workout_session_exercises_catalog_id" in indexes:
            op.drop_index("ix_workout_session_exercises_catalog_id", table_name="workout_session_exercises")
        drop_columns = [name for name in ("muscle_targets_json", "catalog_id") if name in columns]
        if drop_columns:
            with op.batch_alter_table("workout_session_exercises") as batch:
                if "catalog_id" in drop_columns and _has_fk_for_column(
                    conn, "workout_session_exercises", "catalog_id"
                ):
                    for fk in _foreign_keys(conn, "workout_session_exercises"):
                        if "catalog_id" in (fk.get("constrained_columns") or []) and fk.get("name"):
                            batch.drop_constraint(fk["name"], type_="foreignkey")
                for name in drop_columns:
                    batch.drop_column(name)

    if "workout_sets" in _tables(conn):
        set_columns = _columns(conn, "workout_sets")
        if "set_type" in set_columns:
            op.drop_column("workout_sets", "set_type")

    if "exercise_muscle_targets" in _tables(conn):
        op.drop_table("exercise_muscle_targets")
