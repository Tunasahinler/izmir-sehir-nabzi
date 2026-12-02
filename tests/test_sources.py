"""Parsing tests: no network and no database needed."""
from datetime import date
from decimal import Decimal

from nabiz import sources
from tests.conftest import load_fixture


def test_parse_dams_reads_values_and_skips_missing_or_impossible_rate():
    # The fixture also holds a real bad row from the source: 142.04% on 2011-03-25.
    rows = sources.parse_dams(load_fixture("dams.json"))
    assert [r["name"] for r in rows] == ["Tahtalı Barajı", "Balçova Barajı"]   # name is trimmed
    assert rows[0]["reading_date"] == date(2026, 12, 2)
    assert rows[0]["occupancy_rate"] == Decimal("39.4")
    assert rows[0]["water_volume_m3"] == Decimal("132693000")


def test_parse_air_skips_empty_and_negative_values():
    rows = sources.parse_air(load_fixture("air.json"))
    assert [(r["station_name"], r["pollutant"]) for r in rows] == [("CIGLI", "PM10"), ("BAYRAKLI", "PM10")]
    assert rows[0]["measured_on"] == date(2026, 12, 1)


def test_parse_air_accepts_comma_decimals():
    rows = sources.parse_air(load_fixture("air.json"))
    assert rows[1]["value"] == Decimal("12.5")


def test_parse_market_cleans_names_and_skips_impossible_prices():
    rows, skipped = sources.parse_market(load_fixture("produce.json"))
    assert skipped == 1                                   # min 20 > avg 10
    assert rows[0]["name"] == "ARMUT DEVECI"              # double space removed
    assert rows[0]["price_date"] == date(2026, 12, 2)
    assert (rows[0]["min_price"], rows[0]["avg_price"], rows[0]["max_price"]) == (35, Decimal("42.5"), 50)


def test_empty_api_answers_give_no_rows():
    assert sources.parse_dams(None) == []
    assert sources.parse_air(None) == []
    assert sources.parse_market(None) == ([], 0)
