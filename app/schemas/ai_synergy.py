"""Contracts for AI Synergy - cross-analysis of nutrition and workouts."""

from datetime import date
from typing import List, Optional, Dict, Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas import UsageLimitEntry, UtcDateTime


class AISynergyRequest(BaseModel):
    """Request for AI synergy analysis.

    Optionally takes average sleep hours over the period, plus a period
    selection: either `period_days` (7, 14 or 30) or an explicit date range
    (`start_date` / `end_date`) for a custom window.
    """
    avg_sleep_hours: Optional[float] = Field(None, ge=4.0, le=12.0)
    period_days: Optional[int] = Field(None, ge=1, le=90)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    # Manual "Пересчитать" trigger: bypass the 7-day cooldown and always run a
    # fresh analysis. Defaults to False so a plain request stays rate-limited.
    force: bool = False

    @field_validator("end_date")
    @classmethod
    def _end_not_before_start(cls, v: Optional[date], info) -> Optional[date]:
        start = info.data.get("start_date")
        if v is not None and start is not None and v < start:
            raise ValueError("end_date must be on or after start_date")
        return v


FindingTone = Literal["success", "warning", "risk"]


class AISynergyFinding(BaseModel):
    """One finding line rendered in the synergy modal.

    `tone` drives the icon and colour: the backend classifies each
    finding instead of the frontend guessing from keywords.
    """
    text: str
    tone: FindingTone = "warning"


class AISynergyVerdict(BaseModel):
    """Verdict from AI synergy analysis."""
    headline: str
    overall_score: float
    key_findings: List[AISynergyFinding]
    growth_points: List[AISynergyFinding]
    risk_factors: List[AISynergyFinding]
    nutrition_adjustment: str
    workout_adjustment: str
    ai_persona: Optional[str] = None


class AISynergyResponse(BaseModel):
    """Response for AI synergy analysis."""
    success: bool = True
    status: str = "ready"
    readiness: int = 100
    confidence: int = 0
    report_level: Literal["full", "preliminary"] = "full"
    analyzed_at: UtcDateTime
    period_days: int = 7
    period_type: str = "week"
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    metrics_snapshot: Dict[str, Any]
    verdict: AISynergyVerdict
    data_quality: Dict[str, Any] = {}
    weight: Optional[Dict[str, Any]] = None
    daily_summaries: List[Dict[str, Any]] = Field(default_factory=list)
    workout_summaries: List[Dict[str, Any]] = Field(default_factory=list)
    summaries_used: Dict[str, Any] = Field(default_factory=dict)
    limit: Optional[UsageLimitEntry] = None
    reason: Optional[str] = None


class AISynergySavedResponse(BaseModel):
    """Response for fetching a previously saved synergy report.

    `available` mirrors the daily-summary contract: a stored report is an
    object, a missing one is `available: false` plus a reason, so the
    frontend renders the same two-state slot either way.
    """
    available: bool = False
    analyzed_at: Optional[UtcDateTime] = None
    period_days: Optional[int] = None
    period_type: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    metrics_snapshot: Optional[Dict[str, Any]] = None
    verdict: Optional[AISynergyVerdict] = None
    readiness: Optional[int] = None
    confidence: Optional[int] = None
    report_level: Optional[Literal["full", "preliminary"]] = None
    data_quality: Optional[Dict[str, Any]] = None
    weight: Optional[Dict[str, Any]] = None
    daily_summaries: List[Dict[str, Any]] = Field(default_factory=list)
    workout_summaries: List[Dict[str, Any]] = Field(default_factory=list)
    summaries_used: Dict[str, Any] = Field(default_factory=dict)
    reason: Optional[str] = None


class SynergyReadinessBlock(BaseModel):
    key: Literal["nutrition", "training", "weight"]
    label: str
    current: int
    required: int
    unit: str
    valid: bool
    reason: str


class SynergyChecklistItem(BaseModel):
    key: str
    label: str
    action: Literal[
        "add_meal",
        "add_workout",
        "add_weight",
        "unlogged_workouts",
        "unlogged_meals",
        "start_pause",
        "start_diary",
    ]


class SynergyWeightTile(BaseModel):
    due: bool
    reason: Optional[Literal["no_weight", "interval_elapsed", "only_weight_missing"]] = None
    last_weight_kg: Optional[float] = None
    last_measured_on: Optional[date] = None
    snoozed_until: Optional[date] = None


class SynergyCurrentWeek(BaseModel):
    start: date
    end: date
    days_elapsed: int
    nutrition_days: int
    workouts: int
    weight_points: int
    required_nutrition_days: int = 5
    required_workouts: int = 2
    required_weight_points: int = 2


class AISynergyReadinessResponse(BaseModel):
    status: Literal["locked", "ready", "paused", "insufficient_activity"]
    readiness: int = 0
    confidence: int = 0
    report_state: Literal["none", "fresh", "stale"] = "none"
    report_level: Literal["none", "full", "preliminary"] = "none"
    report_available: bool = False
    upgrade_available: bool = False
    next_report_at: Optional[date] = None
    missing_nutrition_days: list[date] = Field(default_factory=list)
    current_week: Optional[SynergyCurrentWeek] = None
    period: dict
    blocks: list[SynergyReadinessBlock]
    checklist: list[SynergyChecklistItem]
    hint: str
    data_quality: dict
    weight_series: Optional[dict] = None
    weight_tile: SynergyWeightTile


class SynergyCheckinRequest(BaseModel):
    kind: Literal[
        "unlogged_workouts",
        "unlogged_meals",
        "pause",
        "sick",
        "injury",
        "resume",
        "weight_snooze",
    ]
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    note: Optional[str] = None
    period_days: Optional[int] = None
    tz_offset: Optional[int] = None

    @model_validator(mode="after")
    def _validate_checkin(self):
        if self.end_date is not None and self.start_date is not None and self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        if self.kind == "weight_snooze" and self.note not in ("later", "lazy"):
            raise ValueError("weight_snooze requires note='later' or note='lazy'")
        return self


class SynergyCheckinResponse(BaseModel):
    ok: bool = True
    event: Optional[Dict[str, Any]] = None
    snoozed_until: Optional[date] = None
