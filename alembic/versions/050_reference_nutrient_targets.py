"""manual reference nutrient targets

Revision ID: 050_reference_nutrient_targets
Revises: 049_ai_telemetry_and_error_logs
Create Date: 2026-12-26

Adds three nullable columns to ``users`` so manual-mode users can override the
daily reference limits for fibre, free sugars and sodium. NULL keeps the
standard derivation from the calorie target, so existing profiles and formula
mode need no data migration.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision = "050_reference_nutrient_targets"
down_revision = "049_ai_telemetry_and_error_logs"
branch_labels = None
depends_on = None

_COLUMNS = (
    "target_fiber_g",
    "target_sugar_g",
    "target_sodium_mg",
)


def upgrade() -> None:
    conn = op.get_bind()
    if "users" not in set(inspect(conn).get_table_names()):
        return
    existing = {column["name"] for column in inspect(conn).get_columns("users")}
    for name in _COLUMNS:
        if name not in existing:
            op.add_column("users", sa.Column(name, sa.Float(), nullable=True))


def downgrade() -> None:
    conn = op.get_bind()
    if "users" not in set(inspect(conn).get_table_names()):
        return
    existing = {column["name"] for column in inspect(conn).get_columns("users")}
    for name in reversed(_COLUMNS):
        if name in existing:
            op.drop_column("users", name)
