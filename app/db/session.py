from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from app.core.config import get_settings

settings = get_settings()

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
)

async_session_maker = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    async with async_session_maker() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_db() -> None:
    """Verify the database connection.

    Schema creation belongs to Alembic (`alembic upgrade head`); the startup
    hook used to run Base.metadata.create_all, which could mask missed
    migrations and leave the schema out of sync with the migration chain.
    """
    async with engine.connect() as conn:
        await conn.execute(select(1))


async def close_db() -> None:
    await engine.dispose()