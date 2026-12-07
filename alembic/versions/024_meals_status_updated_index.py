"""index stale meals by last update instead of creation time

Revision ID: 024_meals_status_updated_index
Revises: 023_add_meal_feedback_indexes
Create Date: 2026-12-07

The stale-meal sweep now treats ``updated_at`` as the sign of life: a retry of
a meal uploaded hours ago sets the row back to PENDING and stamps updated_at,
while created_at stays old. The previous index on (status, created_at) no
longer serves that query.

"""
from alembic import op
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "024_meals_status_updated_index"
down_revision = "023_add_meal_feedback_indexes"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _indexes(conn, table_name):
    return {i["name"] for i in inspect(conn).get_indexes(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    if "meals" not in _tables(conn):
        return

    indexes = _indexes(conn, "meals")
    if "ix_meals_status_updated" not in indexes:
        op.create_index("ix_meals_status_updated", "meals", ["status", "updated_at"])
    if "ix_meals_status_created" in indexes:
        op.drop_index("ix_meals_status_created", table_name="meals")


def downgrade() -> None:
    conn = op.get_bind()
    if "meals" not in _tables(conn):
        return

    indexes = _indexes(conn, "meals")
    if "ix_meals_status_created" not in indexes:
        op.create_index("ix_meals_status_created", "meals", ["status", "created_at"])
    if "ix_meals_status_updated" in indexes:
        op.drop_index("ix_meals_status_updated", table_name="meals")
