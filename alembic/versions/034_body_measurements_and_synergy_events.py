"""body measurements, synergy events and period_days for synergy gating

Revision ID: 034_body_measurements_and_synergy_events
Revises: 033_daily_summary_details
Create Date: 2026-12-14
"""
from datetime import date, datetime

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "034_body_measurements_and_synergy_events"
down_revision = "033_daily_summary_details"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name):
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def _as_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).date()
        except ValueError:
            try:
                return date.fromisoformat(value[:10])
            except ValueError:
                return None
    return None


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "body_measurements" not in tables:
        op.create_table(
            "body_measurements",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("measured_on", sa.Date(), nullable=False),
            sa.Column("measured_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("weight_kg", sa.Float(), nullable=True),
            sa.Column("direction", sa.String(length=10), nullable=True),
            sa.Column("is_approximate", sa.Boolean(), server_default=sa.false(), nullable=False),
            sa.Column("source", sa.String(length=20), server_default=sa.text("'manual'"), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("CURRENT_TIMESTAMP"),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("CURRENT_TIMESTAMP"),
                nullable=False,
            ),
            sa.PrimaryKeyConstraint("id", name=op.f("pk_body_measurements")),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name=op.f("fk_body_measurements_user_id_users"),
                ondelete="CASCADE",
            ),
            sa.UniqueConstraint("user_id", "measured_on", name="uq_body_measurements_user_day"),
            sa.CheckConstraint(
                "weight_kg IS NOT NULL OR direction IS NOT NULL",
                name="ck_body_measurements_value",
            ),
        )
        op.create_index(
            "ix_body_measurements_user_date",
            "body_measurements",
            ["user_id", "measured_on"],
        )
        op.create_index(
            "ix_body_measurements_user_id",
            "body_measurements",
            ["user_id"],
        )

    if "synergy_events" not in tables:
        op.create_table(
            "synergy_events",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("kind", sa.String(length=30), nullable=False),
            sa.Column("start_date", sa.Date(), nullable=False),
            sa.Column("end_date", sa.Date(), nullable=True),
            sa.Column("value_int", sa.Integer(), nullable=True),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.text("CURRENT_TIMESTAMP"),
                nullable=False,
            ),
            sa.PrimaryKeyConstraint("id", name=op.f("pk_synergy_events")),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name=op.f("fk_synergy_events_user_id_users"),
                ondelete="CASCADE",
            ),
        )
        op.create_index(
            "ix_synergy_events_user_range",
            "synergy_events",
            ["user_id", "start_date", "end_date"],
        )

    if "period_summaries" in _tables(conn):
        existing_columns = _columns(conn, "period_summaries")
        for name, column in (
            ("period_days", sa.Column("period_days", sa.Integer(), nullable=True)),
            ("readiness", sa.Column("readiness", sa.Integer(), nullable=True)),
            ("confidence", sa.Column("confidence", sa.Integer(), nullable=True)),
        ):
            if name not in existing_columns:
                op.add_column("period_summaries", column)

        # Backfill period_days dialect-agnostically, row by row.
        period_table = sa.table(
            "period_summaries",
            sa.column("id", sa.Integer()),
            sa.column("payload_json", sa.Text()),
            sa.column("start_date", sa.Date()),
            sa.column("end_date", sa.Date()),
            sa.column("period_days", sa.Integer()),
        )
        rows = conn.execute(
            sa.select(
                period_table.c.id,
                period_table.c.payload_json,
                period_table.c.start_date,
                period_table.c.end_date,
            ).where(period_table.c.period_days.is_(None))
        ).all()
        import json

        for row_id, payload_json, start_date, end_date in rows:
            days = None
            if payload_json:
                try:
                    payload = json.loads(payload_json)
                    if isinstance(payload, dict) and payload.get("period_days") is not None:
                        days = int(payload["period_days"])
                except (TypeError, ValueError):
                    days = None
            if days is None and start_date and end_date:
                days = max(1, (end_date - start_date).days + 1)
            if days is not None:
                conn.execute(
                    period_table.update()
                    .where(period_table.c.id == row_id)
                    .values(period_days=days)
                )

    # Seed legacy weight from users.weight_kg (dialect-agnostic select + insert).
    if "body_measurements" in _tables(conn) and "users" in _tables(conn):
        users_table = sa.table(
            "users",
            sa.column("id", sa.Integer()),
            sa.column("weight_kg", sa.Float()),
            sa.column("created_at", sa.DateTime(timezone=True)),
        )
        measurements_table = sa.table(
            "body_measurements",
            sa.column("user_id", sa.Integer()),
            sa.column("measured_on", sa.Date()),
            sa.column("measured_at", sa.DateTime(timezone=True)),
            sa.column("weight_kg", sa.Float()),
            sa.column("direction", sa.String()),
            sa.column("is_approximate", sa.Boolean()),
            sa.column("source", sa.String()),
        )
        users = conn.execute(
            sa.select(
                users_table.c.id,
                users_table.c.weight_kg,
                users_table.c.created_at,
            ).where(users_table.c.weight_kg.is_not(None))
        ).all()
        for user_id, weight_kg, created_at in users:
            if weight_kg is None or not (30 <= float(weight_kg) <= 300):
                continue
            measured_on = _as_date(created_at)
            if measured_on is None:
                continue
            exists = conn.execute(
                sa.select(measurements_table.c.user_id)
                .where(measurements_table.c.user_id == user_id)
                .where(measurements_table.c.measured_on == measured_on)
                .limit(1)
            ).first()
            if exists:
                continue
            conn.execute(
                measurements_table.insert().values(
                    user_id=user_id,
                    measured_on=measured_on,
                    measured_at=created_at,
                    weight_kg=float(weight_kg),
                    direction=None,
                    is_approximate=False,
                    source="legacy",
                )
            )


def downgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "period_summaries" in tables:
        existing_columns = _columns(conn, "period_summaries")
        for name in ("confidence", "readiness", "period_days"):
            if name in existing_columns:
                op.drop_column("period_summaries", name)

    if "synergy_events" in tables:
        indexes = {idx["name"] for idx in inspect(conn).get_indexes("synergy_events")}
        if "ix_synergy_events_user_range" in indexes:
            op.drop_index("ix_synergy_events_user_range", table_name="synergy_events")
        op.drop_table("synergy_events")

    if "body_measurements" in tables:
        indexes = {idx["name"] for idx in inspect(conn).get_indexes("body_measurements")}
        for name in ("ix_body_measurements_user_date", "ix_body_measurements_user_id"):
            if name in indexes:
                op.drop_index(name, table_name="body_measurements")
        op.drop_table("body_measurements")
