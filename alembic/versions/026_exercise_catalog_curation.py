"""curate the exercise catalog for DDX Fitness

Revision ID: 026_exercise_catalog_curation
Revises: 025_scoped_unique_indexes
Create Date: 2026-12-10

The shared catalog grew to 174 rows: vendor-specific TechnoGym/Artis
duplicates, several near-identical grip/angle variations, and a few exotic
movements. 69 of them are archived and 15 basic movements are added. Every
exercise that appears in workout history stays active, so the picker does not
lose a movement the user has already performed. Archiving is a soft delete
(``is_active = false``) because workout sessions and
templates store exercise names, not catalog ids: history keeps working, and
the AI joins by name can still resolve an archived row's muscle group.

Two remaining TechnoGym-branded names are renamed to vendor-neutral ones. No
session or template uses either name (checked against the live database).
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

from app.services.exercise_data import (
    DEPRECATED_EXERCISES,
    NEW_BASE_EXERCISES,
    RENAMED_EXERCISES,
)

# revision identifiers, used by Alembic.
revision = "026_exercise_catalog_curation"
down_revision = "025_scoped_unique_indexes"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {c["name"] for c in inspect(conn).get_columns(table_name)}


def _indexes(conn, table_name):
    return {i["name"] for i in inspect(conn).get_indexes(table_name)}


def _rename(conn, old_name, new_name):
    """Rename a global row unless the target name is already taken."""
    conn.execute(
        text(
            """
            UPDATE exercise_catalog
            SET name = :new_name, updated_at = CURRENT_TIMESTAMP
            WHERE name = :old_name
              AND user_id IS NULL
              AND NOT EXISTS (
                  SELECT 1 FROM exercise_catalog
                  WHERE name = :new_name AND user_id IS NULL
              )
            """
        ),
        {"old_name": old_name, "new_name": new_name},
    )


def upgrade() -> None:
    conn = op.get_bind()
    if "exercise_catalog" not in _tables(conn):
        return

    if "is_active" not in _columns(conn, "exercise_catalog"):
        op.add_column(
            "exercise_catalog",
            sa.Column(
                "is_active",
                sa.Boolean(),
                nullable=False,
                server_default=text("true"),
            ),
        )
    if "ix_exercise_catalog_is_active" not in _indexes(conn, "exercise_catalog"):
        op.create_index(
            "ix_exercise_catalog_is_active", "exercise_catalog", ["is_active"]
        )

    for old_name, new_name in RENAMED_EXERCISES.items():
        _rename(conn, old_name, new_name)

    for item in NEW_BASE_EXERCISES:
        conn.execute(
            text(
                """
                INSERT INTO exercise_catalog
                    (name, muscle_group, equipment, is_compound, is_active,
                     created_at, updated_at)
                VALUES
                    (:name, :muscle_group, :equipment, :is_compound, true,
                     CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT (name) WHERE user_id IS NULL DO NOTHING
                """
            ),
            {
                "name": item["name"],
                "muscle_group": item["muscle_group"],
                "equipment": item["equipment"],
                "is_compound": item.get("is_compound", True),
            },
        )

    for name in DEPRECATED_EXERCISES:
        conn.execute(
            text(
                """
                UPDATE exercise_catalog
                SET is_active = false, updated_at = CURRENT_TIMESTAMP
                WHERE user_id IS NULL AND name = :name
                """
            ),
            {"name": name},
        )


def downgrade() -> None:
    conn = op.get_bind()
    if "exercise_catalog" not in _tables(conn):
        return

    conn.execute(
        text(
            """
            UPDATE exercise_catalog
            SET is_active = true, updated_at = CURRENT_TIMESTAMP
            WHERE user_id IS NULL
            """
        )
    )

    for old_name, new_name in RENAMED_EXERCISES.items():
        _rename(conn, new_name, old_name)

    if "ix_exercise_catalog_is_active" in _indexes(conn, "exercise_catalog"):
        op.drop_index("ix_exercise_catalog_is_active", table_name="exercise_catalog")
    if "is_active" in _columns(conn, "exercise_catalog"):
        op.drop_column("exercise_catalog", "is_active")

    # The 15 new rows are intentionally kept: a user may already have picked
    # them, and history stores names rather than catalog ids.
