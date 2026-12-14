"""store the AI manner filters next to the persona

Revision ID: 032_ai_manner
Revises: 031_manual_nutrition_targets
Create Date: 2026-12-13

The persona picks who is talking; these three columns refine how. Address style
(ty / vy / by name), response length (short / normal / detailed) and a humour
switch are independent of the character, so one persona can be paired with any
combination. NULL means "not set" - the persona's own wording decides - which is
exactly how every existing row already behaves.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "032_ai_manner"
down_revision = "031_manual_nutrition_targets"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    if "users" not in _tables(conn):
        return
    columns = _columns(conn, "users")
    if "ai_address_style" not in columns:
        op.add_column("users", sa.Column("ai_address_style", sa.String(length=20), nullable=True))
    if "ai_response_length" not in columns:
        op.add_column("users", sa.Column("ai_response_length", sa.String(length=20), nullable=True))
    if "ai_humor_enabled" not in columns:
        op.add_column("users", sa.Column("ai_humor_enabled", sa.Boolean(), nullable=True))


def downgrade() -> None:
    conn = op.get_bind()
    if "users" not in _tables(conn):
        return
    columns = _columns(conn, "users")
    if "ai_humor_enabled" in columns:
        op.drop_column("users", "ai_humor_enabled")
    if "ai_response_length" in columns:
        op.drop_column("users", "ai_response_length")
    if "ai_address_style" in columns:
        op.drop_column("users", "ai_address_style")
