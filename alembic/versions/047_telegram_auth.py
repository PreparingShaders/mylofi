"""telegram mini app auth: user.telegram_id and telegram_link_codes

Revision ID: 047_telegram_auth
Revises: 046_background_jobs
Create Date: 2026-12-23

- users.telegram_id (BigInteger, unique, nullable): Telegram account linked to
  a MyLofi user for Mini App sign-in. Existing users stay NULL.
- telegram_link_codes: one-time codes that attach Telegram to an existing
  email account; only the SHA-256 hash of the code is stored.
"""
import sqlalchemy as sa
from alembic import op

revision = "047_telegram_auth"
down_revision = "046_background_jobs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("telegram_id", sa.BigInteger(), nullable=True),
    )
    op.create_index(
        "ix_users_telegram_id", "users", ["telegram_id"], unique=True
    )
    op.create_table(
        "telegram_link_codes",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_telegram_link_codes_id", "telegram_link_codes", ["id"]
    )
    op.create_index(
        "ix_telegram_link_codes_user_id", "telegram_link_codes", ["user_id"]
    )
    op.create_index(
        "ix_telegram_link_codes_code_hash",
        "telegram_link_codes",
        ["code_hash"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_telegram_link_codes_code_hash", table_name="telegram_link_codes"
    )
    op.drop_index(
        "ix_telegram_link_codes_user_id", table_name="telegram_link_codes"
    )
    op.drop_index("ix_telegram_link_codes_id", table_name="telegram_link_codes")
    op.drop_table("telegram_link_codes")
    op.drop_index("ix_users_telegram_id", table_name="users")
    op.drop_column("users", "telegram_id")
