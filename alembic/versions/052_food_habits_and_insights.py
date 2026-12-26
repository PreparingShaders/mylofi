"""food habits, day completeness marks, insights and habit events

Revision ID: 052_food_habits_and_insights
Revises: 051_meal_identity_and_clarification
Create Date: 2026-12-26

Adds four tables for the nutrition habits layer:

* ``user_food_habits`` - compact per-product habit profile (decayed score,
  rolling recent observations, user-confirmed attributes);
* ``nutrition_day_marks`` - explicit user verdict on a day that looks
  incompletely logged;
* ``nutrition_habit_insights`` - generated positive/corrective insights with
  delivery state and cooldowns;
* ``habit_events`` - append-only product telemetry for clarifications, habits,
  completeness and insight reactions.
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision = "052_food_habits_and_insights"
down_revision = "051_meal_identity_and_clarification"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    tables = set(inspect(conn).get_table_names())

    if "user_food_habits" not in tables:
        op.create_table(
            "user_food_habits",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("dish_key", sa.String(length=64), nullable=False),
            sa.Column("display_name", sa.String(length=120), nullable=False),
            sa.Column("seen_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("decayed_score", sa.Float(), nullable=False, server_default="0"),
            sa.Column("first_seen_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("recent_json", sa.Text(), nullable=False, server_default="[]"),
            sa.Column("attributes_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("user_id", "dish_key", name="uq_user_food_habits_user_key"),
        )
        op.create_index("ix_user_food_habits_id", "user_food_habits", ["id"])
        op.create_index("ix_user_food_habits_user_id", "user_food_habits", ["user_id"])
        op.create_index(
            "ix_user_food_habits_user_score", "user_food_habits", ["user_id", "decayed_score"]
        )

    if "nutrition_day_marks" not in tables:
        op.create_table(
            "nutrition_day_marks",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("local_date", sa.Date(), nullable=False),
            sa.Column("status", sa.String(length=24), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.UniqueConstraint("user_id", "local_date", name="uq_nutrition_day_marks_user_date"),
        )
        op.create_index("ix_nutrition_day_marks_id", "nutrition_day_marks", ["id"])
        op.create_index(
            "ix_nutrition_day_marks_user_id", "nutrition_day_marks", ["user_id"]
        )

    if "nutrition_habit_insights" not in tables:
        op.create_table(
            "nutrition_habit_insights",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("pattern_key", sa.String(length=96), nullable=False),
            sa.Column("kind", sa.String(length=16), nullable=False),
            sa.Column("status", sa.String(length=16), nullable=False, server_default="new"),
            sa.Column("evidence_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column("text", sa.Text(), nullable=True),
            sa.Column("swap_text", sa.Text(), nullable=True),
            sa.Column("prompt_version", sa.String(length=32), nullable=True),
            sa.Column("shown_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("cooldown_until", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_nutrition_habit_insights_id", "nutrition_habit_insights", ["id"])
        op.create_index(
            "ix_nutrition_habit_insights_user_id",
            "nutrition_habit_insights",
            ["user_id"],
        )
        op.create_index(
            "ix_nutrition_habit_insights_user_status",
            "nutrition_habit_insights",
            ["user_id", "status"],
        )

    if "habit_events" not in tables:
        op.create_table(
            "habit_events",
            sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
            sa.Column(
                "user_id",
                sa.Integer(),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("event_type", sa.String(length=48), nullable=False),
            sa.Column("meal_id", sa.Integer(), nullable=True),
            sa.Column("local_date", sa.Date(), nullable=True),
            sa.Column("payload_json", sa.Text(), nullable=False, server_default="{}"),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
        )
        op.create_index("ix_habit_events_id", "habit_events", ["id"])
        op.create_index("ix_habit_events_type_created", "habit_events", ["event_type", "created_at"])
        op.create_index("ix_habit_events_user_created", "habit_events", ["user_id", "created_at"])


def downgrade() -> None:
    conn = op.get_bind()
    tables = set(inspect(conn).get_table_names())
    for table in (
        "habit_events",
        "nutrition_habit_insights",
        "nutrition_day_marks",
        "user_food_habits",
    ):
        if table in tables:
            op.drop_table(table)
