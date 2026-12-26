"""meal identity, meal_type and clarification state

Revision ID: 051_meal_identity_and_clarification
Revises: 050_reference_nutrient_targets
Create Date: 2026-12-26

Adds the per-meal fields the food-habits plan builds on:

* ``meal_type`` - canonical slot (breakfast/lunch/dinner/snack); the upload
  already sent it to the job but it was never stored on the row.
* ``dish_key`` - canonical lowercase dish/product key for the habit profile.
* ``dish_attributes_json`` - model-inferred vs user-confirmed hidden attributes.
* ``clarification_json`` - optional clarifying question, options and refine state.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision = "051_meal_identity_and_clarification"
down_revision = "050_reference_nutrient_targets"
branch_labels = None
depends_on = None

_COLUMNS = (
    ("meal_type", sa.String(length=16)),
    ("dish_key", sa.String(length=64)),
    ("dish_attributes_json", sa.Text()),
    ("clarification_json", sa.Text()),
)


def upgrade() -> None:
    conn = op.get_bind()
    inspector = inspect(conn)
    if "meals" not in set(inspector.get_table_names()):
        return
    existing_columns = {column["name"] for column in inspector.get_columns("meals")}
    for name, column_type in _COLUMNS:
        if name not in existing_columns:
            op.add_column("meals", sa.Column(name, column_type, nullable=True))

    existing_indexes = {index["name"] for index in inspector.get_indexes("meals")}
    if "ix_meals_user_dish_key" not in existing_indexes:
        op.create_index("ix_meals_user_dish_key", "meals", ["user_id", "dish_key"])
    if "ix_meals_user_meal_type" not in existing_indexes:
        op.create_index("ix_meals_user_meal_type", "meals", ["user_id", "meal_type"])


def downgrade() -> None:
    conn = op.get_bind()
    inspector = inspect(conn)
    if "meals" not in set(inspector.get_table_names()):
        return
    existing_indexes = {index["name"] for index in inspector.get_indexes("meals")}
    for name in ("ix_meals_user_meal_type", "ix_meals_user_dish_key"):
        if name in existing_indexes:
            op.drop_index(name, table_name="meals")
    existing_columns = {column["name"] for column in inspector.get_columns("meals")}
    for name, _ in reversed(_COLUMNS):
        if name in existing_columns:
            op.drop_column("meals", name)
