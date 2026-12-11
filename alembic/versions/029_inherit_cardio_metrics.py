"""inherit cardio metrics in existing templates and active sessions

Revision ID: 029_inherit_cardio_metrics
Revises: 028_cardio_metrics
Create Date: 2026-12-11

Migration 028 could only repair rows that already existed when it ran. A plan
created afterwards by a build that still wrote the ``weight_reps`` column
default kept showing weight/reps fields even when the catalog says the movement
is cardio. This migration re-syncs the type from the catalog, fills the card's
equipment, and rewrites the affected sets so an old plan opens with time and
distance instead of weight and reps.

Completed history is deliberately untouched: it describes what was actually
recorded at the time, and only a plan the user is about to run should change
shape.
"""
from alembic import op
from sqlalchemy import inspect, text

# revision identifiers, used by Alembic.
revision = "029_inherit_cardio_metrics"
down_revision = "028_cardio_metrics"
branch_labels = None
depends_on = None

# Duplicated as SQL literals below so the statements stay readable and portable
# across the databases Alembic is pointed at. Keep in sync with CARDIO_EXERCISES.
CARDIO_SQL_TYPES = "'duration_only', 'duration_distance'"


def _tables(conn) -> set[str]:
    return set(inspect(conn).get_table_names())


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)
    if "exercise_catalog" not in tables:
        return

    # Templates: a stale weight_reps row becomes the catalog's cardio type. The
    # reps target is dropped because duration-based rows carry time/distance.
    if "workout_template_exercises" in tables:
        conn.execute(
            text(
                f"""
                UPDATE workout_template_exercises AS t
                SET exercise_type = c.exercise_type,
                    target_reps = NULL
                FROM exercise_catalog AS c
                WHERE c.user_id IS NULL
                  AND c.name = t.name
                  AND c.exercise_type IN ({CARDIO_SQL_TYPES})
                  AND t.exercise_type = 'weight_reps'
                """
            )
        )
        # A template that already says "cardio" may still carry the old 10-rep
        # target from before the type was understood.
        conn.execute(
            text(
                f"""
                UPDATE workout_template_exercises AS t
                SET target_reps = NULL
                FROM exercise_catalog AS c
                WHERE c.user_id IS NULL
                  AND c.name = t.name
                  AND c.exercise_type IN ({CARDIO_SQL_TYPES})
                  AND t.exercise_type <> 'weight_reps'
                """
            )
        )

    # Active sessions: the user is about to look at these cards, so repair both
    # the exercise row and its sets. Historical sessions are left as recorded.
    if (
        "workout_sets" in tables
        and "workout_session_exercises" in tables
        and "workout_sessions" in tables
    ):
        conn.execute(
            text(
                f"""
                UPDATE workout_sets AS ws
                SET weight_kg = NULL,
                    reps = NULL,
                    rest_seconds = NULL
                FROM workout_session_exercises AS e
                JOIN workout_sessions AS s ON s.id = e.session_id
                JOIN exercise_catalog AS c
                  ON c.user_id IS NULL AND c.name = e.name
                WHERE ws.exercise_id = e.id
                  AND s.status = 'ACTIVE'
                  AND c.exercise_type IN ({CARDIO_SQL_TYPES})
                """
            )
        )
        conn.execute(
            text(
                f"""
                UPDATE workout_session_exercises AS e
                SET exercise_type = c.exercise_type,
                    equipment = COALESCE(e.equipment, c.equipment)
                FROM workout_sessions AS s, exercise_catalog AS c
                WHERE s.id = e.session_id
                  AND s.status = 'ACTIVE'
                  AND c.user_id IS NULL
                  AND c.name = e.name
                  AND c.exercise_type IN ({CARDIO_SQL_TYPES})
                  AND e.exercise_type = 'weight_reps'
                """
            )
        )
        # Fill the equipment for active cardio rows that were snapshotted before
        # it was stored; the row needs it to pick incline vs resistance.
        conn.execute(
            text(
                f"""
                UPDATE workout_session_exercises AS e
                SET equipment = c.equipment
                FROM workout_sessions AS s, exercise_catalog AS c
                WHERE s.id = e.session_id
                  AND s.status = 'ACTIVE'
                  AND c.user_id IS NULL
                  AND c.name = e.name
                  AND c.exercise_type IN ({CARDIO_SQL_TYPES})
                  AND e.equipment IS NULL
                """
            )
        )


def downgrade() -> None:
    # The repair is intentionally one-way. Restoring ``weight_reps`` and the
    # dropped reps would not describe the catalog any better than the corrected
    # rows do, so there is no data to put back.
    pass
