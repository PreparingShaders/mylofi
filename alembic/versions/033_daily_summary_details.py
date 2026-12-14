"""store the structured sections of the daily recap

Revision ID: 033_daily_summary_details
Revises: 032_ai_manner
Create Date: 2026-12-14

The daily recap used to be one paragraph plus a score. The card now renders
tone-coded sections (what went well / what to watch / what fights the goal) and
one action for tomorrow, so the model's answer is stored as JSON next to the
prose. NULL means the row predates the sections: those recaps keep rendering as
a prose card and gain the structure on their next regeneration.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "033_daily_summary_details"
down_revision = "032_ai_manner"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    if "daily_summaries" not in _tables(conn):
        return
    if "details_json" not in _columns(conn, "daily_summaries"):
        op.add_column(
            "daily_summaries",
            sa.Column("details_json", sa.Text(), nullable=True),
        )


def downgrade() -> None:
    conn = op.get_bind()
    if "daily_summaries" not in _tables(conn):
        return
    if "details_json" in _columns(conn, "daily_summaries"):
        op.drop_column("daily_summaries", "details_json")
