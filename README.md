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
- [ ] Phase 3 – REST API (FastAPI)
- [ ] Phase 4 – Web dashboard with charts, deployed online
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
setup_db.py          creates the database and tables
sql/schema.sql       table definitions
tests/               pytest tests and JSON samples
.github/workflows/   tests on every push, daily collection
```
