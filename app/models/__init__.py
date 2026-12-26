import enum
import json
from datetime import date, datetime
from typing import Optional
from sqlalchemy import (
    String,
    BigInteger,
    Integer,
    Float,
    Date,
    DateTime,
    ForeignKey,
    Enum,
    Text,
    Boolean,
    CheckConstraint,
    Index,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base


class UserRole(str, enum.Enum):
    USER = "user"
    ADMIN = "admin"


class MealStatus(str, enum.Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class WorkoutSessionStatus(str, enum.Enum):
    ACTIVE = "active"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class ExerciseType(str, enum.Enum):
    """How a set of an exercise is measured.

    ``weight_reps`` is the historical default; existing rows keep that value.
    Cardio and planks use the duration variants, where reps is NULL.
    """

    WEIGHT_REPS = "weight_reps"
    DURATION_ONLY = "duration_only"
    DURATION_DISTANCE = "duration_distance"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    role: Mapped[UserRole] = mapped_column(Enum(UserRole), default=UserRole.USER, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, server_default="1")
    # Telegram account id for Mini App sign-in. NULL until linked; unique
    # because one Telegram account belongs to at most one MyLofi user.
    # BigInteger: Telegram ids can exceed the 32-bit int range.
    telegram_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, nullable=True, unique=True, index=True
    )
    # Incremented on logout-all/password reset/deactivation; embedded in access
    # JWTs as `ver` so previously issued access tokens stop working at once.
    token_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

    # Profile data
    height_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    birth_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    gender: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    age: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    activity_level: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    goal: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    # Target macros
    target_weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_calories: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    target_protein_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_fat_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_carbs_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Optional overrides for the reference limits beyond KBZhU. NULL means
    # "derive from target_calories with the standard guideline"; a stored
    # value replaces only that one reference limit.
    target_fiber_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_sugar_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_sodium_mg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # True when the user typed the targets themselves instead of letting the
    # Mifflin-St Jeor formula derive them. The UI uses it to preselect the
    # manual tab and to mark the card as "their own" norm.
    targets_manual: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default="0"
    )

    # AI nutritionist persona (tone of voice). Plain strings, not an Enum column:
    # adding a persona must not need a migration, and the model already stores
    # `gender` / `activity_level` / `goal` the same way.
    ai_persona: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    ai_persona_custom_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Manner filters that refine any persona: how the AI addresses the user, how
    # long the answer runs and whether humour is allowed. NULL means "not set" -
    # the persona's own wording decides - so existing rows keep their behaviour.
    ai_address_style: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    ai_response_length: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    ai_humor_enabled: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)

    # Tone scales (0..100). NULL means "not customised, use the persona defaults";
    # a stored number overrides that scale in every prompt.
    ai_tone_kindness: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    ai_tone_directness: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    ai_tone_humor: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    ai_tone_sarcasm: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # Push notifications
    push_subscription: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Subscription
    is_premium: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="0")
    premium_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    # Usage counters
    meal_ai_daily_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False, server_default="0")
    last_meal_ai_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    last_workout_ai_analysis_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_nutrition_ai_analysis_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # Weekly quota anchor for AI workout programs (`program_ai` limit).
    last_workout_program_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_workouts_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False, server_default="0")

    # Activity tracking
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    total_ai_requests: Mapped[int] = mapped_column(Integer, default=0, nullable=False, server_default="0")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relationships
    meals: Mapped[list["Meal"]] = relationship("Meal", back_populates="user", cascade="all, delete-orphan")
    workout_templates: Mapped[list["WorkoutTemplate"]] = relationship(
        "WorkoutTemplate", back_populates="user", cascade="all, delete-orphan"
    )
    workout_sessions: Mapped[list["WorkoutSession"]] = relationship(
        "WorkoutSession", back_populates="user", cascade="all, delete-orphan"
    )
    refresh_tokens: Mapped[list["RefreshToken"]] = relationship(
        "RefreshToken", back_populates="user", cascade="all, delete-orphan"
    )
    daily_summaries: Mapped[list["DailySummary"]] = relationship(
        "DailySummary", back_populates="user", cascade="all, delete-orphan"
    )
    period_summaries: Mapped[list["PeriodSummary"]] = relationship(
        "PeriodSummary", back_populates="user", cascade="all, delete-orphan"
    )
    body_measurements: Mapped[list["BodyMeasurement"]] = relationship(
        "BodyMeasurement", back_populates="user", cascade="all, delete-orphan"
    )
    synergy_events: Mapped[list["SynergyEvent"]] = relationship(
        "SynergyEvent", back_populates="user", cascade="all, delete-orphan"
    )
    workout_programs: Mapped[list["WorkoutProgram"]] = relationship(
        "WorkoutProgram", back_populates="user", cascade="all, delete-orphan"
    )
    workout_preferences: Mapped[Optional["UserWorkoutPreferences"]] = relationship(
        "UserWorkoutPreferences", back_populates="user", cascade="all, delete-orphan", uselist=False
    )


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    revoked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="refresh_tokens")

    __table_args__ = (Index("ix_refresh_tokens_user_expires", "user_id", "expires_at"),)


class VerificationCode(Base):
    """One-time code sent to an email for registration or password reset."""

    __tablename__ = "verification_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    purpose: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    # Temporary store for registration: the password hash and name that will be
    # turned into a real user once the code is confirmed. Nullable because
    # password-reset codes have no need of it.
    password_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    full_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    __table_args__ = (
        # One live code per (email, purpose). Without the constraint two
        # parallel register/reset requests inserted two rows, and every later
        # scalar_one_or_none() read failed with MultipleResultsFound.
        Index(
            "ux_verification_codes_email_purpose",
            "email",
            "purpose",
            unique=True,
        ),
    )


class TelegramLinkCode(Base):
    """One-time code that links a Telegram account to an existing email user.

    Generated in the site's profile; the user opens the bot deep-link, the bot
    shows a web_app button carrying the code, and /auth/telegram consumes it.
    Only the SHA-256 hash of the code is stored.
    """

    __tablename__ = "telegram_link_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code_hash: Mapped[str] = mapped_column(
        String(64), nullable=False, unique=True, index=True
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    used_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Meal(Base):
    __tablename__ = "meals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    photo_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    photo_thumbnail_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    # Nutrition data (filled after analysis)
    calories: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    protein_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fat_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    carbs_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fiber_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Free/added sugars only, because the WHO 10%-of-energy reference is defined
    # for them; natural sugars from whole fruit and milk are excluded by the dish
    # prompt. Rows written before that definition contain the old total-sugar
    # estimate and are not comparable with newer ones.
    sugar_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    sodium_mg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    # Stable client id for an upload attempt; a timeout retry with the same id
    # returns the already-created meal instead of creating a duplicate.
    client_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    # Metadata
    dish_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    tags: Mapped[Optional[str]] = mapped_column(Text, nullable=True)  # JSON array as string
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Canonical meal slot: breakfast | lunch | dinner | snack. Nullable for
    # rows written before the field existed; analytics falls back to the hour.
    meal_type: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    # Canonical dish/product key used by the food-habits profile (lowercase,
    # 1-3 words, no attributes) and the attributes the model inferred for it.
    dish_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    # {"model": {...}, "confirmed": {...}} - model guesses vs user-confirmed values.
    dish_attributes_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Clarification state: question, options, answer, refine state (see
    # app.services.food_clarification). NULL when no question was asked.
    clarification_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[MealStatus] = mapped_column(Enum(MealStatus), default=MealStatus.PENDING, nullable=False, index=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # AI Quality Assessment
    quality_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    quality_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ai_insight: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Structured dish text: {"summary", "description", "recommendation",
    # "prompt_version"}. The legacy ai_insight is still filled so old clients
    # and old rows keep working.
    ai_details_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # True from the moment a photo analysis is reserved until it is committed or
    # released. Makes the free daily counter reversible without double refunds.
    ai_quota_reserved: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default="false"
    )
    # Persona the verdict was written in. Copied from the user at analysis time
    # rather than read live, so the card keeps labelling the voice the user
    # actually got even after they switch persona.
    ai_persona: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    # Timing
    eaten_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="meals")

    __table_args__ = (
        Index("ix_meals_user_eaten_at", "user_id", "eaten_at"),
        # The stale-meal sweep looks at status + last activity. It must use
        # updated_at, because a retry of an old upload resets the row to
        # PENDING without changing created_at.
        Index("ix_meals_status_updated", "status", "updated_at"),
        Index(
            "ux_meals_user_client_request_id",
            "user_id",
            "client_request_id",
            unique=True,
            postgresql_where=text("client_request_id IS NOT NULL"),
        ),
    )

    @property
    def ai_details(self) -> dict:
        """Decoded structured AI text, or an empty dict for old/broken rows."""
        if not self.ai_details_json:
            return {}
        try:
            details = json.loads(self.ai_details_json)
        except (TypeError, ValueError):
            return {}
        return details if isinstance(details, dict) else {}

    @property
    def ai_summary(self) -> Optional[str]:
        value = self.ai_details.get("summary")
        return value if isinstance(value, str) and value.strip() else None

    @property
    def ai_description(self) -> Optional[str]:
        value = self.ai_details.get("description")
        return value if isinstance(value, str) and value.strip() else None

    @property
    def ai_recommendation(self) -> Optional[str]:
        value = self.ai_details.get("recommendation")
        if isinstance(value, str) and value.strip():
            return value
        # Old rows only have the combined verdict; the card keeps showing it in
        # the advice slot rather than going blank.
        return self.ai_insight

    @property
    def ai_components(self) -> list[dict]:
        """Validated per-component calorie rows for the photo breakdown overlay."""
        raw = self.ai_details.get("components")
        if not isinstance(raw, list):
            return []
        cleaned: list[dict] = []
        for item in raw:
            if not isinstance(item, dict):
                continue
            name = item.get("name")
            kcal = item.get("kcal")
            if not isinstance(name, str) or not name.strip():
                continue
            if isinstance(kcal, bool) or not isinstance(kcal, (int, float)) or kcal <= 0:
                continue
            dominant = item.get("dominant")
            if dominant not in ("protein", "fat", "carbs", "mixed"):
                dominant = "mixed"
            cleaned.append({
                "name": name.strip(),
                "kcal": float(kcal),
                "dominant": dominant,
            })
        return cleaned[:5]

    @property
    def photo_focus(self) -> Optional[dict]:
        """CSS cover-crop values (position % and size %) for the square hero."""
        raw = self.ai_details.get("photo_focus")
        if not isinstance(raw, dict):
            return None
        raw_values = [raw.get("x"), raw.get("y"), raw.get("width"), raw.get("height")]
        if any(isinstance(value, bool) for value in raw_values):
            return None
        try:
            x, y, width, height = (float(value) for value in raw_values)
        except (TypeError, ValueError):
            return None
        if not (0.0 <= x <= 100.0 and 0.0 <= y <= 100.0):
            return None
        if not (100.0 <= width <= 500.0 and 100.0 <= height <= 500.0):
            return None
        return {"x": x, "y": y, "width": width, "height": height}

    @property
    def ai_prompt_version(self) -> Optional[str]:
        value = self.ai_details.get("prompt_version")
        return value if isinstance(value, str) and value.strip() else None

    @property
    def clarification(self) -> Optional[dict]:
        """Decoded clarification state, or None for old/broken rows."""
        if not self.clarification_json:
            return None
        try:
            payload = json.loads(self.clarification_json)
        except (TypeError, ValueError):
            return None
        return payload if isinstance(payload, dict) else None

    @property
    def dish_attributes(self) -> dict:
        """Decoded model + confirmed dish attributes."""
        if not self.dish_attributes_json:
            return {}
        try:
            payload = json.loads(self.dish_attributes_json)
        except (TypeError, ValueError):
            return {}
        return payload if isinstance(payload, dict) else {}


class DailySummary(Base):
    """One AI-written recap of a single calendar day of meals.

    One row per (user, date): the endpoint regenerates in place rather than
    appending, so a day never collects several takes of the same recap and a
    re-read of the card can never pick up a stale one.
    """

    __tablename__ = "daily_summaries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # The user's local calendar day, exactly as the nutrition day view files the
    # meals. Stored as a plain date so the recap survives the client that asked
    # for it going away. Indexed on its own because the batch pass walks one day
    # for every user; (user_id, date) is served by the unique constraint below.
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    overall_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Structured verdict sections (strengths / attention / risks / next_step) as
    # JSON, so the card can render tone-coded lists instead of one wall of prose.
    # Nullable because rows written before the sections existed only have text.
    details_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Persona the recap was written in. Copied from the profile at generation
    # time, for the same reason meals carry theirs: switching persona must not
    # relabel text that was written in another voice.
    ai_persona: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # Which prompt wrote this recap. Nullable because rows written before PR-2
    # have no version to report.
    prompt_version: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="daily_summaries")

    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_daily_summaries_user_date"),)


class BackgroundJob(Base):
    """Durable queue for work that used to live only in BackgroundTasks.

    A row is written before the response returns; the in-process kick and the
    polling worker both claim it atomically, so a crash/restart does not lose
    meal analysis, AI program generation or workout AI analysis.
    """

    __tablename__ = "background_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    kind: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    run_after: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        Index("ix_background_jobs_status_run_after", "status", "run_after"),
    )


class PeriodSummary(Base):
    """One AI-written recap of a week or a month of nutrition.

    Historical analyses are preserved rather than overwritten: the unique
    constraint on (user, period_type, start, end) was dropped so re-running
    the same period appends a new row instead of clobbering the old one. The
    latest report is found by ordering by created_at DESC, and the full
    verdict payload lives in `payload_json` so the widget can re-render a
    historical analysis without a second model call.
    """

    __tablename__ = "period_summaries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # "week" or "month" - the period presets the recap was written for. Kept as a
    # plain string rather than an Enum so a retired preset never breaks a read.
    period_type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    # The user's local calendar day the range starts and ends on. Stored as plain
    # dates so the recap survives the client that asked for it going away.
    start_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    end_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    overall_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Full synergy verdict payload (headline, findings, recommendations, etc.)
    # stored as JSON so the widget can re-render a historical analysis without
    # a second model call.
    payload_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Persona the recap was written in. Copied from the profile at generation
    # time, for the same reason meals and daily recaps carry theirs: switching
    # persona must not relabel text that was written in another voice.
    ai_persona: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # Distinguishes 7/14/30-day presets that share period_type='week'. Legacy
    # rows are backfilled by migration 034 from payload or dates.
    period_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Snapshot of readiness/confidence at report time, 0..100.
    readiness: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    confidence: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="period_summaries")

    __table_args__ = (
        Index("ix_period_summaries_user_range", "user_id", "period_type", "start_date", "end_date"),
        Index("ix_period_summaries_user_created", "user_id", "period_type", "created_at"),
    )


class BodyMeasurement(Base):
    """One weight journal entry per user per local calendar day."""

    __tablename__ = "body_measurements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    measured_on: Mapped[date] = mapped_column(Date, nullable=False)
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # down | same | up when the exact weight is unknown.
    direction: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    is_approximate: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="0")
    source: Mapped[str] = mapped_column(String(20), default="manual", nullable=False, server_default="'manual'")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="body_measurements")

    __table_args__ = (
        UniqueConstraint("user_id", "measured_on", name="uq_body_measurements_user_day"),
        CheckConstraint(
            "weight_kg IS NOT NULL OR direction IS NOT NULL",
            name="ck_body_measurements_value",
        ),
        Index("ix_body_measurements_user_date", "user_id", "measured_on"),
    )


class SynergyEvent(Base):
    """User-reported pauses, check-ins and weight-tile snoozes for Synergy."""

    __tablename__ = "synergy_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    value_int: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="synergy_events")

    __table_args__ = (
        Index("ix_synergy_events_user_range", "user_id", "start_date", "end_date"),
    )


class WorkoutProgram(Base):
    """A named multi-day workout plan whose days are ordinary templates."""

    __tablename__ = "workout_programs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    goal: Mapped[str] = mapped_column(String(32), default="general", server_default=text("'general'"), nullable=False)
    split_type: Mapped[str] = mapped_column(String(32), default="custom", server_default=text("'custom'"), nullable=False)
    days_per_week: Mapped[int] = mapped_column(Integer, default=3, server_default=text("3"), nullable=False)
    duration_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    source: Mapped[str] = mapped_column(String(16), default="manual", server_default=text("'manual'"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="draft", server_default=text("'draft'"), nullable=False)
    ai_status: Mapped[str] = mapped_column(String(16), default="none", server_default=text("'none'"), nullable=False)
    ai_error: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    generation_mode: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    preferences_json: Mapped[str] = mapped_column(Text, default="{}", server_default=text("'{}'"), nullable=False)
    warnings_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ai_prompt_version: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
    activated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    generated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship("User", back_populates="workout_programs")
    days: Mapped[list["WorkoutTemplate"]] = relationship(
        "WorkoutTemplate",
        back_populates="program",
        foreign_keys="WorkoutTemplate.program_id",
        order_by="WorkoutTemplate.program_day_index",
    )

    __table_args__ = (
        Index("ix_workout_programs_user_status", "user_id", "status"),
        Index(
            "ux_workout_programs_one_active_per_user",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
            sqlite_where=text("status = 'active'"),
        ),
    )


class UserWorkoutPreferences(Base):
    """Saved answers of the workout program wizard, one row per user."""

    __tablename__ = "user_workout_preferences"

    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    goal: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    location: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    experience: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    days_per_week: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    duration_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    split_preference: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    cardio_preference: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    equipment_json: Mapped[str] = mapped_column(Text, default="[]", server_default=text("'[]'"), nullable=False)
    limitations_json: Mapped[str] = mapped_column(Text, default="{}", server_default=text("'{}'"), nullable=False)
    preferred_exercise_ids_json: Mapped[str] = mapped_column(Text, default="[]", server_default=text("'[]'"), nullable=False)
    excluded_exercise_ids_json: Mapped[str] = mapped_column(Text, default="[]", server_default=text("'[]'"), nullable=False)
    focus_muscles_json: Mapped[str] = mapped_column(Text, default="[]", server_default=text("'[]'"), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="workout_preferences")


class WorkoutTemplate(Base):
    __tablename__ = "workout_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    program_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("workout_programs.id", ondelete="SET NULL"), nullable=True, index=True
    )
    program_day_index: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Provenance for the AI badge/disclaimer: `manual` | `ai`.
    source: Mapped[str] = mapped_column(
        String(16), default="manual", server_default=text("'manual'"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="workout_templates")
    program: Mapped[Optional["WorkoutProgram"]] = relationship(
        "WorkoutProgram", back_populates="days", foreign_keys=[program_id]
    )
    exercises: Mapped[list["WorkoutTemplateExercise"]] = relationship(
        "WorkoutTemplateExercise", back_populates="template", cascade="all, delete-orphan", order_by="WorkoutTemplateExercise.order"
    )

    __table_args__ = (
        Index(
            "ux_workout_templates_program_day",
            "program_id",
            "program_day_index",
            unique=True,
            postgresql_where=text("program_id IS NOT NULL AND program_day_index IS NOT NULL"),
            sqlite_where=text("program_id IS NOT NULL AND program_day_index IS NOT NULL"),
        ),
    )


class WorkoutTemplateExercise(Base):
    __tablename__ = "workout_template_exercises"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    template_id: Mapped[int] = mapped_column(Integer, ForeignKey("workout_templates.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    catalog_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("exercise_catalog.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    target_sets: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    # Cardio templates carry time/distance targets instead of reps. No column
    # default: passing None for a duration exercise must store NULL, not 10.
    target_reps: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    target_weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    target_duration_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    target_distance_m: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    exercise_type: Mapped[str] = mapped_column(
        String(32), default="weight_reps", server_default=text("'weight_reps'"), nullable=False
    )
    rest_seconds: Mapped[int] = mapped_column(Integer, default=90, nullable=False)
    # Explicit superset (combo) group: A..D, NULL outside a combo.
    superset_group: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    template: Mapped["WorkoutTemplate"] = relationship("WorkoutTemplate", back_populates="exercises")


class WorkoutSession(Base):
    __tablename__ = "workout_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    template_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("workout_templates.id", ondelete="SET NULL"), nullable=True)
    program_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("workout_programs.id", ondelete="SET NULL"), nullable=True, index=True
    )
    program_day_index: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    client_session_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[WorkoutSessionStatus] = mapped_column(Enum(WorkoutSessionStatus), default=WorkoutSessionStatus.ACTIVE, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # AI coach verdict for this session. All three are nullable: a session is
    # written before it is analysed and most are never analysed at all, so the
    # feature is opt-in rather than part of the session's lifecycle.
    # `ai_summary` is the headline text the history card renders,
    # `ai_recommendations_json` the JSON-encoded breakdown under it (overall
    # score, per-muscle-group volume, recovery advice, recommendations) - plain
    # text like `Meal.tags`, so no JSON column is needed on SQLite either.
    # `analyzed_at` records when the verdict was written, so a re-analysis is
    # visible as such and the Free-tier cooldown has a date to count from.
    ai_summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ai_recommendations_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    analyzed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # Persona the verdict was written in. Copied from the profile at analysis time
    # rather than read live, for the same reason meals and daily recaps carry
    # theirs: switching persona must not relabel text written in another voice.
    ai_persona: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    # AI coach preview plan for this session. Generated asynchronously when the
    # session is started with `with_ai_plan=True`, and stored so the workout screen
    # can read it back after the countdown without a second model call.
    # `ai_plan_json` holds the plan payload (focus, motivation, recommendations),
    # and `ai_plan_status` tracks whether generation is pending, done, or failed.
    ai_plan_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ai_plan_status: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship("User", back_populates="workout_sessions")
    template: Mapped[Optional["WorkoutTemplate"]] = relationship("WorkoutTemplate")
    exercises: Mapped[list["WorkoutSessionExercise"]] = relationship(
        "WorkoutSessionExercise", back_populates="session", cascade="all, delete-orphan", order_by="WorkoutSessionExercise.order"
    )

    __table_args__ = (Index("ix_workout_sessions_user_started", "user_id", "started_at"),)

    @property
    def has_ai_analysis(self) -> bool:
        """Whether this session already carries an AI verdict.

        Read by the history list to tell "analyze" from "re-analyze" without
        shipping the whole verdict text in a list of a hundred sessions.
        """
        return bool(self.ai_summary) or bool(self.analyzed_at)


class WorkoutSessionExercise(Base):
    __tablename__ = "workout_session_exercises"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    session_id: Mapped[int] = mapped_column(Integer, ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Stable catalog link for new history. Older rows keep NULL and are served by
    # the strict legacy name resolver instead of a guessed backfill.
    catalog_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("exercise_catalog.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # Versioned immutable snapshot of the exercise's muscle targets at the time
    # the exercise was added to this session. Editing the catalog later must not
    # rewrite history.
    muscle_targets_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Snapshot of the catalog type/equipment at the moment the exercise was
    # added. Archiving or retyping a catalog row later must not change how an
    # existing workout is displayed.
    exercise_type: Mapped[str] = mapped_column(
        String(32), default="weight_reps", server_default=text("'weight_reps'"), nullable=False
    )
    equipment: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Per-exercise rest target in seconds (0 = disabled, NULL for cardio and
    # legacy rows that fall back to the set/template/default value).
    rest_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    superset_group: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    # Replacement chain link: this exercise replaced the remaining sets of
    # `substituted_for_id` (A -> B -> C).
    substituted_for_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("workout_session_exercises.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # Idempotency key for POST .../replace so a retried request returns the
    # session without creating a second replacement exercise.
    substitution_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    session: Mapped["WorkoutSession"] = relationship("WorkoutSession", back_populates="exercises")
    sets: Mapped[list["WorkoutSet"]] = relationship("WorkoutSet", back_populates="exercise", cascade="all, delete-orphan", order_by="WorkoutSet.set_number")

    @property
    def muscle_targets(self) -> list:
        """Parsed snapshot targets, exposed for API responses."""
        if not self.muscle_targets_json:
            return []
        try:
            data = json.loads(self.muscle_targets_json)
        except (TypeError, ValueError):
            return []
        if isinstance(data, dict):
            data = data.get("targets", [])
        return data if isinstance(data, list) else []


class WorkoutSet(Base):
    __tablename__ = "workout_sets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    exercise_id: Mapped[int] = mapped_column(Integer, ForeignKey("workout_session_exercises.id", ondelete="CASCADE"), nullable=False, index=True)
    set_number: Mapped[int] = mapped_column(Integer, nullable=False)
    weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    reps: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    rpe: Mapped[Optional[float]] = mapped_column(Float, nullable=True)  # Rate of Perceived Exertion
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Set kind: normal / warmup / failure / drop. Warmup is excluded from working
    # volume analytics (including the body map); old rows default to normal.
    set_type: Mapped[str] = mapped_column(
        String(16), default="normal", server_default=text("'normal'"), nullable=False
    )
    rest_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Cardio and duration-based sets. Pace/speed are derived from time and
    # distance and are never stored; the columns below are the raw measurements.
    duration_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    distance_m: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    incline_percent: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    resistance_level: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    calories: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    avg_heart_rate: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Measured rest after this set, as opposed to `rest_seconds` above, which is
    # what the plan asked for. Kept as two columns because the difference is the
    # point: a break that came up short of the target is what the coach reads.
    # Nullable - a set done without the timer, or one written before it existed,
    # simply has no measured rest.
    rest_time_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    exercise: Mapped["WorkoutSessionExercise"] = relationship("WorkoutSessionExercise", back_populates="sets")

    __table_args__ = (Index("ix_workout_sets_exercise_set", "exercise_id", "set_number", unique=True),)


class ExerciseCatalog(Base):
    __tablename__ = "exercise_catalog"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    muscle_group: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    equipment: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    is_compound: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    exercise_type: Mapped[str] = mapped_column(
        String(32), default="weight_reps", server_default=text("'weight_reps'"), nullable=False
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
        index=True,
    )
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped[Optional["User"]] = relationship("User", backref="exercises")
    muscle_targets: Mapped[list["ExerciseMuscleTarget"]] = relationship(
        "ExerciseMuscleTarget",
        back_populates="exercise",
        cascade="all, delete-orphan",
        lazy="selectin",
        order_by="ExerciseMuscleTarget.id",
    )

    __table_args__ = (
        Index("ix_exercise_catalog_muscle_equipment", "muscle_group", "equipment"),
        # The catalog used a single global unique index on name. That made it
        # impossible to create a personal exercise whose name already exists
        # in the seeded catalog ("Bench Press", "Squat", ...): PostgreSQL
        # raised a unique violation and the endpoint answered 500. Global names
        # stay unique among global rows; personal names are unique per user.
        Index(
            "ux_exercise_catalog_global_name",
            "name",
            unique=True,
            postgresql_where=text("user_id IS NULL"),
            sqlite_where=text("user_id IS NULL"),
        ),
        Index(
            "ux_exercise_catalog_user_name",
            "user_id",
            "name",
            unique=True,
            postgresql_where=text("user_id IS NOT NULL"),
            sqlite_where=text("user_id IS NOT NULL"),
        ),
    )


class ExerciseMuscleTarget(Base):
    """Anatomical target of a catalog exercise.

    Roles are fixed (primary/secondary) and stimulus is derived from completed
    working sets, so there is deliberately no normalised ``share`` column.
    """

    __tablename__ = "exercise_muscle_targets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    exercise_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("exercise_catalog.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    muscle_group: Mapped[str] = mapped_column(String(50), nullable=False)
    region: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    exercise: Mapped["ExerciseCatalog"] = relationship(
        "ExerciseCatalog", back_populates="muscle_targets"
    )

    __table_args__ = (
        CheckConstraint(
            "role IN ('primary', 'secondary')",
            name="ck_exercise_muscle_targets_role",
        ),
        # A plain UNIQUE constraint does not stop repeated NULL regions, so the
        # group-only uniqueness is a partial unique index on both dialects.
        Index(
            "ux_exercise_muscle_targets_exercise_region",
            "exercise_id",
            "region",
            unique=True,
            postgresql_where=text("region IS NOT NULL"),
            sqlite_where=text("region IS NOT NULL"),
        ),
        Index(
            "ux_exercise_muscle_targets_exercise_group",
            "exercise_id",
            "muscle_group",
            unique=True,
            postgresql_where=text("region IS NULL"),
            sqlite_where=text("region IS NULL"),
        ),
        Index(
            "ix_exercise_muscle_targets_muscle_exercise",
            "muscle_group",
            "exercise_id",
        ),
        Index(
            "ix_exercise_muscle_targets_region_exercise",
            "region",
            "exercise_id",
        ),
    )


class FeedbackStatus(str, enum.Enum):
    NEW = "new"
    RESOLVED = "resolved"


class FeedbackCategory(str, enum.Enum):
    PRO_REQUEST = "pro_request"
    BUG = "bug"
    QUESTION = "question"


class Feedback(Base):
    __tablename__ = "feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    images: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(50), default="new", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    user: Mapped[Optional["User"]] = relationship("User", backref="feedback")

    __table_args__ = (Index("ix_feedback_created", "created_at"),)


class RotatedRefreshToken(Base):
    """Short-lived record of a recently rotated refresh token.

    Used to make refresh-token rotation idempotent under concurrency: when two
    requests present the same (already rotated) refresh token within the grace
    window, the second one is handed a freshly issued, valid token pair instead
    of a 401. Only the *hash* of the old token is stored - never a live access
    or refresh token - so a read of this table cannot leak a working credential.
    Records expire quickly and are purged on each rotation.
    """

    __tablename__ = "rotated_refresh_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    old_token_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    rotated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    user: Mapped["User"] = relationship("User")

    __table_args__ = (
        Index("ix_rotated_refresh_tokens_user_rotated", "user_id", "rotated_at"),
        # One rotation record per consumed token. The index is declared here
        # (rather than via ``unique=True, index=True`` on the column) so the
        # name matches the one migration 021 created. The old duplicate
        # non-unique ``ix_...`` index is dropped by migration 025.
        Index(
            "ux_rotated_refresh_tokens_old_token_hash",
            "old_token_hash",
            unique=True,
        ),
    )


class AppSetting(Base):
    """Global key/value settings controlled from the admin panel.

    A tiny table on purpose: settings such as the seasonal New Year decoration
    switch apply to every user and must survive restarts, while the rest of the
    app remains schema-driven by user rows. Unknown keys are simply absent.
    """

    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class AICallLog(Base):
    """One upstream model attempt made by the shared AI cascade.

    Every model attempt is a row; the final attempt of a cascade walk (the one
    that succeeded, or the last one that failed) additionally carries
    ``total_ms`` and ``attempts_count`` so the admin panel can tell both "how
    long did the winning model take" and "how long did the user wait end to
    end". Rows of one cascade walk share ``trace_id``.

    Written best-effort from the AI service: telemetry must never be the reason
    an analysis fails, so a broken insert is swallowed and logged at debug.
    """

    __tablename__ = "ai_call_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    trace_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    # Short machine key: meal | daily_summary | synergy | workout_preview |
    # workout_summary | workout_program (see app.services.ai_telemetry).
    task: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    model: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    provider: Mapped[str] = mapped_column(String(20), nullable=False, default="gemini")
    attempt: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # End-to-end cascade latency and attempt count, set on the final row only.
    total_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    attempts_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    error_type: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

    __table_args__ = (
        Index("ix_ai_call_logs_task_created", "task", "created_at"),
        Index("ix_ai_call_logs_model_created", "model", "created_at"),
        Index("ix_ai_call_logs_success_created", "success", "created_at"),
    )


class ErrorLog(Base):
    """Application, network and AI errors collected for the admin panel.

    ``source`` separates where the failure happened (client browser, server
    request handler, background job, AI cascade) and ``fingerprint`` groups
    identical messages so the UI can show recurrence counts.
    """

    __tablename__ = "error_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    source: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    level: Mapped[str] = mapped_column(String(16), nullable=False, default="error")
    kind: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    method: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    status_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    user_agent: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False, index=True
    )

    __table_args__ = (
        Index("ix_error_logs_source_created", "source", "created_at"),
        Index("ix_error_logs_fingerprint_created", "fingerprint", "created_at"),
    )


class UserFoodHabit(Base):
    """Compact per-user food habit profile: one row per canonical dish key.

    ``decayed_score`` is a recency-weighted counter: every new meal decays the
    old score by half-life 45 days and adds 1. ``recent_json`` keeps the last
    seven observations so typical portion/macros can be read as a median.
    ``attributes_json`` stores only user-confirmed hidden attributes
    (fat_pct, cooking, hidden_fat, added_sugar, sauce); model guesses never
    land here, which prevents a self-confirming loop.
    """

    __tablename__ = "user_food_habits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    dish_key: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    seen_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    decayed_score: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.0, server_default="0"
    )
    first_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    recent_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    attributes_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}", server_default="{}")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("user_id", "dish_key", name="uq_user_food_habits_user_key"),
        Index("ix_user_food_habits_user_score", "user_id", "decayed_score"),
    )

    @property
    def recent(self) -> list:
        try:
            payload = json.loads(self.recent_json or "[]")
        except (TypeError, ValueError):
            return []
        return payload if isinstance(payload, list) else []

    @property
    def attributes(self) -> dict:
        try:
            payload = json.loads(self.attributes_json or "{}")
        except (TypeError, ValueError):
            return {}
        return payload if isinstance(payload, dict) else {}


class NutritionDayMark(Base):
    """Explicit user verdict on a day that looks incompletely logged."""

    __tablename__ = "nutrition_day_marks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    local_date: Mapped[date] = mapped_column(Date, nullable=False)
    # complete_confirmed (all food was logged) | partial_confirmed (some missed)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("user_id", "local_date", name="uq_nutrition_day_marks_user_date"),
    )


class NutritionHabitInsight(Base):
    """One habit insight shown (or queued) for a user."""

    __tablename__ = "nutrition_habit_insights"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    pattern_key: Mapped[str] = mapped_column(String(96), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # positive | corrective | completeness
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="new", server_default="new")
    evidence_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}", server_default="{}")
    text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    swap_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    prompt_version: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    shown_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    cooldown_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        Index("ix_nutrition_habit_insights_user_status", "user_id", "status"),
    )

    @property
    def evidence(self) -> dict:
        try:
            payload = json.loads(self.evidence_json or "{}")
        except (TypeError, ValueError):
            return {}
        return payload if isinstance(payload, dict) else {}


class HabitEvent(Base):
    """Append-only product event log for nutrition habits & clarifications."""

    __tablename__ = "habit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    event_type: Mapped[str] = mapped_column(String(48), nullable=False)
    meal_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    local_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}", server_default="{}")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index("ix_habit_events_type_created", "event_type", "created_at"),
        Index("ix_habit_events_user_created", "user_id", "created_at"),
    )


__all__ = [
    "User",
    "RefreshToken",
    "RotatedRefreshToken",
    "VerificationCode",
    "Meal",
    "MealStatus",
    "DailySummary",
    "PeriodSummary",
    "BackgroundJob",
    "BodyMeasurement",
    "SynergyEvent",
    "WorkoutProgram",
    "UserWorkoutPreferences",
    "WorkoutTemplate",
    "WorkoutTemplateExercise",
    "WorkoutSession",
    "WorkoutSessionExercise",
    "WorkoutSet",
    "WorkoutSessionStatus",
    "UserRole",
    "ExerciseCatalog",
    "ExerciseMuscleTarget",
    "Feedback",
    "FeedbackStatus",
    "FeedbackCategory",
    "AppSetting",
    "AICallLog",
    "ErrorLog",
    "UserFoodHabit",
    "NutritionDayMark",
    "NutritionHabitInsight",
    "HabitEvent",
]
