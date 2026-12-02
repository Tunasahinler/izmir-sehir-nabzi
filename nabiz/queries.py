"""SQL used by the API. Every function takes a connection and returns plain dicts.

Keeping the SQL here (and the HTTP details in api.py) means each part can be read
and tested on its own.
"""
from datetime import date

import psycopg


# ---------- Dams ----------

def list_dams(conn: psycopg.Connection) -> list[dict]:
    """Every dam with its latest reading and the reading about one year before it."""
    return conn.execute(
        """WITH latest AS (
               SELECT DISTINCT ON (dam_id) dam_id, reading_date, occupancy_rate
               FROM dam_readings ORDER BY dam_id, reading_date DESC
           )
           SELECT d.id, d.name, l.reading_date AS latest_date, l.occupancy_rate,
                  -- a year earlier, allowing a week of missing days; NULL if there is no data then
                  (SELECT r.occupancy_rate FROM dam_readings r
                    WHERE r.dam_id = d.id
                      AND r.reading_date BETWEEN l.reading_date - INTERVAL '1 year 7 days'
                                             AND l.reading_date - INTERVAL '1 year'
                    ORDER BY r.reading_date DESC LIMIT 1) AS year_ago_rate
           FROM dams d LEFT JOIN latest l ON l.dam_id = d.id
           ORDER BY d.name"""
    ).fetchall()


def dam_exists(conn: psycopg.Connection, dam_id: int) -> bool:
    return conn.execute("SELECT 1 FROM dams WHERE id = %s", (dam_id,)).fetchone() is not None


def dam_readings(conn: psycopg.Connection, dam_id: int, start: date, end: date) -> list[dict]:
    return conn.execute(
        """SELECT reading_date AS date, occupancy_rate, water_volume_m3, water_level_m
           FROM dam_readings
           WHERE dam_id = %s AND reading_date BETWEEN %s AND %s
           ORDER BY reading_date""",
        (dam_id, start, end),
    ).fetchall()


# ---------- Air quality ----------

def air_latest(conn: psycopg.Connection, pollutant: str) -> list[dict]:
    """The latest value of one pollutant at every station."""
    return conn.execute(
        """SELECT DISTINCT ON (a.station_id)
                  a.station_id, s.name AS station, a.measured_on AS date, a.value
           FROM air_readings a JOIN air_stations s ON s.id = a.station_id
           WHERE a.pollutant = %s
           ORDER BY a.station_id, a.measured_on DESC""",
        (pollutant,),
    ).fetchall()


def station_exists(conn: psycopg.Connection, station_id: int) -> bool:
    return conn.execute("SELECT 1 FROM air_stations WHERE id = %s", (station_id,)).fetchone() is not None


def station_readings(conn: psycopg.Connection, station_id: int, pollutant: str,
                     start: date, end: date) -> list[dict]:
    return conn.execute(
        """SELECT measured_on AS date, value FROM air_readings
           WHERE station_id = %s AND pollutant = %s AND measured_on BETWEEN %s AND %s
           ORDER BY measured_on""",
        (station_id, pollutant, start, end),
    ).fetchall()


# ---------- Market prices ----------

def turkish_upper(text: str) -> str:
    """'biber' -> 'BİBER'. Python's upper() would give 'BIBER', which does not match the data."""
    return text.replace("i", "İ").replace("ı", "I").upper()


def escape_like(text: str) -> str:
    """% and _ are wildcards in LIKE, so they are escaped: searching for "%" finds only names
    that really contain "%"."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def like_pattern(text: str) -> str:
    """A LIKE pattern that matches the text literally anywhere in the name."""
    return f"%{escape_like(text)}%"


def search_products(conn: psycopg.Connection, search: str | None, market: str | None,
                    limit: int) -> list[dict]:
    """Products whose name contains the search text.

    Ordered for suggestions while typing: names that start with the text come first, then
    products that were traded in the last 30 days, then the rest alphabetically.
    """
    term = escape_like(turkish_upper(search.strip())) if search else ""
    return conn.execute(
        """SELECT p.id, p.market, p.name, p.unit, p.category,
                  lp.price_date AS latest_date, lp.avg_price AS latest_avg_price
           FROM products p
           LEFT JOIN LATERAL (
               SELECT price_date, avg_price FROM market_prices m
               WHERE m.product_id = p.id ORDER BY price_date DESC LIMIT 1
           ) lp ON true
           WHERE p.name LIKE %(contains)s ESCAPE '\\'
             AND (%(market)s::text IS NULL OR p.market = %(market)s)
           ORDER BY p.name LIKE %(starts)s ESCAPE '\\' DESC,
                    lp.price_date >= CURRENT_DATE - 30 DESC NULLS LAST,
                    p.name, p.market
           LIMIT %(limit)s""",
        {"contains": f"%{term}%", "starts": f"{term}%", "market": market, "limit": limit},
    ).fetchall()


def product_exists(conn: psycopg.Connection, product_id: int) -> bool:
    return conn.execute("SELECT 1 FROM products WHERE id = %s", (product_id,)).fetchone() is not None


def product_prices(conn: psycopg.Connection, product_id: int, start: date, end: date) -> list[dict]:
    return conn.execute(
        """SELECT price_date AS date, min_price, avg_price, max_price FROM market_prices
           WHERE product_id = %s AND price_date BETWEEN %s AND %s
           ORDER BY price_date""",
        (product_id, start, end),
    ).fetchall()


# ---------- Overview ----------

def stats(conn: psycopg.Connection) -> dict:
    sources = conn.execute(
        """SELECT 'dams' AS source, COUNT(*) AS rows, MIN(reading_date) AS first_date, MAX(reading_date) AS last_date
             FROM dam_readings
           UNION ALL
           SELECT 'air', COUNT(*), MIN(measured_on), MAX(measured_on) FROM air_readings
           UNION ALL
           SELECT 'market', COUNT(*), MIN(price_date), MAX(price_date) FROM market_prices"""
    ).fetchall()
    last_run = conn.execute("SELECT MAX(ran_at) AS ran_at FROM collection_runs").fetchone()["ran_at"]
    return {"sources": sources, "last_collection": last_run}
