"""Database connection.

Two ways to connect:
- DATABASE_URL set (cloud, e.g. in GitHub Actions): a full connection string
  like postgresql://user:password@host/dbname?sslmode=require
- otherwise (local): PGHOST, PGUSER, PGPASSWORD... from .env, database NABIZ_DB.
"""
import os

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

# The local database name is fixed here (not read from PGDATABASE) so this project
# never writes into another project's database by accident.
DB_NAME = os.environ.get("NABIZ_DB", "izmir_nabiz")


def database_url() -> str | None:
    # A value pasted into a dashboard can bring a line break or the quotes from .env along;
    # a connection string never starts or ends with either, so they are dropped.
    url = os.environ.get("DATABASE_URL", "").strip().strip("'\"").strip()
    return url or None


def get_connection(dbname: str = DB_NAME) -> psycopg.Connection:
    url = database_url()
    if url:
        return psycopg.connect(url, autocommit=True, row_factory=dict_row)
    return psycopg.connect(dbname=dbname, autocommit=True, row_factory=dict_row)
