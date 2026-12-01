# GeoTematik — Thematic Geospatial Public Facility Portal

> **Project Status:** Production-Ready — Built for zero-Docker deployment on **Vercel + Turso**.

**GeoTematik** is a lightweight, production-ready Thematic WebGIS portal built for mapping and analyzing public facility coverage (**healthcare / `faskes`**, **education / `pendidikan`**, and **transportation / `transportasi`**) across **Kota Depok** and **Kabupaten Bogor**, Indonesia.

Designed as a flagship engineering portfolio for the **Pranata Komputer (APIG 01)** position at the **Deputy for Thematic Geospatial Information, Badan Informasi Geospasial (BIG)**, GeoTematik combines strict `EPSG:4326` spatial accuracy, transparent raw SQL optimization on **Turso (libSQL)**, automated **Vitest** verification, **OpenAPI 3.1** documentation, and an institutional cartographic UI (*Atlas Instansi Modern*) — all inside a **single TypeScript repository** requiring **zero Docker, zero Next.js/SSR, and zero ORM**.

---

## Key Capabilities

- **2-Stage Spatial Query Engine (Turso + Turf.js):**
  - **Stage 1 (SQL):** Fast bounding-box pre-filtering via composite B-Tree indexes (`(lat, lng)` and `(min_lng, max_lng, min_lat, max_lat)`) to minimize Turso row reads.
  - **Stage 2 (Turf.js):** Exact geometric verification using `@turf/boolean-point-in-polygon` (region membership) and `@turf/distance` (Haversine meters).
- **Interactive Thematic Map (Leaflet + React):**
  - Full-viewport map with zoom controls, metric scale bar, and live `EPSG:4326` tabular cursor coordinates.
  - Multi-basemap switcher (**Light Cartographic Gray** keyless Positron-style, **OpenStreetMap**, **Esri World Imagery**) + toggleable choropleth, category overlays, and collapsible **BIG Standard Layer Metadata**.
  - **Region Inspection Mode (Default):** Subdistrict polygon selection, density/km² KPIs, **Recharts** category breakdown chart, and verified facility directory.
  - **Reachability / Buffer Analysis Mode:** Click anywhere on the map with `1 km`, `3 km`, or `5 km` radius presets to visualize coverage circles and inspect facilities sorted ascending by exact Haversine distance.
- **Standards-Compliant GeoJSON & Data Export:**
  - RFC 7946 GeoJSON responses, filter-aware **GeoJSON** & **CSV** attachment downloads, and layer metadata aligned with **Standar Data Geospasial BIG**.
  - Interactive **OpenAPI 3.1** specification (`/api/openapi`) and documentation UI (`/api/docs`).
- **Open-Data Ingestion & Spatial Benchmarking:**
  - Reproducible local seeding (`≥12` subdistricts, `≥150` facilities, plus `--scale-benchmark 10000` synthetic scaling).
  - GeoJSON ingestion pipeline ([`scripts/ingest.ts`](./scripts/ingest.ts)) supporting public datasets from **Ina-Geoportal BIG** and **Geofabrik OpenStreetMap Java**.
  - Automated before-vs-after composite index benchmarking ([`scripts/benchmark.ts`](./scripts/benchmark.ts)) with `EXPLAIN QUERY PLAN` capture.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, Leaflet (`leaflet`, `react-leaflet`), Recharts |
| **Backend API** | Hono (Vercel Serverless Function at [`api/index.ts`](./api/index.ts)), Zod, OpenAPI 3.1 (`/api/docs`) |
| **Database** | Turso (libSQL / SQLite) via `@libsql/client` + Parameterized Raw SQL |
| **Spatial & Testing** | Turf.js (`boolean-point-in-polygon`, `distance`, `bbox`, `area`), Vitest |

---

## Verified Quality & Spatial Benchmark Highlights

| Verification Metric | Measured Result | Implementation |
| :--- | :--- | :--- |
| **Automated Spatial & API Tests** | `14 / 14` passing in `52 ms` (isolated `:memory:` libSQL) | [`tests/spatial.test.ts`](./tests/spatial.test.ts) |
| **10,174-Point Covering BBox Probe (`1 km`)** | `1.001 ms` -> `0.152 ms` (**`6.59x` speedup**, `COVERING INDEX`) | [`scripts/benchmark.ts`](./scripts/benchmark.ts) |
| **10,174-Point Stage-1 BBox Row Fetch (`1 km`)** | `1.605 ms` -> `0.803 ms` (**`2.00x` speedup**, `SEARCH USING INDEX`) | [`scripts/init_db.sql`](./scripts/init_db.sql) |
| **10,174-Point Full 2-Stage Nearby (`1 km` / `3 km`)** | `1.266 ms` (`1.61x`) / `9.622 ms` (`1.02x`, zero full table scans) | [`api/_lib/spatial.ts`](./api/_lib/spatial.ts) |
| **Production Bundle (`npm run build`)** | `550 ms`, `0` warnings (`55 kB` app chunk + split vendor chunks) | [`vite.config.ts`](./vite.config.ts) |
| **UI Cartographic Tokens & Markers** | Editorial Cartographic Light theme, zero emoji markers | [`src/index.css`](./src/index.css) |

---

## Repository Layout

```text
geotematik/
├── api/
│   ├── index.ts          # Single Vercel Serverless Function entry point (/api/*)
│   └── _lib/             # Internal Hono routes, Turso DB, 2-stage spatial engine, OpenAPI, local server
├── src/                  # React 19 + Vite 8 + Tailwind v4 + Leaflet UI components, typed API client, geospatial types
├── scripts/              # init_db.sql, init_db.ts, seed.ts, ingest.ts, benchmark.ts
├── data/
│   ├── raw/              # Optional public GeoJSON extracts (Ina-Geoportal BIG / Geofabrik OSM Java)
│   └── samples/          # Tracked sample GeoJSON fixture for verifying db:ingest audit logs
├── tests/                # Vitest spatial & Hono integration test suite
├── index.html            # SPA entry (IBM Plex Sans + IBM Plex Mono)
├── package.json          # Single-repo dependencies & scripts
├── tsconfig.json         # Strict TypeScript config
├── vercel.json           # /api/* serverless routing & SPA fallback
├── vite.config.ts        # Local /api dev proxy, Rolldown chunking & Vitest config
├── .env.example          # Turso / local SQLite configuration template
└── README.md             # Project overview, local setup & deploy guide
```

---

## Local Development Quickstart

All local development, seeding, open-data ingestion, testing, benchmarking, and production build workflows are ready out of the box with zero Docker dependencies:

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (defaults to local SQLite file:local.db)
cp .env.example .env

# 3. Initialize SQLite/libSQL tables and composite BBox indexes
npm run db:init

# 4. Seed Kota Depok & Kabupaten Bogor polygons, facilities, and BIG layer metadata
npm run db:seed

# 5. Start local Hono API + Vite React dev server (with /api proxy)
npm run dev
```

### Testing & Spatial Benchmarking

```bash
# Run automated Vitest spatial & Hono API suite (isolated :memory: libSQL)
npm test

# Run self-contained 10,000-point before-vs-after composite index benchmark
# (auto-seeds isolated file:benchmark.db and cleans up automatically)
npm run db:benchmark
```

### Ingesting Public GeoJSON Data (`data/raw/`)

Place public `EPSG:4326` GeoJSON exports into `data/raw/` (for example, subdistrict boundaries from [Ina-Geoportal BIG](https://tanahair.indonesia.go.id/portal-web/unduh) or facility extracts from [Geofabrik OSM Java](https://download.geofabrik.de/asia/indonesia/java/index.html)), then run:

```bash
# Ingest all .geojson files placed in data/raw/
npm run db:ingest

# Validate a file without modifying the database (using the bundled sample fixture)
npm run db:ingest -- --file data/samples/depok_bogor_sample.geojson --dry-run

# Enforce strict Depok-Bogor study-area bounds during ingestion
npm run db:ingest -- --file data/samples/depok_bogor_sample.geojson --dry-run --strict-bounds
```

The ingestion pipeline auto-maps **Ina-Geoportal BIG (RBI)** (`WADMKC`/`WADMKK`/`KDEPUM`) and **OpenStreetMap Geofabrik** (`amenity`/`healthcare`/`railway`/`highway`) attributes, validates `EPSG:4326` coordinate ranges, computes bounding boxes (`@turf/bbox`) and areas (`@turf/area`), auto-resolves `kode_wilayah` via Point-in-Polygon, and outputs an audit summary (`total`, `valid`, `skipped`, `warnings`).

---

## Production Deployment (Turso + Vercel)

1. **Create a Turso Database:**
   ```bash
   turso db create geotematik
   turso db show geotematik --url
   turso db tokens create geotematik
   ```
2. **Initialize & Seed Remote Turso Schema:**
   Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in your shell or `.env`, then run `npm run db:init && npm run db:seed`.
3. **Deploy to Vercel:**
   - Connect this repository in Vercel (framework preset: **Vite**).
   - Add environment variables:
     - `TURSO_DATABASE_URL`
     - `TURSO_AUTH_TOKEN`
   - Vercel serves static assets from `dist/` and routes all `/api/*` traffic to the Hono Serverless Function at `api/index.ts` via `vercel.json`.
   - Verify deployment health at `https://<your-domain>/api/v1/health` and interactive docs at `https://<your-domain>/api/docs`.
