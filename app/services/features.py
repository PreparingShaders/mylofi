"""Global runtime feature flags managed from the admin panel.

The flags live in ``app_settings`` as plain text values (``"1"`` / ``"0"``) so a
new seasonal switch needs no migration beyond the shared table. Missing rows
return the built-in defaults: the New Year layer is on out of the box and can be
hidden for everyone with one admin toggle.
"""

from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppSetting

NEW_YEAR_ENABLED_KEY = "new_year_enabled"


def _as_bool(raw: object, default: bool = True) -> bool:
    if raw is None:
        return default
    return str(raw).strip().lower() in {"1", "true", "yes", "on"}


async def get_feature_flags(db: AsyncSession) -> dict[str, bool]:
    """Return every global feature flag, applying defaults for missing keys."""
    row = await db.get(AppSetting, NEW_YEAR_ENABLED_KEY)
    return {
        "new_year_enabled": _as_bool(row.value if row is not None else None, True),
    }


async def set_new_year_enabled(db: AsyncSession, enabled: bool) -> dict[str, bool]:
    """Persist the New Year switch globally and return the updated flags."""
    value = "1" if enabled else "0"
    row = await db.get(AppSetting, NEW_YEAR_ENABLED_KEY)
    if row is None:
        row = AppSetting(key=NEW_YEAR_ENABLED_KEY, value=value)
        db.add(row)
    else:
        row.value = value
        row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"new_year_enabled": bool(enabled)}
