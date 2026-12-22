"""one pending AI workout program per user

Revision ID: 043_one_pending_program_per_user
Revises: 042_unique_active_and_request_id
Create Date: 2026-12-22

The generate endpoint rejects a second pending program in application code;
a partial unique index closes the race between two concurrent requests.
"""
from alembic import op

revision = "043_one_pending_program_per_user"
down_revision = "042_unique_active_and_request_id"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS ux_workout_programs_one_pending_per_user
        ON workout_programs (user_id)
        WHERE ai_status = 'pending'
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ux_workout_programs_one_pending_per_user")
