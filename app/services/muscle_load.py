"""Muscle stimulus aggregation for the body map.

Only completed sessions and completed working sets count. A set contributes to
each of its target subjects by its strongest role: primary = 1, secondary = 0.5
(``stimulus_sets``). Regional sums are intentionally non-additive: one set can
stimulate several muscles/regions.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Sequence, Tuple

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.timeutils import as_utc_optional
from app.models import (
    ExerciseCatalog,
    WorkoutSession,
    WorkoutSessionExercise,
    WorkoutSessionStatus,
    WorkoutSet,
)
from app.services.exercise_muscles import (
    collect_catalog_rows,
    normalize_exercise_name,
    parse_targets_snapshot,
    resolve_name_candidates,
    targets_from_orm,
)
from app.services.muscle_balance import (
    build_insights,
    compute_confidence,
    compute_mapping_confidence,
    compute_ramp_rate,
    group_volume_status,
    region_balance_status,
    target_range,
)
from app.services.cardio_muscles import cardio_muscle_targets
from app.services.muscle_map import (
    BODY_MUSCLE_GROUPS,
    CARDIO_WEEKLY_TARGET_MINUTES,
    MUSCLE_REGIONS,
    ROLE_STIMULUS_WEIGHT,
    cardio_load_level,
    cardio_volume_status,
    load_level,
)
from app.services.muscle_recovery import compute_recovery

logger = logging.getLogger(__name__)

ALGORITHM_VERSION = 1
BASIS = "stimulus_sets"
ACUTE_DAYS = 7
BASELINE_DAYS = 21
TOTAL_WINDOW_DAYS = ACUTE_DAYS + BASELINE_DAYS
FUTURE_TOLERANCE = timedelta(hours=1)

_NOTE_GROUP_RE = re.compile(r"^\s*([a-z_]+)(?:\s*/|\s*$)")


def _round(value: float, digits: int = 2) -> float:
    return round(float(value or 0), digits)


def _strongest_role(roles: Dict[str, str], key: str, role: str) -> None:
    current = roles.get(key)
    if current is None or (current != "primary" and role == "primary"):
        roles[key] = role


def _result(
    *,
    targets: Optional[List[dict]] = None,
    mapping_source: str,
    mapping_confidence: str,
    ambiguous: bool = False,
    excluded: bool = False,
    cardio: bool = False,
    equipment: Optional[str] = None,
) -> dict:
    return {
        "targets": targets or [],
        "mapping_source": mapping_source,
        "mapping_confidence": mapping_confidence,
        "ambiguous": ambiguous,
        "excluded": excluded,
        "cardio": cardio,
        "equipment": equipment,
    }


def _resolve_exercise_targets(
    *,
    exercise_id: int,
    name: str,
    catalog_id: Optional[int],
    snapshot_json: Optional[str],
    notes: Optional[str],
    catalog_by_id: Dict[int, ExerciseCatalog],
    catalog_rows: Sequence[ExerciseCatalog],
    user_id: int,
    cache: Dict[int, dict],
) -> dict:
    if exercise_id in cache:
        return cache[exercise_id]

    # 1. Valid versioned snapshot always wins (immutable history).
    snapshot_targets = parse_targets_snapshot(snapshot_json)
    if snapshot_targets is not None:
        result = _result(
            targets=snapshot_targets,
            mapping_source="snapshot",
            mapping_confidence="high",
        )
        cache[exercise_id] = result
        return result

    # 2. catalog_id + current catalog targets.
    if catalog_id is not None:
        row = catalog_by_id.get(catalog_id)
        if row is not None:
            if row.muscle_group == "cardio":
                result = _result(
                    mapping_source="catalog_id",
                    mapping_confidence="high",
                    excluded=True,
                    cardio=True,
                    equipment=getattr(row, "equipment", None),
                )
                cache[exercise_id] = result
                return result
            current_targets = targets_from_orm(row)
            if current_targets:
                result = _result(
                    targets=current_targets,
                    mapping_source="catalog_id",
                    mapping_confidence="high",
                )
                cache[exercise_id] = result
                return result

    # 3. Strict exact-name legacy resolver (personal wins only when unique).
    name_row, name_status = resolve_name_candidates(catalog_rows, name, user_id)
    if name_status == "ambiguous":
        result = _result(
            mapping_source="ambiguous",
            mapping_confidence="low",
            ambiguous=True,
        )
        cache[exercise_id] = result
        return result
    if name_row is not None:
        if name_row.muscle_group == "cardio":
            result = _result(
                mapping_source="legacy_name",
                mapping_confidence="high",
                excluded=True,
                cardio=True,
                equipment=getattr(name_row, "equipment", None),
            )
            cache[exercise_id] = result
            return result
        legacy_targets = targets_from_orm(name_row)
        if legacy_targets:
            result = _result(
                targets=legacy_targets,
                mapping_source="legacy_name",
                mapping_confidence="medium",
            )
            cache[exercise_id] = result
            return result

    # 4. Strictly recognised old notes prefix ("muscle_group / equipment").
    match = _NOTE_GROUP_RE.match(notes or "")
    if match:
        prefix_group = match.group(1)
        if prefix_group == "cardio":
            result = _result(
                mapping_source="notes",
                mapping_confidence="low",
                excluded=True,
                cardio=True,
            )
            cache[exercise_id] = result
            return result
        if prefix_group in BODY_MUSCLE_GROUPS:
            result = _result(
                targets=[{
                    "muscle_group": prefix_group,
                    "region": None,
                    "role": "primary",
                }],
                mapping_source="notes",
                mapping_confidence="low",
            )
            cache[exercise_id] = result
            return result

    result = _result(mapping_source="unmapped", mapping_confidence="low")
    cache[exercise_id] = result
    return result


async def _load_completed_events_with_cardio(
    db: AsyncSession,
    user_id: int,
    now: datetime,
) -> Tuple[List[dict], List[dict], int, Optional[datetime]]:
    """Load completed sets in the 28-day window and resolve their targets."""
    cutoff = now - timedelta(days=TOTAL_WINDOW_DAYS)
    time_expr = func.coalesce(
        WorkoutSet.completed_at,
        WorkoutSession.completed_at,
        WorkoutSession.started_at,
    )
    stmt = (
        select(WorkoutSet, WorkoutSession, WorkoutSessionExercise)
        .join(WorkoutSessionExercise, WorkoutSet.exercise_id == WorkoutSessionExercise.id)
        .join(WorkoutSession, WorkoutSessionExercise.session_id == WorkoutSession.id)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
            WorkoutSet.is_completed.is_(True),
            time_expr >= cutoff,
        )
        .order_by(time_expr.asc(), WorkoutSet.id.asc())
    )
    result = await db.execute(stmt)
    rows = result.all()

    first_stmt = (
        select(func.min(func.coalesce(WorkoutSession.completed_at, WorkoutSession.started_at)))
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutSessionStatus.COMPLETED,
        )
    )
    first_completed_at = as_utc_optional(await db.scalar(first_stmt))

    catalog_rows = await collect_catalog_rows(db, user_id)
    catalog_by_id = {row.id: row for row in catalog_rows}
    exercise_cache: Dict[int, dict] = {}
    events: List[dict] = []
    cardio_events: List[dict] = []
    invalid_events_count = 0

    for workout_set, session, session_exercise in rows:
        if getattr(workout_set, "set_type", None) == "warmup":
            continue
        event_time = as_utc_optional(
            workout_set.completed_at
            or session.completed_at
            or session.started_at
        )
        if event_time is None:
            continue
        if event_time > now + FUTURE_TOLERANCE:
            invalid_events_count += 1
            continue
        resolved = _resolve_exercise_targets(
            exercise_id=session_exercise.id,
            name=session_exercise.name,
            catalog_id=getattr(session_exercise, "catalog_id", None),
            snapshot_json=getattr(session_exercise, "muscle_targets_json", None),
            notes=session_exercise.notes,
            catalog_by_id=catalog_by_id,
            catalog_rows=catalog_rows,
            user_id=user_id,
            cache=exercise_cache,
        )
        if resolved["excluded"]:
            if resolved.get("cardio") and event_time <= now:
                duration_seconds = int(getattr(workout_set, "duration_seconds", 0) or 0)
                if duration_seconds > 0:
                    catalog_row = catalog_by_id.get(
                        getattr(session_exercise, "catalog_id", None) or -1
                    )
                    cardio_events.append({
                        "session_id": session.id,
                        "exercise_id": session_exercise.id,
                        "exercise_name": session_exercise.name,
                        "duration_seconds": duration_seconds,
                        "event_time": event_time,
                        "equipment": (
                            resolved.get("equipment")
                            or getattr(session_exercise, "equipment", None)
                            or getattr(catalog_row, "equipment", None)
                        ),
                        "exercise_type": (
                            getattr(session_exercise, "exercise_type", None)
                            or getattr(catalog_row, "exercise_type", None)
                        ),
                    })
            continue
        events.append({
            "session_id": session.id,
            "exercise_id": session_exercise.id,
            "exercise_name": session_exercise.name,
            "event_time": event_time,
            "targets": resolved["targets"],
            "mapping_source": resolved["mapping_source"],
            "mapping_confidence": resolved["mapping_confidence"],
            "ambiguous": resolved["ambiguous"],
        })
    return events, cardio_events, invalid_events_count, first_completed_at


async def load_completed_set_events(
    db: AsyncSession,
    user_id: int,
    now: datetime,
) -> Tuple[List[dict], int, Optional[datetime]]:
    """Backward-compatible wrapper without the cardio-only event stream."""
    events, _cardio_events, invalid_events_count, first_completed_at = (
        await _load_completed_events_with_cardio(db, user_id, now)
    )
    return events, invalid_events_count, first_completed_at


def _empty_group_acc() -> dict:
    return {
        "primary": 0.0,
        "secondary": 0.0,
        "baseline": 0.0,
        "sessions": set(),
        "last_trained_at": None,
        "mapped_sets": 0,
        "region_mapped_sets": 0,
        "session_times": {},
    }


def _empty_region_acc() -> dict:
    return {"primary": 0.0, "secondary": 0.0, "baseline": 0.0}


def aggregate_events(
    events: Sequence[dict],
    now: datetime,
) -> dict:
    """Build raw 7d/baseline aggregates, coverage, recovery inputs and unmapped."""
    acute_start = now - timedelta(days=ACUTE_DAYS)
    baseline_start = now - timedelta(days=TOTAL_WINDOW_DAYS)

    group_acc: Dict[str, dict] = {group: _empty_group_acc() for group in BODY_MUSCLE_GROUPS}
    region_acc: Dict[str, dict] = {region: _empty_region_acc() for region in MUSCLE_REGIONS}
    group_session_loads: Dict[str, Dict[int, dict]] = {group: {} for group in BODY_MUSCLE_GROUPS}

    mapped_total = 0
    unmapped_total = 0
    ambiguous_total = 0
    unmapped_names: List[str] = []
    ambiguous_names: List[str] = []
    seen_unmapped = set()
    seen_ambiguous = set()

    for event in events:
        event_time: datetime = event["event_time"]
        targets = event.get("targets") or []
        if not targets:
            if event.get("ambiguous"):
                ambiguous_total += 1
                key = normalize_exercise_name(event.get("exercise_name"))
                if key and key not in seen_ambiguous:
                    seen_ambiguous.add(key)
                    ambiguous_names.append(event.get("exercise_name") or "")
            else:
                unmapped_total += 1
                key = normalize_exercise_name(event.get("exercise_name"))
                if key and key not in seen_unmapped:
                    seen_unmapped.add(key)
                    unmapped_names.append(event.get("exercise_name") or "")
            continue

        mapped_total += 1
        in_acute = acute_start <= event_time <= now
        in_baseline = baseline_start <= event_time < acute_start
        if not in_acute and not in_baseline:
            continue

        group_roles: Dict[str, str] = {}
        region_roles: Dict[str, str] = {}
        regions_seen_for_group: Dict[str, bool] = {}
        for target in targets:
            group = target.get("muscle_group")
            role = target.get("role")
            if group not in group_acc or role not in ROLE_STIMULUS_WEIGHT:
                continue
            _strongest_role(group_roles, group, role)
            region = target.get("region")
            if region and region in region_acc and MUSCLE_REGIONS[region]["group"] == group:
                _strongest_role(region_roles, region, role)
                regions_seen_for_group[group] = True
            elif group not in regions_seen_for_group:
                regions_seen_for_group[group] = False

        for group, role in group_roles.items():
            acc = group_acc[group]
            weight = ROLE_STIMULUS_WEIGHT[role]
            if in_acute:
                if role == "primary":
                    acc["primary"] += 1
                else:
                    acc["secondary"] += 1
                acc["sessions"].add(event["session_id"])
                previous_time = acc["session_times"].get(event["session_id"])
                if previous_time is None or event_time > previous_time:
                    acc["session_times"][event["session_id"]] = event_time
                acc["mapped_sets"] += 1
                if regions_seen_for_group.get(group):
                    acc["region_mapped_sets"] += 1
            else:
                acc["mapped_sets"] += 1
                if regions_seen_for_group.get(group):
                    acc["region_mapped_sets"] += 1
            if in_baseline:
                acc["baseline"] += weight
            if acc["last_trained_at"] is None or event_time > acc["last_trained_at"]:
                acc["last_trained_at"] = event_time
            if event_time <= now:
                loads = group_session_loads[group]
                sid = event["session_id"]
                entry = loads.get(sid)
                if entry is None:
                    loads[sid] = {"stimulus": weight, "timestamp": event_time}
                else:
                    entry["stimulus"] += weight
                    if event_time > entry["timestamp"]:
                        entry["timestamp"] = event_time

        for region, role in region_roles.items():
            acc = region_acc[region]
            weight = ROLE_STIMULUS_WEIGHT[role]
            if in_acute:
                if role == "primary":
                    acc["primary"] += 1
                else:
                    acc["secondary"] += 1
            if in_baseline:
                acc["baseline"] += weight

    total_eligible = mapped_total + unmapped_total + ambiguous_total
    mapping_coverage = (mapped_total / total_eligible) if total_eligible else 0.0
    return {
        "group_acc": group_acc,
        "region_acc": region_acc,
        "group_session_loads": group_session_loads,
        "mapped_total": mapped_total,
        "unmapped_total": unmapped_total,
        "ambiguous_total": ambiguous_total,
        "unmapped_names": unmapped_names,
        "ambiguous_names": ambiguous_names,
        "mapping_coverage": mapping_coverage,
    }


def _build_groups(
    group_acc: Dict[str, dict],
    recovery: Dict[str, dict],
    *,
    has_data: bool,
    history_days: float,
    confidence: str,
) -> Dict[str, dict]:
    groups: Dict[str, dict] = {}
    for group in BODY_MUSCLE_GROUPS:
        acc = group_acc[group]
        primary = float(acc["primary"])
        secondary = float(acc["secondary"])
        stimulus = primary + ROLE_STIMULUS_WEIGHT["secondary"] * secondary
        baseline_weekly = float(acc["baseline"]) / 3.0
        mapped_sets = int(acc["mapped_sets"])
        regional_coverage = (
            float(acc["region_mapped_sets"]) / mapped_sets if mapped_sets else 0.0
        )
        ramp = compute_ramp_rate(stimulus, baseline_weekly, history_days)
        rec = recovery.get(group) or {}
        volume_status = group_volume_status(
            stimulus, group, has_data=has_data, confidence=confidence
        )
        session_times = sorted(acc["session_times"].values())
        min_interval_hours = None
        if len(session_times) >= 2:
            min_interval_hours = round(min(
                (later - earlier).total_seconds() / 3600.0
                for earlier, later in zip(session_times, session_times[1:])
            ), 1)
        groups[group] = {
            "primary_sets_7d": _round(primary),
            "secondary_sets_7d": _round(secondary),
            "stimulus_sets_7d": _round(stimulus),
            "baseline_weekly_stimulus_sets": _round(baseline_weekly),
            "load_level": load_level(stimulus),
            "sessions_7d": len(acc["sessions"]),
            "min_session_interval_hours": min_interval_hours,
            "last_trained_at": acc["last_trained_at"],
            "fatigue_score": _round(rec.get("fatigue_score", 0.0), 1),
            "recovery_pct": _round(rec.get("recovery_pct", 100.0), 1),
            "recovery_status": rec.get("recovery_status", "no_data"),
            "regional_coverage": _round(regional_coverage, 2),
            "volume_status": volume_status,
            "target_weekly": target_range(group),
            "ramp_rate": ramp,
        }
    return groups


def _build_regions(
    region_acc: Dict[str, dict],
    groups: Dict[str, dict],
    *,
    has_data: bool,
    confidence: str,
    mapping_confidence: str,
) -> Dict[str, dict]:
    regions: Dict[str, dict] = {}
    for region, entry in MUSCLE_REGIONS.items():
        acc = region_acc[region]
        primary = float(acc["primary"])
        secondary = float(acc["secondary"])
        stimulus = primary + ROLE_STIMULUS_WEIGHT["secondary"] * secondary
        baseline_weekly = float(acc["baseline"]) / 3.0
        group = entry["group"]
        tracked = bool(entry.get("balance_tracked"))
        region_target = target_range(region) if tracked else None
        regional_coverage = float((groups.get(group) or {}).get("regional_coverage") or 0)
        balance_status = region_balance_status(
            stimulus,
            region,
            has_data=has_data,
            confidence=confidence,
            regional_coverage=regional_coverage,
        )
        regions[region] = {
            "group": group,
            "primary_sets_7d": _round(primary),
            "secondary_sets_7d": _round(secondary),
            "stimulus_sets_7d": _round(stimulus),
            "baseline_weekly_stimulus_sets": _round(baseline_weekly),
            "load_level": load_level(stimulus),
            "target_weekly": region_target,
            "balance_status": balance_status,
            "mapping_confidence": mapping_confidence,
        }
    return regions


def aggregate_cardio(
    events: Sequence[dict],
    now: datetime,
) -> dict:
    """Sum completed cardio seconds in the acute 7-day and baseline windows."""
    acute_start = now - timedelta(days=ACUTE_DAYS)
    baseline_start = now - timedelta(days=TOTAL_WINDOW_DAYS)
    acute_seconds = 0
    baseline_seconds = 0
    sessions = set()
    last_cardio_at: Optional[datetime] = None
    muscle_seconds: Dict[str, float] = {group: 0.0 for group in BODY_MUSCLE_GROUPS}

    for event in events:
        duration = int(event.get("duration_seconds") or 0)
        if duration <= 0:
            continue
        event_time = as_utc_optional(event.get("event_time"))
        if event_time is None or event_time > now or event_time < baseline_start:
            continue
        if event_time >= acute_start:
            acute_seconds += duration
            sessions.add(event.get("session_id"))
            if last_cardio_at is None or event_time > last_cardio_at:
                last_cardio_at = event_time
            for group, share in cardio_muscle_targets(
                exercise_name=event.get("exercise_name"),
                equipment=event.get("equipment"),
                exercise_type=event.get("exercise_type"),
            ):
                if group in muscle_seconds:
                    muscle_seconds[group] += duration * float(share)
        else:
            baseline_seconds += duration

    return {
        "acute_seconds": acute_seconds,
        "baseline_seconds": baseline_seconds,
        "sessions": sessions,
        "last_cardio_at": last_cardio_at,
        "muscle_seconds": muscle_seconds,
    }


def _build_cardio(events: Sequence[dict], now: datetime) -> dict:
    """Public cardio summary mirroring the muscle group payload fields."""
    agg = aggregate_cardio(events, now)
    minutes = round(agg["acute_seconds"] / 60.0, 1)
    baseline_weekly_minutes = round(agg["baseline_seconds"] / 60.0 / 3.0, 1)
    target_min, target_max = CARDIO_WEEKLY_TARGET_MINUTES
    muscle_seconds = agg.get("muscle_seconds") or {}
    muscles = {}
    for group in BODY_MUSCLE_GROUPS:
        group_minutes = round(float(muscle_seconds.get(group, 0.0)) / 60.0, 1)
        muscles[group] = {
            "minutes_7d": group_minutes,
            "load_level": cardio_load_level(group_minutes),
        }
    return {
        "minutes_7d": minutes,
        "seconds_7d": int(agg["acute_seconds"]),
        "baseline_weekly_minutes": baseline_weekly_minutes,
        "load_level": cardio_load_level(minutes),
        "sessions_7d": len(agg["sessions"]),
        "last_cardio_at": agg["last_cardio_at"],
        "recovery_status": "no_data",
        "volume_status": cardio_volume_status(minutes),
        "target_weekly": {"min": float(target_min), "max": float(target_max)},
        "muscles": muscles,
    }


def _format_iso(value: Optional[datetime]) -> Optional[str]:
    if value is None:
        return None
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


async def build_muscle_map(
    db: AsyncSession,
    user_id: int,
    now: Optional[datetime] = None,
) -> dict:
    """Build the complete ``GET /workouts/muscle-map`` payload."""
    now_dt = as_utc_optional(now) or datetime.now(timezone.utc)
    events, cardio_events, invalid_events_count, first_completed_at = (
        await _load_completed_events_with_cardio(db, user_id, now_dt)
    )
    aggregate = aggregate_events(events, now_dt)
    cardio = _build_cardio(cardio_events, now_dt)

    history_days = 0.0
    if first_completed_at is not None:
        history_days = max(
            0.0,
            (now_dt - first_completed_at).total_seconds() / 86400.0,
        )
        history_days = round(history_days, 1)

    has_data = aggregate["mapped_total"] + aggregate["unmapped_total"] + aggregate["ambiguous_total"] > 0
    mapping_coverage = aggregate["mapping_coverage"]
    confidence = compute_confidence(history_days, mapping_coverage)
    mapping_confidence = compute_mapping_confidence(mapping_coverage)

    recovery = compute_recovery(aggregate["group_session_loads"], now_dt)
    groups = _build_groups(
        aggregate["group_acc"],
        recovery,
        has_data=has_data,
        history_days=history_days,
        confidence=confidence,
    )
    # A group with zero mapped acute load can still be below target; its
    # mapping_confidence is derived from its own regional coverage history when
    # available, otherwise the overall mapping confidence.
    for group_key in BODY_MUSCLE_GROUPS:
        groups[group_key]["mapping_confidence"] = compute_mapping_confidence(
            groups[group_key].get("regional_coverage") or 0
        )
    regions = _build_regions(
        aggregate["region_acc"],
        groups,
        has_data=has_data,
        confidence=confidence,
        mapping_confidence=mapping_confidence,
    )

    insights = build_insights(groups, regions, confidence=confidence)
    for group in groups:
        if groups[group].get("last_trained_at") is not None:
            groups[group]["last_trained_at"] = groups[group]["last_trained_at"].astimezone(
                timezone.utc
            )

    return {
        "algorithm_version": ALGORITHM_VERSION,
        "basis": BASIS,
        "generated_at": now_dt,
        "window": {"acute_days": ACUTE_DAYS, "baseline_days": BASELINE_DAYS},
        "groups": groups,
        "regions": regions,
        "cardio": cardio,
        "overall": {
            "has_data": has_data,
            "history_days": history_days,
            "confidence": confidence,
            "mapping_coverage": _round(mapping_coverage, 2),
            "mapping_confidence": mapping_confidence,
            "invalid_events_count": invalid_events_count,
        },
        "insights": insights,
        "unmapped": {
            "sets": aggregate["unmapped_total"],
            "ambiguous_sets": aggregate["ambiguous_total"],
            "exercises": aggregate["unmapped_names"],
            "ambiguous_exercises": aggregate["ambiguous_names"],
            "mapping_confidence": mapping_confidence,
        },
    }


async def build_session_muscle_load(
    db: AsyncSession,
    user_id: int,
    exercises: Sequence,
) -> dict:
    """Per-session muscle stimulus for the history detail body map.

    Uses the same target resolver order and strongest-role rules as
    :func:`build_muscle_map`, but counts only the completed working sets of
    the given session. The returned ``groups``/``regions`` maps share the field
    names ``createBodyMap()`` expects (``load_level``) so the detail screen can
    feed them straight into the existing body map without a second algorithm.

    Each exercise also gets its resolved targets back so the UI can show a
    miniature zone preview per exercise and label the contributing muscles.
    """
    catalog_rows = await collect_catalog_rows(db, user_id)
    catalog_by_id = {row.id: row for row in catalog_rows}
    cache: Dict[int, dict] = {}

    groups: Dict[str, dict] = {
        group: {
            "primary_sets": 0.0,
            "secondary_sets": 0.0,
            "exercises": [],
        }
        for group in BODY_MUSCLE_GROUPS
    }
    regions: Dict[str, dict] = {
        region: {
            "group": entry["group"],
            "primary_sets": 0.0,
            "secondary_sets": 0.0,
        }
        for region, entry in MUSCLE_REGIONS.items()
    }

    exercise_targets: Dict[int, dict] = {}
    mapped_sets = 0
    unmapped_sets = 0
    unmapped_exercises: List[str] = []

    for exercise in exercises or []:
        resolved = _resolve_exercise_targets(
            exercise_id=exercise.id,
            name=exercise.name,
            catalog_id=getattr(exercise, "catalog_id", None),
            snapshot_json=getattr(exercise, "muscle_targets_json", None),
            notes=exercise.notes,
            catalog_by_id=catalog_by_id,
            catalog_rows=catalog_rows,
            user_id=user_id,
            cache=cache,
        )
        is_cardio = bool(resolved.get("excluded") and resolved.get("cardio"))
        targets = [] if resolved.get("excluded") else (resolved.get("targets") or [])
        exercise_targets[exercise.id] = {
            "targets": targets,
            "mapping_source": resolved.get("mapping_source"),
            "mapping_confidence": resolved.get("mapping_confidence"),
            "ambiguous": bool(resolved.get("ambiguous")),
            "cardio": is_cardio,
        }

        completed_sets = sum(
            1
            for workout_set in (exercise.sets or [])
            if workout_set.is_completed
            and getattr(workout_set, "set_type", None) != "warmup"
        )
        if completed_sets <= 0 or is_cardio:
            continue

        if not targets:
            unmapped_sets += completed_sets
            if exercise.name and exercise.name not in unmapped_exercises:
                unmapped_exercises.append(exercise.name)
            continue

        mapped_sets += completed_sets
        group_roles: Dict[str, str] = {}
        region_roles: Dict[str, str] = {}
        for target in targets:
            group = target.get("muscle_group")
            role = target.get("role")
            if group not in groups or role not in ROLE_STIMULUS_WEIGHT:
                continue
            _strongest_role(group_roles, group, role)
            region = target.get("region")
            if region and region in regions and regions[region]["group"] == group:
                _strongest_role(region_roles, region, role)

        for group, role in group_roles.items():
            acc = groups[group]
            if role == "primary":
                acc["primary_sets"] += completed_sets
            else:
                acc["secondary_sets"] += completed_sets
            acc["exercises"].append(
                {
                    "id": exercise.id,
                    "name": exercise.name,
                    "sets": completed_sets,
                    "role": role,
                }
            )

        for region, role in region_roles.items():
            acc = regions[region]
            if role == "primary":
                acc["primary_sets"] += completed_sets
            else:
                acc["secondary_sets"] += completed_sets

    for acc in groups.values():
        primary = float(acc["primary_sets"])
        secondary = float(acc["secondary_sets"])
        stimulus = primary + ROLE_STIMULUS_WEIGHT["secondary"] * secondary
        acc["primary_sets"] = _round(primary)
        acc["secondary_sets"] = _round(secondary)
        acc["stimulus_sets"] = _round(stimulus)
        acc["load_level"] = load_level(stimulus) if stimulus > 0 else 0

    for acc in regions.values():
        primary = float(acc["primary_sets"])
        secondary = float(acc["secondary_sets"])
        stimulus = primary + ROLE_STIMULUS_WEIGHT["secondary"] * secondary
        acc["primary_sets"] = _round(primary)
        acc["secondary_sets"] = _round(secondary)
        acc["stimulus_sets"] = _round(stimulus)
        acc["load_level"] = load_level(stimulus) if stimulus > 0 else 0

    return {
        "groups": groups,
        "regions": regions,
        "mapped_sets": mapped_sets,
        "unmapped_sets": unmapped_sets,
        "unmapped_exercises": unmapped_exercises,
        "exercise_targets": exercise_targets,
    }


# Convenient alias for callers/tests that use the shorter name.
compute_muscle_map = build_muscle_map
