# İzmir Şehir Nabzı (İzmir City Pulse)

[![Tests](https://github.com/Tunasahinler/izmir-sehir-nabzi/actions/workflows/tests.yml/badge.svg)](https://github.com/Tunasahinler/izmir-sehir-nabzi/actions/workflows/tests.yml)
[![Daily collect](https://github.com/Tunasahinler/izmir-sehir-nabzi/actions/workflows/collect.yml/badge.svg)](https://github.com/Tunasahinler/izmir-sehir-nabzi/actions/workflows/collect.yml)

Collects daily open data published by İzmir Metropolitan Municipality into PostgreSQL:
**dam levels**, **air quality** and **wholesale market prices**. The goal is a growing
history of the city that can be queried, charted and later used for forecasts
(for example, *"at this rate, when does Tahtalı Dam drop below 20%?"*).

Data source: [İzmir Büyükşehir Belediyesi Açık Veri Portalı](https://acikveri.bizizmir.com/).

## Status and roadmap

- [x] **Phase 1 – Collector:** fetch, clean and store the data; backfill history; tests
- [x] **Phase 2 – Automation:** runs every day on GitHub Actions and saves to a cloud PostgreSQL (Neon)
- [x] **Phase 3 – REST API (FastAPI):** dams, air quality and prices as JSON, with interactive docs
- [x] **Phase 4 – Website:** dams year over year, map, market movers and seasons, air quality calendar (deploy: in progress)
- [ ] Phase 5 – Trend analysis and simple forecasts

## Data collected

| Source | API | Updated | History loaded |
|---|---|---|---|
| Dam levels (İZSU): occupancy %, volume, water level for 5 dams | `DamWaterStatus?date=` | daily | from 2010 |
| Air quality: daily PM10 and SO2 per station (9 stations) | `cevre/havadegerleri/{date}` | daily, ~1 day late | from 2024 |
| Produce market prices: min/avg/max per product | `halfiyatlari/sebzemeyve/{date}` | working days | from 2024 |
| Fish market prices | `halfiyatlari/balik/{date}` | some days only | from 2024 |

## Database design

```
dams (id, name UNIQUE)                    dam_readings (dam_id → dams, reading_date, occupancy_rate, ...)
air_stations (id, name)                   air_readings (station_id → air_stations, pollutant, measured_on, value)
products (id, market, source_id, name...) market_prices (product_id → products, price_date, min/avg/max)
collection_runs (source, requested_date, rows_saved, status, error, ran_at)
```

Rules enforced by the database itself:

| Rule | How |
|---|---|
| One reading per dam / station / product per day | Composite primary keys, e.g. `(dam_id, reading_date)` |
| Occupancy is a percentage | `CHECK (occupancy_rate BETWEEN 0 AND 100)` |
| Prices make sense | `CHECK (min_price <= avg_price AND avg_price <= max_price)` |
| Same product id in the produce and fish markets stays separate | `UNIQUE (market, source_id)` |

## Design decisions

- **Re-running is safe.** Every save is an upsert (`INSERT ... ON CONFLICT DO UPDATE`), so collecting
  the same day twice updates rows instead of duplicating them. This makes backfills and retries simple.
- **One transaction per source per day.** A failing day saves nothing half-way.
- **Every run is logged** in `collection_runs` (`ok`, `empty` or `error`), so gaps in the data can be
  explained later: market bulletins are not published on Sundays, air data arrives a day late.
- **Messy input is cleaned when parsing**, not in SQL: empty sensor values are skipped, `"12,5"` is read as
  12.5, double spaces in product names are removed, impossible price rows are counted and skipped.
- **Parsing is separated from fetching** (`parse_*` vs `fetch_*`), so parsing is tested with saved JSON
  samples and no network.

## Daily automation

```
GitHub Actions (every day 07:00 UTC)  ──collect last 3 days──▶  Neon (cloud PostgreSQL)
        ▲                                                          ▲
   İzmir open data APIs                     local PostgreSQL ──nabiz.sync_cloud──┘ (one-off history copy)
```

- **`collect.yml`** runs every morning and collects the last 3 days, not only today: air data arrives a day
  late, and a day missed because of a network error is filled in by the next run. Because saving is an
  upsert, collecting a day again is harmless. It can also be started by hand for any date range.
- **The connection string is a repository secret** (`DATABASE_URL`). It never appears in the code or logs.
  If the secret is missing, the workflow skips with a warning instead of failing.
- **`tests.yml`** runs the tests on every push against a throwaway PostgreSQL container, so the tests
  never touch the real data (they also refuse to run when `DATABASE_URL` is set).
- **History was moved with `nabiz.sync_cloud`.** It matches rows by natural keys (dam name, station id,
  market + product id) instead of our own `SERIAL` ids, because the same dam can have a different id in
  each database. It uses `COPY` into a temporary table, so ~70,000 rows take a few seconds.

Note: GitHub pauses scheduled workflows in repositories with no activity for 60 days; a push or a manual
run turns it back on.

## Website

```powershell
.venv\Scripts\python.exe -m uvicorn nabiz.api:app --reload     # website: http://127.0.0.1:8000/
```

A Turkish site served by the same FastAPI app (`web/`), plain HTML, CSS and JavaScript. A menu on the
left opens one section at a time (`#barajlar`, `#harita`, `#hal`, `#hava`), so links can be shared and
the back button works; on a phone the menu becomes a tab bar at the top. The API docs are linked only
from the footer (they open in a new tab and link back to the site).

- **Dams:** the headline is the city's usable water in million m³, compared with the same day a year
  earlier. A **year-over-year chart** puts this year and last year on the same January–December axis,
  over a band showing the lowest and highest value of earlier years. Each dam is drawn as a water tank
  with a mark at last year's level; selecting one opens its history (1 year, 5 years, since 2010).
- **Map:** simplified district outlines with the dams (filled to their level) and the air stations;
  a "gulf" view zooms in where most stations are.
- **Market prices:** **the week's biggest risers and fallers** (both bulletin dates shown), search with
  suggestions while typing (debounced, keyboard accessible, older requests cancelled), the average
  price with its min–max band, and **which month is usually cheap**: each month is compared with the
  12 months around it (a centred moving average), which removes the effect of inflation.
- **Air quality:** latest PM10 / SO2 per station against the WHO 24-hour guideline, and a **yearly
  calendar** (12 months x 31 days) of one station, coloured in steps of the WHO value.
- **Charts are hand-drawn SVG** (no chart library): a crosshair tooltip that also works with the
  arrow keys, a table view of every chart, and **no line across missing days**, so the chart never
  shows values that were not measured. Stations and dams that stopped reporting are listed
  separately instead of being compared with today's values.
- Light and dark mode, works down to phone width.

## REST API

API documentation: http://127.0.0.1:8000/docs

| Endpoint | Returns |
|---|---|
| `GET /api/dams` | every dam: latest occupancy and the value about a year earlier |
| `GET /api/dams/total` | usable water in all dams (m³ and %), latest day and a year earlier |
| `GET /api/dams/total/history?start=&end=` | the same total for every day on which all dams reported |
| `GET /api/dams/{id}/readings?start=&end=` | daily occupancy, volume and water level |
| `GET /api/air/latest?pollutant=PM10` | latest daily average at every station (`PM10` or `SO2`) |
| `GET /api/air/stations/{id}/readings?pollutant=&start=&end=` | daily values of one station |
| `GET /api/market/products?search=biber&market=produce` | products with their latest price; names starting with the search come first |
| `GET /api/market/products/{id}` | one product with its latest price (the website uses it for shared links like `#hal/77`) |
| `GET /api/market/products/{id}/prices?start=&end=` | daily min / avg / max price |
| `GET /api/market/movers?market=produce&days=7` | products whose price rose or fell most since the bulletin `days` earlier |
| `GET /api/stats` | rows and date range per source, time of the last collection |
| `GET /api/health` | `{"status": "ok"}` when the database answers |

Date ranges default to the last 365 days; `start` after `end` returns `400`, an unknown id `404`,
an unknown pollutant or market `422`.

- **Layers:** `api.py` handles HTTP (parameters, status codes), `queries.py` holds the SQL, `schemas.py`
  describes the JSON. FastAPI checks every response against the schema and builds `/docs` from it.
- **Connection pool** (`psycopg_pool`): a few connections are kept open and reused, so a request does
  not open a new TLS connection to the cloud database. Dead connections (the cloud closes idle ones)
  are checked and replaced.
- **Turkish-aware search:** `"biber"` becomes `"BİBER"` before searching (Python's `upper()` would give
  `"BIBER"`). `%` and `_` typed by the user are escaped, so they are not treated as LIKE wildcards.
- **City-wide water is computed, not summed from the volume column.** The municipality's occupancy
  rate is measured on each dam's *usable* volume, and its stored volumes are not consistent over the
  years, so total water = rate x official usable capacity (`sql/reference.sql`), counted only on days
  when every dam reported.
- **Tests** call the API with FastAPI's `TestClient`; the database dependency is replaced with the
  test's connection, so the data a test adds is rolled back afterwards.

## Setup

Requirements: Python 3.11+, PostgreSQL 17.

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env      # then write your PostgreSQL password into .env
.venv\Scripts\python.exe setup_db.py
```

## Usage

```powershell
.venv\Scripts\python.exe -m nabiz.collect                                   # today
.venv\Scripts\python.exe -m nabiz.collect --date 2026-12-01                 # one day
.venv\Scripts\python.exe -m nabiz.collect --from 2024-01-01 --to 2024-12-31 # backfill
.venv\Scripts\python.exe -m nabiz.collect --only dams                       # one source
.venv\Scripts\python.exe -m nabiz.report                                    # summary
.venv\Scripts\python.exe -m nabiz.sync_cloud                                # copy local data to the cloud
```

With `DATABASE_URL` set, every command works on that database instead of the local one.

## Tests

```powershell
.venv\Scripts\python.exe -m pytest
```

Parsing tests use saved API samples in `tests/fixtures`. Database tests run against the real database
inside a transaction that is rolled back, so they leave no data behind.

## Project structure

```
nabiz/sources.py     fetch the APIs and parse the JSON (no database code)
nabiz/store.py       save parsed rows (upserts) and log runs
nabiz/collect.py     command line collector: one day or a date range
nabiz/report.py      prints a short summary of the collected data
nabiz/sync_cloud.py  copies the local data to the cloud database
nabiz/api.py         REST API (FastAPI): endpoints, parameters, status codes
nabiz/queries.py     SQL used by the API
nabiz/schemas.py     JSON response models
web/                 the website: index.html, styles.css, app.js (charts, map, search), logo.svg,
                     izmir-map.json (district outlines)
tools/build_map.py   builds web/izmir-map.json from the portal's district GeoJSON (~10 MB -> 40 KB)
setup_db.py          creates the database and tables
sql/schema.sql       table definitions
sql/reference.sql    dam and station coordinates, dam capacities (from the open data portal)
tests/               pytest tests and JSON samples
.github/workflows/   tests on every push, daily collection
```
