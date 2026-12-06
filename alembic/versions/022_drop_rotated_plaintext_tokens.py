"""drop plaintext token columns from rotated_refresh_tokens

Revision ID: 022_drop_rotated_plaintext_tokens
Revises: 01d8e5ef3a20
Create Date: 2026-12-06

The rotation grace table used to persist the freshly issued access/refresh
tokens in the clear, so a read of the table leaked working credentials. Only
the hash of the consumed token is kept now; a replay within the grace window is
answered by issuing a fresh pair. This migration drops the two plaintext
columns.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "022_drop_rotated_plaintext_tokens"
down_revision = "01d8e5ef3a20"
branch_labels = None
depends_on = None


def _columns(conn, table_name):
    inspector = inspect(conn)
    return {c["name"] for c in inspector.get_columns(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    if "rotated_refresh_tokens" not in set(inspect(conn).get_table_names()):
        return

    columns = _columns(conn, "rotated_refresh_tokens")
    if "new_access_token" in columns:
        op.drop_column("rotated_refresh_tokens", "new_access_token")
    if "new_refresh_token" in columns:
        op.drop_column("rotated_refresh_tokens", "new_refresh_token")


def downgrade() -> None:
    conn = op.get_bind()
    if "rotated_refresh_tokens" not in set(inspect(conn).get_table_names()):
        return

    columns = _columns(conn, "rotated_refresh_tokens")
    # Re-add the columns as nullable so the downgrade never fails on existing
    # rows; the application no longer writes them.
    if "new_access_token" not in columns:
        op.add_column(
            "rotated_refresh_tokens",
            sa.Column("new_access_token", sa.String(1024), nullable=True),
        )
    if "new_refresh_token" not in columns:
        op.add_column(
            "rotated_refresh_tokens",
            sa.Column("new_refresh_token", sa.String(1024), nullable=True),
        )