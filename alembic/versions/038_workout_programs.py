"""workout programs, wizard preferences and template provenance

Revision ID: 038_workout_programs
Revises: 037_ddx_exercise_catalog
Create Date: 2026-12-21

Adds the WorkoutProgram / UserWorkoutPreferences tables, links templates and
sessions to a program, records the template provenance (`source`) and stores
the weekly AI program quota anchor on users. Every new column on an existing
table is nullable or has a server default, so existing templates and sessions
keep working unchanged.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "038_workout_programs"
down_revision = "037_ddx_exercise_catalog"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def _indexes(conn, table_name):
    return {index["name"] for index in inspect(conn).get_indexes(table_name)}


def _foreign_keys(conn, table_name):
    return list(inspect(conn).get_foreign_keys(table_name))


def _has_fk_for_column(conn, table_name, column_name):
    return any(
        column_name in (fk.get("constrained_columns") or [])
        for fk in _foreign_keys(conn, table_name)
    )


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "workout_programs" not in tables:
        op.create_table(
            "workout_programs",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("goal", sa.String(length=32), server_default=sa.text("'general'"), nullable=False),
            sa.Column("split_type", sa.String(length=32), server_default=sa.text("'custom'"), nullable=False),
            sa.Column("days_per_week", sa.Integer(), server_default=sa.text("3"), nullable=False),
            sa.Column("duration_minutes", sa.Integer(), nullable=True),
            sa.Column("source", sa.String(length=16), server_default=sa.text("'manual'"), nullable=False),
            sa.Column("status", sa.String(length=16), server_default=sa.text("'draft'"), nullable=False),
            sa.Column("ai_status", sa.String(length=16), server_default=sa.text("'none'"), nullable=False),
            sa.Column("ai_error", sa.String(length=255), nullable=True),
            sa.Column("generation_mode", sa.String(length=16), nullable=True),
            sa.Column("preferences_json", sa.Text(), server_default=sa.text("'{}'"), nullable=False),
            sa.Column("warnings_json", sa.Text(), nullable=True),
            sa.Column("ai_prompt_version", sa.String(length=64), nullable=True),
            sa.Column("request_id", sa.String(length=64), nullable=True),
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
            sa.Column("activated_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("generated_at", sa.DateTime(timezone=True), nullable=True),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name=op.f("fk_workout_programs_user_id_users"),
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("id", name=op.f("pk_workout_programs")),
        )

    if "user_workout_preferences" not in tables:
        op.create_table(
            "user_workout_preferences",
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("goal", sa.String(length=32), nullable=True),
            sa.Column("location", sa.String(length=16), nullable=True),
            sa.Column("experience", sa.String(length=16), nullable=True),
            sa.Column("days_per_week", sa.Integer(), nullable=True),
            sa.Column("duration_minutes", sa.Integer(), nullable=True),
            sa.Column("split_preference", sa.String(length=16), nullable=True),
            sa.Column("cardio_preference", sa.String(length=16), nullable=True),
            sa.Column("equipment_json", sa.Text(), server_default=sa.text("'[]'"), nullable=False),
            sa.Column("limitations_json", sa.Text(), server_default=sa.text("'{}'"), nullable=False),
            sa.Column("preferred_exercise_ids_json", sa.Text(), server_default=sa.text("'[]'"), nullable=False),
            sa.Column("excluded_exercise_ids_json", sa.Text(), server_default=sa.text("'[]'"), nullable=False),
            sa.Column("focus_muscles_json", sa.Text(), server_default=sa.text("'[]'"), nullable=False),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("CURRENT_TIMESTAMP"),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name=op.f("fk_user_workout_preferences_user_id_users"),
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("user_id", name=op.f("pk_user_workout_preferences")),
        )

    tables = _tables(conn)

    if "users" in tables:
        columns = _columns(conn, "users")
        if "last_workout_program_at" not in columns:
            op.add_column(
                "users",
                sa.Column("last_workout_program_at", sa.DateTime(timezone=True), nullable=True),
            )

    if "workout_templates" in tables:
        columns = _columns(conn, "workout_templates")
        indexes = _indexes(conn, "workout_templates")
        needs_column = "program_id" not in columns
        needs_day = "program_day_index" not in columns
        needs_source = "source" not in columns
        needs_fk = needs_column and not _has_fk_for_column(conn, "workout_templates", "program_id")
        if needs_column or needs_day or needs_source or needs_fk:
            with op.batch_alter_table("workout_templates") as batch:
                if needs_column:
                    batch.add_column(sa.Column("program_id", sa.Integer(), nullable=True))
                if needs_day:
                    batch.add_column(sa.Column("program_day_index", sa.Integer(), nullable=True))
                if needs_source:
                    batch.add_column(
                        sa.Column(
                            "source",
                            sa.String(length=16),
                            server_default=sa.text("'manual'"),
                            nullable=False,
                        )
                    )
                if needs_fk:
                    batch.create_foreign_key(
                        "fk_workout_templates_program_id_workout_programs",
                        "workout_programs",
                        ["program_id"],
                        ["id"],
                        ondelete="SET NULL",
                    )
        if "ix_workout_templates_program_id" not in indexes:
            op.create_index("ix_workout_templates_program_id", "workout_templates", ["program_id"])
        if "ux_workout_templates_program_day" not in indexes:
            op.create_index(
                "ux_workout_templates_program_day",
                "workout_templates",
                ["program_id", "program_day_index"],
                unique=True,
                postgresql_where=sa.text("program_id IS NOT NULL AND program_day_index IS NOT NULL"),
                sqlite_where=sa.text("program_id IS NOT NULL AND program_day_index IS NOT NULL"),
            )

    if "workout_sessions" in tables:
        columns = _columns(conn, "workout_sessions")
        indexes = _indexes(conn, "workout_sessions")
        needs_column = "program_id" not in columns
        needs_day = "program_day_index" not in columns
        needs_fk = needs_column and not _has_fk_for_column(conn, "workout_sessions", "program_id")
        if needs_column or needs_day or needs_fk:
            with op.batch_alter_table("workout_sessions") as batch:
                if needs_column:
                    batch.add_column(sa.Column("program_id", sa.Integer(), nullable=True))
                if needs_day:
                    batch.add_column(sa.Column("program_day_index", sa.Integer(), nullable=True))
                if needs_fk:
                    batch.create_foreign_key(
                        "fk_workout_sessions_program_id_workout_programs",
                        "workout_programs",
                        ["program_id"],
                        ["id"],
                        ondelete="SET NULL",
                    )
        if "ix_workout_sessions_program_id" not in indexes:
            op.create_index("ix_workout_sessions_program_id", "workout_sessions", ["program_id"])

    tables = _tables(conn)
    if "workout_programs" in tables:
        indexes = _indexes(conn, "workout_programs")
        if "ix_workout_programs_user_id" not in indexes:
            op.create_index("ix_workout_programs_user_id", "workout_programs", ["user_id"])
        if "ix_workout_programs_request_id" not in indexes:
            op.create_index("ix_workout_programs_request_id", "workout_programs", ["request_id"])
        if "ix_workout_programs_user_status" not in indexes:
            op.create_index("ix_workout_programs_user_status", "workout_programs", ["user_id", "status"])
        if "ux_workout_programs_one_active_per_user" not in indexes:
            op.create_index(
                "ux_workout_programs_one_active_per_user",
                "workout_programs",
                ["user_id"],
                unique=True,
                postgresql_where=sa.text("status = 'active'"),
                sqlite_where=sa.text("status = 'active'"),
            )


def downgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "workout_sessions" in tables:
        indexes = _indexes(conn, "workout_sessions")
        if "ix_workout_sessions_program_id" in indexes:
            op.drop_index("ix_workout_sessions_program_id", table_name="workout_sessions")
        columns = _columns(conn, "workout_sessions")
        if "program_id" in columns or "program_day_index" in columns:
            with op.batch_alter_table("workout_sessions") as batch:
                if "program_day_index" in columns:
                    batch.drop_column("program_day_index")
                if "program_id" in columns:
                    batch.drop_column("program_id")

    if "workout_templates" in tables:
        indexes = _indexes(conn, "workout_templates")
        if "ux_workout_templates_program_day" in indexes:
            op.drop_index("ux_workout_templates_program_day", table_name="workout_templates")
        if "ix_workout_templates_program_id" in indexes:
            op.drop_index("ix_workout_templates_program_id", table_name="workout_templates")
        columns = _columns(conn, "workout_templates")
        if "source" in columns or "program_day_index" in columns or "program_id" in columns:
            with op.batch_alter_table("workout_templates") as batch:
                if "source" in columns:
                    batch.drop_column("source")
                if "program_day_index" in columns:
                    batch.drop_column("program_day_index")
                if "program_id" in columns:
                    batch.drop_column("program_id")

    if "users" in tables:
        columns = _columns(conn, "users")
        if "last_workout_program_at" in columns:
            op.drop_column("users", "last_workout_program_at")

    if "workout_programs" in tables:
        indexes = _indexes(conn, "workout_programs")
        for name in (
            "ux_workout_programs_one_active_per_user",
            "ix_workout_programs_user_status",
            "ix_workout_programs_request_id",
            "ix_workout_programs_user_id",
        ):
            if name in indexes:
                op.drop_index(name, table_name="workout_programs")
        op.drop_table("workout_programs")

    if "user_workout_preferences" in tables:
        op.drop_table("user_workout_preferences")
