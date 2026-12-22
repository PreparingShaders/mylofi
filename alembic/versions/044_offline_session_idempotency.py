"""idempotent offline workout sync

Revision ID: 044_offline_session_idempotency
Revises: 043_one_pending_program_per_user
Create Date: 2026-12-22

Store the client-generated session key on the server so replaying the same
offline-completed workout returns the existing session instead of creating a
duplicate.
"""
import sqlalchemy as sa
from alembic import op

revision = "044_offline_session_idempotency"
down_revision = "043_one_pending_program_per_user"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "workout_sessions",
        sa.Column("client_session_id", sa.String(length=64), nullable=True),
    )
    op.create_index(
        "ix_workout_sessions_client_session_id",
        "workout_sessions",
        ["client_session_id"],
    )
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS ux_workout_sessions_user_client_session
        ON workout_sessions (user_id, client_session_id)
        WHERE client_session_id IS NOT NULL
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ux_workout_sessions_user_client_session")
    op.drop_index("ix_workout_sessions_client_session_id", table_name="workout_sessions")
    op.drop_column("workout_sessions", "client_session_id")
