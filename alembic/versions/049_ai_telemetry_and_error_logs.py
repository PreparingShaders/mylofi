"""ai call telemetry and error logs

Revision ID: 049_ai_telemetry_and_error_logs
Revises: 048_app_settings
Create Date: 2026-12-26

Adds two operational tables for the admin panel:

* ``ai_call_logs`` - one row per upstream model attempt (task, model, latency,
  success, error) so the panel can show which model answers meals, average
  waiting time per task and model health.
* ``error_logs`` - application, network and AI errors reported by the browser
  or recorded by the server so they can be reviewed later.
"""
import sqlalchemy as sa
from alembic import op

revision = "049_ai_telemetry_and_error_logs"
down_revision = "048_app_settings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ai_call_logs",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("trace_id", sa.String(length=36), nullable=False),
        sa.Column("task", sa.String(length=40), nullable=False),
        sa.Column("model", sa.String(length=128), nullable=False),
        sa.Column("provider", sa.String(length=20), nullable=False, server_default="gemini"),
        sa.Column("attempt", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("success", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("duration_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total_ms", sa.Integer(), nullable=True),
        sa.Column("attempts_count", sa.Integer(), nullable=True),
        sa.Column("error_type", sa.String(length=40), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("status_code", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_ai_call_logs_id", "ai_call_logs", ["id"])
    op.create_index("ix_ai_call_logs_trace_id", "ai_call_logs", ["trace_id"])
    op.create_index("ix_ai_call_logs_task", "ai_call_logs", ["task"])
    op.create_index("ix_ai_call_logs_model", "ai_call_logs", ["model"])
    op.create_index("ix_ai_call_logs_success", "ai_call_logs", ["success"])
    op.create_index("ix_ai_call_logs_created_at", "ai_call_logs", ["created_at"])
    op.create_index("ix_ai_call_logs_task_created", "ai_call_logs", ["task", "created_at"])
    op.create_index("ix_ai_call_logs_model_created", "ai_call_logs", ["model", "created_at"])
    op.create_index(
        "ix_ai_call_logs_success_created", "ai_call_logs", ["success", "created_at"]
    )

    op.create_table(
        "error_logs",
        sa.Column("id", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("level", sa.String(length=16), nullable=False, server_default="error"),
        sa.Column("kind", sa.String(length=60), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("path", sa.String(length=255), nullable=True),
        sa.Column("method", sa.String(length=10), nullable=True),
        sa.Column("status_code", sa.Integer(), nullable=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("user_agent", sa.String(length=255), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index("ix_error_logs_id", "error_logs", ["id"])
    op.create_index("ix_error_logs_source", "error_logs", ["source"])
    op.create_index("ix_error_logs_kind", "error_logs", ["kind"])
    op.create_index("ix_error_logs_fingerprint", "error_logs", ["fingerprint"])
    op.create_index("ix_error_logs_user_id", "error_logs", ["user_id"])
    op.create_index("ix_error_logs_created_at", "error_logs", ["created_at"])
    op.create_index("ix_error_logs_source_created", "error_logs", ["source", "created_at"])
    op.create_index(
        "ix_error_logs_fingerprint_created", "error_logs", ["fingerprint", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_error_logs_fingerprint_created", table_name="error_logs")
    op.drop_index("ix_error_logs_source_created", table_name="error_logs")
    op.drop_index("ix_error_logs_created_at", table_name="error_logs")
    op.drop_index("ix_error_logs_user_id", table_name="error_logs")
    op.drop_index("ix_error_logs_fingerprint", table_name="error_logs")
    op.drop_index("ix_error_logs_kind", table_name="error_logs")
    op.drop_index("ix_error_logs_source", table_name="error_logs")
    op.drop_index("ix_error_logs_id", table_name="error_logs")
    op.drop_table("error_logs")

    op.drop_index("ix_ai_call_logs_success_created", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_model_created", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_task_created", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_created_at", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_success", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_model", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_task", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_trace_id", table_name="ai_call_logs")
    op.drop_index("ix_ai_call_logs_id", table_name="ai_call_logs")
    op.drop_table("ai_call_logs")
