"""The v1 API, split by feature.

`app.api.v1.routes` used to be one ~2200-line module. It is now a package whose
sub-routers are included here in the original order, so the URL space, the
OpenAPI document and route precedence are unchanged.
"""

from fastapi import APIRouter

from app.api.deps import (  # noqa: F401 - re-exported for existing callers
    get_current_admin_user,
    get_current_user,
    get_optional_current_user,
)

from . import ai, auth, errors, feedback, features, nutrition, programs, sessions, telegram, users, workouts, ws
from ._common import _enforce_rate_limit  # noqa: F401 - used by tests
from .feedback import create_feedback  # noqa: F401 - used by tests
from .users import _user_me  # noqa: F401 - used by tests

router = APIRouter()

for _module in (auth, telegram, users, features, feedback, errors, nutrition, workouts, programs, sessions, ai, ws):
    router.include_router(_module.router)

__all__ = [
    "router",
    "create_feedback",
    "get_current_admin_user",
    "get_current_user",
    "get_optional_current_user",
    "_enforce_rate_limit",
    "_user_me",
]
