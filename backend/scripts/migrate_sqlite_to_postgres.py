"""
Safe, non-destructive SQLite -> PostgreSQL migration helper for BlockMind.
Usage:
  python scripts/migrate_sqlite_to_postgres.py --source sqlite:///./data/blockmind.db --target postgresql+psycopg://...
"""
import argparse
import sys
from pathlib import Path

from sqlalchemy import create_engine, inspect, text

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.db.base import Base  # noqa: E402
import app.models  # noqa: E402, F401


def migrate(source_url: str, target_url: str) -> None:
    if target_url.startswith("postgres://"):
        target_url = "postgresql+psycopg://" + target_url[len("postgres://") :]
    elif target_url.startswith("postgresql://") and "+psycopg" not in target_url:
        target_url = "postgresql+psycopg://" + target_url[len("postgresql://") :]

    src_engine = create_engine(source_url)
    dst_engine = create_engine(target_url, pool_pre_ping=True)

    Base.metadata.create_all(bind=dst_engine)

    dst_inspector = inspect(dst_engine)
    existing_tables = set(dst_inspector.get_table_names())

    with src_engine.connect() as src_conn, dst_engine.begin() as dst_conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue
            existing_count = dst_conn.execute(
                text(f'SELECT COUNT(*) FROM "{table.name}"')
            ).scalar_one()
            if existing_count > 0:
                print(f"[SKIP] {table.name}: target already has {existing_count} row(s).")
                continue

            rows = src_conn.execute(table.select()).mappings().all()
            if not rows:
                print(f"[EMPTY] {table.name}: 0 rows.")
                continue

            dst_conn.execute(table.insert(), [dict(r) for r in rows])
            # Advance PostgreSQL serial sequence if table has an integer id PK
            if "id" in table.c and table.c.id.primary_key:
                dst_conn.execute(
                    text(
                        f"SELECT setval(pg_get_serial_sequence('{table.name}', 'id'), "
                        f"COALESCE((SELECT MAX(id) FROM \"{table.name}\"), 1))"
                    )
                )
            print(f"[COPIED] {table.name}: {len(rows)} row(s).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Migrate BlockMind SQLite DB to PostgreSQL safely")
    parser.add_argument("--source", required=True, help="Source SQLite SQLAlchemy URL")
    parser.add_argument("--target", required=True, help="Target PostgreSQL SQLAlchemy URL")
    args = parser.parse_args()
    migrate(args.source, args.target)
