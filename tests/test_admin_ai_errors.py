"""AI telemetry and error log behind the admin panel.

Covers the aggregation payload (``/admin/ai-metrics``), the compact dashboard
highlights embedded in ``/admin/stats``, the public client-error reporting
endpoint and the admin error log list/clear paths.
"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from starlette.requests import Request

from app.api.v1.admin import (
    clear_errors,
    delete_error,
    get_admin_ai_metrics,
    get_admin_stats,
    list_errors,
)
from app.api.v1.routes.errors import report_client_error
from app.core import ratelimit
from app.models import AICallLog, ErrorLog
from app.schemas import ClientErrorReport
from app.services.admin_metrics import collect_ai_metrics
from app.services.ai_telemetry import task_from_prefix


def _ai_row(
    *,
    trace_id,
    task,
    model,
    attempt=1,
    success=True,
    duration_ms=1000,
    total_ms=None,
    attempts_count=None,
    error_type=None,
    error_message=None,
    status_code=None,
    created_at=None,
):
    return AICallLog(
        trace_id=trace_id,
        task=task,
        model=model,
        provider="gemini" if model.startswith("gemini-") else "openrouter",
        attempt=attempt,
        success=success,
        duration_ms=duration_ms,
        total_ms=total_ms,
        attempts_count=attempts_count,
        error_type=error_type,
        error_message=error_message,
        status_code=status_code,
        created_at=created_at or datetime.now(timezone.utc),
    )


def _error_row(*, source="client", kind="network", message="Сеть недоступна", created_at=None, user_id=None):
    from app.services.error_log import build_error_log

    row = build_error_log(
        source=source,
        kind=kind,
        message=message,
        path="/api/v1/nutrition/logs",
        method="GET",
        user_id=user_id,
    )
    if created_at is not None:
        row.created_at = created_at
    return row


def _request(headers=None) -> Request:
    raw_headers = [
        (key.lower().encode("latin-1"), value.encode("latin-1"))
        for key, value in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/api/v1/errors/client",
        "headers": raw_headers,
        "query_string": b"",
    }
    return Request(scope)


def test_task_from_prefix_maps_every_cascade_caller():
    assert task_from_prefix("[AI Vision]") == "meal"
    assert task_from_prefix("[AI Summary]") == "daily_summary"
    assert task_from_prefix("[AI Synergy]") == "synergy"
    assert task_from_prefix("[AI Workout Preview]") == "workout_preview"
    assert task_from_prefix("[AI Workout Summary]") == "workout_summary"
    assert task_from_prefix("[AI Workout Program]") == "workout_program"
    assert task_from_prefix("something else") == "other"
    assert task_from_prefix(None) == "other"


@pytest.mark.asyncio
async def test_ai_metrics_reports_models_tasks_and_wait_times(db_session, admin_user):
    from sqlalchemy import delete

    # These assertions describe the exact payload for the rows below, so the
    # shared dev database must not contribute rows from real app usage. The
    # deletes stay inside the fixture transaction and are rolled back.
    await db_session.execute(delete(AICallLog))
    await db_session.execute(delete(ErrorLog))
    now = datetime.now(timezone.utc)
    db_session.add_all(
        [
            # Meal #1: first model timed out, second answered after 1.5s.
            _ai_row(
                trace_id="t-meal-1",
                task="meal",
                model="gemini-3.5-flash-lite",
                attempt=1,
                success=False,
                duration_ms=1000,
                error_type="timeout",
                error_message="cut off",
                created_at=now,
            ),
            _ai_row(
                trace_id="t-meal-1",
                task="meal",
                model="gemini-2.5-flash",
                attempt=2,
                success=True,
                duration_ms=1500,
                total_ms=2600,
                attempts_count=2,
                created_at=now,
            ),
            # Meal #2: the usual first-choice model answers straight away.
            _ai_row(
                trace_id="t-meal-2",
                task="meal",
                model="gemini-3.5-flash-lite",
                attempt=1,
                success=True,
                duration_ms=800,
                total_ms=800,
                attempts_count=1,
                created_at=now,
            ),
            # Daily recap answered by the same model.
            _ai_row(
                trace_id="t-sum-1",
                task="daily_summary",
                model="gemini-3.5-flash-lite",
                attempt=1,
                success=True,
                duration_ms=500,
                total_ms=500,
                attempts_count=1,
                created_at=now,
            ),
            # An older failure outside the 7-day window must be ignored.
            _ai_row(
                trace_id="t-old",
                task="meal",
                model="gemini-2.5-flash",
                attempt=1,
                success=False,
                duration_ms=9999,
                total_ms=9999,
                attempts_count=1,
                created_at=now - timedelta(days=30),
            ),
        ]
    )
    await db_session.flush()

    metrics = await collect_ai_metrics(db_session, days=7)

    assert metrics["calls"] == 3
    assert metrics["attempts"] == 4
    assert metrics["successes"] == 3
    assert metrics["failures"] == 0
    assert metrics["success_rate"] == 100.0
    # End-to-end wait: (2600 + 800 + 500) / 3; single attempt: (1000+1500+800+500) / 4.
    assert metrics["avg_total_ms"] == 1300
    assert metrics["avg_attempt_ms"] == 950

    by_task = {item["task"]: item for item in metrics["by_task"]}
    assert metrics["by_task"][0]["task"] == "meal"  # meal is always listed first

    meal = by_task["meal"]
    assert meal["calls"] == 2
    assert meal["attempts"] == 3
    assert meal["success_rate"] == 100.0
    assert meal["avg_total_ms"] == 1700
    # Both models answered once for meals; the faster one is the usual answer.
    assert meal["top_model"] == "gemini-3.5-flash-lite"
    assert meal["top_model_share"] == 50.0

    summary = by_task["daily_summary"]
    assert summary["calls"] == 1
    assert summary["top_model"] == "gemini-3.5-flash-lite"
    assert summary["top_model_share"] == 100.0

    # Tasks without calls are still present with zeroes.
    assert by_task["synergy"]["calls"] == 0
    assert by_task["synergy"]["top_model"] is None

    by_model = {item["model"]: item for item in metrics["by_model"]}
    assert by_model["gemini-3.5-flash-lite"]["attempts"] == 3
    assert by_model["gemini-3.5-flash-lite"]["successes"] == 2
    assert by_model["gemini-3.5-flash-lite"]["failures"] == 1
    assert by_model["gemini-3.5-flash-lite"]["success_rate"] == 66.7
    assert by_model["gemini-3.5-flash-lite"]["tasks"] == {"daily_summary": 1, "meal": 2}
    assert by_model["gemini-2.5-flash"]["successes"] == 1
    assert by_model["gemini-2.5-flash"]["share"] == 33.3

    assert len(metrics["daily"]) == 7
    today_point = metrics["daily"][-1]
    assert today_point["calls"] == 3
    assert today_point["failures"] == 0
    assert today_point["avg_wait_ms"] == 1300
    assert metrics["daily"][0]["calls"] == 0

    assert len(metrics["recent"]) == 4
    assert all(item["task"] != "other" for item in metrics["recent"])
    failed = [item for item in metrics["recent"] if not item["success"]]
    assert failed and failed[0]["error_type"] == "timeout"


@pytest.mark.asyncio
async def test_ai_metrics_endpoint_and_stats_highlights(db_session, admin_user):
    from sqlalchemy import delete

    # Isolated read-only check: hidden deletes are rolled back with the fixture.
    await db_session.execute(delete(AICallLog))
    await db_session.execute(delete(ErrorLog))
    now = datetime.now(timezone.utc)
    db_session.add_all(
        [
            _ai_row(
                trace_id="t-1",
                task="meal",
                model="gemini-2.5-flash",
                success=True,
                duration_ms=2000,
                total_ms=2000,
                attempts_count=1,
                created_at=now,
            ),
            _ai_row(
                trace_id="t-2",
                task="meal",
                model="gemini-2.5-flash",
                success=False,
                duration_ms=6000,
                total_ms=6000,
                attempts_count=1,
                error_type="timeout",
                created_at=now,
            ),
            _ai_row(
                trace_id="t-3",
                task="meal",
                model="gemini-3.5-flash-lite",
                success=True,
                duration_ms=1000,
                total_ms=1000,
                attempts_count=1,
                created_at=now,
            ),
        ]
    )
    await db_session.flush()

    response = await get_admin_ai_metrics(days=7, db=db_session, current_user=admin_user)
    assert response.period_days == 7
    assert response.calls == 3
    assert response.failures == 1
    meal = response.by_task[0]
    assert meal.task == "meal"
    # One successful answer each; the faster model wins the tie.
    assert meal.top_model == "gemini-3.5-flash-lite"
    assert meal.avg_total_ms == 3000

    stats = await get_admin_stats(db=db_session, current_user=admin_user)
    assert stats.meal_top_model == "gemini-3.5-flash-lite"
    assert stats.meal_avg_wait_seconds == 3.0
    assert stats.ai_calls_today == 3
    assert stats.errors_total >= 0


@pytest.mark.asyncio
async def test_client_error_endpoint_stores_network_and_js_errors(db_session, normal_user):
    from sqlalchemy import delete

    ratelimit.clear()
    marker = f"client-report-{uuid.uuid4().hex[:8]}"

    try:
        ack = await report_client_error(
            payload=ClientErrorReport(
                kind="network",
                message=f"Сеть недоступна (GET /api/v1/nutrition/logs) {marker}",
                path="/api/v1/nutrition/logs",
                url="https://mylofi.live/api/v1/nutrition/logs",
                method="GET",
                context={"online": False},
            ),
            request=_request({"user-agent": "TestBrowser/1.0"}),
            db=db_session,
            current_user=normal_user,
        )
        assert ack.ok is True
        assert ack.id is not None

        stored = await db_session.get(ErrorLog, ack.id)
        assert stored.source == "network"
        assert stored.kind == "network"
        assert stored.user_id == normal_user.id
        assert stored.path == "/api/v1/nutrition/logs"
        assert stored.user_agent == "TestBrowser/1.0"
        assert "online" in (stored.details or "")

        # Unknown kinds are normalised instead of rejected: telemetry must not break the client.
        ack2 = await report_client_error(
            payload=ClientErrorReport(
                kind="api",
                message=f"HTTP 502 on GET /api/v1/meals {marker}",
                status_code=502,
            ),
            request=_request(),
            db=db_session,
            current_user=None,
        )
        stored2 = await db_session.get(ErrorLog, ack2.id)
        assert stored2.kind == "http"
        assert stored2.status_code == 502
        assert stored2.source == "client"
    finally:
        # The endpoint commits (as it must for real reports), so clean up the
        # rows it wrote instead of relying on the fixture rollback.
        await db_session.execute(
            delete(ErrorLog).where(ErrorLog.message.like(f"%{marker}%"))
        )
        await db_session.commit()


async def _list_errors(db, user, **overrides):
    params = {
        "source": None,
        "kind": None,
        "search": None,
        "days": None,
        "page": 1,
        "page_size": 20,
    }
    params.update(overrides)
    return await list_errors(db=db, current_user=user, **params)


@pytest.mark.asyncio
async def test_admin_error_list_filters_counts_and_delete(db_session, admin_user, normal_user):
    from sqlalchemy import delete

    marker = f"errlog-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc)
    db_session.add_all(
        [
            _error_row(source="client", kind="network", message=f"Offline fetch failed {marker}", created_at=now, user_id=normal_user.id),
            _error_row(source="client", kind="network", message=f"Offline fetch failed {marker}", created_at=now),
            _error_row(source="client", kind="js", message=f"TypeError: x is undefined {marker}", created_at=now),
            _error_row(source="ai", kind="ai_cascade_failed", message=f"All 3 attempted models failed {marker}", created_at=now),
            _error_row(source="server", kind="unhandled_exception", message=f"ZeroDivisionError: division by zero {marker}", created_at=now - timedelta(days=10)),
        ]
    )
    await db_session.flush()

    try:
        page = await _list_errors(db_session, admin_user, search=marker)
        assert page.total == 5
        assert {bucket.key: bucket.count for bucket in page.by_source} == {
            "client": 3,
            "ai": 1,
            "server": 1,
        }
        assert page.total_all >= 5
        # The period filter keeps the 10-day-old server row out of by_source.
        recent_only = await _list_errors(db_session, admin_user, search=marker, days=7)
        assert recent_only.total == 4
        assert {bucket.key for bucket in recent_only.by_source} == {"client", "ai"}

        # Recurrence count groups identical fingerprints across the whole log.
        offline_rows = [item for item in page.items if item.message == f"Offline fetch failed {marker}"]
        assert [item.occurrences for item in offline_rows] == [2, 2]
        owned = next(item for item in offline_rows if item.user_id == normal_user.id)
        assert owned.user_email == normal_user.email

        # Source filter narrows both rows and kind breakdown.
        ai_page = await _list_errors(db_session, admin_user, search=marker, source="ai")
        assert ai_page.total == 1
        assert ai_page.items[0].kind == "ai_cascade_failed"
        assert [bucket.key for bucket in ai_page.by_kind] == ["ai_cascade_failed"]
        # by_source stays global over the search/period so the source chips do not disappear.
        assert {bucket.key for bucket in ai_page.by_source} == {"client", "ai", "server"}

        found = await _list_errors(db_session, admin_user, search=f"undefined {marker}")
        assert found.total == 1
        assert found.items[0].kind == "js"

        # Delete one row (commits, so everything is cleaned up in finally).
        deleted_one = await delete_error(error_id=offline_rows[0].id, db=db_session, current_user=admin_user)
        assert deleted_one.deleted == 1
        after_one = await _list_errors(db_session, admin_user, search=marker)
        assert after_one.total == 4

        # Clear only entries older than 7 days: our 10-day-old row must go.
        old_row = next(item for item in after_one.items if item.kind == "unhandled_exception")
        cleared_old = await clear_errors(older_than_days=7, db=db_session, current_user=admin_user)
        assert cleared_old.deleted >= 1
        after_old = await _list_errors(db_session, admin_user, search=marker)
        assert after_old.total == 3
        assert all(item.id != old_row.id for item in after_old.items)
    finally:
        await db_session.execute(
            delete(ErrorLog).where(ErrorLog.message.like(f"%{marker}%"))
        )
        await db_session.commit()
