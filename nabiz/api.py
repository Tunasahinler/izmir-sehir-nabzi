"""REST API for the collected data, and the website that uses it.

    uvicorn nabiz.api:app --reload
    website:  http://127.0.0.1:8000/        API docs:  http://127.0.0.1:8000/docs

Uses the local database, or DATABASE_URL when it is set (same rule as the collector).
"""
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.staticfiles import StaticFiles
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from nabiz import queries
from nabiz.db import DB_NAME, database_url
from nabiz.schemas import (AirReading, Dam, DamReading, Movers, Price, Product, StationValue, Stats,
                           TotalWater, TotalWaterDay)

WEB_DIR = Path(__file__).parent.parent / "web"


@asynccontextmanager
async def lifespan(app: FastAPI):
    # A pool keeps a few connections open and reuses them, so a request does not pay for a
    # new (TLS) connection to the cloud database every time. check_connection replaces
    # connections the cloud closed while the API was idle.
    pool = ConnectionPool(
        database_url() or make_conninfo(dbname=DB_NAME),
        min_size=1, max_size=5, open=False,
        kwargs={"autocommit": True, "row_factory": dict_row},
        check=ConnectionPool.check_connection,
    )
    pool.open(wait=True)            # fail at startup, not at the first request, if the database is unreachable
    app.state.pool = pool
    yield
    pool.close()


app = FastAPI(
    title="İzmir Şehir Nabzı API",
    description="Daily dam levels, air quality and wholesale market prices of İzmir, "
                "collected from İzmir Metropolitan Municipality open data.\n\n"
                "[← Siteye dön](/)",
    version="0.4.0",
    lifespan=lifespan,
)
api = APIRouter(prefix="/api")


def get_db(request: Request):
    """One pooled connection per request; tests replace this with their own connection."""
    with request.app.state.pool.connection() as conn:
        yield conn


DB = Annotated[psycopg.Connection, Depends(get_db)]


def date_range(
    start: Annotated[date | None, Query(description="First day. Default: 365 days before end")] = None,
    end: Annotated[date | None, Query(description="Last day. Default: today")] = None,
) -> tuple[date, date]:
    end = end or date.today()
    start = start or end - timedelta(days=365)
    if start > end:
        raise HTTPException(400, "start must be on or before end")
    return start, end


Range = Annotated[tuple[date, date], Depends(date_range)]
Pollutant = Literal["PM10", "SO2"]
Market = Literal["produce", "fish"]


@api.get("/health", tags=["info"])
def health(conn: DB) -> dict:
    conn.execute("SELECT 1")
    return {"status": "ok"}


@api.get("/stats", tags=["info"])
def stats(conn: DB) -> Stats:
    """How many rows each source has, their date range and when data was last collected."""
    return queries.stats(conn)


@api.get("/dams", tags=["dams"])
def list_dams(conn: DB) -> list[Dam]:
    """Every dam with its latest occupancy and the value about one year earlier."""
    return queries.list_dams(conn)


@api.get("/dams/total", tags=["dams"])
def dams_total(conn: DB) -> TotalWater:
    """Usable water in all dams with a known capacity: the latest day and about a year earlier."""
    total = queries.dams_total(conn)
    if total is None:
        raise HTTPException(404, "no day on which every dam reported")
    return total


@api.get("/dams/total/history", tags=["dams"])
def dams_total_history(period: Range, conn: DB) -> list[TotalWaterDay]:
    """Daily city-wide total; only days on which every dam reported."""
    return queries.dams_total_history(conn, *period)


@api.get("/dams/{dam_id}/readings", tags=["dams"])
def dam_readings(dam_id: int, period: Range, conn: DB) -> list[DamReading]:
    if not queries.dam_exists(conn, dam_id):
        raise HTTPException(404, "dam not found")
    return queries.dam_readings(conn, dam_id, *period)


@api.get("/air/latest", tags=["air"])
def air_latest(conn: DB, pollutant: Pollutant = "PM10") -> list[StationValue]:
    """The latest daily average of a pollutant at every station (µg/m³)."""
    return queries.air_latest(conn, pollutant)


@api.get("/air/stations/{station_id}/readings", tags=["air"])
def station_readings(station_id: int, period: Range, conn: DB,
                     pollutant: Pollutant = "PM10") -> list[AirReading]:
    if not queries.station_exists(conn, station_id):
        raise HTTPException(404, "station not found")
    return queries.station_readings(conn, station_id, pollutant, *period)


@api.get("/market/products", tags=["market"])
def search_products(
    conn: DB,
    search: Annotated[str | None, Query(max_length=50, description="Words of the name in any order, e.g. taze kabak")] = None,
    market: Market | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
) -> list[Product]:
    """Products with their latest average price, ready for suggestions while typing:
    names that start with the search text come first. Works with or without Turkish letters.
    `display_name` is the readable name ("Taze Kabak") of the municipality's `name` ("KABAK TAZE")."""
    return queries.search_products(conn, search, market, limit)


@api.get("/market/movers", tags=["market"])
def market_movers(
    conn: DB,
    market: Market = "produce",
    days: Annotated[int, Query(ge=1, le=90, description="Compare with the bulletin this many days earlier")] = 7,
    limit: Annotated[int, Query(ge=1, le=20)] = 5,
) -> Movers:
    """Products whose average price rose or fell most since the bulletin `days` days earlier."""
    return queries.market_movers(conn, market, days, limit)


@api.get("/market/products/{product_id}", tags=["market"])
def product(product_id: int, conn: DB) -> Product:
    """One product, e.g. for a shared link to its price history."""
    found = queries.get_product(conn, product_id)
    if found is None:
        raise HTTPException(404, "product not found")
    return found


@api.get("/market/products/{product_id}/prices", tags=["market"])
def product_prices(product_id: int, period: Range, conn: DB) -> list[Price]:
    if not queries.product_exists(conn, product_id):
        raise HTTPException(404, "product not found")
    return queries.product_prices(conn, product_id, *period)


@app.middleware("http")
async def revalidate_website(request: Request, call_next):
    """Browsers must ask before reusing a cached page file, so a new version shows up at once.
    The ETag makes that check cheap: an unchanged file is answered with 304 and no body."""
    response = await call_next(request)
    if not request.url.path.startswith("/api"):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


app.include_router(api)
# The website. Mounted last, so every /api and /docs route above wins over it.
app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
