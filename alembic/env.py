import sys
import os
from logging.config import fileConfig
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context

# Add the project root to the path
sys.path.append(os.path.dirname(os.path.dirname(__file__)))

from app.core.config import get_settings
from app.db.session import Base
from app.models import *

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

# Interpret the config file for Python logging.
# This line sets up loggers basically.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# add your model's MetaData object here
# for 'autogenerate' support
target_metadata = Base.metadata

# Get database URL from settings
settings = get_settings()
config.set_main_option("sqlalchemy.url", settings.DATABASE_URL)


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    from sqlalchemy import inspect, text

    inspector = inspect(connection)
    has_version = inspector.has_table("alembic_version")
    has_users = inspector.has_table("users")

    # Bootstrap a completely empty database (or a legacy DB created by
    # Base.metadata.create_all before migrations existed): create the current
    # schema from metadata and stamp the head revision. Existing databases keep
    # following the normal incremental migration chain.
    if not has_version:
        if not has_users:
            Base.metadata.create_all(connection)
        from alembic.script import ScriptDirectory

        script = ScriptDirectory.from_config(config)
        head = script.get_current_head()
        connection.execute(
            text(
                "CREATE TABLE alembic_version "
                "(version_num VARCHAR(64) NOT NULL PRIMARY KEY)"
            )
        )
        if head:
            connection.execute(
                text("INSERT INTO alembic_version (version_num) VALUES (:v)"),
                {"v": head},
            )
        connection.commit()
        return

    # The inspection queries above autobegin a transaction on this connection.
    # End it before Alembic configures the context; otherwise its
    # begin_transaction() would nest inside an implicit transaction that gets
    # rolled back when the connection closes, silently discarding the migration.
    if connection.in_transaction():
        connection.rollback()

    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Run migrations in 'online' mode with async engine."""
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    import asyncio
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()