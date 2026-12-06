"""add composite meal status/created index and feedback created index

Revision ID: 023_add_meal_feedback_indexes
Revises: 022_drop_rotated_plaintext_tokens
Create Date: 2026-12-06

The stale-meal sweep filters on `status IN (...) AND created_at < cutoff`, and
the admin feedback list sorts by `created_at`; neither had a supporting index.
"""
from alembic import op
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "023_add_meal_feedback_indexes"
down_revision = "022_drop_rotated_plaintext_tokens"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _indexes(conn, table_name):
    return {i["name"] for i in inspect(conn).get_indexes(table_name)}


def upgrade() -> None:
    conn = op.get_bind()

    if "meals" in _tables(conn) and "ix_meals_status_created" not in _indexes(conn, "meals"):
        op.create_index("ix_meals_status_created", "meals", ["status", "created_at"])

    if "feedback" in _tables(conn) and "ix_feedback_created" not in _indexes(conn, "feedback"):
        op.create_index("ix_feedback_created", "feedback", ["created_at"])


def downgrade() -> None:
    conn = op.get_bind()

    if "meals" in _tables(conn) and "ix_meals_status_created" in _indexes(conn, "meals"):
        op.drop_index("ix_meals_status_created", table_name="meals")

    if "feedback" in _tables(conn) and "ix_feedback_created" in _indexes(conn, "feedback"):
        op.drop_index("ix_feedback_created", table_name="feedback")