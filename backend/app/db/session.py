from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, event, inspect, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import BACKEND_DIR, get_settings
from app.db.base import Base
import app.models  # noqa: F401 - ensures ORM models are registered with Base.metadata


def _resolve_database_url(raw_url: str) -> str:
    """Resolve SQLite paths and normalize PostgreSQL URLs for psycopg v3."""
    if raw_url.startswith("postgres://"):
        raw_url = "postgresql+psycopg://" + raw_url[len("postgres://") :]
    elif raw_url.startswith("postgresql://") and "+psycopg" not in raw_url:
        raw_url = "postgresql+psycopg://" + raw_url[len("postgresql://") :]

    url = make_url(raw_url)
    if url.drivername.startswith("sqlite") and url.database and url.database != ":memory:":
        db_path = Path(url.database)
        if not db_path.is_absolute():
            db_path = (BACKEND_DIR / db_path).resolve()
        db_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{db_path.as_posix()}"
    return raw_url


settings = get_settings()
resolved_db_url = _resolve_database_url(settings.database_url)
is_sqlite = resolved_db_url.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}
engine_kwargs = {"connect_args": connect_args, "echo": False}
if not is_sqlite:
    engine_kwargs.update(
        {
            "pool_pre_ping": True,
            "pool_size": 10,
            "max_overflow": 20,
            "pool_recycle": 1800,
        }
    )

engine = create_engine(resolved_db_url, **engine_kwargs)

if resolved_db_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
        if ":memory:" not in resolved_db_url:
            cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _ensure_phase6_columns() -> None:
    """Safely add Phase 5/6 columns to existing SQLite tables without breaking records."""
    inspector = inspect(engine)
    table_names = set(inspector.get_table_names())

    alterations = {
        "tasks": [
            ("parent_task_id", "INTEGER"),
            ("subtask_key", "VARCHAR(64)"),
            ("blockchain_task_id", "INTEGER"),
            ("result_hash", "VARCHAR(128)"),
            ("verification_status", "VARCHAR(32)"),
            ("blockchain_tx_hash", "VARCHAR(128)"),
            ("blockchain_network", "VARCHAR(64)"),
        ],
        "agents": [
            ("blockchain_agent_id", "INTEGER"),
            ("wallet_address", "VARCHAR(64)"),
            ("contract_address", "VARCHAR(64)"),
            ("registration_tx_hash", "VARCHAR(128)"),
            ("blockchain_network", "VARCHAR(64)"),
        ],
        "transactions": [
            ("owner_id", "INTEGER"),
            ("block_number", "INTEGER"),
            ("network", "VARCHAR(64)"),
            ("contract_address", "VARCHAR(64)"),
            ("error_message", "TEXT"),
        ],
    }

    with engine.begin() as conn:
        for table, columns in alterations.items():
            if table not in table_names:
                continue
            existing = {c["name"] for c in inspector.get_columns(table)}
            for col_name, col_type in columns:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_type}"))


def init_db() -> None:
    """Create database tables and seed/update baseline platform metadata."""
    from app.models.system import SystemMetadata

    Base.metadata.create_all(bind=engine)
    _ensure_phase6_columns()
    with SessionLocal() as db:
        existing = db.execute(
            select(SystemMetadata).where(SystemMetadata.key == "current_phase")
        ).scalar_one_or_none()
        if existing is None:
            db.add(SystemMetadata(key="current_phase", value="phase_7_marketplace"))
        elif existing.value in (
            "phase_1_setup",
            "phase_3_backend",
            "phase_4_llm",
            "phase_5_multi_agent",
            "phase_6_blockchain",
        ):
            existing.value = "phase_7_marketplace"
        db.commit()


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
