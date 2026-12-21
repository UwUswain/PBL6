"""Database engine and session factory. DATABASE_URL comes from the environment (docker compose sets it)."""

import os

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import StaticPool

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql+psycopg://pbl6:pbl6@localhost:5432/pbl6")

_sqlite = DATABASE_URL.startswith("sqlite")
# In-memory SQLite (tests) needs one shared connection, or every session would see an empty database.
# A SQLite file (local runs) must not share one: two requests at once would mix their transactions, and one's
# rollback would undo the other's committed-looking insert. Each gets its own connection and waits up to 15 s for a write lock.
_memory = _sqlite and DATABASE_URL.rstrip("/") in ("sqlite:", "sqlite://") or ":memory:" in DATABASE_URL
_sqlite_args = ({"connect_args": {"check_same_thread": False}, "poolclass": StaticPool} if _memory
                else {"connect_args": {"check_same_thread": False, "timeout": 15}})
engine = create_engine(DATABASE_URL, pool_pre_ping=not _sqlite, **(_sqlite_args if _sqlite else {}))
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass
