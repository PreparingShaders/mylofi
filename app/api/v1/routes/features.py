"""Public runtime feature flags.

Only non-sensitive, global presentation switches are exposed here; the client
reads them on startup and when it returns to the foreground.
"""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.schemas import FeatureFlags
from app.services.features import get_feature_flags

router = APIRouter()


@router.get("/features", response_model=FeatureFlags)
async def get_features(
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store"
    flags = await get_feature_flags(db)
    return FeatureFlags(**flags)
