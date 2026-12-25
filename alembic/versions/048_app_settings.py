"""app_settings table for global feature toggles

Revision ID: 048_app_settings
Revises: 047_telegram_auth
Create Date: 2026-12-26

Stores global key/value switches editable in the admin panel. The first user is
the seasonal New Year decoration (`new_year_enabled`), absent row means enabled.
"""
import sqlalchemy as sa
from alembic import op

revision = "048_app_settings"
down_revision = "047_telegram_auth"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=64), primary_key=True, nullable=False),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_table("app_settings")
