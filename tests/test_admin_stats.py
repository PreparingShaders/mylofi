"""Admin dashboard aggregates: the KPI payload and the analytics tab.

The HTTP surface is pinned by ``test_api_surface``; these tests exercise the
service path directly so a broken aggregate fails with a useful assertion rather
than a generic 500 from the endpoint.
"""

import pytest

from app.api.v1.admin import get_admin_analytics, get_admin_stats


@pytest.mark.asyncio
async def test_admin_stats_returns_dashboard_and_14_day_series(db_session, admin_user):
    stats = await get_admin_stats(db=db_session, current_user=admin_user)

    assert stats.total_users >= 1
    assert stats.active_users >= 1
    assert stats.blocked_users == stats.total_users - stats.active_users
    assert stats.premium_conversion >= 0
    assert len(stats.series) == 14
    assert stats.series[-1].date >= stats.series[0].date
    assert stats.ai_error_rate >= 0
    assert stats.ai_success_rate >= 0


@pytest.mark.asyncio
async def test_admin_analytics_returns_period_series_and_breakdowns(db_session, admin_user):
    analytics = await get_admin_analytics(days=7, db=db_session, current_user=admin_user)

    assert analytics.period_days == 7
    assert len(analytics.series) == 7
    assert analytics.users_with_meals >= 0
    assert analytics.users_with_workouts >= 0
    assert analytics.avg_meals_per_user >= 0
    assert analytics.avg_workouts_per_user >= 0
    assert analytics.workout_completion_rate >= 0
    assert analytics.ai_success_rate >= 0
    assert isinstance(analytics.top_exercises, list)
    assert isinstance(analytics.feedback_by_category, list)
    assert isinstance(analytics.feedback_by_status, list)
