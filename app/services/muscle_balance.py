"""Weekly targets, confidence, regional balance and insight generation."""

from __future__ import annotations

from typing import Dict, Optional

from app.services.muscle_map import (
    BODY_MUSCLE_GROUPS,
    MUSCLE_REGIONS,
    canonical_regions_for_group,
)

# Configurable product heuristics (stimulus sets per rolling 7 days).
WEEKLY_TARGETS: Dict[str, tuple[float, float]] = {
    "chest": (8.0, 16.0),
    "back": (8.0, 16.0),
    "quadriceps": (8.0, 16.0),
    "hamstrings": (6.0, 12.0),
    "glutes": (6.0, 12.0),
    "shoulders": (6.0, 12.0),
    "biceps": (6.0, 12.0),
    "triceps": (6.0, 12.0),
    "calves": (6.0, 12.0),
    "abs": (4.0, 10.0),
    "forearms": (4.0, 10.0),
}

REGION_WEEKLY_TARGETS: Dict[str, tuple[float, float]] = {
    "deltoid_anterior": (4.0, 10.0),
    "deltoid_lateral": (6.0, 12.0),
    "deltoid_posterior": (6.0, 12.0),
    "rectus_abdominis": (4.0, 10.0),
    "obliques": (4.0, 8.0),
}

GROUP_TARGETS = WEEKLY_TARGETS

# Goal-specific multipliers for the weekly stimulus-set reference ranges.
# Hypertrophy uses the baseline ranges; strength keeps the same movements but
# slightly lower weekly volume at higher intensity, fat loss preserves muscle
# with a moderate volume, endurance focuses on higher reps with less volume.
GOAL_TARGET_MULTIPLIERS: Dict[str, float] = {
    "strength": 0.85,
    "hypertrophy": 1.0,
    "fat_loss": 0.9,
    "endurance": 0.75,
    "general": 0.85,
}

REGIONAL_COVERAGE_MIN = 0.6
REGIONAL_IMBALANCE_MIN_RATIO = 1.75
REGIONAL_IMBALANCE_MIN_DIFFERENCE = 4.0
DOMINANCE_SHARE_MIN = 0.6
DOMINANCE_BELOW_COUNT_MIN = 3


def target_range(subject: str) -> Optional[dict]:
    # "biceps" is both a body group and a canonical region slug; the group
    # target must win so the group never loses its weekly range. Region-only
    # subjects (deltoid_*, rectus_abdominis, obliques) are not in WEEKLY_TARGETS
    # and fall through to REGION_WEEKLY_TARGETS.
    ranges = WEEKLY_TARGETS if subject in WEEKLY_TARGETS else REGION_WEEKLY_TARGETS
    value = ranges.get(subject)
    if not value:
        return None
    return {"min": float(value[0]), "max": float(value[1])}


def goal_target_multiplier(goal: Optional[str]) -> float:
    """How the user's training goal scales the baseline weekly ranges."""
    key = str(goal or "").strip().lower()
    return float(GOAL_TARGET_MULTIPLIERS.get(key, 1.0))


def target_range_for_goal(subject: str, goal: Optional[str]) -> Optional[dict]:
    """Weekly reference range adjusted for the user's training goal."""
    base = target_range(subject)
    if not base:
        return None
    factor = goal_target_multiplier(goal)
    if factor == 1.0:
        return base
    return {
        "min": round(base["min"] * factor, 1),
        "max": round(base["max"] * factor, 1),
    }


def range_status(value: float, target: Optional[dict]) -> str:
    if not target:
        return "insufficient_data"
    val = float(value or 0)
    if val < float(target["min"]):
        return "below_target"
    if val > float(target["max"]):
        return "above_target"
    return "within_target"


def compute_confidence(history_days: float, mapping_coverage: float) -> str:
    days = float(history_days or 0)
    coverage = float(mapping_coverage or 0)
    if days >= 28 and coverage >= 0.8:
        return "high"
    if days >= 14 and coverage >= 0.6:
        return "medium"
    return "low"


def compute_mapping_confidence(mapping_coverage: float) -> str:
    coverage = float(mapping_coverage or 0)
    if coverage >= 0.8:
        return "high"
    if coverage >= 0.6:
        return "medium"
    return "low"


def compute_ramp_rate(
    acute_7d: float,
    baseline_weekly: float,
    history_days: float,
) -> Optional[float]:
    """Return acute/baseline ratio only when history and baseline are meaningful."""
    if float(history_days or 0) < 14:
        return None
    baseline = float(baseline_weekly or 0)
    if baseline < 2.0:
        return None
    return round(float(acute_7d or 0) / baseline, 2)


def group_volume_status(
    stimulus_sets_7d: float,
    group: str,
    *,
    has_data: bool,
    confidence: str,
) -> str:
    if not has_data:
        return "no_data"
    if confidence == "low":
        return "insufficient_data"
    return range_status(stimulus_sets_7d, target_range(group))


def region_balance_status(
    stimulus_sets_7d: float,
    region: str,
    *,
    has_data: bool,
    confidence: str,
    regional_coverage: float,
) -> str:
    entry = MUSCLE_REGIONS.get(region)
    if not entry or not entry.get("balance_tracked") or region not in REGION_WEEKLY_TARGETS:
        return "insufficient_data"
    if not has_data:
        return "no_data"
    # Regional conclusions are only shown at high confidence; medium confidence
    # is reserved for preliminary group-level conclusions.
    if confidence != "high":
        return "insufficient_data"
    if float(regional_coverage or 0) < REGIONAL_COVERAGE_MIN:
        return "insufficient_data"
    return range_status(stimulus_sets_7d, target_range(region))


def build_regional_imbalance_insights(
    regions: Dict[str, dict],
    confidence: str,
) -> list[dict]:
    insights: list[dict] = []
    if confidence != "high":
        return insights
    for group in BODY_MUSCLE_GROUPS:
        tracked = [
            region
            for region in canonical_regions_for_group(group)
            if MUSCLE_REGIONS[region].get("balance_tracked")
            and region in REGION_WEEKLY_TARGETS
            and region in regions
        ]
        dominant_regions = sorted(
            [
                region for region in tracked
                if regions[region].get("balance_status") == "above_target"
            ],
            key=lambda r: float(regions[r].get("stimulus_sets_7d") or 0),
            reverse=True,
        )
        # Prefer a lagging region that actually received some work over a
        # completely untrained one, so the warning points at the most relevant
        # deficit (e.g. lateral deltoid at 4 sets rather than posterior at 0).
        lagging_regions = sorted(
            [
                region for region in tracked
                if regions[region].get("balance_status") == "below_target"
            ],
            key=lambda r: float(regions[r].get("stimulus_sets_7d") or 0),
            reverse=True,
        )
        if not dominant_regions or not lagging_regions:
            continue
        dominant = dominant_regions[0]
        lagging = lagging_regions[0]
        dominant_sets = float(regions[dominant].get("stimulus_sets_7d") or 0)
        lagging_sets = float(regions[lagging].get("stimulus_sets_7d") or 0)
        difference = dominant_sets - lagging_sets
        ratio = round(dominant_sets / lagging_sets, 2) if lagging_sets > 0 else None
        ratio_ok = (
            (ratio is not None and ratio >= REGIONAL_IMBALANCE_MIN_RATIO)
            or (lagging_sets == 0 and dominant_sets >= REGIONAL_IMBALANCE_MIN_DIFFERENCE)
        )
        if difference < REGIONAL_IMBALANCE_MIN_DIFFERENCE or not ratio_ok:
            continue
        insights.append({
            "code": "regional_imbalance",
            "severity": "warning",
            "group": group,
            "region": lagging,
            "related_region": dominant,
            "metrics": {
                "ratio": ratio,
                "difference": round(difference, 2),
                "dominant_sets": round(dominant_sets, 2),
                "lagging_sets": round(lagging_sets, 2),
            },
            "_priority": 2,
        })
    return insights


def build_volume_insights(groups: Dict[str, dict]) -> list[dict]:
    insights: list[dict] = []
    for group in BODY_MUSCLE_GROUPS:
        metric = groups.get(group) or {}
        acute = float(metric.get("stimulus_sets_7d") or 0)
        ramp = metric.get("ramp_rate")
        if ramp is None:
            continue
        target = target_range(group) or {}
        fatigue = float(metric.get("fatigue_score") or 0)
        high_fatigue = fatigue > 45 or metric.get("recovery_status") in ("fatigued", "high_fatigue")
        if float(ramp) >= 1.5 and acute > float(target.get("max") or 0):
            insights.append({
                "code": "volume_spike",
                "severity": "critical" if high_fatigue else "warning",
                "group": group,
                "region": None,
                "related_region": None,
                "metrics": {
                    "ramp_rate": ramp,
                    "stimulus_sets_7d": round(acute, 2),
                    "baseline_weekly_stimulus_sets": round(
                        float(metric.get("baseline_weekly_stimulus_sets") or 0), 2
                    ),
                    "fatigue_score": fatigue,
                    "recovery_pct": float(metric.get("recovery_pct") or 0),
                },
                # High residual fatigue + a spike gets the highest priority.
                "_priority": 0 if high_fatigue else 1,
            })
        elif float(ramp) >= 1.3 and acute > float(target.get("min") or 0):
            insights.append({
                "code": "volume_caution",
                "severity": "warning" if high_fatigue else "info",
                "group": group,
                "region": None,
                "related_region": None,
                "metrics": {
                    "ramp_rate": ramp,
                    "stimulus_sets_7d": round(acute, 2),
                    "baseline_weekly_stimulus_sets": round(
                        float(metric.get("baseline_weekly_stimulus_sets") or 0), 2
                    ),
                },
                "_priority": 4,
            })
    return insights


def build_recovery_insights(groups: Dict[str, dict]) -> list[dict]:
    insights: list[dict] = []
    for group in BODY_MUSCLE_GROUPS:
        metric = groups.get(group) or {}
        status = metric.get("recovery_status")
        if status == "high_fatigue":
            insights.append({
                "code": "recovery_risk",
                "severity": "warning",
                "group": group,
                "region": None,
                "related_region": None,
                "metrics": {
                    "fatigue_score": float(metric.get("fatigue_score") or 0),
                    "recovery_pct": float(metric.get("recovery_pct") or 0),
                },
                "_priority": 3,
            })
    return insights


def build_dominance_insights(groups: Dict[str, dict]) -> list[dict]:
    total = sum(float((groups.get(group) or {}).get("stimulus_sets_7d") or 0) for group in BODY_MUSCLE_GROUPS)
    if total <= 0:
        return []
    leader = max(
        BODY_MUSCLE_GROUPS,
        key=lambda g: float((groups.get(g) or {}).get("stimulus_sets_7d") or 0),
    )
    leader_sets = float((groups.get(leader) or {}).get("stimulus_sets_7d") or 0)
    share = leader_sets / total
    below_count = sum(
        1 for group in BODY_MUSCLE_GROUPS
        if (groups.get(group) or {}).get("volume_status") == "below_target"
    )
    if share <= DOMINANCE_SHARE_MIN or below_count < DOMINANCE_BELOW_COUNT_MIN:
        return []
    return [{
        "code": "single_group_dominance",
        "severity": "info",
        "group": leader,
        "region": None,
        "related_region": None,
        "metrics": {
            "share": round(share, 2),
            "stimulus_sets_7d": round(leader_sets, 2),
            "below_target_groups": below_count,
        },
        "_priority": 5,
    }]


def build_insights(
    groups: Dict[str, dict],
    regions: Dict[str, dict],
    *,
    confidence: str,
) -> list[dict]:
    insights = []
    insights.extend(build_volume_insights(groups))
    insights.extend(build_recovery_insights(groups))
    insights.extend(build_regional_imbalance_insights(regions, confidence))
    insights.extend(build_dominance_insights(groups))
    insights.sort(key=lambda item: (item.get("_priority", 10), item.get("code", ""), item.get("group") or ""))
    for item in insights:
        item.pop("_priority", None)
    return insights
