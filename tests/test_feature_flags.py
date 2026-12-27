"""Global runtime feature switches controlled from the admin panel."""

import pytest
from sqlalchemy import delete, select

from app.api.v1.admin import get_admin_features, update_new_year_feature
from app.api.v1.routes.features import get_features
from app.models import AppSetting
from app.schemas import NewYearFeatureUpdate
from app.services.features import get_feature_flags, set_new_year_enabled


async def _snapshot_and_clear_settings(db_session):
    """Clear flags for the test, returning the previous rows to restore.

    Tests may run against the development database when TEST_DATABASE_URL is
    unset; committing a bare delete here would wipe real feature switches and
    make the habits UI disappear until an admin turns them on again.
    """
    result = await db_session.execute(select(AppSetting))
    snapshot = [
        (row.key, row.value, row.updated_at)
        for row in result.scalars().all()
    ]
    await db_session.execute(delete(AppSetting))
    await db_session.commit()
    return snapshot


async def _restore_settings(db_session, snapshot):
    await db_session.execute(delete(AppSetting))
    for key, value, updated_at in snapshot:
        db_session.add(AppSetting(key=key, value=value, updated_at=updated_at))
    await db_session.commit()


@pytest.mark.asyncio
async def test_new_year_feature_is_on_by_default_and_publicly_visible(db_session):
    snapshot = await _snapshot_and_clear_settings(db_session)
    try:
        assert await get_feature_flags(db_session) == {
            "new_year_enabled": True,
            "food_clarification_enabled": False,
            "food_habits_enabled": False,
            "food_completeness_enabled": False,
            "food_insights_enabled": False,
        }
        # Call the route function through a tiny response stand-in; only the
        # headers mapping is touched.
        class _Resp:
            headers = {}
        flags = await get_features(response=_Resp(), db=db_session)
        assert flags.new_year_enabled is True
    finally:
        await _restore_settings(db_session, snapshot)


@pytest.mark.asyncio
async def test_admin_can_turn_new_year_off_and_on_for_everyone(
    db_session, admin_user
):
    snapshot = await _snapshot_and_clear_settings(db_session)
    try:
        class _Resp:
            headers = {}

        current = await get_admin_features(
            response=_Resp(), db=db_session, current_user=admin_user
        )
        assert current.new_year_enabled is True

        off = await update_new_year_feature(
            payload=NewYearFeatureUpdate(enabled=False),
            response=_Resp(),
            db=db_session,
            current_user=admin_user,
        )
        assert off.new_year_enabled is False
        assert (await get_features(response=_Resp(), db=db_session)).new_year_enabled is False

        on = await set_new_year_enabled(db_session, True)
        assert on["new_year_enabled"] is True
        assert on["food_habits_enabled"] is False
        assert (await get_features(response=_Resp(), db=db_session)).new_year_enabled is True
    finally:
        await _restore_settings(db_session, snapshot)
