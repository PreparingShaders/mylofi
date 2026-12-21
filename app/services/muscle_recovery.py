"""Product-heuristic recovery estimate for the body map.

These are deliberately simple, configurable heuristics ("оценка"), not medical
norms. Recovery is computed per parent body group; regional recovery is not
claimed in the MVP. Fatigue decays by elapsed hours since each session
(``now - timestamp``), so it rolls continuously and never resets at a calendar
week or month boundary.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, Optional

from app.core.timeutils import as_utc_optional

# Hours until a group's residual fatigue from a session has fully decayed.
RECOVERY_T_HOURS: Dict[str, float] = {
    "chest": 72.0,
    "back": 72.0,
    "quadriceps": 72.0,
    "hamstrings": 72.0,
    "glutes": 72.0,
    "shoulders": 48.0,
    "biceps": 48.0,
    "triceps": 48.0,
    "abs": 48.0,
    "forearms": 36.0,
    "calves": 36.0,
}

# A session with this many stimulus sets for the group reaches full stress (1.0).
RECOVERY_REF_SETS: Dict[str, float] = {
    "chest": 8.0,
    "back": 8.0,
    "quadriceps": 8.0,
    "hamstrings": 8.0,
    "glutes": 8.0,
    "shoulders": 6.0,
    "biceps": 6.0,
    "triceps": 6.0,
    "abs": 6.0,
    "forearms": 5.0,
    "calves": 5.0,
}

# Backwards-compatible alias used by some callers/tests.
T_GROUP = RECOVERY_T_HOURS
REF_SETS = RECOVERY_REF_SETS


def recovery_status_for_fatigue(fatigue_score: float) -> str:
    score = float(fatigue_score or 0)
    if score < 15:
        return "ready"
    if score < 45:
        return "recovering"
    if score <= 75:
        return "fatigued"
    return "high_fatigue"


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def compute_group_recovery(
    session_loads: Optional[Dict[int, dict]],
    now: Optional[datetime] = None,
    *,
    group: Optional[str] = None,
    t_hours: Optional[float] = None,
    ref_sets: Optional[float] = None,
) -> dict:
    """Estimate one group's residual fatigue from its per-session stimulus.

    ``session_loads`` maps session id -> ``{"stimulus": float, "timestamp": dt}``.
    An empty mapping means the group has no mapped load in the history window,
    which yields ``no_data`` rather than a misleading green ``ready``.
    """
    if now is None:
        now = datetime.now(timezone.utc)
    if session_loads is None:
        session_loads = {}
    if not session_loads:
        return {
            "fatigue_score": 0.0,
            "recovery_pct": 100.0,
            "recovery_status": "no_data",
        }

    t_group = float(t_hours if t_hours is not None else RECOVERY_T_HOURS.get(group or "", 48.0))
    ref = float(ref_sets if ref_sets is not None else RECOVERY_REF_SETS.get(group or "", 6.0))
    if ref <= 0:
        ref = 6.0
    product = 1.0
    positive_load = False
    for load in session_loads.values():
        stimulus = float((load or {}).get("stimulus") or 0)
        if stimulus <= 0:
            continue
        timestamp = as_utc_optional((load or {}).get("timestamp"))
        if timestamp is None:
            continue
        positive_load = True
        age_hours = (now - timestamp).total_seconds() / 3600.0
        if age_hours < 0:
            age_hours = 0.0
        if age_hours >= t_group or t_group <= 0:
            continue
        stress = _clamp(stimulus / ref, 0.2, 1.0)
        decay = max(0.0, 1.0 - age_hours / t_group)
        residual = _clamp(stress * decay, 0.0, 0.95)
        product *= (1.0 - residual)

    if not positive_load:
        return {
            "fatigue_score": 0.0,
            "recovery_pct": 100.0,
            "recovery_status": "no_data",
        }

    fatigue = _clamp(100.0 * (1.0 - product), 0.0, 100.0)
    recovery = _clamp(100.0 - fatigue, 0.0, 100.0)
    return {
        "fatigue_score": round(fatigue, 1),
        "recovery_pct": round(recovery, 1),
        "recovery_status": recovery_status_for_fatigue(fatigue),
    }


def compute_recovery(
    group_session_loads: Optional[Dict[str, Dict[int, dict]]],
    now: Optional[datetime] = None,
) -> Dict[str, dict]:
    """Compute recovery for every body group (missing groups become no_data)."""
    from app.services.muscle_map import BODY_MUSCLE_GROUPS

    loads = group_session_loads or {}
    result: Dict[str, dict] = {}
    for group in BODY_MUSCLE_GROUPS:
        result[group] = compute_group_recovery(
            loads.get(group) or {},
            now=now,
            group=group,
            t_hours=RECOVERY_T_HOURS.get(group),
            ref_sets=RECOVERY_REF_SETS.get(group),
        )
    return result
