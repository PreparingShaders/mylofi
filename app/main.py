import math
import mimetypes
import os
import asyncio
import logging
import traceback
from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.db.session import get_db, init_db, close_db, async_session_maker
from app.models import Feedback, Meal, User
from app.services.ai_summary import generate_pending_daily_summaries
from app.services.nutrition import fail_stale_meals
from app.services.ai_workout_program_service import fail_stale_workout_programs
from app.services.ai_workout_service import fail_stale_workout_plans
from app.services.job_queue import background_job_worker, reset_running_jobs
from app.services.error_log import record_error_best_effort
from app.services.workout import seed_exercise_catalog
from app.api.v1.routes import router as api_router
from app.api.v1.admin import router as admin_router

# Windows does not map .woff2 in the registry, so StaticFiles would serve the
# self-hosted Inter files as text/plain and browsers could reject them.
mimetypes.add_type('font/woff2', '.woff2')
mimetypes.add_type('font/woff', '.woff')

settings = get_settings()

# Teach Pillow to decode HEIC/HEIF (iPhone/Mac photos). Without this,
# Image.open on a HEIC upload raises UnidentifiedImageError and the meal
# analysis fails with "Не удалось прочитать фото". Guarded so a missing
# optional dependency never blocks startup.
try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:  # pragma: no cover - optional dependency
    logging.getLogger(__name__).warning(
        "pillow_heif not installed; HEIC/HEIF uploads will not decode"
    )

# Uvicorn only configures its own loggers, so service modules (background
# tasks, services) would otherwise never reach the console. Keep uvicorn's own
# formatting but at one consistent level.
logging.basicConfig(
    level=settings.LOG_LEVEL.upper(),
    format="%(asctime)s %(levelname)-8s %(name)s: %(message)s",
    force=True,
)

# httpx, httpcore, and sqlalchemy.engine log every request/query line at INFO or DEBUG:
# without this the console echoes every SQL statement and parameter.
for _noisy_logger in ("httpx", "httpcore", "sqlalchemy", "sqlalchemy.engine"):
    logging.getLogger(_noisy_logger).setLevel(logging.WARNING)


# Handle on the startup recap task. A bare `create_task` result can be garbage
# collected mid-flight, which would kill the run halfway through its users.
_daily_summary_task: asyncio.Task | None = None
_stuck_meal_cleanup_task: asyncio.Task | None = None
_job_worker_task: asyncio.Task | None = None


async def _write_yesterday_summaries() -> None:
    """Best-effort daily recap for the day that just ended.

    Runs in the background: it is one model call per user, and startup must not
    wait for the upstream. A failure here is logged and nothing else - the recap
    is also generated on demand when the user opens that day.
    """
    try:
        async with async_session_maker() as session:
            written = await generate_pending_daily_summaries(session)
        if written:
            logging.getLogger(__name__).info(f"[Startup] Wrote {written} daily summary/summaries")
    except Exception:
        logging.getLogger(__name__).exception("[Startup] Daily summary pass failed")


async def _stuck_meal_cleanup_loop() -> None:
    """Periodically fail meals stuck in PENDING/PROCESSING.

    Background tasks don't survive process restarts. If the worker dies while
    `process_meal_photo_task` is running, the meal stays PROCESSING forever.
    The startup `fail_stale_meals` catches restarts, but a crash mid-run
    leaves a gap. This loop closes it by running every minute.
    """
    logger = logging.getLogger(__name__)
    passes = 0
    while True:
        try:
            await asyncio.sleep(60)
            passes += 1
            async with async_session_maker() as session:
                healed = await fail_stale_meals(session)
                if healed:
                    logger.info(f"[Cleanup] Failed {healed} stuck meal(s)")
                # Food-habit compaction: drop rows that decayed below the
                # retention floor (effective score < 0.5 and not seen for 120+
                # days). Every ~6 hours is plenty for a daily-granularity cache.
                if passes % 360 == 0:
                    try:
                        from app.services.food_habits import prune_food_habits

                        removed_habits = await prune_food_habits(session)
                        if removed_habits:
                            logger.info(
                                f"[Cleanup] Pruned {removed_habits} stale food habit(s)"
                            )
                    except Exception:
                        logger.warning("[Cleanup] Habit pruning failed", exc_info=True)
                # A background program task that died with a worker must not
                # stay "Готовится…" forever; fail it so the user can retry.
                stale_programs = await fail_stale_workout_programs(
                    session, older_than_minutes=3
                )
                if stale_programs:
                    logger.info(
                        f"[Cleanup] Failed {stale_programs} stuck workout program(s)"
                    )
                stale_plans = await fail_stale_workout_plans(session, older_than_minutes=5)
                if stale_plans:
                    logger.info(
                        f"[Cleanup] Failed {stale_plans} stuck AI workout plan(s)"
                    )
        except asyncio.CancelledError:
            break
        except Exception:
            logger.exception("[Cleanup] Stuck meal cleanup pass failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    await init_db()
    global _daily_summary_task, _stuck_meal_cleanup_task, _job_worker_task
    async with async_session_maker() as session:
        # A restart is the usual reason a meal never left pending/processing:
        # the analysis task died with the previous process and cannot report
        # back, so those rows are failed before anyone can poll them.
        healed = await fail_stale_meals(session)
        if healed:
            logging.getLogger(__name__).info(f"[Startup] Failed {healed} stuck meal(s)")
        healed_programs = await fail_stale_workout_programs(session)
        if healed_programs:
            logging.getLogger(__name__).info(
                f"[Startup] Failed {healed_programs} stuck workout program(s)"
            )
        await seed_exercise_catalog(session)
    # Daily recaps are generated on demand with the client's tz_offset. The old
    # startup batch ran in UTC for every user and could file a recap under the
    # wrong local day for non-UTC users (and that stored row was then served as
    # ready), so it is no longer started automatically.
    await reset_running_jobs()
    _stuck_meal_cleanup_task = asyncio.create_task(_stuck_meal_cleanup_loop())
    _job_worker_task = asyncio.create_task(background_job_worker())
    yield
    # Shutdown: cancel background loops and await them so no task is left
    # running after the DB pool is closed.
    tasks = [
        task
        for task in (_daily_summary_task, _stuck_meal_cleanup_task, _job_worker_task)
        if task is not None
    ]
    for task in tasks:
        task.cancel()
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)
    _daily_summary_task = None
    _stuck_meal_cleanup_task = None
    _job_worker_task = None
    await close_db()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    lifespan=lifespan,
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
    openapi_url="/openapi.json" if settings.DEBUG else None,
)

# The default validation handler echoes the offending `input` value. JSON
# allows the NaN/Infinity literals, but Starlette refuses to serialize them
# (allow_nan=False), so rejecting NaN used to answer 500 instead of 422.
def _json_safe(value):
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    return value


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": jsonable_encoder(_json_safe(exc.errors()))},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Record unexpected server errors in the admin error log.

    The response stays a generic 500 so internals never leak to the client;
    the full traceback is kept in ``error_logs`` for the admin panel and in
    the regular application log.
    """
    logging.getLogger(__name__).exception(
        "[Server] Unhandled error on %s %s", request.method, request.url.path
    )
    await record_error_best_effort(
        source="server",
        kind="unhandled_exception",
        message=f"{type(exc).__name__}: {exc}",
        path=request.url.path,
        method=request.method,
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        user_agent=request.headers.get("user-agent"),
        details={
            "traceback": traceback.format_exc()[-6000:],
            "query": str(request.url.query)[:500],
        },
    )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error"},
    )


# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# The minified frontend bundle and CSS are still mostly text that compresses
# 4-6x. Gzip at the edge is the cheapest first-load win; already-compressed
# WebP uploads simply gain nothing.
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Defence-in-depth headers for the PWA shell and API.

    Tailwind is precompiled and all fonts/SDKs are self-hosted, so script and
    style sources are limited to the app origin (inline blocks remain for the
    anti-flash theme init and service-worker registration and are paired with
    output escaping, not treated as a replacement for it). Framing, plugins
    and third-party origins are blocked.
    """
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    # A service worker's scope is capped at its script's directory by default.
    # The shell worker lives under /static but has to control "/" to answer
    # navigations from the cached app shell and to keep the PWA usable offline.
    if request.url.path == "/static/sw.js":
        response.headers["Service-Worker-Allowed"] = "/"
    # Content-hashed build outputs never change at the same URL. The entry HTML,
    # manifest and service worker must always revalidate so a new build is
    # picked up; index.html/sw.js are generated by scripts/build_frontend.mjs.
    path = request.url.path
    if path.startswith("/static/dist/") and path != "/static/dist/manifest.json":
        response.headers.setdefault(
            "Cache-Control", "public, max-age=31536000, immutable"
        )
    elif path in (
        "/",
        "/static/index.html",
        "/static/sw.js",
        "/static/manifest.json",
        "/static/dist/manifest.json",
        # Un-hashed lazy asset loaded only inside Telegram: revalidate so a
        # deploy is picked up even though Telegram unregisters the SW.
        "/static/js/telegram-web-app.js",
    ):
        response.headers.setdefault("Cache-Control", "no-cache")
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' 'unsafe-hashes'; "
        "style-src 'self' 'unsafe-inline'; "
        "font-src 'self'; "
        "img-src 'self' data: blob: https:; "
        "connect-src 'self' https: wss:; "
        "worker-src 'self' blob:; "
        "manifest-src 'self'; "
        "base-uri 'self'; "
        "form-action 'self'; "
        "frame-ancestors 'none'; "
        "object-src 'none'",
    )
    return response

# API routes
app.include_router(api_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1/admin")

# Static files (for PWA frontend)
app.mount("/static", StaticFiles(directory="static"), name="static")

# Uploaded meal photos are private data: they are served through an ownership
# check (owner or admin) instead of a public static mount. The path is still
# the same `/uploads/...` URL used by the cards, so no frontend change is needed.
UPLOAD_ROOT = os.path.realpath(settings.UPLOAD_DIR)
os.makedirs(UPLOAD_ROOT, exist_ok=True)
os.makedirs(os.path.join(UPLOAD_ROOT, "thumbnails"), exist_ok=True)


@app.get("/uploads/{file_path:path}")
async def serve_uploaded_file(
    file_path: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    requested = os.path.realpath(os.path.join(UPLOAD_ROOT, file_path))
    if not requested.startswith(UPLOAD_ROOT + os.sep) or not os.path.isfile(requested):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    suffix = os.path.relpath(requested, UPLOAD_ROOT).replace(os.sep, "/")
    # DB rows were written with the platform separator (``./uploads\thumbnails\x``)
    # while the request suffix arrives with ``/``. Both spellings and the
    # normalized form are checked; without the first candidate every thumbnail
    # (which lives one directory deeper) answered 404 on Windows.
    native_suffix = suffix.replace("/", os.sep)
    stored_candidates = (
        os.path.join(settings.UPLOAD_DIR, native_suffix),
        os.path.join(settings.UPLOAD_DIR, suffix),
        os.path.normpath(os.path.join(settings.UPLOAD_DIR, native_suffix)),
    )

    meal = (
        await db.execute(
            select(Meal)
            .where(
                or_(
                    Meal.photo_path.in_(stored_candidates),
                    Meal.photo_thumbnail_path.in_(stored_candidates),
                )
            )
            .limit(1)
        )
    ).scalar_one_or_none()

    if meal is not None:
        if meal.user_id != current_user.id and not current_user.is_admin:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    else:
        feedback = (
            await db.execute(
                select(Feedback).where(Feedback.images.like(f"%{suffix}%")).limit(1)
            )
        ).scalar_one_or_none()
        if feedback is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
        if feedback.user_id != current_user.id and not current_user.is_admin:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    return FileResponse(
        requested,
        headers={"Cache-Control": "private, no-store"},
    )


@app.get("/health")
async def health_check():
    return {"status": "ok", "version": settings.APP_VERSION}


@app.get("/")
async def serve_index():
    with open("static/index.html", "r", encoding="utf-8") as f:
        return HTMLResponse(content=f.read())