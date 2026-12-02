"""REST API for the collected data.

    uvicorn nabiz.api:app --reload        then open http://127.0.0.1:8000/docs

Uses the local database, or DATABASE_URL when it is set (same rule as the collector).
"""
from contextlib import asynccontextmanager
from datetime import date, timedelta
from typing import Annotated, Literal

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from nabiz import queries
from nabiz.db import DB_NAME, database_url
from nabiz.schemas import AirReading, Dam, DamReading, Price, Product, StationValue, Stats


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
                "collected from İzmir Metropolitan Municipality open data.",
    version="0.3.0",
    lifespan=lifespan,
)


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


@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/docs")


@app.get("/health", tags=["info"])
def health(conn: DB) -> dict:
    conn.execute("SELECT 1")
    return {"status": "ok"}


@app.get("/stats", tags=["info"])
def stats(conn: DB) -> Stats:
    """How many rows each source has, their date range and when data was last collected."""
    return queries.stats(conn)


@app.get("/dams", tags=["dams"])
def list_dams(conn: DB) -> list[Dam]:
    """Every dam with its latest occupancy and the value about one year earlier."""
    return queries.list_dams(conn)


@app.get("/dams/{dam_id}/readings", tags=["dams"])
def dam_readings(dam_id: int, period: Range, conn: DB) -> list[DamReading]:
    if not queries.dam_exists(conn, dam_id):
        raise HTTPException(404, "dam not found")
    return queries.dam_readings(conn, dam_id, *period)


@app.get("/air/latest", tags=["air"])
def air_latest(conn: DB, pollutant: Pollutant = "PM10") -> list[StationValue]:
    """The latest daily average of a pollutant at every station (µg/m³)."""
    return queries.air_latest(conn, pollutant)


@app.get("/air/stations/{station_id}/readings", tags=["air"])
def station_readings(station_id: int, period: Range, conn: DB,
                     pollutant: Pollutant = "PM10") -> list[AirReading]:
    if not queries.station_exists(conn, station_id):
        raise HTTPException(404, "station not found")
    return queries.station_readings(conn, station_id, pollutant, *period)


@app.get("/market/products", tags=["market"])
def search_products(
    conn: DB,
    search: Annotated[str | None, Query(max_length=50, description="Part of the name, e.g. biber")] = None,
    market: Market | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
) -> list[Product]:
    """Products with their latest average price. The search ignores case, Turkish letters included."""
    return queries.search_products(conn, search, market, limit)


@app.get("/market/products/{product_id}/prices", tags=["market"])
def product_prices(product_id: int, period: Range, conn: DB) -> list[Price]:
    if not queries.product_exists(conn, product_id):
        raise HTTPException(404, "product not found")
    return queries.product_prices(conn, product_id, *period)
