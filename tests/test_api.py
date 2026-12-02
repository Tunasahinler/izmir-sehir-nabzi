"""API tests: requests go through FastAPI to the real database; test data is rolled back."""
from datetime import date
from decimal import Decimal

from nabiz import store
from nabiz.queries import like_pattern, turkish_upper

DAY = date(1999, 1, 1)
YEAR_BEFORE = date(1998, 1, 1)


def add_dam(conn, name="Test Barajı"):
    for day, rate in [(YEAR_BEFORE, "30.00"), (date(1998, 6, 1), "45.00"), (DAY, "60.00")]:
        store.save_dams(conn, [{"name": name, "reading_date": day, "occupancy_rate": Decimal(rate),
                                "water_volume_m3": Decimal("1000"), "water_level_m": None}])
    return conn.execute("SELECT id FROM dams WHERE name = %s", (name,)).fetchone()["id"]


def add_product(conn, name, source_id, market="produce"):
    store.save_market(conn, market, [{"source_id": source_id, "name": name, "unit": "KG", "category": "SEBZE",
                                      "price_date": DAY, "min_price": Decimal("10"),
                                      "avg_price": Decimal("15"), "max_price": Decimal("20")}])
    return conn.execute("SELECT id FROM products WHERE market = %s AND source_id = %s",
                        (market, source_id)).fetchone()["id"]


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_dams_show_latest_and_year_ago(client, conn):
    add_dam(conn)
    dams = {d["name"]: d for d in client.get("/api/dams").json()}
    assert dams["Test Barajı"]["latest_date"] == "1999-01-01"
    assert dams["Test Barajı"]["occupancy_rate"] == 60.0
    assert dams["Test Barajı"]["year_ago_rate"] == 30.0


def test_dam_readings_are_filtered_and_ordered(client, conn):
    dam_id = add_dam(conn)
    response = client.get(f"/api/dams/{dam_id}/readings", params={"start": "1998-03-01", "end": "1999-12-31"})
    assert response.status_code == 200
    assert [r["date"] for r in response.json()] == ["1998-06-01", "1999-01-01"]


def test_unknown_dam_is_404(client):
    assert client.get("/api/dams/999999/readings").status_code == 404


def test_start_after_end_is_400(client, conn):
    dam_id = add_dam(conn)
    response = client.get(f"/api/dams/{dam_id}/readings", params={"start": "1999-02-01", "end": "1999-01-01"})
    assert response.status_code == 400


def test_unknown_pollutant_is_rejected(client):
    assert client.get("/api/air/latest", params={"pollutant": "CO2"}).status_code == 422


def test_air_latest_and_station_readings(client, conn):
    store.save_air(conn, [{"station_id": 999, "station_name": "TEST", "pollutant": "PM10",
                           "measured_on": DAY, "value": Decimal("42.5")}])
    latest = {r["station_id"]: r for r in client.get("/api/air/latest").json()}
    assert latest[999]["value"] == 42.5
    readings = client.get("/api/air/stations/999/readings", params={"start": "1999-01-01", "end": "1999-01-01"})
    assert readings.json() == [{"date": "1999-01-01", "value": 42.5}]


def test_product_search_handles_turkish_letters(client, conn):
    add_product(conn, "TESTBİBER SİVRİ", 999101)
    names = [p["name"] for p in client.get("/api/market/products", params={"search": "testbiber"}).json()]
    assert names == ["TESTBİBER SİVRİ"]


def test_names_starting_with_the_search_come_first(client, conn):
    add_product(conn, "AA ZZBİBER", 999104)       # contains the text, first alphabetically
    add_product(conn, "ZZBİBER DOLMA", 999105)    # starts with the text
    names = [p["name"] for p in client.get("/api/market/products", params={"search": "zzbiber"}).json()]
    assert names == ["ZZBİBER DOLMA", "AA ZZBİBER"]


def test_website_is_served_at_root(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]


def test_product_search_treats_percent_literally(client, conn):
    add_product(conn, "TESTÜRÜN", 999102)
    assert client.get("/api/market/products", params={"search": "%"}).json() == []


def test_product_prices(client, conn):
    product_id = add_product(conn, "TESTDOMATES", 999103)
    prices = client.get(f"/api/market/products/{product_id}/prices",
                        params={"start": "1999-01-01", "end": "1999-01-31"}).json()
    assert prices == [{"date": "1999-01-01", "min_price": 10.0, "avg_price": 15.0, "max_price": 20.0}]


def test_stats_counts_sources(client):
    sources = [s["source"] for s in client.get("/api/stats").json()["sources"]]
    assert sources == ["dams", "air", "market"]


def test_turkish_upper_and_like_pattern():
    assert turkish_upper("biber ılık") == "BİBER ILIK"
    assert like_pattern("50%_a") == "%50\\%\\_a%"
