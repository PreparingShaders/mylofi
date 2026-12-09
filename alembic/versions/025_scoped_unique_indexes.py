"""scope unique names to global vs per-user catalog rows, dedupe codes

Revision ID: 025_scoped_unique_indexes
Revises: 024_meals_status_updated_index
Create Date: 2026-12-07

Three invariants were enforced at the wrong level:

* ``exercise_catalog.name`` had one global unique index, so a user could not
  create a personal exercise whose name already existed in the seeded catalog
  ("Bench Press", "Squat", ...) - PostgreSQL raised a unique violation and the
  endpoint answered 500. Global names stay unique among global rows; personal
  names are unique per user.
* ``verification_codes`` had only a non-unique (email, purpose) index. Two
  parallel register/reset requests could insert two live codes, after which
  every read raised MultipleResultsFound. Duplicates are removed before the
  unique index is created.
* migration 021 created a unique ``ux_rotated_refresh_tokens_old_token_hash``;
  an older non-unique ``ix_...`` of the same column was left behind. The model
  now declares the ``ux_`` one.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect, text

# revision identifiers, used by Alembic.
revision = "025_scoped_unique_indexes"
down_revision = "024_meals_status_updated_index"
branch_labels = None
depends_on = None


def _tables(conn):
    return set(inspect(conn).get_table_names())


def _indexes(conn, table_name):
    return {i["name"] for i in inspect(conn).get_indexes(table_name)}


def upgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "exercise_catalog" in tables:
        indexes = _indexes(conn, "exercise_catalog")
        if "ix_exercise_catalog_name" in indexes:
            op.drop_index("ix_exercise_catalog_name", table_name="exercise_catalog")
        if "ux_exercise_catalog_global_name" not in indexes:
            op.create_index(
                "ux_exercise_catalog_global_name",
                "exercise_catalog",
                ["name"],
                unique=True,
                postgresql_where=text("user_id IS NULL"),
            )
        if "ux_exercise_catalog_user_name" not in indexes:
            op.create_index(
                "ux_exercise_catalog_user_name",
                "exercise_catalog",
                ["user_id", "name"],
                unique=True,
                postgresql_where=text("user_id IS NOT NULL"),
            )

    if "verification_codes" in tables:
        # Keep the newest row of each still-duplicated pair so the unique
        # index can be created on existing databases.
        conn.execute(
            text(
                "DELETE FROM verification_codes a USING verification_codes b "
                "WHERE a.id < b.id AND a.email = b.email AND a.purpose = b.purpose"
            )
        )
        indexes = _indexes(conn, "verification_codes")
        if "ix_verification_codes_email_purpose" in indexes:
            op.drop_index("ix_verification_codes_email_purpose", table_name="verification_codes")
        if "ux_verification_codes_email_purpose" not in indexes:
            op.create_index(
                "ux_verification_codes_email_purpose",
                "verification_codes",
                ["email", "purpose"],
                unique=True,
            )

    if "rotated_refresh_tokens" in tables:
        indexes = _indexes(conn, "rotated_refresh_tokens")
        if "ix_rotated_refresh_tokens_old_token_hash" in indexes:
            op.drop_index(
                "ix_rotated_refresh_tokens_old_token_hash",
                table_name="rotated_refresh_tokens",
            )
        if "ux_rotated_refresh_tokens_old_token_hash" not in indexes:
            op.create_index(
                "ux_rotated_refresh_tokens_old_token_hash",
                "rotated_refresh_tokens",
                ["old_token_hash"],
                unique=True,
            )


def downgrade() -> None:
    conn = op.get_bind()
    tables = _tables(conn)

    if "rotated_refresh_tokens" in tables:
        indexes = _indexes(conn, "rotated_refresh_tokens")
        if "ux_rotated_refresh_tokens_old_token_hash" in indexes:
            op.drop_index(
                "ux_rotated_refresh_tokens_old_token_hash",
                table_name="rotated_refresh_tokens",
            )
        if "ix_rotated_refresh_tokens_old_token_hash" not in indexes:
            op.create_index(
                "ix_rotated_refresh_tokens_old_token_hash",
                "rotated_refresh_tokens",
                ["old_token_hash"],
            )

    if "verification_codes" in tables:
        indexes = _indexes(conn, "verification_codes")
        if "ux_verification_codes_email_purpose" in indexes:
            op.drop_index(
                "ux_verification_codes_email_purpose",
                table_name="verification_codes",
            )
        if "ix_verification_codes_email_purpose" not in indexes:
            op.create_index(
                "ix_verification_codes_email_purpose",
                "verification_codes",
                ["email", "purpose"],
            )

    if "exercise_catalog" in tables:
        indexes = _indexes(conn, "exercise_catalog")
        if "ux_exercise_catalog_user_name" in indexes:
            op.drop_index(
                "ux_exercise_catalog_user_name", table_name="exercise_catalog"
            )
        if "ux_exercise_catalog_global_name" in indexes:
            op.drop_index(
                "ux_exercise_catalog_global_name", table_name="exercise_catalog"
            )
        if "ix_exercise_catalog_name" not in indexes:
            op.create_index(
                "ix_exercise_catalog_name",
                "exercise_catalog",
                ["name"],
                unique=True,
            )
