"""Shapes of the API's JSON responses.

FastAPI uses these models to check every response and to write the documentation
at /docs. Numbers are floats in JSON (the database stores them as exact decimals).
"""
import datetime as dt

from pydantic import BaseModel


class Dam(BaseModel):
    id: int
    name: str
    latest_date: dt.date | None
    occupancy_rate: float | None          # percent
    year_ago_rate: float | None           # percent, about one year before latest_date


class DamReading(BaseModel):
    date: dt.date
    occupancy_rate: float
    water_volume_m3: float | None
    water_level_m: float | None


class StationValue(BaseModel):
    station_id: int
    station: str
    date: dt.date
    value: float                          # µg/m³, daily average


class AirReading(BaseModel):
    date: dt.date
    value: float


class Product(BaseModel):
    id: int
    market: str                           # produce or fish
    name: str
    unit: str
    category: str | None
    latest_date: dt.date | None
    latest_avg_price: float | None        # TL per unit


class Price(BaseModel):
    date: dt.date
    min_price: float
    avg_price: float
    max_price: float


class SourceStats(BaseModel):
    source: str
    rows: int
    first_date: dt.date | None
    last_date: dt.date | None


class Stats(BaseModel):
    sources: list[SourceStats]
    last_collection: dt.datetime | None
