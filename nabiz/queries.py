"""SQL used by the API. Every function takes a connection and returns plain dicts.

Keeping the SQL here (and the HTTP details in api.py) means each part can be read
and tested on its own.
"""
from datetime import date, timedelta

import psycopg

from nabiz.names import display_name, fold


# ---------- Dams ----------

def list_dams(conn: psycopg.Connection) -> list[dict]:
    """Every dam with its latest reading and the reading about one year before it."""
    return conn.execute(
        """WITH latest AS (
               SELECT DISTINCT ON (dam_id) dam_id, reading_date, occupancy_rate
               FROM dam_readings ORDER BY dam_id, reading_date DESC
           )
           SELECT d.id, d.name, d.latitude, d.longitude, d.usable_capacity_m3,
                  l.reading_date AS latest_date, l.occupancy_rate,
                  -- a year earlier, allowing a week of missing days; NULL if there is no data then
                  (SELECT r.occupancy_rate FROM dam_readings r
                    WHERE r.dam_id = d.id
                      AND r.reading_date BETWEEN l.reading_date - INTERVAL '1 year 7 days'
                                             AND l.reading_date - INTERVAL '1 year'
                    ORDER BY r.reading_date DESC LIMIT 1) AS year_ago_rate
           FROM dams d LEFT JOIN latest l ON l.dam_id = d.id
           ORDER BY d.name"""
    ).fetchall()


# Water in all dams whose usable capacity is known, on days when every one of them reported.
# Usable water = occupancy rate x usable capacity (the rate is measured on the usable volume).
_TOTAL_DAILY = """
    WITH known AS (SELECT id, usable_capacity_m3 FROM dams WHERE usable_capacity_m3 IS NOT NULL),
    daily AS (
        SELECT r.reading_date,
               SUM(r.occupancy_rate / 100 * k.usable_capacity_m3) AS water_m3,
               SUM(k.usable_capacity_m3) AS capacity_m3,
               COUNT(*) AS dams
        FROM dam_readings r JOIN known k ON k.id = r.dam_id
        GROUP BY r.reading_date
    )
    SELECT reading_date AS date, ROUND(water_m3) AS water_m3, capacity_m3,
           ROUND(water_m3 / capacity_m3 * 100, 2) AS rate
    FROM daily
    WHERE dams = (SELECT COUNT(*) FROM known)
"""


def dams_total_history(conn: psycopg.Connection, start: date, end: date) -> list[dict]:
    return conn.execute(
        f"SELECT * FROM ({_TOTAL_DAILY}) t WHERE date BETWEEN %s AND %s ORDER BY date", (start, end)
    ).fetchall()


def dams_total(conn: psycopg.Connection) -> dict | None:
    """The latest city-wide total, and the total about one year before it."""
    latest = conn.execute(f"SELECT * FROM ({_TOTAL_DAILY}) t ORDER BY date DESC LIMIT 1").fetchone()
    if latest is None:
        return None
    year_ago = conn.execute(
        f"""SELECT * FROM ({_TOTAL_DAILY}) t
            WHERE date BETWEEN %(d)s - INTERVAL '1 year 7 days' AND %(d)s - INTERVAL '1 year'
            ORDER BY date DESC LIMIT 1""",
        {"d": latest["date"]},
    ).fetchone()
    return {**latest, "year_ago": year_ago}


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
                  a.station_id, s.name AS station, s.latitude, s.longitude, a.measured_on AS date, a.value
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

def with_display_name(row: dict) -> dict:
    """Adds the readable name ("Taze Kabak") next to the municipality's ("KABAK TAZE")."""
    return {**row, "display_name": display_name(row["name"])}


# Each product with its newest average price (if it was ever traded).
PRODUCTS_WITH_LATEST_PRICE = """
    SELECT p.id, p.market, p.name, p.unit, p.category,
           lp.price_date AS latest_date, lp.avg_price AS latest_avg_price
    FROM products p
    LEFT JOIN LATERAL (
        SELECT price_date, avg_price FROM market_prices m
        WHERE m.product_id = p.id ORDER BY price_date DESC LIMIT 1
    ) lp ON true"""


def get_product(conn: psycopg.Connection, product_id: int) -> dict | None:
    row = conn.execute(PRODUCTS_WITH_LATEST_PRICE + " WHERE p.id = %s", (product_id,)).fetchone()
    return with_display_name(row) if row else None


def search_products(conn: psycopg.Connection, search: str | None, market: str | None,
                    limit: int) -> list[dict]:
    """Products whose name contains every word of the search text, in any order.

    Both names are searched, with or without Turkish letters: "taze kabak", "kabak taze" and
    "cilek" find "KABAK TAZE" (Taze Kabak) and "CILEK" (Çilek). There are only a few hundred
    products, so this is done in Python, where display_name() lives.

    Ordered for suggestions while typing: names that start with the text come first, then
    products that were traded in the last 30 days, then the rest alphabetically.
    """
    rows = conn.execute(
        PRODUCTS_WITH_LATEST_PRICE + " WHERE (%(market)s::text IS NULL OR p.market = %(market)s)",
        {"market": market},
    ).fetchall()
    query = fold(search.strip()) if search else ""
    words = query.split()
    recent = date.today() - timedelta(days=30)

    found = []
    for row in map(with_display_name, rows):
        names = (fold(row["display_name"]), fold(row["name"]))
        if all(any(w in n for n in names) for w in words):
            starts = any(n.startswith(query) for n in names)
            traded = row["latest_date"] is not None and row["latest_date"] >= recent
            found.append(((not starts, not traded, names[0], row["market"]), row))
    found.sort(key=lambda pair: pair[0])
    return [row for _, row in found[:limit]]


def product_exists(conn: psycopg.Connection, product_id: int) -> bool:
    return conn.execute("SELECT 1 FROM products WHERE id = %s", (product_id,)).fetchone() is not None


def product_prices(conn: psycopg.Connection, product_id: int, start: date, end: date) -> list[dict]:
    return conn.execute(
        """SELECT price_date AS date, min_price, avg_price, max_price FROM market_prices
           WHERE product_id = %s AND price_date BETWEEN %s AND %s
           ORDER BY price_date""",
        (product_id, start, end),
    ).fetchall()


def market_movers(conn: psycopg.Connection, market: str, days: int, limit: int) -> dict:
    """Products whose average price changed most between the latest bulletin and the bulletin
    `days` days earlier (or the closest one before it). Only products in both bulletins count."""
    dates = conn.execute(
        """WITH m AS (SELECT DISTINCT mp.price_date FROM market_prices mp
                      JOIN products p ON p.id = mp.product_id WHERE p.market = %(market)s)
           SELECT (SELECT MAX(price_date) FROM m) AS now,
                  (SELECT MAX(price_date) FROM m
                    WHERE price_date <= (SELECT MAX(price_date) FROM m) - %(days)s::int) AS before""",
        {"market": market, "days": days},
    ).fetchone()
    if dates["now"] is None or dates["before"] is None:
        return {"date": dates["now"], "compared_with": dates["before"], "risers": [], "fallers": []}
    rows = conn.execute(
        """SELECT p.id, p.name, p.unit, n.avg_price AS price, b.avg_price AS price_before,
                  ROUND((n.avg_price - b.avg_price) / b.avg_price * 100, 1) AS change_pct
           FROM products p
           JOIN market_prices n ON n.product_id = p.id AND n.price_date = %(now)s
           JOIN market_prices b ON b.product_id = p.id AND b.price_date = %(before)s
           WHERE p.market = %(market)s AND b.avg_price > 0 AND n.avg_price <> b.avg_price""",
        {"market": market, "now": dates["now"], "before": dates["before"]},
    ).fetchall()
    rows = [with_display_name(r) for r in rows]
    risers = sorted((r for r in rows if r["change_pct"] > 0), key=lambda r: r["change_pct"], reverse=True)
    fallers = sorted((r for r in rows if r["change_pct"] < 0), key=lambda r: r["change_pct"])
    return {"date": dates["now"], "compared_with": dates["before"],
            "risers": risers[:limit], "fallers": fallers[:limit]}


# ---------- Overview ----------

def stats(conn: psycopg.Connection) -> dict:
    sources = conn.execute(
        """SELECT * FROM (
               SELECT 'dams' AS source, COUNT(*) AS rows, MIN(reading_date) AS first_date, MAX(reading_date) AS last_date
                 FROM dam_readings
               UNION ALL
               SELECT 'air', COUNT(*), MIN(measured_on), MAX(measured_on) FROM air_readings
               UNION ALL
               SELECT 'market', COUNT(*), MIN(price_date), MAX(price_date) FROM market_prices
           ) s
           ORDER BY array_position(ARRAY['dams', 'air', 'market'], source)"""   # UNION ALL alone keeps no order
    ).fetchall()
    last_run = conn.execute("SELECT MAX(ran_at) AS ran_at FROM collection_runs").fetchone()["ran_at"]
    return {"sources": sources, "last_collection": last_run}
