"""Global runtime feature flags managed from the admin panel.

The flags live in ``app_settings`` as plain text values (``"1"`` / ``"0"``) so a
new switch needs no migration beyond the shared table. Missing rows return the
built-in defaults: the New Year layer is on out of the box, the food-habits
layer (clarifications, habits profile, day completeness, insights) is off until
an admin enables it.
"""

from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppSetting

NEW_YEAR_ENABLED_KEY = "new_year_enabled"
FOOD_CLARIFICATION_ENABLED_KEY = "food_clarification_enabled"
FOOD_HABITS_ENABLED_KEY = "food_habits_enabled"
FOOD_COMPLETENESS_ENABLED_KEY = "food_completeness_enabled"
FOOD_INSIGHTS_ENABLED_KEY = "food_insights_enabled"

# Every flag key and its default. Order defines the admin panel order.
FEATURE_FLAG_DEFAULTS: dict[str, bool] = {
    NEW_YEAR_ENABLED_KEY: True,
    FOOD_CLARIFICATION_ENABLED_KEY: False,
    FOOD_HABITS_ENABLED_KEY: False,
    FOOD_COMPLETENESS_ENABLED_KEY: False,
    FOOD_INSIGHTS_ENABLED_KEY: False,
}


def _as_bool(raw: object, default: bool = True) -> bool:
    if raw is None:
        return default
    return str(raw).strip().lower() in {"1", "true", "yes", "on"}


async def get_feature_flags(db: AsyncSession) -> dict[str, bool]:
    """Return every global feature flag, applying defaults for missing keys."""
    flags: dict[str, bool] = {}
    for key, default in FEATURE_FLAG_DEFAULTS.items():
        row = await db.get(AppSetting, key)
        value = row.value if row is not None else None
        flags[key] = _as_bool(value, default) if value is not None else default
    return flags


async def is_feature_enabled(db: AsyncSession, key: str) -> bool:
    """Whether one flag is on; unknown keys answer False."""
    if key not in FEATURE_FLAG_DEFAULTS:
        return False
    row = await db.get(AppSetting, key)
    if row is None or row.value is None:
        return FEATURE_FLAG_DEFAULTS[key]
    return _as_bool(row.value, FEATURE_FLAG_DEFAULTS[key])


async def set_feature_flag(db: AsyncSession, key: str, enabled: bool) -> dict[str, bool]:
    """Persist one flag switch and return the full updated flag map."""
    if key not in FEATURE_FLAG_DEFAULTS:
        raise KeyError(key)
    value = "1" if enabled else "0"
    row = await db.get(AppSetting, key)
    if row is None:
        row = AppSetting(key=key, value=value)
        db.add(row)
    else:
        row.value = value
        row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return await get_feature_flags(db)


async def set_new_year_enabled(db: AsyncSession, enabled: bool) -> dict[str, bool]:
    """Backward-compatible wrapper for the seasonal New Year switch."""
    return await set_feature_flag(db, NEW_YEAR_ENABLED_KEY, enabled)
