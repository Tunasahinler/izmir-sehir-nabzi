"""Fetching and parsing the İzmir open data APIs.

fetch_* functions talk to the internet. parse_* functions only turn the raw JSON
into clean Python dicts, so they can be tested without a network connection.
"""
from datetime import date
from decimal import Decimal, InvalidOperation

import requests

DAMS_URL = "https://acikveriwapi.izmir.bel.tr/AcikVeriIzsuApi/DamWaterStatus"
AIR_URL = "https://openapi.izmir.bel.tr/api/ibb/cevre/havadegerleri/{day}"
MARKET_URLS = {
    "produce": "https://openapi.izmir.bel.tr/api/ibb/halfiyatlari/sebzemeyve/{day}",
    "fish": "https://openapi.izmir.bel.tr/api/ibb/halfiyatlari/balik/{day}",
}
TIMEOUT_SECONDS = 30


def fetch_json(url: str, params: dict | None = None):
    """Return the parsed JSON, or None when the API answers with an empty body (no data that day)."""
    response = requests.get(url, params=params, timeout=TIMEOUT_SECONDS)
    response.raise_for_status()
    if not response.content.strip():
        return None
    return response.json()


def _to_decimal(value) -> Decimal | None:
    """'12,5' / '12.5' / 12.5 -> Decimal. Empty or broken values -> None."""
    if value is None:
        return None
    text = str(value).strip().replace(",", ".")
    if not text:
        return None
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def _to_date(value: str) -> date:
    """'2026-12-01T00:00:00' -> date(2026, 12, 1)"""
    return date.fromisoformat(value[:10])


# ---------- Dams ----------

def fetch_dams(day: date):
    return fetch_json(DAMS_URL, params={"date": day.isoformat()})


def parse_dams(payload) -> list[dict]:
    """Rows with a missing or impossible occupancy rate are skipped.
    (The source really contains such values, e.g. Balçova Dam 142.04% on 2011-03-25.)"""
    if not payload:
        return []
    rows = []
    for item in payload.get("data") or []:
        rate = _to_decimal(item.get("occupancyRate"))
        if rate is None or not (0 <= rate <= 100):
            continue
        rows.append({
            "name": item["damWellFacility"]["name"].strip(),
            "reading_date": _to_date(item["date"]),
            "occupancy_rate": rate,
            "water_volume_m3": _to_decimal(item.get("waterStatus")),
            "water_level_m": _to_decimal(item.get("waterLevel")),
        })
    return rows


# ---------- Air quality ----------

def fetch_air(day: date):
    return fetch_json(AIR_URL.format(day=day.isoformat()))


def parse_air(payload) -> list[dict]:
    """Stations sometimes send an empty value (sensor down); those rows are skipped."""
    if not payload:
        return []
    rows = []
    for item in payload:
        value = _to_decimal(item.get("OlcumDegeri"))
        if value is None or value < 0:
            continue
        rows.append({
            "station_id": int(item["BolgeId"]),
            "station_name": item["BolgeAdi"].strip(),
            "pollutant": item["GazAdi"].strip(),
            "measured_on": _to_date(item["OlcumTarihi"]),
            "value": value,
        })
    return rows


# ---------- Market prices ----------

def fetch_market(market: str, day: date):
    return fetch_json(MARKET_URLS[market].format(day=day.isoformat()))


def parse_market(payload) -> tuple[list[dict], int]:
    """Return (rows, skipped). A row is skipped when min <= avg <= max does not hold."""
    if not payload:
        return [], 0
    price_date = _to_date(payload["BultenTarihi"])
    rows, skipped = [], 0
    for item in payload.get("HalFiyatListesi") or []:
        low = _to_decimal(item.get("AsgariUcret"))
        avg = _to_decimal(item.get("OrtalamaUcret"))
        high = _to_decimal(item.get("AzamiUcret"))
        if None in (low, avg, high) or not (0 <= low <= avg <= high):
            skipped += 1
            continue
        rows.append({
            "source_id": int(item["MalId"]),
            "name": " ".join(item["MalAdi"].split()),   # "ARMUT  DEVECI" -> "ARMUT DEVECI"
            "unit": item["Birim"].strip(),
            "category": (item.get("MalTipAdi") or "").strip() or None,
            "price_date": price_date,
            "min_price": low,
            "avg_price": avg,
            "max_price": high,
        })
    return rows, skipped
