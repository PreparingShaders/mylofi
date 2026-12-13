"""remember whether the daily targets were typed by the user

Revision ID: 031_manual_nutrition_targets
Revises: 030_ai_nutrition_details
Create Date: 2026-12-13

The profile sheet gains a manual KBZhU mode: a user can type their own
calories, protein, fat and carbs instead of accepting the Mifflin-St Jeor
formula. This flag lets the card preselect that mode next time and mark the
targets as the user's own. Existing rows default to formula targets, which is
exactly how they were produced.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

# revision identifiers, used by Alembic.
revision = "031_manual_nutrition_targets"
down_revision = "030_ai_nutrition_details"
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
    if "targets_manual" not in _columns(conn, "users"):
        op.add_column(
            "users",
            sa.Column(
                "targets_manual",
                sa.Boolean(),
                nullable=False,
                server_default=text("false"),
            ),
        )


def downgrade() -> None:
    conn = op.get_bind()
    if "users" not in _tables(conn):
        return
    if "targets_manual" in _columns(conn, "users"):
        op.drop_column("users", "targets_manual")
