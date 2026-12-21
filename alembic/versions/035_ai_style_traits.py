"""store the four AI tone scales next to the persona and manner

Revision ID: 035_ai_style_traits
Revises: 034_body_measurements_and_synergy_events
Create Date: 2026-12-15

The persona picks who is talking, the manner filters refine address/length/
humour, and these four nullable SmallInteger columns refine the tone itself:
kindness, directness, humour and sarcasm, each on a 0..100 scale. NULL means
"not customised" so existing rows keep their exact prompt until the user moves a
slider.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

# revision identifiers, used by Alembic.
revision = "035_ai_style_traits"
down_revision = "034_body_measurements_and_synergy_events"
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
    columns = _columns(conn, "users")
    for name in (
        "ai_tone_kindness",
        "ai_tone_directness",
        "ai_tone_humor",
        "ai_tone_sarcasm",
    ):
        if name not in columns:
            op.add_column(
                "users",
                sa.Column(name, sa.SmallInteger(), nullable=True),
            )


def downgrade() -> None:
    conn = op.get_bind()
    if "users" not in _tables(conn):
        return
    columns = _columns(conn, "users")
    for name in (
        "ai_tone_sarcasm",
        "ai_tone_humor",
        "ai_tone_directness",
        "ai_tone_kindness",
    ):
        if name in columns:
            op.drop_column("users", name)
