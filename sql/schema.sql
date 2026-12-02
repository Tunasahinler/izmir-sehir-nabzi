-- İzmir Şehir Nabzı: daily city data collected from İzmir Metropolitan Municipality open data.
-- Every statement is safe to run more than once.

-- ---------- Dams (İZSU) ----------
CREATE TABLE IF NOT EXISTS dams (
    id   SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS dam_readings (
    dam_id          INTEGER      NOT NULL REFERENCES dams(id),
    reading_date    DATE         NOT NULL,
    occupancy_rate  NUMERIC(5,2) NOT NULL CHECK (occupancy_rate BETWEEN 0 AND 100),  -- percent
    water_volume_m3 NUMERIC(14,0) CHECK (water_volume_m3 >= 0),
    water_level_m   NUMERIC(7,2),
    PRIMARY KEY (dam_id, reading_date)          -- one reading per dam per day
);

-- ---------- Air quality ----------
CREATE TABLE IF NOT EXISTS air_stations (
    id   INTEGER PRIMARY KEY,                   -- station id used by the municipality
    name VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS air_readings (
    station_id  INTEGER      NOT NULL REFERENCES air_stations(id),
    pollutant   VARCHAR(10)  NOT NULL,          -- PM10, SO2
    measured_on DATE         NOT NULL,          -- daily average
    value       NUMERIC(8,2) NOT NULL CHECK (value >= 0),  -- µg/m³
    PRIMARY KEY (station_id, pollutant, measured_on)
);

-- ---------- Wholesale market prices (hal) ----------
CREATE TABLE IF NOT EXISTS products (
    id        SERIAL PRIMARY KEY,
    market    VARCHAR(20)  NOT NULL CHECK (market IN ('produce', 'fish')),
    source_id INTEGER      NOT NULL,            -- product id used by the municipality
    name      VARCHAR(100) NOT NULL,
    unit      VARCHAR(20)  NOT NULL,            -- KG, ADET, BAĞ
    category  VARCHAR(50),                      -- SEBZE, MEYVE, İTHAL ...
    UNIQUE (market, source_id)
);

CREATE TABLE IF NOT EXISTS market_prices (
    product_id INTEGER       NOT NULL REFERENCES products(id),
    price_date DATE          NOT NULL,
    min_price  NUMERIC(10,2) NOT NULL,          -- TL per unit
    avg_price  NUMERIC(10,2) NOT NULL,
    max_price  NUMERIC(10,2) NOT NULL,
    PRIMARY KEY (product_id, price_date),
    CHECK (min_price >= 0 AND min_price <= avg_price AND avg_price <= max_price)
);

-- ---------- Collector log ----------
-- One row per source per run, so failed or empty days are visible later.
CREATE TABLE IF NOT EXISTS collection_runs (
    id             SERIAL PRIMARY KEY,
    source         VARCHAR(20) NOT NULL,        -- dams, air, produce, fish
    requested_date DATE        NOT NULL,
    rows_saved     INTEGER     NOT NULL DEFAULT 0,
    status         VARCHAR(10) NOT NULL CHECK (status IN ('ok', 'empty', 'error')),
    error          TEXT,
    ran_at         TIMESTAMP   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_market_prices_date ON market_prices (price_date);
CREATE INDEX IF NOT EXISTS idx_air_readings_date  ON air_readings (measured_on);
