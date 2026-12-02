"""Creates the izmir_nabiz database (if missing), its tables and reference data. Safe to run more than once.

With DATABASE_URL set (cloud), the database already exists, so only the tables are created.
"""
from pathlib import Path

import psycopg
from psycopg import sql

from nabiz.db import DB_NAME, database_url, get_connection

SQL_DIR = Path(__file__).parent / "sql"
SQL_FILES = ("schema.sql", "reference.sql")      # tables first, then locations and capacities


def apply_schema(conn: psycopg.Connection) -> None:
    for name in SQL_FILES:
        conn.execute((SQL_DIR / name).read_text(encoding="utf-8"))


def create_database(db_name: str) -> None:
    with psycopg.connect(dbname="postgres", autocommit=True) as conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (db_name,)).fetchone()
        if exists:
            print(f"Veritabanı zaten var: {db_name}")
        else:
            conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(db_name)))
            print(f"Veritabanı oluşturuldu: {db_name}")


def main() -> None:
    if not database_url():
        create_database(DB_NAME)
    with get_connection() as conn:
        apply_schema(conn)
    print("Tablolar hazır.")


if __name__ == "__main__":
    main()
