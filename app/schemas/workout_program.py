"""Pydantic contracts for the workout program builder and AI program wizard."""

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas import WorkoutTemplateExerciseCreate

ProgramGoal = Literal["strength", "hypertrophy", "fat_loss", "endurance", "general"]
ProgramExperience = Literal["novice", "returning", "intermediate", "advanced"]
ProgramLocation = Literal["gym", "home", "outdoor", "minigym"]
ProgramSplitPreference = Literal["auto", "full_body", "split", "ppl"]
ProgramCardioPreference = Literal["auto", "after_strength", "separate_days", "none"]
LimitationTag = Literal[
    "none", "knees", "lower_back", "shoulders", "elbows_wrists", "heart_pressure", "other"
]
ProgramPreset = Literal["full_body_1", "full_body_3", "split_3", "custom"]

LIMITATION_TAG_VALUES = {
    "none",
    "knees",
    "lower_back",
    "shoulders",
    "elbows_wrists",
    "heart_pressure",
    "other",
}
FOCUS_MUSCLE_VALUES = {
    "chest",
    "back",
    "shoulders",
    "arms",
    "abs",
    "glutes",
    "legs",
    "cardio",
}


class ProgramLimitations(BaseModel):
    tags: List[LimitationTag] = Field(default_factory=lambda: ["none"])
    note: Optional[str] = Field(None, max_length=200)

    @field_validator("tags", mode="before")
    @classmethod
    def _normalise_tags(cls, value):
        if value is None:
            return ["none"]
        if isinstance(value, str):
            value = [value]
        tags = []
        for item in value:
            if item not in LIMITATION_TAG_VALUES or item in tags:
                continue
            tags.append(item)
        if not tags:
            return ["none"]
        if "none" in tags:
            return ["none"]
        return tags

    @field_validator("note")
    @classmethod
    def _clean_note(cls, value):
        if value is None:
            return None
        cleaned = " ".join(str(value).split())
        return cleaned[:200] or None

    @model_validator(mode="after")
    def _drop_note_without_active_tags(self):
        # The note field is hidden in the UI when "Нет" is selected. A stale
        # note from a previous run must not travel to the model as an injury
        # the user did not report this time.
        if not self.tags or all(tag == "none" for tag in self.tags):
            self.tags = ["none"]
            self.note = None
        return self


class ProgramPreferencesPayload(BaseModel):
    """Answers of the program wizard; also used for manual program defaults."""

    goal: ProgramGoal = "general"
    experience: ProgramExperience = "novice"
    location: ProgramLocation = "gym"
    available_equipment: List[str] = Field(
        default_factory=lambda: ["bodyweight"], min_length=1, max_length=32
    )
    days_per_week: int = Field(default=3, ge=1, le=6)
    duration_minutes: int = Field(default=45, ge=20, le=120)
    split_preference: ProgramSplitPreference = "auto"
    limitations: ProgramLimitations = Field(default_factory=ProgramLimitations)
    preferred_exercise_ids: List[int] = Field(default_factory=list, max_length=50)
    excluded_exercise_ids: List[int] = Field(default_factory=list, max_length=100)
    focus_muscles: List[str] = Field(default_factory=list, max_length=2)
    cardio_preference: ProgramCardioPreference = "auto"
    notes: str = Field(default="", max_length=250)

    @field_validator("available_equipment", mode="before")
    @classmethod
    def _known_equipment(cls, value):
        from app.services.exercise_data import EQUIPMENT

        if value is None:
            return ["bodyweight"]
        result = []
        for slug in value:
            if not isinstance(slug, str) or slug not in EQUIPMENT:
                raise ValueError(f"Неизвестный инвентарь: {slug}")
            if slug not in result:
                result.append(slug)
        if not result:
            raise ValueError("Выберите хотя бы один вариант инвентаря")
        return result

    @field_validator("preferred_exercise_ids", "excluded_exercise_ids")
    @classmethod
    def _positive_ids(cls, value):
        result = []
        for item in value or []:
            try:
                number = int(item)
            except (TypeError, ValueError):
                continue
            if number > 0 and number not in result:
                result.append(number)
        return result

    @field_validator("focus_muscles", mode="before")
    @classmethod
    def _known_focus(cls, value):
        result = []
        for item in value or []:
            if isinstance(item, str) and item in FOCUS_MUSCLE_VALUES and item not in result:
                result.append(item)
        return result[:2]

    @field_validator("notes", mode="before")
    @classmethod
    def _clean_notes(cls, value):
        if value is None:
            return ""
        return " ".join(str(value).split())[:250]


class ProgramGenerateRequest(ProgramPreferencesPayload):
    request_id: Optional[str] = Field(None, max_length=64)

    @field_validator("request_id")
    @classmethod
    def _clean_request_id(cls, value):
        if value is None:
            return None
        cleaned = str(value).strip()[:64]
        return cleaned or None


class ProgramLimitInfo(BaseModel):
    allowed: bool = True
    used: int = 0
    limit: Optional[int] = None
    remaining: Optional[int] = None
    percent_used: int = 0
    message: str = ""
    resets_at: Optional[datetime] = None


class WorkoutProfileHints(BaseModel):
    gender: Optional[str] = None
    age: Optional[int] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    goal: Optional[str] = None
    activity_level: Optional[str] = None
    full_name: Optional[str] = None
    summary: Optional[str] = None


class WorkoutHistoryHints(BaseModel):
    total_workouts: int = 0
    sessions_per_week: Optional[float] = None
    avg_duration_minutes: Optional[int] = None
    frequent_exercises: List[dict] = Field(default_factory=list)
    suggested_experience: Optional[str] = None


class WorkoutPreferencesResponse(BaseModel):
    preferences: Optional[ProgramPreferencesPayload] = None
    profile: WorkoutProfileHints = Field(default_factory=WorkoutProfileHints)
    history: WorkoutHistoryHints = Field(default_factory=WorkoutHistoryHints)
    limit: ProgramLimitInfo = Field(default_factory=ProgramLimitInfo)


class ProgramDayExerciseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    template_id: int
    name: str
    catalog_id: Optional[int] = None
    order: int = 0
    target_sets: int = 3
    target_reps: Optional[int] = None
    target_weight_kg: Optional[float] = None
    target_duration_seconds: Optional[int] = None
    target_distance_m: Optional[float] = None
    exercise_type: str = "weight_reps"
    rest_seconds: int = 90
    notes: Optional[str] = None


class ProgramDayResponse(BaseModel):
    template_id: int
    name: str
    focus: Optional[str] = None
    description: Optional[str] = None
    source: str = "manual"
    program_day_index: int = 0
    estimated_minutes: int = 5
    exercises: List[ProgramDayExerciseResponse] = Field(default_factory=list)


class ProgramProgress(BaseModel):
    completed_this_week: int = 0
    days_per_week: int = 3
    next_day_number: int = 1
    next_day_index: int = 0
    next_day_template_id: Optional[int] = None
    next_day_name: Optional[str] = None


class WorkoutProgramResponse(BaseModel):
    id: int
    user_id: int
    name: str
    description: Optional[str] = None
    goal: str = "general"
    split_type: str = "custom"
    days_per_week: int = 3
    duration_minutes: Optional[int] = None
    source: str = "manual"
    status: str = "draft"
    ai_status: str = "none"
    ai_error: Optional[str] = None
    generation_mode: Optional[str] = None
    preferences: dict = Field(default_factory=dict)
    warnings: List[str] = Field(default_factory=list)
    ai_prompt_version: Optional[str] = None
    request_id: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    activated_at: Optional[datetime] = None
    generated_at: Optional[datetime] = None
    days: List[ProgramDayResponse] = Field(default_factory=list)
    progress: ProgramProgress = Field(default_factory=ProgramProgress)


class ProgramGenerateResponse(BaseModel):
    program_id: int
    ai_status: str = "pending"


class WorkoutProgramCreateRequest(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    description: Optional[str] = None
    goal: ProgramGoal = "general"
    days_per_week: Optional[int] = Field(None, ge=1, le=6)
    preset: ProgramPreset = "custom"


class WorkoutProgramUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    description: Optional[str] = None
    # The program menu's "Сделать неактивным": only archiving is exposed here;
    # activation has its own endpoint with the one-active-plan invariant.
    status: Optional[Literal["archived"]] = None


class WorkoutProgramDayCreate(BaseModel):
    name: str = Field(max_length=255)
    description: Optional[str] = None
    exercises: List[WorkoutTemplateExerciseCreate] = Field(default_factory=list)


class WorkoutProgramDayOrderRequest(BaseModel):
    template_ids: List[int] = Field(min_length=1)
