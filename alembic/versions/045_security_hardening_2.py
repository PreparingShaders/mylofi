"""token revocation, hashed OTP storage and idempotent meal uploads

Revision ID: 045_security_hardening_2
Revises: 044_offline_session_idempotency
Create Date: 2026-12-22

- users.token_version invalidates already issued access JWTs on logout-all,
  password reset and deactivation.
- verification_codes.code now stores a keyed SHA-256 hash (64 chars) instead
  of the plaintext 6-digit code; old pending codes are discarded because they
  live only 10 minutes.
- meals.client_request_id deduplicates a timed-out upload retried with the
  same client key.
"""
import sqlalchemy as sa
from alembic import op

revision = "045_security_hardening_2"
down_revision = "044_offline_session_idempotency"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"),
    )
    op.execute("DELETE FROM verification_codes")
    op.alter_column(
        "verification_codes",
        "code",
        existing_type=sa.String(length=6),
        type_=sa.String(length=64),
        existing_nullable=False,
    )
    op.add_column(
        "meals",
        sa.Column("client_request_id", sa.String(length=64), nullable=True),
    )
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS ux_meals_user_client_request_id
        ON meals (user_id, client_request_id)
        WHERE client_request_id IS NOT NULL
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ux_meals_user_client_request_id")
    op.drop_column("meals", "client_request_id")
    op.alter_column(
        "verification_codes",
        "code",
        existing_type=sa.String(length=64),
        type_=sa.String(length=6),
        existing_nullable=False,
    )
    op.drop_column("users", "token_version")
