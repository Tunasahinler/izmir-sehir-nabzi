-- Reference data that the daily APIs do not send: locations and capacities.
-- Safe to run more than once (upserts). Run by setup_db.py after schema.sql.
--
-- Sources (İzmir Büyükşehir Belediyesi Açık Veri Portalı, checked 2026-12-03):
--   dams:     dataset "barajlarin-doluluk-oranlari" CSV (ENLEM, BOYLAM, KULLANILABILIR_GOL_SU_HACMI)
--   stations: dataset "hava-kalitesi-olcum-istasyonlari-konum-verisi" CSV (BOLGE = our station id)
--
-- occupancy_rate is measured on the usable volume: (water volume - minimum volume) / usable volume.

ALTER TABLE dams ADD COLUMN IF NOT EXISTS latitude  NUMERIC(9,6);
ALTER TABLE dams ADD COLUMN IF NOT EXISTS longitude NUMERIC(9,6);
ALTER TABLE dams ADD COLUMN IF NOT EXISTS usable_capacity_m3 NUMERIC(14,0) CHECK (usable_capacity_m3 > 0);

ALTER TABLE air_stations ADD COLUMN IF NOT EXISTS latitude  NUMERIC(9,6);
ALTER TABLE air_stations ADD COLUMN IF NOT EXISTS longitude NUMERIC(9,6);

INSERT INTO dams (name, latitude, longitude, usable_capacity_m3) VALUES
    ('Tahtalı Barajı',             38.157434, 27.122630, 287050000),
    ('Balçova Barajı',             38.372622, 27.037422,   7622000),
    ('Ürkmez Barajı',              38.097069, 26.957450,   8250000),
    ('Gördes Barajı',              38.760674, 28.065418, 457500000),
    ('Alaçatı Kutlu Aktaş Barajı', 38.288570, 26.413594,  16000000)
ON CONFLICT (name) DO UPDATE
SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, usable_capacity_m3 = EXCLUDED.usable_capacity_m3;

-- Station names are kept as the daily API writes them; only the location is set here.
INSERT INTO air_stations (id, name, latitude, longitude) VALUES
    (1, 'ALSANCAK',   38.432222, 27.144444),
    (2, 'BORNOVA',    38.469167, 27.221389),
    (3, 'GUZELYALI',  38.395833, 27.082778),
    (4, 'KARSIYAKA',  38.454167, 27.109722),
    (5, 'SIRINYER',   38.382500, 27.148333),
    (6, 'CIGLI',      38.498056, 27.067778),
    (7, 'BAYRAKLI',   38.462222, 27.166667),
    (8, 'GÜZELBAHÇE', 38.373503, 26.889080),
    (9, 'BERGAMA',    39.111034, 27.191878)
ON CONFLICT (id) DO UPDATE SET latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude;
