"""Exercise muscle targets: validation, snapshots, seeding and legacy resolution."""

from __future__ import annotations

import json
from typing import Iterable, List, Optional, Sequence

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import ExerciseCatalog, ExerciseMuscleTarget
from app.services.muscle_map import MUSCLE_REGIONS, is_body_group

SNAPSHOT_VERSION = 1
VALID_ROLES = ("primary", "secondary")


def normalize_exercise_name(name: str | None) -> str:
    """Case-fold and collapse whitespace; no fuzzy matching is intended."""
    return " ".join(str(name or "").casefold().split())


def _field(target, key, default=None):
    if isinstance(target, dict):
        return target.get(key, default)
    return getattr(target, key, default)


def validate_targets(raw_targets: Iterable, *, muscle_group: Optional[str] = None) -> List[dict]:
    """Validate and normalise target objects/dicts into plain dictionaries.

    Parent-group/region mismatches and duplicates are rejected here and again by
    the Pydantic schemas and the service layer that calls this helper.
    """
    result: List[dict] = []
    seen = set()
    for raw in raw_targets or []:
        role = _field(raw, "role", "primary") or "primary"
        if role not in VALID_ROLES:
            raise ValueError("Роль цели мышцы должна быть primary или secondary")
        raw_group = _field(raw, "muscle_group")
        region = _field(raw, "region") or None
        if region:
            entry = MUSCLE_REGIONS.get(region)
            if entry is None:
                raise ValueError(f"Неизвестный регион мышцы: {region}")
            if raw_group and raw_group != entry["group"]:
                raise ValueError("Регион не принадлежит указанной группе мышц")
            group = entry["group"]
        else:
            if not is_body_group(raw_group):
                raise ValueError("Цель должна относиться к известной группе мышц тела")
            group = raw_group

        key = ("region", region) if region else ("group", group)
        if key in seen:
            raise ValueError("Повторяющаяся цель мышцы")
        seen.add(key)
        result.append({"muscle_group": group, "region": region, "role": role})

    if result:
        if muscle_group == "cardio":
            raise ValueError("Для кардио цели мышц не задаются")
        if not any(item["role"] == "primary" for item in result):
            raise ValueError("Нужна хотя бы одна основная цель мышцы")
        if muscle_group == "full_body":
            groups = {item["muscle_group"] for item in result}
            if len(groups) < 2:
                raise ValueError("Для полного тела нужны цели минимум в двух группах мышц")
    return result


def default_targets_for_group(muscle_group: str) -> List[dict]:
    """Compatibility default for old clients creating a body-group exercise."""
    if is_body_group(muscle_group):
        return [{"muscle_group": muscle_group, "region": None, "role": "primary"}]
    return []


def targets_from_orm(exercise: ExerciseCatalog | None) -> List[dict]:
    if exercise is None:
        return []
    raw = getattr(exercise, "muscle_targets", None) or []
    result: List[dict] = []
    for target in raw:
        group = getattr(target, "muscle_group", None)
        region = getattr(target, "region", None)
        role = getattr(target, "role", None)
        if not is_body_group(group):
            continue
        if region and region not in MUSCLE_REGIONS:
            continue
        if role not in VALID_ROLES:
            continue
        result.append({"muscle_group": group, "region": region, "role": role})
    return result


def set_exercise_targets(exercise: ExerciseCatalog, target_dicts: Sequence[dict]) -> None:
    exercise.muscle_targets = [
        ExerciseMuscleTarget(
            muscle_group=item["muscle_group"],
            region=item.get("region"),
            role=item["role"],
        )
        for item in target_dicts
    ]


def serialize_targets_json(targets: Iterable) -> Optional[str]:
    """Serialise a versioned immutable snapshot; empty targets produce NULL."""
    normalized: List[dict] = []
    for raw in targets or []:
        group = _field(raw, "muscle_group")
        region = _field(raw, "region") or None
        role = _field(raw, "role")
        if not is_body_group(group) or role not in VALID_ROLES:
            continue
        if region and (region not in MUSCLE_REGIONS or MUSCLE_REGIONS[region]["group"] != group):
            continue
        normalized.append({"muscle_group": group, "region": region, "role": role})
    if not normalized:
        return None
    # Deduplicate defensively, keeping the strongest role.
    dedup: dict[tuple, dict] = {}
    for item in normalized:
        key = ("region", item["region"]) if item["region"] else ("group", item["muscle_group"])
        current = dedup.get(key)
        if current is None or (current["role"] != "primary" and item["role"] == "primary"):
            dedup[key] = item
    payload = {"version": SNAPSHOT_VERSION, "targets": list(dedup.values())}
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def parse_targets_snapshot(raw: Optional[str]) -> Optional[List[dict]]:
    """Return a validated snapshot target list, or ``None`` when unusable."""
    if not raw:
        return None
    try:
        payload = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if not isinstance(payload, dict) or payload.get("version") != SNAPSHOT_VERSION:
        return None
    targets = payload.get("targets")
    if not isinstance(targets, list) or not targets:
        return None
    result: List[dict] = []
    seen = set()
    for item in targets:
        if not isinstance(item, dict):
            return None
        group = item.get("muscle_group")
        region = item.get("region") or None
        role = item.get("role")
        if not is_body_group(group) or role not in VALID_ROLES:
            return None
        if region:
            entry = MUSCLE_REGIONS.get(region)
            if entry is None or entry["group"] != group:
                return None
        key = ("region", region) if region else ("group", group)
        if key in seen:
            return None
        seen.add(key)
        result.append({"muscle_group": group, "region": region, "role": role})
    return result


async def collect_catalog_rows(db: AsyncSession, user_id: int) -> List[ExerciseCatalog]:
    """All catalog rows visible to a user, with targets eagerly loaded."""
    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            )
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
        .order_by(ExerciseCatalog.user_id.is_(None), ExerciseCatalog.id)
    )
    return result.scalars().all()


def resolve_name_candidates(
    rows: Sequence[ExerciseCatalog], name: str | None, user_id: int
) -> tuple[Optional[ExerciseCatalog], Optional[str]]:
    """Strict exact-name resolver.

    Returns ``(row, None)`` on a unique match, otherwise ``(None, status)`` where
    status is ``"ambiguous"`` when several rows match inside one ownership space
    and ``"unmapped"`` when nothing matches. Personal matches take precedence
    only when there is exactly one of them.
    """
    needle = normalize_exercise_name(name)
    if not needle:
        return None, "unmapped"
    personal = [
        row
        for row in rows
        if row.user_id == user_id and normalize_exercise_name(row.name) == needle
    ]
    if len(personal) > 1:
        return None, "ambiguous"
    if len(personal) == 1:
        return personal[0], None
    global_rows = [
        row
        for row in rows
        if row.user_id is None and normalize_exercise_name(row.name) == needle
    ]
    if len(global_rows) > 1:
        return None, "ambiguous"
    if len(global_rows) == 1:
        return global_rows[0], None
    return None, "unmapped"


async def get_catalog_row_for_user(
    db: AsyncSession, user_id: int, catalog_id: int
) -> Optional[ExerciseCatalog]:
    result = await db.execute(
        select(ExerciseCatalog)
        .where(
            ExerciseCatalog.id == catalog_id,
            or_(
                ExerciseCatalog.user_id.is_(None),
                ExerciseCatalog.user_id == user_id,
            ),
        )
        .options(selectinload(ExerciseCatalog.muscle_targets))
    )
    return result.scalar_one_or_none()


async def resolve_session_catalog_row(
    db: AsyncSession,
    user_id: int,
    catalog_id: Optional[int],
    name: Optional[str],
) -> Optional[ExerciseCatalog]:
    """Resolve the catalog row for a new/updated session exercise.

    An explicit ``catalog_id`` must be accessible to the caller (global or the
    user's own row); a foreign id raises ``ValueError``. Without an id, the
    strict unique exact-name resolver is used and ambiguity yields ``None``.
    """
    if catalog_id is not None:
        row = await get_catalog_row_for_user(db, user_id, catalog_id)
        if row is None:
            raise ValueError("Упражнение каталога не найдено или недоступно")
        return row
    rows = await collect_catalog_rows(db, user_id)
    match, _status = resolve_name_candidates(rows, name, user_id)
    return match


def snapshot_for_catalog_row(row: ExerciseCatalog | None) -> Optional[str]:
    if row is None:
        return None
    return serialize_targets_json(targets_from_orm(row))


def assign_session_snapshot(exercise, row: ExerciseCatalog | None) -> None:
    """Apply the server-owned catalog link and immutable target snapshot."""
    if row is None:
        exercise.catalog_id = None
        exercise.muscle_targets_json = None
        return
    exercise.catalog_id = row.id
    exercise.muscle_targets_json = snapshot_for_catalog_row(row)
