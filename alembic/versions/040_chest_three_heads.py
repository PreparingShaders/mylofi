"""split chest into clavicular, sternocostal and abdominal heads

Revision ID: 040_chest_three_heads
Revises: 039_active_workout_redesign
Create Date: 2026-12-21

Replaces the single ``chest_pectoral`` target with three pectoralis-major
head regions, resyncs curated global catalog targets and migrates personal
rows/session snapshots that still reference the legacy slug.
"""
from __future__ import annotations

import json

from sqlalchemy import inspect, text

from alembic import op
from app.services.exercise_muscles import EXERCISE_MUSCLE_OVERRIDES

# revision identifiers, used by Alembic.
revision = "040_chest_three_heads"
down_revision = "039_active_workout_redesign"
branch_labels = None
depends_on = None

CHEST_REGIONS = (
    "chest_clavicular",
    "chest_sternocostal",
    "chest_abdominal",
)
LEGACY_REGION = "chest_pectoral"
UPGRADE_REGION_MAP = {LEGACY_REGION: "chest_sternocostal"}
DOWNGRADE_REGION_MAP = {region: LEGACY_REGION for region in CHEST_REGIONS}
_ROLE_RANK = {"secondary": 1, "primary": 2}


def _tables(conn) -> set[str]:
    return set(inspect(conn).get_table_names())


def _columns(conn, table_name: str) -> set[str]:
    return {column["name"] for column in inspect(conn).get_columns(table_name)}


def _rewrite_snapshot(raw: str | None, mapping: dict[str, str]) -> str | None:
    if not raw:
        return raw
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return raw
    wrapped = isinstance(data, dict)
    targets = data.get("targets") if wrapped else data
    if not isinstance(targets, list):
        return raw
    merged: dict[tuple, dict] = {}
    for item in targets:
        if not isinstance(item, dict):
            continue
        updated = dict(item)
        region = updated.get("region")
        if region in mapping:
            updated["region"] = mapping[region]
        key = (
            ("region", updated.get("region"))
            if updated.get("region")
            else ("group", updated.get("muscle_group"))
        )
        current = merged.get(key)
        if current is None or _ROLE_RANK.get(updated.get("role"), 0) > _ROLE_RANK.get(
            current.get("role"), 0
        ):
            merged[key] = updated
    new_targets = list(merged.values())
    if wrapped:
        payload = dict(data)
        payload["targets"] = new_targets
        return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return json.dumps(new_targets, ensure_ascii=False, separators=(",", ":"))


def _migrate_snapshot_regions(conn, mapping: dict[str, str]) -> None:
    if "workout_session_exercises" not in _tables(conn):
        return
    if "muscle_targets_json" not in _columns(conn, "workout_session_exercises"):
        return
    keys = tuple(mapping)
    rows = conn.execute(
        text(
            "SELECT id, muscle_targets_json FROM workout_session_exercises "
            "WHERE muscle_targets_json IS NOT NULL"
        )
    ).fetchall()
    for row_id, raw in rows:
        if not raw or not any(region in raw for region in keys):
            continue
        rewritten = _rewrite_snapshot(raw, mapping)
        if rewritten != raw:
            conn.execute(
                text(
                    "UPDATE workout_session_exercises SET muscle_targets_json = :raw "
                    "WHERE id = :id"
                ),
                {"raw": rewritten, "id": row_id},
            )


def _resync_global_targets(conn) -> None:
    if "exercise_catalog" not in _tables(conn):
        return
    if "exercise_muscle_targets" not in _tables(conn):
        return
    for name, targets in EXERCISE_MUSCLE_OVERRIDES.items():
        row = conn.execute(
            text(
                "SELECT id, muscle_group FROM exercise_catalog "
                "WHERE user_id IS NULL AND name = :name"
            ),
            {"name": name},
        ).fetchone()
        if row is None:
            continue
        exercise_id = row[0]
        conn.execute(
            text("DELETE FROM exercise_muscle_targets WHERE exercise_id = :id"),
            {"id": exercise_id},
        )
        if row[1] == "cardio":
            continue
        for target in targets:
            conn.execute(
                text(
                    """
                    INSERT INTO exercise_muscle_targets
                        (exercise_id, muscle_group, region, role, created_at, updated_at)
                    VALUES
                        (:exercise_id, :muscle_group, :region, :role,
                         CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """
                ),
                {
                    "exercise_id": exercise_id,
                    "muscle_group": target["muscle_group"],
                    "region": target["region"],
                    "role": target["role"],
                },
            )
    conn.execute(
        text(
            """
            DELETE FROM exercise_muscle_targets
            WHERE exercise_id IN (
                SELECT id FROM exercise_catalog
                WHERE user_id IS NULL AND muscle_group = 'cardio'
            )
            """
        )
    )


def upgrade() -> None:
    conn = op.get_bind()
    if "exercise_muscle_targets" in _tables(conn):
        # Legacy rows that would collide with an existing middle-head target.
        conn.execute(
            text(
                "DELETE FROM exercise_muscle_targets "
                "WHERE region = :legacy AND exercise_id IN ("
                "  SELECT exercise_id FROM exercise_muscle_targets WHERE region = :middle"
                ")"
            ),
            {"legacy": LEGACY_REGION, "middle": "chest_sternocostal"},
        )
        conn.execute(
            text(
                "UPDATE exercise_muscle_targets "
                "SET region = :middle, updated_at = CURRENT_TIMESTAMP "
                "WHERE region = :legacy"
            ),
            {"legacy": LEGACY_REGION, "middle": "chest_sternocostal"},
        )
        _resync_global_targets(conn)
    _migrate_snapshot_regions(conn, UPGRADE_REGION_MAP)


def downgrade() -> None:
    conn = op.get_bind()
    _migrate_snapshot_regions(conn, DOWNGRADE_REGION_MAP)
    if "exercise_muscle_targets" not in _tables(conn):
        return
    rows = conn.execute(
        text(
            "SELECT id, exercise_id, role FROM exercise_muscle_targets "
            "WHERE region IN ("
            "  'chest_clavicular', 'chest_sternocostal', 'chest_abdominal'"
            ") ORDER BY id"
        )
    ).fetchall()
    by_exercise: dict[int, list[tuple[int, str]]] = {}
    for row_id, exercise_id, role in rows:
        by_exercise.setdefault(exercise_id, []).append((row_id, role))
    for exercise_id, group in by_exercise.items():
        group.sort(key=lambda item: (_ROLE_RANK.get(item[1], 0), -item[0]), reverse=True)
        keep_id = group[0][0]
        delete_ids = [row_id for row_id, _role in group[1:]]
        if delete_ids:
            placeholders = ", ".join(str(int(item)) for item in delete_ids)
            conn.execute(
                text(
                    f"DELETE FROM exercise_muscle_targets WHERE id IN ({placeholders})"
                )
            )
        conn.execute(
            text(
                "UPDATE exercise_muscle_targets "
                "SET region = :legacy, updated_at = CURRENT_TIMESTAMP "
                "WHERE id = :id"
            ),
            {"legacy": LEGACY_REGION, "id": keep_id},
        )
