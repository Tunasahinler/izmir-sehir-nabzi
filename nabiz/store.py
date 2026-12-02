"""Saving parsed rows into PostgreSQL.

Every save is an "upsert" (INSERT ... ON CONFLICT DO UPDATE): running the collector
twice for the same day updates the rows instead of creating duplicates.
"""
import psycopg


def save_dams(conn: psycopg.Connection, rows: list[dict]) -> int:
    for row in rows:
        dam_id = conn.execute(
            """INSERT INTO dams (name) VALUES (%s)
               ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
               RETURNING id""",
            (row["name"],),
        ).fetchone()["id"]
        conn.execute(
            """INSERT INTO dam_readings (dam_id, reading_date, occupancy_rate, water_volume_m3, water_level_m)
               VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (dam_id, reading_date) DO UPDATE
               SET occupancy_rate = EXCLUDED.occupancy_rate,
                   water_volume_m3 = EXCLUDED.water_volume_m3,
                   water_level_m = EXCLUDED.water_level_m""",
            (dam_id, row["reading_date"], row["occupancy_rate"], row["water_volume_m3"], row["water_level_m"]),
        )
    return len(rows)


def save_air(conn: psycopg.Connection, rows: list[dict]) -> int:
    for row in rows:
        conn.execute(
            """INSERT INTO air_stations (id, name) VALUES (%s, %s)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name""",
            (row["station_id"], row["station_name"]),
        )
        conn.execute(
            """INSERT INTO air_readings (station_id, pollutant, measured_on, value)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (station_id, pollutant, measured_on) DO UPDATE SET value = EXCLUDED.value""",
            (row["station_id"], row["pollutant"], row["measured_on"], row["value"]),
        )
    return len(rows)


def save_market(conn: psycopg.Connection, market: str, rows: list[dict]) -> int:
    for row in rows:
        product_id = conn.execute(
            """INSERT INTO products (market, source_id, name, unit, category)
               VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (market, source_id) DO UPDATE
               SET name = EXCLUDED.name, unit = EXCLUDED.unit, category = EXCLUDED.category
               RETURNING id""",
            (market, row["source_id"], row["name"], row["unit"], row["category"]),
        ).fetchone()["id"]
        conn.execute(
            """INSERT INTO market_prices (product_id, price_date, min_price, avg_price, max_price)
               VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (product_id, price_date) DO UPDATE
               SET min_price = EXCLUDED.min_price, avg_price = EXCLUDED.avg_price, max_price = EXCLUDED.max_price""",
            (product_id, row["price_date"], row["min_price"], row["avg_price"], row["max_price"]),
        )
    return len(rows)


def log_run(conn: psycopg.Connection, source: str, requested_date, rows_saved: int,
            status: str, error: str | None = None) -> None:
    conn.execute(
        """INSERT INTO collection_runs (source, requested_date, rows_saved, status, error)
           VALUES (%s, %s, %s, %s, %s)""",
        (source, requested_date, rows_saved, status, error),
    )
