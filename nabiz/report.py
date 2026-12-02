"""Short summary of what is in the database.

    python -m nabiz.report
"""
from nabiz.db import get_connection


def print_counts(conn) -> None:
    print("== Veritabanında ne var ==")
    queries = {
        "Baraj ölçümü": "SELECT COUNT(*) AS n, MIN(reading_date) AS first, MAX(reading_date) AS last FROM dam_readings",
        "Hava ölçümü": "SELECT COUNT(*) AS n, MIN(measured_on) AS first, MAX(measured_on) AS last FROM air_readings",
        "Hal fiyatı": "SELECT COUNT(*) AS n, MIN(price_date) AS first, MAX(price_date) AS last FROM market_prices",
    }
    for label, sql in queries.items():
        row = conn.execute(sql).fetchone()
        print(f"  {label:<13} {row['n']:>7} kayıt   {row['first']} → {row['last']}")


def print_dams(conn) -> None:
    print("\n== Barajlar: son durum ve bir yıl önce ==")
    rows = conn.execute(
        """WITH latest AS (
               SELECT DISTINCT ON (dam_id) dam_id, reading_date, occupancy_rate
               FROM dam_readings ORDER BY dam_id, reading_date DESC
           )
           SELECT d.name, l.reading_date, l.occupancy_rate,
                  (SELECT r.occupancy_rate FROM dam_readings r
                    WHERE r.dam_id = l.dam_id AND r.reading_date <= l.reading_date - INTERVAL '1 year'
                    ORDER BY r.reading_date DESC LIMIT 1) AS year_ago
           FROM latest l JOIN dams d ON d.id = l.dam_id
           ORDER BY l.occupancy_rate"""
    ).fetchall()
    for r in rows:
        ago = f"{r['year_ago']:>6}%" if r["year_ago"] is not None else "     -"
        print(f"  {r['name']:<28} %{r['occupancy_rate']:>6}  ({r['reading_date']})   bir yıl önce: {ago}")


def print_air(conn) -> None:
    print("\n== Hava kalitesi: son günün PM10 değerleri (µg/m³) ==")
    rows = conn.execute(
        """SELECT s.name, a.value, a.measured_on
           FROM air_readings a JOIN air_stations s ON s.id = a.station_id
           WHERE a.pollutant = 'PM10' AND a.measured_on = (SELECT MAX(measured_on) FROM air_readings)
           ORDER BY a.value DESC"""
    ).fetchall()
    for r in rows:
        print(f"  {r['name']:<12} {r['value']:>6}   ({r['measured_on']})")


def print_prices(conn, names=("DOMATES SERA", "SALATALIK", "BİBER SİVRİ", "SOĞAN KURU", "LİMON LAMAS")) -> None:
    print("\n== Hal fiyatları: ortalama TL/kg, son gün ve bir yıl önce ==")
    for name in names:
        row = conn.execute(
            """WITH p AS (SELECT id FROM products WHERE market = 'produce' AND name = %s),
                    last AS (SELECT price_date, avg_price FROM market_prices
                             WHERE product_id = (SELECT id FROM p) ORDER BY price_date DESC LIMIT 1)
               SELECT last.price_date, last.avg_price,
                      (SELECT avg_price FROM market_prices
                        WHERE product_id = (SELECT id FROM p) AND price_date <= last.price_date - INTERVAL '1 year'
                        ORDER BY price_date DESC LIMIT 1) AS year_ago
               FROM last""",
            (name,),
        ).fetchone()
        if row:
            ago = f"{row['year_ago']:>7}" if row["year_ago"] is not None else "      -"
            print(f"  {name:<12} {row['avg_price']:>7} TL  ({row['price_date']})   bir yıl önce: {ago} TL")


def main() -> None:
    with get_connection() as conn:
        print_counts(conn)
        print_dams(conn)
        print_air(conn)
        print_prices(conn)


if __name__ == "__main__":
    main()
