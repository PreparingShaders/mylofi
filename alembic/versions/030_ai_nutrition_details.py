"""structured dish text, reversible photo quota and recap prompt version

Revision ID: 030_ai_nutrition_details
Revises: 029_inherit_cardio_metrics
Create Date: 2026-12-11

PR-2 splits the single ``ai_verdict`` into a summary, a short description and
an advice, and makes the free photo quota reversible: a photo reserves one
analysis until the model answers, then either commits it or gives it back. The
daily recap also starts recording which prompt wrote it.

All columns are nullable or have a server default, so existing rows keep
working without a backfill.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "030_ai_nutrition_details"
down_revision = "029_inherit_cardio_metrics"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "meals" in tables:
        columns = _columns(conn, "meals")
        if "ai_details_json" not in columns:
            op.add_column("meals", sa.Column("ai_details_json", sa.Text(), nullable=True))
        if "ai_quota_reserved" not in columns:
            op.add_column(
                "meals",
                sa.Column(
                    "ai_quota_reserved",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )

    if "daily_summaries" in tables:
        columns = _columns(conn, "daily_summaries")
        if "prompt_version" not in columns:
            op.add_column(
                "daily_summaries",
                sa.Column("prompt_version", sa.String(length=32), nullable=True),
            )


def downgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "daily_summaries" in tables:
        columns = _columns(conn, "daily_summaries")
        if "prompt_version" in columns:
            op.drop_column("daily_summaries", "prompt_version")

    if "meals" in tables:
        columns = _columns(conn, "meals")
        if "ai_quota_reserved" in columns:
            op.drop_column("meals", "ai_quota_reserved")
        if "ai_details_json" in columns:
            op.drop_column("meals", "ai_details_json")
