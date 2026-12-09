import asyncio

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.services.auth import create_user_tokens, rotate_refresh_token, validate_refresh_token


@pytest.mark.asyncio
async def test_refresh_rotation_grace_period_reissues_valid_pair(normal_user, db_session):
    """A duplicate rotation of an already-rotated refresh token, within the
    grace window, must hand back a freshly issued, valid token pair instead of
    401 - the session stays intact even though the pair is not identical."""
    user = normal_user
    _, refresh_token = await create_user_tokens(db_session, user)

    # First rotation revokes the token and issues a new pair.
    at1, rt1 = await rotate_refresh_token(db_session, refresh_token)

    # The old token is now revoked: a plain validation fails.
    assert await validate_refresh_token(db_session, refresh_token) is None

    # Duplicate rotation of the revoked token re-issues a fresh valid pair.
    at2, rt2 = await rotate_refresh_token(db_session, refresh_token)

    # The re-issued refresh token must be valid and belong to the same user.
    user_again = await validate_refresh_token(db_session, rt2)
    assert user_again is not None
    assert user_again.id == user.id

    # The freshly issued pair is a real, new credential (not the consumed one).
    assert rt2 != refresh_token
    assert (at2, rt2) != (at1, rt1)


@pytest.mark.asyncio
async def test_concurrent_refresh_rotation_keeps_session_valid(normal_user, db_session):
    """Concurrent rotations of the same refresh token must all end with a valid
    session: every successful rotation yields a working refresh token and the
    consumed token is revoked. Pairs need not be identical across callers."""
    user = normal_user
    _, refresh_token = await create_user_tokens(db_session, user)

    settings = get_settings()
    engine = create_async_engine(settings.DATABASE_URL, echo=False, pool_pre_ping=False)
    maker = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False, autoflush=False
    )

    async def rotate() -> tuple[str, str]:
        async with maker() as session:
            return await rotate_refresh_token(session, refresh_token)

    results = await asyncio.gather(*[rotate() for _ in range(8)], return_exceptions=True)
    await engine.dispose()

    successes = [r for r in results if not isinstance(r, Exception)]
    assert len(successes) >= 1, "at least one concurrent rotation must succeed"

    # Every successful rotation must yield a valid, non-consumed refresh token.
    for _access, new_refresh in successes:
        assert new_refresh != refresh_token
        user_again = await validate_refresh_token(db_session, new_refresh)
        assert user_again is not None
        assert user_again.id == user.id

    # The originally presented token is revoked.
    assert await validate_refresh_token(db_session, refresh_token) is None