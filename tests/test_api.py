"""API tests: requests go through FastAPI to the real database; test data is rolled back."""
from datetime import date
from decimal import Decimal

from nabiz import store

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


def test_search_finds_words_in_any_order_and_without_turkish_letters(client, conn):
    add_product(conn, "KABAK TAZE", 999107)
    add_product(conn, "CILEK", 999108)
    # The real database may hold the same products too, so only presence is checked.
    found = client.get("/api/market/products", params={"search": "taze kabak"}).json()
    assert ("KABAK TAZE", "Taze Kabak") in [(p["name"], p["display_name"]) for p in found]
    found = client.get("/api/market/products", params={"search": "çilek"}).json()
    assert ("CILEK", "Çilek") in [(p["name"], p["display_name"]) for p in found]


def test_website_is_served_at_root(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]


def test_product_search_treats_percent_literally(client, conn):
    add_product(conn, "TESTÜRÜN", 999102)
    assert client.get("/api/market/products", params={"search": "%"}).json() == []


def test_one_product_by_id(client, conn):
    product_id = add_product(conn, "TESTLİMON", 999106)
    body = client.get(f"/api/market/products/{product_id}").json()
    assert (body["name"], body["display_name"], body["latest_avg_price"]) == ("TESTLİMON", "Testlimon", 15.0)
    assert client.get("/api/market/products/0").status_code == 404


def test_product_prices(client, conn):
    product_id = add_product(conn, "TESTDOMATES", 999103)
    prices = client.get(f"/api/market/products/{product_id}/prices",
                        params={"start": "1999-01-01", "end": "1999-01-31"}).json()
    assert prices == [{"date": "1999-01-01", "min_price": 10.0, "avg_price": 15.0, "max_price": 20.0}]


def test_total_water_uses_capacity_and_needs_every_dam(client, conn):
    # Only the two test dams have a known capacity in this (rolled back) transaction.
    conn.execute("UPDATE dams SET usable_capacity_m3 = NULL")
    conn.execute("""INSERT INTO dams (name, usable_capacity_m3)
                    VALUES ('Test Büyük', 1000000), ('Test Küçük', 100000)""")
    readings = [("Test Büyük", YEAR_BEFORE, "10"), ("Test Küçük", YEAR_BEFORE, "50"),
                ("Test Büyük", DAY, "50"), ("Test Küçük", DAY, "100"),
                ("Test Büyük", date(1999, 1, 2), "60")]            # Test Küçük missing: day is skipped
    for name, day, rate in readings:
        store.save_dams(conn, [{"name": name, "reading_date": day, "occupancy_rate": Decimal(rate),
                                "water_volume_m3": None, "water_level_m": None}])
    total = client.get("/api/dams/total").json()
    assert total["date"] == "1999-01-01"                          # the latest *complete* day
    assert total["water_m3"] == 600000                            # 50% of 1,000,000 + 100% of 100,000
    assert total["rate"] == 54.55                                 # 600,000 / 1,100,000
    assert total["year_ago"]["water_m3"] == 150000
    history = client.get("/api/dams/total/history", params={"start": "1998-01-01", "end": "1999-12-31"}).json()
    assert [h["date"] for h in history] == ["1998-01-01", "1999-01-01"]


def test_market_movers(client, conn):
    conn.execute("DELETE FROM market_prices")                     # rolled back after the test
    rows = {999201: ("TESTARTAN", "10", "15"), 999202: ("TESTDÜŞEN", "20", "10"), 999203: ("TESTSABİT", "5", "5")}
    for source_id, (name, before, now) in rows.items():
        for day, price in [(date(1998, 12, 25), before), (DAY, now)]:
            store.save_market(conn, "produce", [{"source_id": source_id, "name": name, "unit": "KG",
                                                 "category": None, "price_date": day, "min_price": Decimal(price),
                                                 "avg_price": Decimal(price), "max_price": Decimal(price)}])
    movers = client.get("/api/market/movers", params={"days": 7}).json()
    assert movers["date"] == "1999-01-01" and movers["compared_with"] == "1998-12-25"
    assert [(m["display_name"], m["change_pct"]) for m in movers["risers"]] == [("Testartan", 50.0)]
    assert [(m["name"], m["change_pct"]) for m in movers["fallers"]] == [("TESTDÜŞEN", -50.0)]


def test_stats_counts_sources(client):
    sources = [s["source"] for s in client.get("/api/stats").json()["sources"]]
    assert sources == ["dams", "air", "market"]

