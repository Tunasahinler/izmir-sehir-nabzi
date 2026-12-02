"""Database connection. Host, user and password come from .env (PGHOST, PGUSER, PGPASSWORD...)."""
import os

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

# The database name is fixed here (not read from PGDATABASE) so this project
# never writes into another project's database by accident.
DB_NAME = os.environ.get("NABIZ_DB", "izmir_nabiz")


def get_connection(dbname: str = DB_NAME) -> psycopg.Connection:
    return psycopg.connect(dbname=dbname, autocommit=True, row_factory=dict_row)
