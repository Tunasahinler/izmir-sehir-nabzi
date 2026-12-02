"""Copies the data in the local database to the cloud database (Neon).

Rows are matched by their natural keys (dam name, station id, market + the
municipality's product id), never by our SERIAL ids: the same dam can get a
different id in each database. Rows that already exist in the cloud are left
as they are, so running this again only adds what is missing.

Each table is sent with COPY into a temporary table and then inserted with one
INSERT ... SELECT, which is much faster over the internet than row-by-row inserts.

Usage:  python -m nabiz.sync_cloud
Needs CLOUD_DATABASE_URL in .env (the local database is read as usual).
"""
import os
import sys
import time
from pathlib import Path

import psycopg
from psycopg.rows import tuple_row

from nabiz.db import database_url, get_connection

SCHEMA = Path(__file__).parent.parent / "sql" / "schema.sql"

# (table, query on the local database, temp table columns, insert into the cloud table)
# Parents come before children so the joins in the inserts find their rows.
TABLES = [
    (
        "dams",
        "SELECT name FROM dams",
        [("name", "VARCHAR(100)")],
        "INSERT INTO dams (name) SELECT name FROM tmp ON CONFLICT (name) DO NOTHING",
    ),
    (
        "dam_readings",
        """SELECT d.name, r.reading_date, r.occupancy_rate, r.water_volume_m3, r.water_level_m
           FROM dam_readings r JOIN dams d ON d.id = r.dam_id""",
        [("name", "VARCHAR(100)"), ("reading_date", "DATE"), ("occupancy_rate", "NUMERIC(5,2)"),
         ("water_volume_m3", "NUMERIC(14,0)"), ("water_level_m", "NUMERIC(7,2)")],
        """INSERT INTO dam_readings (dam_id, reading_date, occupancy_rate, water_volume_m3, water_level_m)
           SELECT d.id, t.reading_date, t.occupancy_rate, t.water_volume_m3, t.water_level_m
           FROM tmp t JOIN dams d ON d.name = t.name
           ON CONFLICT (dam_id, reading_date) DO NOTHING""",
    ),
    (
        "air_stations",
        "SELECT id, name FROM air_stations",
        [("id", "INTEGER"), ("name", "VARCHAR(100)")],
        "INSERT INTO air_stations (id, name) SELECT id, name FROM tmp ON CONFLICT (id) DO NOTHING",
    ),
    (
        "air_readings",
        "SELECT station_id, pollutant, measured_on, value FROM air_readings",
        [("station_id", "INTEGER"), ("pollutant", "VARCHAR(10)"), ("measured_on", "DATE"),
         ("value", "NUMERIC(8,2)")],
        """INSERT INTO air_readings (station_id, pollutant, measured_on, value)
           SELECT station_id, pollutant, measured_on, value FROM tmp
           ON CONFLICT (station_id, pollutant, measured_on) DO NOTHING""",
    ),
    (
        "products",
        "SELECT market, source_id, name, unit, category FROM products",
        [("market", "VARCHAR(20)"), ("source_id", "INTEGER"), ("name", "VARCHAR(100)"),
         ("unit", "VARCHAR(20)"), ("category", "VARCHAR(50)")],
        """INSERT INTO products (market, source_id, name, unit, category)
           SELECT market, source_id, name, unit, category FROM tmp
           ON CONFLICT (market, source_id) DO NOTHING""",
    ),
    (
        "market_prices",
        """SELECT p.market, p.source_id, m.price_date, m.min_price, m.avg_price, m.max_price
           FROM market_prices m JOIN products p ON p.id = m.product_id""",
        [("market", "VARCHAR(20)"), ("source_id", "INTEGER"), ("price_date", "DATE"),
         ("min_price", "NUMERIC(10,2)"), ("avg_price", "NUMERIC(10,2)"), ("max_price", "NUMERIC(10,2)")],
        """INSERT INTO market_prices (product_id, price_date, min_price, avg_price, max_price)
           SELECT p.id, t.price_date, t.min_price, t.avg_price, t.max_price
           FROM tmp t JOIN products p ON p.market = t.market AND p.source_id = t.source_id
           ON CONFLICT (product_id, price_date) DO NOTHING""",
    ),
]


def copy_table(local: psycopg.Connection, cloud: psycopg.Connection,
               query: str, columns: list[tuple[str, str]], insert: str) -> tuple[int, int]:
    """Sends one table to the cloud. Returns (rows read locally, rows newly added in the cloud)."""
    names = ", ".join(name for name, _ in columns)
    definition = ", ".join(f"{name} {type_}" for name, type_ in columns)
    read = 0
    with cloud.transaction():
        cloud.execute(f"CREATE TEMP TABLE tmp ({definition}) ON COMMIT DROP")
        with local.cursor(row_factory=tuple_row) as source, \
             cloud.cursor().copy(f"COPY tmp ({names}) FROM STDIN") as target:
            for row in source.stream(query):
                target.write_row(row)
                read += 1
        added = cloud.execute(insert).rowcount
    return read, added


def main() -> int:
    cloud_url = os.environ.get("CLOUD_DATABASE_URL")
    if not cloud_url:
        print("CLOUD_DATABASE_URL .env dosyasında yok.")
        return 1
    if database_url():
        print("DATABASE_URL ayarlı: kaynak da bulut olurdu. Yerel veritabanından kopyalamak için onu kaldır.")
        return 1

    with get_connection() as local, psycopg.connect(cloud_url, autocommit=True) as cloud:
        cloud.execute(SCHEMA.read_text(encoding="utf-8"))  # make sure the tables exist
        for table, query, columns, insert in TABLES:
            started = time.monotonic()
            read, added = copy_table(local, cloud, query, columns, insert)
            print(f"{table:14} {read:>7} satır okundu, {added:>7} yeni eklendi  ({time.monotonic() - started:.1f} sn)")
    print("Bitti.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
