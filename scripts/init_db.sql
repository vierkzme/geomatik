-- GeoTematik Database Schema (Turso / libSQL / SQLite)
-- Coordinate Reference System: EPSG:4326 (WGS84)
-- 2-Stage Spatial Query Strategy:
--   Stage 1 (SQL): Bounding-box pre-filter via composite B-Tree indexes
--   Stage 2 (Hono + Turf.js): Exact Point-in-Polygon & Haversine distance verification

PRAGMA foreign_keys = ON;

-- 1. Subdistrict Administrative Boundaries (Kota Depok & Kabupaten Bogor)
CREATE TABLE IF NOT EXISTS admin_boundaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode_wilayah TEXT NOT NULL UNIQUE,
  nama_kecamatan TEXT NOT NULL,
  kota_kab TEXT NOT NULL,
  luas_km2 REAL NOT NULL CHECK (luas_km2 > 0),
  min_lng REAL NOT NULL CHECK (min_lng BETWEEN -180 AND 180),
  min_lat REAL NOT NULL CHECK (min_lat BETWEEN -90 AND 90),
  max_lng REAL NOT NULL CHECK (max_lng BETWEEN -180 AND 180),
  max_lat REAL NOT NULL CHECK (max_lat BETWEEN -90 AND 90),
  geojson_text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (min_lng <= max_lng AND min_lat <= max_lat)
);

CREATE INDEX IF NOT EXISTS idx_boundaries_kota_kab
  ON admin_boundaries (kota_kab);

CREATE INDEX IF NOT EXISTS idx_boundaries_bbox
  ON admin_boundaries (min_lng, max_lng, min_lat, max_lat);

-- 2. Thematic Public Facilities (faskes, pendidikan, transportasi)
CREATE TABLE IF NOT EXISTS public_facilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL CHECK (kategori IN ('faskes', 'pendidikan', 'transportasi')),
  sub_kategori TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL DEFAULT '',
  sumber_data TEXT NOT NULL DEFAULT 'GeoTematik Seed',
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  kode_wilayah TEXT NULL REFERENCES admin_boundaries(kode_wilayah)
    ON UPDATE CASCADE
    ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_facilities_kategori
  ON public_facilities (kategori);

CREATE INDEX IF NOT EXISTS idx_facilities_lat_lng
  ON public_facilities (lat, lng);

CREATE INDEX IF NOT EXISTS idx_facilities_kode_wilayah
  ON public_facilities (kode_wilayah);

-- 3. Geospatial Layer Metadata Registry (Aligned with Standar Data Geospasial BIG)
CREATE TABLE IF NOT EXISTS layer_metadata (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  layer_name TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  sumber TEXT NOT NULL,
  crs TEXT NOT NULL DEFAULT 'EPSG:4326',
  skala TEXT NOT NULL DEFAULT '1:25.000',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_layer_metadata_name
  ON layer_metadata (layer_name);
