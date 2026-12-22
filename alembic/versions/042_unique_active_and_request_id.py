"""unique active workout session and program request id

Revision ID: 042_unique_active_and_request_id
Revises: 041_sync_formula_targets
Create Date: 2026-12-22

Two invariants were only enforced by check-then-insert application code:
- at most one ACTIVE workout session per user;
- one workout program per (user, request_id) for idempotent AI generation.
Partial unique indexes close the race at the database level.
"""
from alembic import op

revision = "042_unique_active_and_request_id"
down_revision = "041_sync_formula_targets"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS ux_workout_sessions_one_active_per_user
        ON workout_sessions (user_id)
        WHERE status = 'ACTIVE'
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS ux_workout_programs_user_request_id
        ON workout_programs (user_id, request_id)
        WHERE request_id IS NOT NULL
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ux_workout_programs_user_request_id")
    op.execute("DROP INDEX IF EXISTS ux_workout_sessions_one_active_per_user")
