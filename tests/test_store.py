"""Database tests: they use the real database, every change is rolled back."""
from datetime import date
from decimal import Decimal

import pytest
from psycopg import errors

from nabiz import collect, sources, store
from tests.conftest import load_fixture

TEST_DAY = date(1999, 1, 1)   # a day the real data never uses


def dam_row(rate="50.00", name="Test Barajı"):
    return {"name": name, "reading_date": TEST_DAY, "occupancy_rate": Decimal(rate),
            "water_volume_m3": Decimal("1000"), "water_level_m": Decimal("10.5")}


def test_saving_the_same_day_twice_updates_instead_of_duplicating(conn):
    store.save_dams(conn, [dam_row("50.00")])
    store.save_dams(conn, [dam_row("48.25")])
    rows = conn.execute(
        """SELECT r.occupancy_rate FROM dam_readings r JOIN dams d ON d.id = r.dam_id
           WHERE d.name = 'Test Barajı' AND r.reading_date = %s""", (TEST_DAY,)).fetchall()
    assert [r["occupancy_rate"] for r in rows] == [Decimal("48.25")]


def test_database_rejects_occupancy_above_100(conn):
    with pytest.raises(errors.CheckViolation):
        with conn.transaction():
            store.save_dams(conn, [dam_row("150")])


def test_database_rejects_min_price_above_avg(conn):
    row = {"source_id": 999001, "name": "TEST", "unit": "KG", "category": "SEBZE",
           "price_date": TEST_DAY, "min_price": Decimal("20"), "avg_price": Decimal("10"), "max_price": Decimal("30")}
    with pytest.raises(errors.CheckViolation):
        with conn.transaction():
            store.save_market(conn, "produce", [row])


def test_renamed_product_keeps_one_row(conn):
    base = {"source_id": 999002, "unit": "KG", "category": "SEBZE", "price_date": TEST_DAY,
            "min_price": Decimal("1"), "avg_price": Decimal("2"), "max_price": Decimal("3")}
    store.save_market(conn, "produce", [{**base, "name": "ESKI AD"}])
    store.save_market(conn, "produce", [{**base, "name": "YENI AD"}])
    names = conn.execute("SELECT name FROM products WHERE market = 'produce' AND source_id = 999002").fetchall()
    assert [n["name"] for n in names] == ["YENI AD"]


def test_same_source_id_in_two_markets_is_two_products(conn):
    base = {"source_id": 999003, "name": "X", "unit": "KG", "category": None, "price_date": TEST_DAY,
            "min_price": Decimal("1"), "avg_price": Decimal("2"), "max_price": Decimal("3")}
    store.save_market(conn, "produce", [base])
    store.save_market(conn, "fish", [base])
    count = conn.execute("SELECT COUNT(*) AS n FROM products WHERE source_id = 999003").fetchone()["n"]
    assert count == 2


def test_collect_source_saves_rows_from_api(conn, monkeypatch):
    payload = load_fixture("air.json")
    for item in payload:                       # move the fixture to the test day
        item["OlcumTarihi"] = f"{TEST_DAY}T00:00:00"
    monkeypatch.setattr(sources, "fetch_air", lambda day: payload)
    assert collect.collect_source(conn, "air", TEST_DAY) == ("ok", 2)


def test_database_error_is_logged_and_does_not_stop_the_run(conn, monkeypatch):
    def broken_save(connection, rows):
        raise errors.CheckViolation("simulated bad row")
    monkeypatch.setattr(sources, "fetch_dams", lambda day: load_fixture("dams.json"))
    monkeypatch.setattr(store, "save_dams", broken_save)
    assert collect.collect_day(conn, TEST_DAY, ("dams",)) is False
    logged = conn.execute(
        "SELECT status, error FROM collection_runs WHERE source = 'dams' AND requested_date = %s", (TEST_DAY,)
    ).fetchone()
    assert logged["status"] == "error" and "CheckViolation" in logged["error"]


def test_collect_source_reports_empty_day(conn, monkeypatch):
    monkeypatch.setattr(sources, "fetch_market", lambda market, day: None)
    assert collect.collect_source(conn, "fish", TEST_DAY) == ("empty", 0)
