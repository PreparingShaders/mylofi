"""russian exercise names

Revision ID: 027_russian_exercise_names
Revises: 026_exercise_catalog_curation
Create Date: 2026-12-10

The catalog still mixed Russian and English: five bodyweight movements kept
their English names, and several rows carried vendor or exercise-style words
(TechnoGym, Artis, EZ, Hip Thrust, Goblet Squat, Face Pull, chin-up). Every
exercise is now displayed in Russian.

Workout sessions and templates store an exercise name, not a catalog id, and
the tonnage/AI joins resolve a muscle group through the catalog by name.
Renaming only the catalog would leave the saved history pointing at names that
no longer exist, so this migration renames the snapshots and the stored AI
payloads in the same transaction. Personal catalog rows are left alone.

The mapping lives in ``RUSSIAN_RENAMES`` (plus the two rows already covered by
``RENAMED_EXERCISES``); migration 026 keeps using only ``RENAMED_EXERCISES`` so
its behaviour on a fresh install does not change.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

from app.services.exercise_data import ALL_RENAMES

# revision identifiers, used by Alembic.
revision = "027_russian_exercise_names"
down_revision = "026_exercise_catalog_curation"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {c["name"] for c in inspect(conn).get_columns(table_name)}


def _rename_catalog(conn, old_name, new_name):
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


def _rename_snapshot(conn, table, old_name, new_name):
    if table not in _tables(conn) or "name" not in _columns(conn, table):
        return
    conn.execute(
        text(f"UPDATE {table} SET name = :new_name WHERE name = :old_name"),
        {"old_name": old_name, "new_name": new_name},
    )


def _replace_in_text(conn, table, column, old_name, new_name):
    if table not in _tables(conn) or column not in _columns(conn, table):
        return
    conn.execute(
        text(
            f"""
            UPDATE {table}
            SET {column} = replace({column}, :old_name, :new_name)
            WHERE {column} LIKE :pattern
            """
        ),
        {
            "old_name": old_name,
            "new_name": new_name,
            "pattern": f"%{old_name}%",
        },
    )


def _rename_everywhere(conn, old_name, new_name):
    _rename_catalog(conn, old_name, new_name)
    _rename_snapshot(conn, "workout_session_exercises", old_name, new_name)
    _rename_snapshot(conn, "workout_template_exercises", old_name, new_name)
    for column in ("ai_plan_json", "ai_recommendations_json", "ai_summary"):
        _replace_in_text(conn, "workout_sessions", column, old_name, new_name)


def upgrade() -> None:
    conn = op.get_bind()
    for old_name, new_name in ALL_RENAMES.items():
        _rename_everywhere(conn, old_name, new_name)


def downgrade() -> None:
    conn = op.get_bind()
    for old_name, new_name in reversed(list(ALL_RENAMES.items())):
        _rename_everywhere(conn, new_name, old_name)
