from datetime import date, datetime
from typing import Annotated, Any, Dict, Literal, Optional, List
from pydantic import BaseModel, Field, ConfigDict, PlainSerializer, model_validator
from pydantic.functional_validators import BeforeValidator
from typing_extensions import Annotated as TypingAnnotated
from enum import Enum

from app.core.timeutils import as_utc


def _muscle_map():
    # Imported lazily: app.services.__init__ eagerly imports auth/workout, which
    # in turn import app.schemas. A module-level import here would create a
    # circular import during pytest collection.
    from app.services import muscle_map

    return muscle_map


# JSON only: the Python object keeps whatever the row carried, and only the wire
# format gains the offset the browser needs.
UtcDateTime = Annotated[
    datetime,
    PlainSerializer(as_utc, return_type=datetime, when_used="json"),
]


# Allow test domains (.test, .example, .invalid, .localhost) which are rejected by
# standard EmailStr validation. These are commonly used in E2E tests.
def _validate_test_email(v: str) -> str:
    """Validate email but allow reserved test domains."""
    # Normalise case/whitespace once at the boundary: otherwise
    # User@Example.com and user@example.com could become two accounts and login
    # would depend on the exact spelling.
    v = str(v).strip().lower()
    # Basic email format check
    if "@" not in v or v.count("@") != 1:
        raise ValueError("Invalid email format")
    local, domain = v.split("@")
    if not local or not domain:
        raise ValueError("Invalid email format")
    # Allow reserved TLDs used in testing
    reserved_tlds = {".test", ".example", ".invalid", ".localhost"}
    # Also allow example.com which is reserved for documentation
    if any(domain.endswith(tld) for tld in reserved_tlds) or domain == "example.com":
        return v
    # For other domains, use standard email validation.
    #
    # Deliverability (a DNS/MX lookup) is deliberately disabled: this validator
    # runs on *response* serialization too (UserMe, admin lists), so a domain
    # with a temporarily unreachable DNS server would turn every profile read
    # into a 500 after a multi-second stall. Syntax validation is what the API
    # contract needs.
    from email_validator import validate_email
    try:
        validate_email(v, check_deliverability=False)
    except Exception as e:
        raise ValueError(str(e))
    return v


TestEmailStr = TypingAnnotated[str, BeforeValidator(_validate_test_email)]


# Base schemas
class UserRole(str, Enum):
    USER = "user"
    ADMIN = "admin"


class MealStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class WorkoutSessionStatus(str, Enum):
    ACTIVE = "active"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class Gender(str, Enum):
    MALE = "male"
    FEMALE = "female"


class UserGoal(str, Enum):
    LOSE = "lose"
    MAINTAIN = "maintain"
    GAIN = "gain"


class AiPersona(str, Enum):
    """Tone of voice the AI coach and nutritionist answer in."""

    KIND = "kind"
    STRICT = "strict"
    SARCASTIC = "sarcastic"
    JARVIS = "jarvis"
    MENTOR = "mentor"
    MOTIVATOR = "motivator"
    SCIENTIST = "scientist"
    CUSTOM = "custom"


class AiAddressStyle(str, Enum):
    """How the AI addresses the user, independent of the persona."""

    AUTO = "auto"
    INFORMAL = "ty"
    FORMAL = "vy"
    BY_NAME = "name"


class AiResponseLength(str, Enum):
    """How much room the answer takes inside the length the surface allows."""

    SHORT = "short"
    NORMAL = "normal"
    DETAILED = "detailed"


# Auth schemas
class TokenBase(BaseModel):
    access_token: str
    token_type: str = "bearer"


class Token(TokenBase):
    """Response of every auth endpoint that starts a session.

    The refresh token is deliberately absent: it lives only in the HttpOnly
    cookie, so a successful XSS cannot read it out of the response body or
    localStorage. The access token remains readable because the frontend needs
    it for the Authorization header and the WebSocket handshake.
    """

    model_config = ConfigDict(from_attributes=True)


class TokenPayload(BaseModel):
    sub: str
    exp: int
    type: str
    ver: int = 0


class UserRegister(BaseModel):
    email: TestEmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: Optional[str] = Field(None, max_length=255)


# Verification & password reset schemas
class VerificationRequest(BaseModel):
    email: TestEmailStr


class VerificationVerify(BaseModel):
    email: TestEmailStr
    code: str = Field(min_length=6, max_length=6)


class ResendCodeRequest(BaseModel):
    email: TestEmailStr
    purpose: str = Field(default="register", pattern="^(register|reset_password)$")


class PasswordResetConfirm(BaseModel):
    email: TestEmailStr
    code: str = Field(min_length=6, max_length=6)
    new_password: str = Field(min_length=8, max_length=128)


class VerificationResponse(BaseModel):
    status: str
    email: TestEmailStr


# Telegram Mini App auth schemas
class TelegramAuthRequest(BaseModel):
    init_data: str = Field(min_length=1, max_length=8192)
    link_code: Optional[str] = Field(None, max_length=64)


class TelegramLinkCodeResponse(BaseModel):
    code: str
    deep_link: str
    expires_at: datetime


class TelegramEmailRequest(BaseModel):
    email: TestEmailStr
    password: str = Field(min_length=8, max_length=128)


class TelegramEmailConfirm(BaseModel):
    email: TestEmailStr
    code: str = Field(min_length=6, max_length=6)


# User schemas
class UserBase(BaseModel):
    email: TestEmailStr
    full_name: Optional[str] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    birth_date: Optional[datetime] = None
    gender: Optional[str] = None
    age: Optional[int] = None
    activity_level: Optional[str] = None
    goal: Optional[str] = None
    target_weight_kg: Optional[float] = None
    target_calories: Optional[int] = None
    target_protein_g: Optional[float] = None
    target_fat_g: Optional[float] = None
    target_carbs_g: Optional[float] = None
    # Optional manual overrides for the reference limits beyond KBZhU. NULL
    # falls back to the standard derivation from target_calories.
    target_fiber_g: Optional[float] = None
    target_sugar_g: Optional[float] = None
    target_sodium_mg: Optional[float] = None
    # True when the targets were typed by the user instead of calculated.
    targets_manual: bool = False


class UserUpdate(BaseModel):
    # JSON allows NaN/Infinity literals; one stored NaN used to break profile
    # serialization for the whole account. Reject them and bound every numeric
    # field at the API boundary.
    model_config = ConfigDict(allow_inf_nan=False)

    full_name: Optional[str] = Field(None, max_length=255)
    height_cm: Optional[float] = Field(None, ge=100, le=250)
    weight_kg: Optional[float] = Field(None, ge=30, le=300)
    measured_on: Optional[date] = None
    tz_offset: Optional[int] = Field(None, ge=-840, le=840)
    birth_date: Optional[datetime] = None
    gender: Optional[Literal["male", "female"]] = None
    age: Optional[int] = Field(None, ge=18, le=100)
    activity_level: Optional[Literal["sedentary", "light", "moderate", "active", "athlete"]] = None
    goal: Optional[Literal["lose", "maintain", "gain"]] = None
    target_weight_kg: Optional[float] = Field(None, ge=30, le=300)
    target_calories: Optional[int] = Field(None, ge=800, le=10000)
    target_protein_g: Optional[float] = Field(None, ge=0, le=1000)
    target_fat_g: Optional[float] = Field(None, ge=0, le=1000)
    target_carbs_g: Optional[float] = Field(None, ge=0, le=1500)
    target_fiber_g: Optional[float] = Field(None, gt=0, le=200)
    target_sugar_g: Optional[float] = Field(None, gt=0, le=300)
    target_sodium_mg: Optional[float] = Field(None, gt=0, le=10000)
    push_subscription: Optional[str] = None
    ai_persona: Optional[AiPersona] = None
    ai_persona_custom_text: Optional[str] = Field(None, max_length=1000)
    ai_address_style: Optional[AiAddressStyle] = None
    ai_response_length: Optional[AiResponseLength] = None
    ai_humor_enabled: Optional[bool] = None
    ai_tone_kindness: Optional[int] = Field(None, ge=0, le=100)
    ai_tone_directness: Optional[int] = Field(None, ge=0, le=100)
    ai_tone_humor: Optional[int] = Field(None, ge=0, le=100)
    ai_tone_sarcasm: Optional[int] = Field(None, ge=0, le=100)


class AnthropometricsUpdate(BaseModel):
    """Anthropometrics payload with two target modes.

    Formula mode derives the target KBZhU from the body inputs, so gender, age,
    height and weight are required. Manual mode stores the four targets the user
    typed verbatim; body inputs stay optional because a user who already knows
    their numbers should not have to fill the formula fields. The three
    reference limits (fibre, free sugars, sodium) are optional in manual mode:
    NULL means "derive automatically from the calorie target".
    """

    model_config = ConfigDict(allow_inf_nan=False)

    gender: Optional[Gender] = None
    age: Optional[int] = Field(None, ge=18, le=100)
    height_cm: Optional[float] = Field(None, ge=100, le=250)
    weight_kg: Optional[float] = Field(None, ge=30, le=300)
    measured_on: Optional[date] = None
    tz_offset: Optional[int] = Field(None, ge=-840, le=840)
    activity_level: str = Field(default="moderate", max_length=50)
    goal: UserGoal = UserGoal.MAINTAIN
    target_weight_kg: Optional[float] = Field(None, ge=30, le=300)

    manual_targets: bool = False
    target_calories: Optional[int] = Field(None, ge=800, le=10000)
    target_protein_g: Optional[float] = Field(None, ge=0, le=1000)
    target_fat_g: Optional[float] = Field(None, ge=0, le=1000)
    target_carbs_g: Optional[float] = Field(None, ge=0, le=1500)
    target_fiber_g: Optional[float] = Field(None, gt=0, le=200)
    target_sugar_g: Optional[float] = Field(None, gt=0, le=300)
    target_sodium_mg: Optional[float] = Field(None, gt=0, le=10000)

    @model_validator(mode="after")
    def _require_the_right_inputs(self):
        if self.manual_targets:
            missing = [
                name
                for name in (
                    "target_calories",
                    "target_protein_g",
                    "target_fat_g",
                    "target_carbs_g",
                )
                if getattr(self, name) is None
            ]
            if missing:
                raise ValueError(
                    "Укажите калории, белки, жиры и углеводы для своей нормы"
                )
            protein = float(self.target_protein_g or 0)
            fat = float(self.target_fat_g or 0)
            carbs = float(self.target_carbs_g or 0)
            if protein <= 0 or fat <= 0 or carbs <= 0:
                raise ValueError("Белки, жиры и углеводы должны быть больше нуля")
            macro_kcal = protein * 4 + fat * 9 + carbs * 4
            target = float(self.target_calories or 0)
            tolerance = max(100.0, target * 0.20)
            if abs(macro_kcal - target) > tolerance:
                raise ValueError(
                    "Сумма БЖУ не сходится с целевой калорийностью (допуск 20%)"
                )
        elif any(
            value is None
            for value in (self.gender, self.age, self.height_cm, self.weight_kg)
        ):
            raise ValueError("Заполните пол, возраст, рост и вес")
        return self


class MacroTargetsResponse(BaseModel):
    # BMR/TDEE are absent when a manual target was saved without body inputs.
    bmr: Optional[int] = None
    tdee: Optional[int] = None
    calories: int
    protein_g: float
    fat_g: float
    carbs_g: float


class UserResponse(UserBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    role: UserRole
    is_active: bool
    is_admin: bool = False
    is_premium: bool = False
    # Plain strings, not the enum: a persona key that is no longer known must
    # still serialise instead of turning /users/me into a 500.
    ai_persona: Optional[str] = None
    ai_persona_custom_text: Optional[str] = None
    ai_address_style: Optional[str] = None
    ai_response_length: Optional[str] = None
    ai_humor_enabled: Optional[bool] = None
    ai_tone_kindness: Optional[int] = None
    ai_tone_directness: Optional[int] = None
    ai_tone_humor: Optional[int] = None
    ai_tone_sarcasm: Optional[int] = None
    meal_ai_daily_count: int = 0
    last_meal_ai_date: Optional[date] = None
    last_workout_ai_analysis_at: Optional[datetime] = None
    last_nutrition_ai_analysis_at: Optional[datetime] = None
    last_workout_program_at: Optional[datetime] = None
    created_workouts_count: int = 0
    created_at: datetime
    updated_at: datetime


class UsageLimitEntry(BaseModel):
    code: str
    used: int
    limit: Optional[int] = None
    remaining: Optional[int] = None
    percent_used: int = 0
    allowed: bool = True
    message: str
    resets_at: Optional[datetime] = None


class UsageLimits(BaseModel):
    meal_ai: UsageLimitEntry
    workout_ai: UsageLimitEntry
    nutrition_ai: UsageLimitEntry
    program_ai: UsageLimitEntry
    combined_ai: UsageLimitEntry


class UsageResponse(BaseModel):
    is_premium: bool
    plan: str
    meal_ai_daily_count: int
    last_meal_ai_date: Optional[date] = None
    created_workouts_count: int
    limits: UsageLimits


class UserMe(UserResponse):
    telegram_linked: bool = False
    email_is_placeholder: bool = False


class AdminUserItem(BaseModel):
    id: int
    email: TestEmailStr
    full_name: Optional[str] = None
    role: UserRole
    is_active: bool
    is_admin: bool
    is_premium: bool
    premium_expires_at: Optional[datetime] = None
    meal_ai_daily_count: int = 0
    created_workouts_count: int = 0
    last_seen_at: Optional[datetime] = None
    total_meals_count: int = 0
    completed_workouts_count: int = 0
    total_ai_requests: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AdminUserListResponse(BaseModel):
    items: List[AdminUserItem]
    total: int
    page: int
    page_size: int


class AdminStatusUpdate(BaseModel):
    is_active: Optional[bool] = None
    is_admin: Optional[bool] = None


class AdminPremiumUpdate(BaseModel):
    """Premium management action: "grant_7", "grant_30", "revoke",
    an explicit duration via `days`, or a custom date range via
    `start_date`/`end_date`."""

    action: str
    days: Optional[int] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None

    @model_validator(mode="after")
    def validate_date_range(self) -> "AdminPremiumUpdate":
        if self.start_date is not None and self.end_date is not None:
            if self.start_date > self.end_date:
                raise ValueError("start_date must not be after end_date")
        return self


class AdminQuotaResetResponse(BaseModel):
    id: int
    email: TestEmailStr
    meal_ai_daily_count: int = 0
    last_meal_ai_date: Optional[date] = None
    last_workout_ai_analysis_at: Optional[datetime] = None
    last_nutrition_ai_analysis_at: Optional[datetime] = None


class AdminUserDetail(BaseModel):
    id: int
    email: TestEmailStr
    full_name: Optional[str] = None
    role: UserRole
    is_active: bool
    is_admin: bool
    is_premium: bool
    premium_expires_at: Optional[datetime] = None
    meal_ai_daily_count: int = 0
    last_meal_ai_date: Optional[date] = None
    last_workout_ai_analysis_at: Optional[datetime] = None
    last_nutrition_ai_analysis_at: Optional[datetime] = None
    created_workouts_count: int = 0
    last_seen_at: Optional[datetime] = None
    total_meals_count: int = 0
    completed_workouts_count: int = 0
    total_ai_requests: int = 0
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AdminDailyPoint(BaseModel):
    """One day of the admin trend series.

    `engaged_users` is the number of distinct users who either logged a meal or
    started a workout that day. It is the closest thing to a historical DAU the
    current schema can produce: `users.last_seen_at` only stores the latest
    visit, not a per-day log.
    """

    date: date
    new_users: int = 0
    meals: int = 0
    workouts: int = 0
    completed_workouts: int = 0
    ai_failures: int = 0
    feedback: int = 0
    engaged_users: int = 0


class AdminTopExercise(BaseModel):
    name: str
    sessions: int


class AdminCountBucket(BaseModel):
    key: str
    count: int


class AdminStats(BaseModel):
    total_users: int
    active_users: int
    blocked_users: int = 0
    new_users_today: int = 0
    new_users_7d: int = 0
    new_users_30d: int = 0
    active_users_today: int = 0
    active_users_7d: int = 0
    active_users_30d: int = 0
    premium_users: int = 0
    premium_expiring_7d: int = 0
    premium_conversion: float = 0
    total_workouts: int
    active_today: int = 0
    completed_workouts: int = 0
    completed_workouts_today: int = 0
    completed_workouts_7d: int = 0
    active_workouts: int = 0
    workout_completion_rate: float = 0
    avg_workout_duration_seconds: int = 0
    total_meals: int
    meals_today: int = 0
    meals_7d: int = 0
    failed_meals: int = 0
    pending_meals: int = 0
    ai_error_rate: float
    ai_success_rate: float = 0
    avg_meal_quality: float = 0
    total_ai_requests: int = 0
    feedback_total: int = 0
    feedback_new: int = 0
    feedback_unresolved: int = 0
    feedback_pro_requests: int = 0
    # AI telemetry highlights (from ai_call_logs) and error log count.
    meal_top_model: Optional[str] = None
    meal_avg_wait_seconds: float = 0
    ai_calls_today: int = 0
    errors_today: int = 0
    errors_total: int = 0
    series: List[AdminDailyPoint] = Field(default_factory=list)


class AdminAnalytics(BaseModel):
    """Deeper metrics for the analytics tab.

    Everything here is aggregated from the existing tables; no event log or
    migration is required. `series` carries the same daily buckets as the
    dashboard so the two views never disagree about a date.
    """

    period_days: int
    generated_at: UtcDateTime
    series: List[AdminDailyPoint]
    users_with_meals: int = 0
    users_with_workouts: int = 0
    avg_meals_per_user: float = 0
    avg_workouts_per_user: float = 0
    avg_workout_duration_seconds: int = 0
    workout_completion_rate: float = 0
    ai_success_rate: float = 0
    avg_meal_quality: float = 0
    quota_users_at_limit: int = 0
    top_exercises: List[AdminTopExercise] = Field(default_factory=list)
    feedback_by_category: List[AdminCountBucket] = Field(default_factory=list)
    feedback_by_status: List[AdminCountBucket] = Field(default_factory=list)


class FeatureFlags(BaseModel):
    """Global presentation flags exposed to clients and the admin panel."""

    new_year_enabled: bool = True
    food_clarification_enabled: bool = False
    food_habits_enabled: bool = False
    food_completeness_enabled: bool = False
    food_insights_enabled: bool = False


class NewYearFeatureUpdate(BaseModel):
    enabled: bool


class FeatureFlagUpdate(BaseModel):
    enabled: bool


# Feedback schemas
class FeedbackCategory(str, Enum):
    PRO_REQUEST = "pro_request"
    BUG = "bug"
    QUESTION = "question"


class FeedbackStatus(str, Enum):
    NEW = "new"
    RESOLVED = "resolved"


class FeedbackResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    # Stored verbatim from a guest submission. A stricter output type would
    # turn a merely unusual address that passed the input check into a 500
    # *after* the ticket was already committed.
    email: str
    category: FeedbackCategory
    message: str
    images: Optional[List[str]] = None
    status: FeedbackStatus
    created_at: UtcDateTime


class AdminFeedbackItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    # Plain str, not TestEmailStr: guest submissions are stored verbatim and an
    # admin listing must never 500 because one row predates server-side email
    # validation.
    email: str
    category: FeedbackCategory
    message: str
    images: Optional[List[str]] = None
    status: FeedbackStatus
    user_id: Optional[int] = None
    user_email: Optional[str] = None
    created_at: UtcDateTime


class AdminFeedbackListResponse(BaseModel):
    items: List[AdminFeedbackItem]
    total: int
    page: int
    page_size: int


class AdminFeedbackUpdate(BaseModel):
    status: Optional[FeedbackStatus] = None
    grant_pro: Optional[bool] = None


class AdminFeedbackReply(BaseModel):
    reply_text: str = Field(min_length=1, max_length=5000)


# ===== Admin AI telemetry =====
class AdminAITaskMetric(BaseModel):
    """Per-task AI health: which model answers, how often and how fast.

    ``calls`` counts completed cascade walks (one final attempt row each),
    ``attempts`` counts every upstream model request including fallbacks.
    ``avg_total_ms`` is the end-to-end wait of a cascade walk (the number the
    user feels); ``avg_attempt_ms`` is the average single model response.
    """

    task: str
    calls: int = 0
    successes: int = 0
    failures: int = 0
    attempts: int = 0
    success_rate: float = 0
    avg_total_ms: int = 0
    avg_attempt_ms: int = 0
    top_model: Optional[str] = None
    top_model_share: float = 0


class AdminAIModelMetric(BaseModel):
    model: str
    provider: str = "gemini"
    attempts: int = 0
    successes: int = 0
    failures: int = 0
    success_rate: float = 0
    avg_ms: int = 0
    # Share of all successful model answers in the period.
    share: float = 0
    # Attempts per task key, e.g. {"meal": 12, "daily_summary": 3}.
    tasks: Dict[str, int] = Field(default_factory=dict)
    last_used_at: Optional[UtcDateTime] = None


class AdminAIDailyPoint(BaseModel):
    date: date
    calls: int = 0
    failures: int = 0
    avg_wait_ms: int = 0


class AdminAIRecentCall(BaseModel):
    id: int
    trace_id: str
    task: str
    model: str
    provider: str = "gemini"
    attempt: int = 1
    success: bool = False
    duration_ms: int = 0
    total_ms: Optional[int] = None
    attempts_count: Optional[int] = None
    error_type: Optional[str] = None
    error_message: Optional[str] = None
    status_code: Optional[int] = None
    created_at: UtcDateTime


class AdminAIMetrics(BaseModel):
    period_days: int
    generated_at: UtcDateTime
    calls: int = 0
    attempts: int = 0
    successes: int = 0
    failures: int = 0
    success_rate: float = 0
    avg_total_ms: int = 0
    avg_attempt_ms: int = 0
    by_task: List[AdminAITaskMetric] = Field(default_factory=list)
    by_model: List[AdminAIModelMetric] = Field(default_factory=list)
    daily: List[AdminAIDailyPoint] = Field(default_factory=list)
    recent: List[AdminAIRecentCall] = Field(default_factory=list)
    # Food-habits product metrics computed from habit_events + meals.
    nutrition_habits: Dict[str, Any] = Field(default_factory=dict)


# ===== Client-reported errors & admin error log =====
class ClientErrorReport(BaseModel):
    """A browser-side error (network, timeout, JS exception) sent for the log."""

    kind: str = Field(default="other", max_length=40)
    message: str = Field(min_length=1, max_length=2000)
    stack: Optional[str] = Field(default=None, max_length=8000)
    path: Optional[str] = Field(default=None, max_length=255)
    url: Optional[str] = Field(default=None, max_length=500)
    method: Optional[str] = Field(default=None, max_length=10)
    status_code: Optional[int] = Field(default=None, ge=0, le=599)
    user_agent: Optional[str] = Field(default=None, max_length=255)
    context: Optional[Dict[str, Any]] = None


class ClientErrorAck(BaseModel):
    ok: bool = True
    id: Optional[int] = None


class AdminErrorItem(BaseModel):
    id: int
    source: str
    level: str = "error"
    kind: str
    message: str
    details: Optional[str] = None
    fingerprint: str
    path: Optional[str] = None
    method: Optional[str] = None
    status_code: Optional[int] = None
    user_id: Optional[int] = None
    user_email: Optional[str] = None
    user_agent: Optional[str] = None
    # How many rows share this fingerprint in the whole log.
    occurrences: int = 1
    created_at: UtcDateTime


class AdminErrorListResponse(BaseModel):
    items: List[AdminErrorItem]
    total: int
    page: int
    page_size: int
    by_source: List[AdminCountBucket] = Field(default_factory=list)
    by_kind: List[AdminCountBucket] = Field(default_factory=list)
    last_24h: int = 0
    total_all: int = 0


class AdminDeleteResponse(BaseModel):
    deleted: int = 0


class AnthropometricsResponse(BaseModel):
    user: UserMe
    targets: MacroTargetsResponse


# Nutrition schemas
class MealBase(BaseModel):
    eaten_at: datetime
    notes: Optional[str] = None


class MealCreate(MealBase):
    meal_type: Optional[str] = Field(None, max_length=16)


class MealClarificationOption(BaseModel):
    """One answer option of a clarifying question.

    The last option ("Не знаю" / unknown) is always appended by the server so
    the UI does not depend on the model remembering to include it.
    """

    id: str
    label: str
    attributes: Dict[str, Any] = Field(default_factory=dict)
    estimate: Optional[Dict[str, float]] = None
    is_unknown: bool = False


class MealClarification(BaseModel):
    """Public clarification state attached to a meal card."""

    state: str
    question: str
    options: List[MealClarificationOption] = Field(default_factory=list)
    assumed_option: str
    assumption_label: Optional[str] = None
    habit_used: bool = False
    impact: Optional[Dict[str, float]] = None
    answer: Optional[Dict[str, Any]] = None


class MealClarifyRequest(BaseModel):
    option_id: str = Field(min_length=1, max_length=32)
    text: Optional[str] = Field(None, max_length=200)


class DayCompleteness(BaseModel):
    """Whether a local calendar day looks fully logged (hypothesis, not a fact)."""

    status: str
    suspected: bool = False
    reasons: List[str] = Field(default_factory=list)
    meals_count: int = 0
    typical_meals: Optional[float] = None
    calories: float = 0.0
    typical_calories: Optional[float] = None
    reference_calories: Optional[float] = None
    hint: Optional[str] = None


class DayCompletenessUpdate(BaseModel):
    status: Literal["complete_confirmed", "partial_confirmed"]


class FoodHabitAttribute(BaseModel):
    key: str
    label: str
    value: Any
    confirmations: int = 0
    last_confirmed_at: Optional[datetime] = None
    source: Optional[str] = None


class FoodHabitItem(BaseModel):
    dish_key: str
    display_name: str
    seen_count: int = 0
    effective_score: float = 0.0
    last_seen_at: Optional[datetime] = None
    attributes: List[FoodHabitAttribute] = Field(default_factory=list)
    typical: Dict[str, Optional[float]] = Field(default_factory=dict)


class HabitInsightResponse(BaseModel):
    id: int
    pattern_key: str
    kind: str
    status: str
    text: str
    swap_text: Optional[str] = None
    evidence: Dict[str, Any] = Field(default_factory=dict)
    created_at: date


class FoodHabitsResponse(BaseModel):
    enabled: bool = True
    habits: List[FoodHabitItem] = Field(default_factory=list)
    active_insight: Optional[HabitInsightResponse] = None
    # The most recently resolved insight (acted / dismissed / snoozed / expired)
    # so the habits card can stay on screen with the last advice and the
    # user's reaction instead of vanishing after one tap.
    last_insight: Optional[HabitInsightResponse] = None
    # Earliest local date a new insight could be delivered under the global
    # one-per-day / weekly limits. None when an insight is already active or
    # there is no history to pace against.
    next_insight_at: Optional[date] = None
    refresh_scheduled: bool = False
    completeness_week: Optional[Dict[str, Any]] = None


class InsightReactionRequest(BaseModel):
    reaction: Literal["acted", "dismissed", "snoozed"]


class MealUpdate(BaseModel):
    # JSON allows the NaN/Infinity literals. PostgreSQL stores them in FLOAT,
    # and Starlette refuses to serialize them back, so one PATCH used to poison
    # the meal and every daily summary containing it with a persistent 500.
    model_config = ConfigDict(allow_inf_nan=False)

    calories: Optional[float] = Field(None, ge=0, le=10000)
    protein_g: Optional[float] = Field(None, ge=0, le=1000)
    fat_g: Optional[float] = Field(None, ge=0, le=1000)
    carbs_g: Optional[float] = Field(None, ge=0, le=1500)
    fiber_g: Optional[float] = Field(None, ge=0, le=500)
    sugar_g: Optional[float] = Field(None, ge=0, le=1000)
    sodium_mg: Optional[float] = Field(None, ge=0, le=50000)
    dish_name: Optional[str] = Field(None, max_length=255)
    tags: Optional[List[str]] = None
    notes: Optional[str] = None
    eaten_at: Optional[datetime] = None
    quality_score: Optional[float] = Field(None, ge=0, le=10)
    quality_reason: Optional[str] = None
    ai_insight: Optional[str] = None


class MealComponent(BaseModel):
    name: str
    kcal: float
    dominant: Literal["protein", "fat", "carbs", "mixed"] = "mixed"


class MealPhotoFocus(BaseModel):
    x: float
    y: float
    width: float
    height: float


class MealResponse(MealBase):
    model_config = ConfigDict(from_attributes=True)

    # Overrides the inherited field so the wire format always carries an offset.
    eaten_at: UtcDateTime

    id: int
    user_id: int
    photo_path: Optional[str] = None
    photo_thumbnail_path: Optional[str] = None
    calories: Optional[float] = None
    protein_g: Optional[float] = None
    fat_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fiber_g: Optional[float] = None
    sugar_g: Optional[float] = None
    sodium_mg: Optional[float] = None
    dish_name: Optional[str] = None
    tags: Optional[List[str]] = None
    meal_type: Optional[str] = None
    clarification: Optional[MealClarification] = None
    status: MealStatus
    error_message: Optional[str] = None
    quality_score: Optional[float] = None
    quality_reason: Optional[str] = None
    ai_insight: Optional[str] = None
    ai_summary: Optional[str] = None
    ai_description: Optional[str] = None
    ai_recommendation: Optional[str] = None
    ai_components: Optional[List[MealComponent]] = None
    photo_focus: Optional[MealPhotoFocus] = None
    ai_prompt_version: Optional[str] = None
    ai_persona: Optional[str] = None
    created_at: UtcDateTime
    updated_at: UtcDateTime


class MealListResponse(BaseModel):
    meals: List[MealResponse]
    total: int
    date: UtcDateTime

    # Aggregated nutrition for the day
    total_calories: float = 0
    total_protein_g: float = 0
    total_fat_g: float = 0
    total_carbs_g: float = 0
    total_fiber_g: float = 0
    total_sugar_g: float = 0
    total_sodium_mg: float = 0

    # Daily targets from the user profile
    target_calories: Optional[float] = None
    target_protein_g: Optional[float] = None
    target_fat_g: Optional[float] = None
    target_carbs_g: Optional[float] = None
    # Reference limits beyond KBZhU. Fibre and free sugars are derived from the
    # calorie target and stay None when the profile has none; sodium always has
    # the public-health default.
    target_fiber_g: Optional[float] = None
    target_sugar_g: Optional[float] = None
    target_sodium_mg: Optional[float] = None
    # Only present for single-day responses when the completeness feature is on.
    day_completeness: Optional[DayCompleteness] = None


class PhotoUploadResponse(BaseModel):
    meal_id: int
    status: MealStatus
    message: str


class DailySummaryTotals(BaseModel):
    """A day's KBZhU as the database summed it.

    These are arithmetic, not text: the recap is only allowed to speak about the
    day, never to state its figures, so the numbers the user sees are read from
    here. `meals_count` counts analysed meals, which is why it can be 0 while the
    day still has calendar days on either side of it.
    """

    meals_count: int = 0
    calories: float = 0
    protein_g: float = 0
    fat_g: float = 0
    carbs_g: float = 0
    fiber_g: float = 0
    sugar_g: float = 0
    sodium_mg: float = 0


class DailySummaryResponse(BaseModel):
    """One day's AI recap, or the reason there is none.

    `available` is the flag the card renders on: a missing recap is an empty
    state with a reason, not an error, so the nutrition screen keeps its layout
    whatever the upstream did. `regenerated` is set when a stored recap was
    rewritten in place by the manual `force` trigger. `totals` is present on every
    answer, recap or not, so a client never has to add the day up itself.
    """

    date: date
    summary_text: Optional[str] = None
    overall_score: Optional[float] = None
    ai_persona: Optional[str] = None
    # Structured verdict sections the card renders as tone-coded lists. Empty on
    # recaps written before the sections existed, which the card treats as "prose
    # only" instead of showing empty headings.
    strengths: List[str] = Field(default_factory=list)
    attention: List[str] = Field(default_factory=list)
    risks: List[str] = Field(default_factory=list)
    next_step: Optional[str] = None
    # Prompt contract the stored recap was written with, and whether it lags
    # behind the current one. Outdated recaps may be regenerated once from the
    # card even if they already carry the structured fields.
    prompt_version: Optional[str] = None
    prompt_outdated: bool = False
    totals: Optional[DailySummaryTotals] = None
    available: bool = False
    generated: bool = False
    regenerated: bool = False
    # True while the background recap is still being generated; explicit so the
    # client never has to match the localized reason string.
    generating: bool = False
    reason: Optional[str] = None


# Workout schemas
class WorkoutTemplateExerciseBase(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    name: str = Field(max_length=255)
    catalog_id: Optional[int] = Field(None, gt=0)
    order: int = 0
    target_sets: int = Field(default=3, ge=1, le=20)
    target_reps: Optional[int] = Field(default=10, ge=1, le=200)
    target_weight_kg: Optional[float] = Field(None, ge=0, le=1000)
    target_duration_seconds: Optional[int] = Field(None, ge=0, le=86_400)
    target_distance_m: Optional[float] = Field(None, ge=0, le=1_000_000)
    exercise_type: str = Field(default="weight_reps", max_length=32)
    rest_seconds: int = Field(default=90, ge=0, le=1800)
    superset_group: Optional[str] = Field(None, max_length=8)
    notes: Optional[str] = None


class WorkoutTemplateExerciseCreate(WorkoutTemplateExerciseBase):
    pass


class WorkoutTemplateExerciseUpdate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    name: Optional[str] = Field(None, max_length=255)
    catalog_id: Optional[int] = Field(None, gt=0)
    order: Optional[int] = None
    target_sets: Optional[int] = Field(None, ge=1, le=20)
    target_reps: Optional[int] = Field(None, ge=1, le=200)
    target_weight_kg: Optional[float] = Field(None, ge=0, le=1000)
    target_duration_seconds: Optional[int] = Field(None, ge=0, le=86_400)
    target_distance_m: Optional[float] = Field(None, ge=0, le=1_000_000)
    exercise_type: Optional[str] = Field(None, max_length=32)
    rest_seconds: Optional[int] = Field(None, ge=0, le=1800)
    superset_group: Optional[str] = Field(None, max_length=8)
    notes: Optional[str] = None


class WorkoutTemplateExerciseResponse(WorkoutTemplateExerciseBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    template_id: int


class WorkoutTemplateBase(BaseModel):
    name: str = Field(max_length=255)
    description: Optional[str] = None
    is_default: bool = False


class WorkoutTemplateCreate(WorkoutTemplateBase):
    exercises: List[WorkoutTemplateExerciseCreate] = []
    # Provenance survives duplication: a copy of an AI day stays marked as AI.
    source: Literal["manual", "ai"] = "manual"


class WorkoutTemplateUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    description: Optional[str] = None
    is_default: Optional[bool] = None
    exercises: Optional[List[WorkoutTemplateExerciseCreate]] = None


class WorkoutTemplateResponse(WorkoutTemplateBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    source: str = "manual"
    program_id: Optional[int] = None
    program_day_index: Optional[int] = None
    exercises: List[WorkoutTemplateExerciseResponse] = []
    created_at: datetime
    updated_at: datetime


class WorkoutSetBase(BaseModel):
    # See MealUpdate: NaN/Infinity must be rejected at the boundary.
    model_config = ConfigDict(allow_inf_nan=False)

    set_number: int = Field(ge=1)
    weight_kg: Optional[float] = Field(None, ge=0, le=1000)
    # Nullable because duration-based sets have no repetitions. A completed
    # weight set still has to provide reps; that rule lives in the service,
    # which knows the exercise type.
    reps: Optional[int] = Field(None, ge=0, le=500)
    rpe: Optional[float] = Field(None, ge=1, le=10)
    is_completed: bool = False
    set_type: str = Field(default="normal", max_length=16)
    # Rest target for this set (what the plan asked for) and rest measured after
    # it (what the user actually took). Two fields, because the gap between them
    # is the only thing a rest timer can tell us.
    rest_seconds: Optional[int] = Field(None, ge=0)
    rest_time_seconds: Optional[int] = Field(None, ge=0)
    duration_seconds: Optional[int] = Field(None, ge=0, le=86_400)
    distance_m: Optional[float] = Field(None, ge=0, le=1_000_000)
    incline_percent: Optional[float] = Field(None, ge=0, le=30)
    resistance_level: Optional[int] = Field(None, ge=0, le=50)
    calories: Optional[int] = Field(None, ge=0, le=10_000)
    avg_heart_rate: Optional[int] = Field(None, ge=30, le=250)


class WorkoutSetCreate(WorkoutSetBase):
    pass


class WorkoutSetItem(WorkoutSetCreate):
    """A set inside a session update: an existing id or a new set without one.

    The update payload used ``WorkoutSetCreate`` here, which has no ``id``
    field, while the service read ``set_data.id``. Any request that carried
    sets therefore failed with AttributeError instead of updating them.
    """

    id: Optional[int] = Field(None, gt=0)


class WorkoutSetUpdate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    weight_kg: Optional[float] = Field(None, ge=0, le=1000)
    reps: Optional[int] = Field(None, ge=1, le=500)
    rpe: Optional[float] = Field(None, ge=1, le=10)
    is_completed: Optional[bool] = None
    set_type: Optional[str] = Field(None, max_length=16)
    rest_seconds: Optional[int] = Field(None, ge=0)
    rest_time_seconds: Optional[int] = Field(None, ge=0)
    duration_seconds: Optional[int] = Field(None, ge=0, le=86_400)
    distance_m: Optional[float] = Field(None, ge=0, le=1_000_000)
    incline_percent: Optional[float] = Field(None, ge=0, le=30)
    resistance_level: Optional[int] = Field(None, ge=0, le=50)
    calories: Optional[int] = Field(None, ge=0, le=10_000)
    avg_heart_rate: Optional[int] = Field(None, ge=30, le=250)


class WorkoutSetResponse(WorkoutSetBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    exercise_id: int
    completed_at: Optional[datetime] = None
    created_at: datetime


class CreateSetRequest(BaseModel):
    """Create a single set on an existing session exercise."""

    model_config = ConfigDict(allow_inf_nan=False)

    exercise_id: int = Field(gt=0)
    set_number: Optional[int] = Field(None, ge=1)
    set_type: str = Field(default="normal", max_length=16)
    weight_kg: Optional[float] = Field(None, ge=0, le=1000)
    reps: Optional[int] = Field(None, ge=1, le=500)
    rpe: Optional[float] = Field(None, ge=1, le=10)
    rest_seconds: Optional[int] = Field(None, ge=0)
    duration_seconds: Optional[int] = Field(None, ge=0, le=86_400)
    distance_m: Optional[float] = Field(None, ge=0, le=1_000_000)
    incline_percent: Optional[float] = Field(None, ge=0, le=30)
    resistance_level: Optional[int] = Field(None, ge=0, le=50)
    calories: Optional[int] = Field(None, ge=0, le=10_000)
    avg_heart_rate: Optional[int] = Field(None, ge=30, le=250)


class AddExerciseToSessionRequest(BaseModel):
    """Add an exercise from the catalog to an in-progress session."""

    exercise_id: int = Field(gt=0)
    target_sets: Optional[int] = Field(None, ge=1)
    default_reps: Optional[int] = Field(None, ge=1)
    default_rest_seconds: Optional[int] = Field(None, ge=0)
    superset_group: Optional[str] = Field(None, max_length=8)
    target_duration_seconds: Optional[int] = Field(None, ge=0, le=86_400)
    target_distance_m: Optional[float] = Field(None, ge=0, le=1_000_000)
    exercise_type: Optional[str] = Field(None, max_length=32)


class ReplaceExerciseRequest(BaseModel):
    """Replace an active session exercise with another catalog row."""

    catalog_id: int = Field(gt=0)
    client_request_id: Optional[str] = Field(None, max_length=64)
    # Explicit mode for hybrid rows (e.g. a rowing machine logged as strength).
    exercise_type: Optional[str] = Field(None, max_length=32)


class WorkoutSessionExerciseBase(BaseModel):
    name: str = Field(max_length=255)
    # The server snapshots targets from this catalog row; client-sent targets
    # are never trusted or accepted on session payloads.
    catalog_id: Optional[int] = Field(None, gt=0)
    order: int = 0
    notes: Optional[str] = None
    exercise_type: str = Field(default="weight_reps", max_length=32)
    equipment: Optional[str] = Field(None, max_length=50)
    rest_seconds: Optional[int] = Field(None, ge=0, le=600)
    superset_group: Optional[str] = Field(None, max_length=8)


class WorkoutSessionExerciseCreate(WorkoutSessionExerciseBase):
    sets: List[WorkoutSetCreate] = []


class WorkoutSessionExerciseUpdate(BaseModel):
    id: Optional[int] = None
    name: Optional[str] = Field(None, max_length=255)
    catalog_id: Optional[int] = Field(None, gt=0)
    order: Optional[int] = None
    notes: Optional[str] = None
    exercise_type: Optional[str] = Field(None, max_length=32)
    equipment: Optional[str] = Field(None, max_length=50)
    rest_seconds: Optional[int] = Field(None, ge=0, le=600)
    superset_group: Optional[str] = Field(None, max_length=8)
    sets: Optional[List[WorkoutSetItem]] = None


class WorkoutSessionExerciseResponse(WorkoutSessionExerciseBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: int
    muscle_targets_json: Optional[str] = None
    muscle_targets: List[dict] = Field(default_factory=list)
    substituted_for_id: Optional[int] = None
    sets: List[WorkoutSetResponse] = []


class WorkoutSessionBase(BaseModel):
    name: str = Field(max_length=255)
    template_id: Optional[int] = None
    notes: Optional[str] = None


class WorkoutSessionCreate(WorkoutSessionBase):
    exercises: List[WorkoutSessionExerciseCreate] = []


class OfflineSessionSyncRequest(WorkoutSessionBase):
    """Full session data from an offline-completed workout."""
    # Stable client-generated id so retrying the same offline completion is
    # idempotent on the server instead of creating duplicate workouts.
    client_session_id: Optional[str] = Field(None, max_length=64)
    started_at: datetime
    completed_at: datetime
    # 24 hours is already implausible for one workout; without an upper bound
    # a single replay inflated every "total hours" statistic.
    duration_seconds: int = Field(ge=0, le=86_400)
    exercises: List[WorkoutSessionExerciseCreate] = Field(default_factory=list, max_length=200)


class WorkoutSessionUpdate(BaseModel):
    """Editable session fields.

    ``status`` is deliberately absent: closing, cancelling and starting have
    dedicated endpoints with their own side effects. Allowing the raw field let
    a client set ``active`` on a finished session (the invariant "one active
    workout" then broke) or ``completed`` without a completion timestamp.
    """

    name: Optional[str] = Field(None, max_length=255)
    notes: Optional[str] = None
    exercises: Optional[List[WorkoutSessionExerciseUpdate]] = None


class WorkoutSessionResponse(WorkoutSessionBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    program_id: Optional[int] = None
    program_day_index: Optional[int] = None
    status: WorkoutSessionStatus
    started_at: datetime
    completed_at: Optional[datetime] = None
    duration_seconds: Optional[int] = None
    exercises: List[WorkoutSessionExerciseResponse] = []
    # Read from the model's property rather than the columns: the history list
    # renders one row per session and only needs to know which ones carry a
    # verdict, not the verdict itself.
    has_ai_analysis: bool = False
    # AI plan fields: stored when the session was started with `with_ai_plan=true`.
    ai_plan_json: Optional[str] = None
    ai_plan_status: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class WorkoutHistoryResponse(BaseModel):
    sessions: List[WorkoutSessionResponse]
    total: int


class WorkoutHistoryStatsResponse(BaseModel):
    total_workouts: int
    total_tonnage_kg: int
    total_duration_seconds: int
    avg_duration_seconds: int
    total_sets: int
    completed_sets: int
    working_reps: int = 0
    # Cardio is reported next to tonnage, never inside it.
    total_cardio_seconds: int = 0
    total_distance_m: float = 0.0
    active_days: int = 0
    best_set: Optional[dict] = None
    activity: List[dict] = Field(default_factory=list)


# Exercise catalog schemas
class WorkoutGoal(str, Enum):
    STRENGTH = "strength"
    HYPERTROPHY = "hypertrophy"
    ENDURANCE = "endurance"


class ExerciseMuscleTargetIn(BaseModel):
    muscle_group: Optional[str] = Field(None, max_length=50)
    region: Optional[str] = Field(None, max_length=64)
    role: Literal["primary", "secondary"] = "primary"

    @model_validator(mode="after")
    def validate_target(self):
        registry = _muscle_map()
        if self.region:
            region = registry.normalize_region_key(self.region)
            entry = registry.MUSCLE_REGIONS.get(region)
            if entry is None:
                raise ValueError(f"Неизвестный регион мышцы: {self.region}")
            if self.muscle_group and self.muscle_group != entry["group"]:
                raise ValueError("Регион не принадлежит указанной группе мышц")
            self.region = region
            self.muscle_group = entry["group"]
        else:
            if not self.muscle_group or not registry.is_body_group(self.muscle_group):
                raise ValueError("Укажите регион или известную группу мышц тела")
        return self


class ExerciseMuscleTargetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    muscle_group: str
    region: Optional[str] = None
    role: str


class ExerciseModeResponse(BaseModel):
    """One selectable load mode of a catalog exercise (strength / cardio)."""

    exercise_type: str
    label: str
    muscle_targets: List[ExerciseMuscleTargetResponse] = Field(default_factory=list)


def _validate_target_list(targets: List[ExerciseMuscleTargetIn], *, muscle_group: Optional[str] = None) -> None:
    """Duplicate and minimum-role checks shared by create/update schemas."""
    seen = set()
    for target in targets:
        key = ("region", target.region) if target.region else ("group", target.muscle_group)
        if key in seen:
            raise ValueError("Повторяющаяся цель мышцы")
        seen.add(key)

    if not targets:
        return
    if muscle_group == "cardio":
        raise ValueError("Для кардио цели мышц не задаются")
    if not any(target.role == "primary" for target in targets):
        raise ValueError("Нужна хотя бы одна основная цель мышцы")
    if muscle_group == "full_body":
        groups = {target.muscle_group for target in targets}
        if len(groups) < 2:
            raise ValueError("Для полного тела нужны цели минимум в двух группах мышц")
    body_groups = _muscle_map().BODY_MUSCLE_GROUPS
    for target in targets:
        if target.muscle_group not in body_groups:
            raise ValueError("Цель должна относиться к группе мышц тела")


class ExerciseCatalogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: Optional[int] = None
    name: str
    muscle_group: str
    equipment: str
    is_compound: bool
    exercise_type: str
    description: Optional[str] = None
    muscle_targets: List[ExerciseMuscleTargetResponse] = Field(default_factory=list)
    # Every load mode this row supports. A rowing machine lists both its
    # cardio type and weight_reps; an ordinary row lists only its own type.
    exercise_types: List[str] = Field(default_factory=list)
    load_modes: List[ExerciseModeResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def populate_load_modes(self):
        from app.services import exercise_modes

        self.exercise_types = list(exercise_modes.available_exercise_types(self))
        if not self.load_modes:
            self.load_modes = [
                ExerciseModeResponse(**mode)
                for mode in exercise_modes.load_modes_for_row(self)
            ]
        return self


class ExerciseCatalogCreate(BaseModel):
    name: str = Field(max_length=255)
    muscle_group: str = Field(max_length=50)
    equipment: str = Field(max_length=50)
    is_compound: bool = True
    exercise_type: str = Field(default="weight_reps", max_length=32)
    description: Optional[str] = None
    targets: List[ExerciseMuscleTargetIn] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_targets(self):
        _validate_target_list(self.targets, muscle_group=self.muscle_group)
        return self


class ExerciseCatalogUpdate(BaseModel):
    name: Optional[str] = Field(None, max_length=255)
    muscle_group: Optional[str] = Field(None, max_length=50)
    equipment: Optional[str] = Field(None, max_length=50)
    is_compound: Optional[bool] = None
    exercise_type: Optional[str] = Field(None, max_length=32)
    description: Optional[str] = None
    targets: Optional[List[ExerciseMuscleTargetIn]] = None

    @model_validator(mode="after")
    def validate_targets(self):
        if self.targets is not None:
            _validate_target_list(self.targets, muscle_group=self.muscle_group)
        return self


class BuildWorkoutSessionRequest(BaseModel):
    name: str = Field(max_length=255)
    exercise_ids: List[int] = Field(min_length=1)
    default_sets: int = Field(default=3, ge=1)
    default_reps: int = Field(default=10, ge=1)
    default_rest_seconds: int = Field(default=90, ge=0)
    notes: Optional[str] = None


class QuickStartWorkoutRequest(BaseModel):
    goal: WorkoutGoal = Field(default=WorkoutGoal.STRENGTH)
    with_ai_plan: bool = False
    reduce: bool = Field(
        default=False,
        description="Ask for the lighter half of the catalogue picks (strength variant)",
    )


class TemplateStartRequest(BaseModel):
    """Optional flags for starting a session from a template."""

    with_ai_plan: bool = False


class QuickStartWorkoutResponse(BaseModel):
    session_id: int


class MuscleMapTargetRange(BaseModel):
    min: float
    max: float


class MuscleMapWindow(BaseModel):
    acute_days: int = 7
    baseline_days: int = 21


class MuscleMapGroup(BaseModel):
    primary_sets_7d: float = 0.0
    secondary_sets_7d: float = 0.0
    stimulus_sets_7d: float = 0.0
    baseline_weekly_stimulus_sets: float = 0.0
    load_level: int = 0
    sessions_7d: int = 0
    min_session_interval_hours: Optional[float] = None
    last_trained_at: Optional[datetime] = None
    fatigue_score: float = 0.0
    recovery_pct: float = 100.0
    recovery_status: str = "no_data"
    regional_coverage: float = 0.0
    volume_status: str = "no_data"
    target_weekly: Optional[MuscleMapTargetRange] = None
    ramp_rate: Optional[float] = None
    mapping_confidence: Optional[str] = None


class MuscleMapRegion(BaseModel):
    group: str
    primary_sets_7d: float = 0.0
    secondary_sets_7d: float = 0.0
    stimulus_sets_7d: float = 0.0
    baseline_weekly_stimulus_sets: float = 0.0
    load_level: int = 0
    target_weekly: Optional[MuscleMapTargetRange] = None
    balance_status: str = "insufficient_data"
    mapping_confidence: Optional[str] = None


class MuscleMapOverall(BaseModel):
    has_data: bool = False
    history_days: float = 0.0
    confidence: str = "low"
    mapping_coverage: float = 0.0
    mapping_confidence: Optional[str] = None
    invalid_events_count: int = 0


class MuscleMapInsight(BaseModel):
    code: str
    severity: str = "info"
    group: Optional[str] = None
    region: Optional[str] = None
    related_region: Optional[str] = None
    metrics: dict = Field(default_factory=dict)


class MuscleMapUnmapped(BaseModel):
    sets: int = 0
    ambiguous_sets: int = 0
    exercises: List[str] = Field(default_factory=list)
    ambiguous_exercises: List[str] = Field(default_factory=list)
    mapping_confidence: Optional[str] = None


class MuscleMapCardioMuscle(BaseModel):
    minutes_7d: float = 0.0
    load_level: int = 0


class MuscleMapCardio(BaseModel):
    minutes_7d: float = 0.0
    seconds_7d: int = 0
    baseline_weekly_minutes: float = 0.0
    load_level: int = 0
    sessions_7d: int = 0
    last_cardio_at: Optional[datetime] = None
    recovery_status: str = "no_data"
    volume_status: str = "below_target"
    target_weekly: MuscleMapTargetRange = Field(
        default_factory=lambda: MuscleMapTargetRange(min=120.0, max=180.0)
    )
    muscles: dict[str, MuscleMapCardioMuscle] = Field(default_factory=dict)


class WorkoutMuscleMapResponse(BaseModel):
    algorithm_version: int = 1
    basis: str = "stimulus_sets"
    generated_at: datetime
    window: MuscleMapWindow
    groups: dict[str, MuscleMapGroup]
    regions: dict[str, MuscleMapRegion]
    cardio: MuscleMapCardio = Field(default_factory=MuscleMapCardio)
    overall: MuscleMapOverall
    insights: List[MuscleMapInsight] = Field(default_factory=list)
    unmapped: MuscleMapUnmapped


# WebSocket schemas
class WSMessageType(str, Enum):
    MEAL_UPDATE = "meal_update"
    MEAL_COMPLETED = "meal_completed"
    MEAL_FAILED = "meal_failed"
    PING = "ping"
    PONG = "pong"
    WORKOUT_PLAN_READY = "workout_plan_ready"
    WORKOUT_PROGRAM_READY = "workout_program_ready"
    DAILY_SUMMARY_READY = "daily_summary_ready"


class WSMessage(BaseModel):
    type: WSMessageType
    payload: dict


class WSMealUpdatePayload(BaseModel):
    meal_id: int
    status: MealStatus
    calories: Optional[float] = None
    protein_g: Optional[float] = None
    fat_g: Optional[float] = None
    carbs_g: Optional[float] = None
    dish_name: Optional[str] = None
    tags: Optional[List[str]] = None
    error_message: Optional[str] = None


# The AI workout coach keeps its contracts in their own module (they answer a
# different question than everything above, and they are the only ones that carry
# a quota block). Imported at the bottom because the module reuses the datetime
# serializer defined at the top of this file.
from app.schemas.ai_workout import (  # noqa: E402
    AIWorkoutLoadBalance,
    AIWorkoutLoadCardio,
    AIWorkoutLoadGroup,
    AIWorkoutMuscleVolume,
    AIWorkoutPreviewExercise,
    AIWorkoutPreviewRequest,
    AIWorkoutPreviewResponse,
    AIWorkoutRecommendation,
    AIWorkoutSummaryRequest,
    AIWorkoutSummaryResponse,
    WorkoutCompletionRequest,
    WorkoutCompletionResponse,
)
from app.schemas.workout_program import (  # noqa: E402
    ProgramDayExerciseResponse,
    ProgramDayResponse,
    ProgramGenerateRequest,
    ProgramGenerateResponse,
    ProgramLimitations,
    ProgramLimitInfo,
    ProgramPreferencesPayload,
    ProgramProgress,
    WorkoutHistoryHints,
    WorkoutPreferencesResponse,
    WorkoutProfileHints,
    WorkoutProgramCreateRequest,
    WorkoutProgramDayCreate,
    WorkoutProgramDayOrderRequest,
    WorkoutProgramResponse,
    WorkoutProgramUpdate,
)

__all__ = [
    "UserRole",
    "MealStatus",
    "WorkoutSessionStatus",
    "Gender",
    "UserGoal",
    "AiPersona",
    "AiAddressStyle",
    "AiResponseLength",
    "Token",
    "TokenPayload",
    "UserRegister",
    "VerificationRequest",
    "VerificationVerify",
    "ResendCodeRequest",
    "PasswordResetConfirm",
    "VerificationResponse",
    "UserBase",
    "UserUpdate",
    "UserResponse",
    "UserMe",
    "AdminUserItem",
    "AdminUserListResponse",
    "AdminStatusUpdate",
    "AdminPremiumUpdate",
    "AdminQuotaResetResponse",
    "AdminUserDetail",
    "AdminStats",
    "AnthropometricsUpdate",
    "MacroTargetsResponse",
    "AnthropometricsResponse",
    "UsageLimitEntry",
    "UsageLimits",
    "UsageResponse",
    "MealBase",
    "MealCreate",
    "MealUpdate",
    "MealResponse",
    "MealListResponse",
    "PhotoUploadResponse",
    "DailySummaryResponse",
    "DailySummaryTotals",
    "WorkoutTemplateExerciseBase",
    "WorkoutTemplateExerciseCreate",
    "WorkoutTemplateExerciseUpdate",
    "WorkoutTemplateExerciseResponse",
    "WorkoutTemplateBase",
    "WorkoutTemplateCreate",
    "WorkoutTemplateUpdate",
    "WorkoutTemplateResponse",
    "WorkoutSetBase",
    "WorkoutSetCreate",
    "WorkoutSetUpdate",
    "WorkoutSetResponse",
    "WorkoutSessionExerciseBase",
    "WorkoutSessionExerciseCreate",
    "WorkoutSessionExerciseUpdate",
    "WorkoutSessionExerciseResponse",
    "WorkoutSessionBase",
    "WorkoutSessionCreate",
    "WorkoutSessionUpdate",
    "WorkoutSessionResponse",
    "WorkoutHistoryResponse",
    "WorkoutHistoryStatsResponse",
    "OfflineSessionSyncRequest",
    "WSMessageType",
    "WSMessage",
    "WSMealUpdatePayload",
    "WorkoutGoal",
    "ExerciseCatalogResponse",
    "ExerciseCatalogCreate",
    "ExerciseCatalogUpdate",
    "BuildWorkoutSessionRequest",
    "QuickStartWorkoutRequest",
    "QuickStartWorkoutResponse",
    "TemplateStartRequest",
    "AIWorkoutPreviewExercise",
    "AIWorkoutPreviewRequest",
    "AIWorkoutPreviewResponse",
    "AIWorkoutSummaryRequest",
    "AIWorkoutSummaryResponse",
    "AIWorkoutMuscleVolume",
    "AIWorkoutRecommendation",
    "AIWorkoutLoadGroup",
    "AIWorkoutLoadCardio",
    "AIWorkoutLoadBalance",
    "WorkoutCompletionRequest",
    "WorkoutCompletionResponse",
    "ProgramDayExerciseResponse",
    "ProgramDayResponse",
    "ProgramGenerateRequest",
    "ProgramGenerateResponse",
    "ProgramLimitations",
    "ProgramLimitInfo",
    "ProgramPreferencesPayload",
    "ProgramProgress",
    "WorkoutHistoryHints",
    "WorkoutPreferencesResponse",
    "WorkoutProfileHints",
    "WorkoutProgramCreateRequest",
    "WorkoutProgramDayCreate",
    "WorkoutProgramDayOrderRequest",
    "WorkoutProgramResponse",
    "WorkoutProgramUpdate",
    "FeedbackCategory",
    "FeedbackStatus",
    "FeedbackResponse",
    "AdminFeedbackItem",
    "AdminFeedbackListResponse",
    "AdminFeedbackUpdate",
    "AdminFeedbackReply",
    "FeatureFlags",
    "NewYearFeatureUpdate",
    "FeatureFlagUpdate",
    "MealClarificationOption",
    "MealClarification",
    "MealClarifyRequest",
    "DayCompleteness",
    "DayCompletenessUpdate",
    "FoodHabitAttribute",
    "FoodHabitItem",
    "FoodHabitsResponse",
    "HabitInsightResponse",
    "InsightReactionRequest",
]
