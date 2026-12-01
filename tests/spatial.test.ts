import type { Client } from "@libsql/client";
import distance from "@turf/distance";
import { point } from "@turf/helpers";
import type { FeatureCollection, Point, Polygon } from "geojson";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../api/_lib/app.js";
import { createDbClient } from "../api/_lib/db.js";
import {
  isValidCoordinate,
  parseBBoxParam,
  type BoundaryFeatureProperties,
  type FacilityFeatureProperties,
} from "../api/_lib/geojson.js";
import { GET as vercelGet, OPTIONS as vercelOptions, normalizeVercelRequest } from "../api/index.js";
import {
  computeRadiusBBox,
  filterPointsInPolygon,
  formatFacilitiesCsv,
  rankPointsWithinRadius,
  type NearbyAnalysisResponse,
  type RegionAnalysisResponse,
} from "../api/_lib/spatial.js";
import { seedIntoClient } from "../scripts/seed.js";

describe("GeoJSON & EPSG:4326 Validation (api/geojson.ts)", () => {
  it("validates WGS84 coordinates and rejects out-of-range values", () => {
    expect(isValidCoordinate(106.8216, -6.3911)).toBe(true);
    expect(isValidCoordinate(180, -90)).toBe(true);
    expect(isValidCoordinate(180.1, -6.39)).toBe(false);
    expect(isValidCoordinate(106.82, -95.4)).toBe(false);
    expect(isValidCoordinate(Number.NaN, -6.39)).toBe(false);
  });

  it("parses valid minLng,minLat,maxLng,maxLat bbox strings and rejects malformed ones", () => {
    expect(parseBBoxParam("106.74,-6.60,106.95,-6.34")).toEqual([
      106.74, -6.6, 106.95, -6.34,
    ]);
    expect(parseBBoxParam("106.95,-6.60,106.74,-6.34")).toBeNull(); // minLng >= maxLng
    expect(parseBBoxParam("106.74,-6.34,106.95,-6.60")).toBeNull(); // minLat >= maxLat
    expect(parseBBoxParam("106.74,-6.60,106.95")).toBeNull(); // missing 4th coord
    expect(parseBBoxParam("abc,-6.60,106.95,-6.34")).toBeNull();
  });
});

describe("2-Stage Spatial Algorithms (api/spatial.ts)", () => {
  it("computes conservative Stage-1 radius bounding boxes enclosing all cardinal points within radius", () => {
    const originLat = -6.3911;
    const originLng = 106.8216;
    const radiusM = 3000;

    const [minLng, minLat, maxLng, maxLat] = computeRadiusBBox(
      originLat,
      originLng,
      radiusM,
    );

    expect(minLat).toBeLessThan(originLat);
    expect(maxLat).toBeGreaterThan(originLat);
    expect(minLng).toBeLessThan(originLng);
    expect(maxLng).toBeGreaterThan(originLng);

    // Points sitting on the bounding-box edges must be slightly beyond radiusM (due to 1.02 safety margin)
    const northDist = distance(point([originLng, originLat]), point([originLng, maxLat]), {
      units: "meters",
    });
    const eastDist = distance(point([originLng, originLat]), point([maxLng, originLat]), {
      units: "meters",
    });
    expect(northDist).toBeGreaterThanOrEqual(radiusM);
    expect(eastDist).toBeGreaterThanOrEqual(radiusM);
  });

  it("eliminates Stage-1 BBox false positives using Stage-2 Turf.js booleanPointInPolygon", () => {
    // Concave L-shaped polygon whose bounding box is [0, 0, 2, 2], missing the top-right quadrant (1..2, 1..2)
    const lShapedPolygon: Polygon = {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 1],
          [1, 1],
          [1, 2],
          [0, 2],
          [0, 0],
        ],
      ],
    };

    const candidates = [
      { id: 1, name: "Inside Bottom-Left", lng: 0.5, lat: 0.5 },
      { id: 2, name: "Inside Top-Left", lng: 0.5, lat: 1.5 },
      { id: 3, name: "BBox False Positive (Top-Right Notch)", lng: 1.5, lat: 1.5 },
      { id: 4, name: "Outside Completely", lng: 2.5, lat: 0.5 },
    ];

    const verified = filterPointsInPolygon(candidates, lShapedPolygon);
    expect(verified.map((c) => c.id)).toEqual([1, 2]);
  });

  it("ranks points by exact Haversine distance in meters and excludes out-of-radius points", () => {
    // Origin: Stasiun Depok Baru (-6.3911, 106.8216)
    const candidates = [
      { id: 1, name: "Stasiun Depok Lama", lat: -6.4048, lng: 106.8172 }, // ~1,599 m
      { id: 2, name: "Terminal Depok", lat: -6.3906, lng: 106.8235 }, // ~217 m
      { id: 3, name: "RS EMC Sentul (Too Far)", lat: -6.5648, lng: 106.8668 }, // ~19,950 m
    ];

    const ranked = rankPointsWithinRadius(-6.3911, 106.8216, 3000, candidates);
    expect(ranked).toHaveLength(2);
    expect(ranked[0].id).toBe(2);
    expect(ranked[1].id).toBe(1);
    expect(ranked[0].distance_m).toBeGreaterThan(150);
    expect(ranked[0].distance_m).toBeLessThan(300);
    expect(ranked[1].distance_m).toBeGreaterThan(1400);
    expect(ranked[1].distance_m).toBeLessThan(1800);
    expect(ranked[0].distance_m).toBeLessThan(ranked[1].distance_m);
  });

  it("formats RFC 4180 CSV with proper escaping for commas, quotes, and nullable fields", () => {
    const csv = formatFacilitiesCsv([
      {
        id: 1,
        nama: 'RS "Harapan", Depok',
        kategori: "faskes",
        sub_kategori: "Rumah Sakit",
        alamat: "Jl. Margonda, Beji",
        sumber_data: "Test",
        lat: -6.37,
        lng: 106.82,
        kode_wilayah: null,
      },
    ]);

    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe(
      "id,nama,kategori,sub_kategori,alamat,sumber_data,lat,lng,kode_wilayah",
    );
    expect(lines[1]).toBe(
      '1,"RS ""Harapan"", Depok",faskes,Rumah Sakit,"Jl. Margonda, Beji",Test,-6.37,106.82,',
    );
  });
});

describe("Hono REST & GeoJSON API Integration (Isolated :memory: libSQL)", () => {
  let db: Client;
  let testApp: ReturnType<typeof createApp>;

  beforeAll(async () => {
    db = createDbClient(":memory:");
    const sqlPath = fileURLToPath(new URL("../scripts/init_db.sql", import.meta.url));
    const ddl = await readFile(sqlPath, "utf8");
    await db.executeMultiple(ddl);
    await seedIntoClient(db, 0, { silent: true });
    testApp = createApp({ db, dbMode: "local" });
  });

  afterAll(() => {
    db.close();
  });

  it("GET /api/v1/health reports database connectivity and seeded table counts", async () => {
    const res = await testApp.request("/api/v1/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      database: { connected: boolean; mode: string };
      counts: {
        admin_boundaries: number;
        public_facilities: number;
        layer_metadata: number;
      };
    };

    expect(body.status).toBe("ok");
    expect(body.database).toEqual({ connected: true, mode: "local" });
    expect(body.counts).toEqual({
      admin_boundaries: 12,
      public_facilities: 174,
      layer_metadata: 4,
    });
  });

  it("GET /api/v1/layers returns 4 BIG-aligned EPSG:4326 thematic layer metadata entries", async () => {
    const res = await testApp.request("/api/v1/layers");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      crs: string;
      total: number;
      layers: Array<{ layer_name: string; crs: string; skala: string }>;
    };

    expect(body.crs).toBe("EPSG:4326");
    expect(body.total).toBe(4);
    expect(body.layers.map((l) => l.layer_name)).toEqual([
      "admin_boundaries",
      "faskes",
      "pendidikan",
      "transportasi",
    ]);
    expect(body.layers.every((l) => l.crs === "EPSG:4326")).toBe(true);
  });

  it("GET /api/v1/boundaries returns RFC 7946 FeatureCollection with choropleth density and supports filters", async () => {
    const allRes = await testApp.request("/api/v1/boundaries");
    expect(allRes.status).toBe(200);
    expect(allRes.headers.get("content-type")).toContain("application/geo+json");

    const allBody = (await allRes.json()) as FeatureCollection<
      Polygon,
      BoundaryFeatureProperties
    >;
    expect(allBody.type).toBe("FeatureCollection");
    expect(allBody.features).toHaveLength(12);

    const beji = allBody.features.find((f) => f.properties.kode_wilayah === "32.76.06");
    expect(beji).toBeDefined();
    expect(beji?.properties.total_facilities).toBe(23);
    expect(beji?.properties.density_per_km2).toBeGreaterThan(1.0);

    // Filter by municipality
    const depokRes = await testApp.request("/api/v1/boundaries?kota_kab=Kota%20Depok");
    const depokBody = (await depokRes.json()) as FeatureCollection<
      Polygon,
      BoundaryFeatureProperties
    >;
    expect(depokBody.features).toHaveLength(6);
    expect(depokBody.features.every((f) => f.properties.kota_kab === "Kota Depok")).toBe(true);

    // Filter by small BBox covering Beji core
    const bboxRes = await testApp.request(
      "/api/v1/boundaries?bbox=106.81,-6.38,106.83,-6.36",
    );
    expect(bboxRes.status).toBe(200);
    const bboxBody = (await bboxRes.json()) as FeatureCollection<
      Polygon,
      BoundaryFeatureProperties
    >;
    expect(bboxBody.features.some((f) => f.properties.kode_wilayah === "32.76.06")).toBe(true);

    // Invalid BBox -> 400 VALIDATION_ERROR
    const badRes = await testApp.request("/api/v1/boundaries?bbox=invalid");
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: { code: string } };
    expect(badBody.error.code).toBe("VALIDATION_ERROR");
  });

  it("GET /api/v1/facilities filters by category, bbox, and search in RFC 7946 [lng, lat] order", async () => {
    const catRes = await testApp.request("/api/v1/facilities?category=faskes,transportasi");
    expect(catRes.status).toBe(200);
    const catBody = (await catRes.json()) as FeatureCollection<
      Point,
      FacilityFeatureProperties
    >;
    expect(catBody.type).toBe("FeatureCollection");
    expect(catBody.features).toHaveLength(58 + 43);
    expect(
      catBody.features.every(
        (f) =>
          f.properties.kategori === "faskes" || f.properties.kategori === "transportasi",
      ),
    ).toBe(true);

    // Verify GeoJSON coordinate order is strictly [lng, lat] (lng ~106.x, lat ~-6.x)
    const sampleCoords = catBody.features[0].geometry.coordinates;
    expect(sampleCoords[0]).toBeGreaterThan(106);
    expect(sampleCoords[1]).toBeLessThan(-6);

    // Keyword search
    const searchRes = await testApp.request("/api/v1/facilities?search=RSUI");
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as FeatureCollection<
      Point,
      FacilityFeatureProperties
    >;
    expect(searchBody.features).toHaveLength(1);
    expect(searchBody.features[0].properties.nama).toContain("RSUI");

    // Invalid category -> 400
    const badRes = await testApp.request("/api/v1/facilities?category=unknown_type");
    expect(badRes.status).toBe(400);
  });

  it("GET /api/v1/analysis/region/:kode executes 2-stage BBox + PIP analysis and handles 404", async () => {
    const res = await testApp.request("/api/v1/analysis/region/32.76.06");
    expect(res.status).toBe(200);
    const body = (await res.json()) as RegionAnalysisResponse;

    expect(body.region.kode_wilayah).toBe("32.76.06");
    expect(body.region.nama_kecamatan).toBe("Beji");
    expect(body.summary.total_facilities).toBe(23);
    expect(body.summary.candidate_rows_scanned).toBeGreaterThanOrEqual(
      body.summary.total_facilities,
    );
    const sumCategories =
      body.summary.by_category.faskes +
      body.summary.by_category.pendidikan +
      body.summary.by_category.transportasi;
    expect(sumCategories).toBe(body.summary.total_facilities);
    expect(body.facilities).toHaveLength(23);

    // Nonexistent kode -> 404 NOT_FOUND
    const notFound = await testApp.request("/api/v1/analysis/region/99.99.99");
    expect(notFound.status).toBe(404);
    const errBody = (await notFound.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe("NOT_FOUND");
  });

  it("GET /api/v1/analysis/nearby ranks facilities by exact Haversine meters and validates inputs", async () => {
    // Centered on Stasiun KRL Depok Baru (-6.3911, 106.8216), radius 3000m
    const res = await testApp.request(
      "/api/v1/analysis/nearby?lat=-6.3911&lng=106.8216&radius_m=3000",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as NearbyAnalysisResponse;

    expect(body.query.radius_m).toBe(3000);
    expect(body.summary.total_within_radius).toBeGreaterThan(5);
    expect(body.summary.candidate_rows_scanned).toBeGreaterThanOrEqual(
      body.summary.total_within_radius,
    );
    expect(body.facilities[0].nama).toBe("Stasiun KRL Depok Baru");
    expect(body.facilities[0].distance_m).toBeLessThan(10);

    // Strict ascending distance order & all <= radius_m
    for (let i = 0; i < body.facilities.length; i += 1) {
      expect(body.facilities[i].distance_m).toBeLessThanOrEqual(3000);
      if (i > 0) {
        expect(body.facilities[i].distance_m).toBeGreaterThanOrEqual(
          body.facilities[i - 1].distance_m,
        );
      }
    }

    // Category filter on nearby
    const faskesRes = await testApp.request(
      "/api/v1/analysis/nearby?lat=-6.3911&lng=106.8216&radius_m=3000&category=faskes",
    );
    const faskesBody = (await faskesRes.json()) as NearbyAnalysisResponse;
    expect(faskesBody.facilities.every((f) => f.kategori === "faskes")).toBe(true);

    // Validation errors -> 400
    const badLat = await testApp.request("/api/v1/analysis/nearby?lat=99&lng=106.82");
    expect(badLat.status).toBe(400);
    const badRadius = await testApp.request(
      "/api/v1/analysis/nearby?lat=-6.39&lng=106.82&radius_m=10",
    );
    expect(badRadius.status).toBe(400);
  });

  it("GET /api/v1/export serves downloadable GeoJSON and CSV attachments honoring filters", async () => {
    const geoRes = await testApp.request(
      "/api/v1/export?format=geojson&kode_wilayah=32.76.06&category=faskes",
    );
    expect(geoRes.status).toBe(200);
    expect(geoRes.headers.get("content-disposition")).toContain(
      'attachment; filename="geotematik-facilities.geojson"',
    );
    expect(geoRes.headers.get("content-type")).toContain("application/geo+json");
    const geoBody = (await geoRes.json()) as FeatureCollection<
      Point,
      FacilityFeatureProperties
    >;
    expect(geoBody.type).toBe("FeatureCollection");
    expect(geoBody.features).toHaveLength(8); // Beji has 8 faskes

    const csvRes = await testApp.request(
      "/api/v1/export?format=csv&kode_wilayah=32.76.06&category=transportasi",
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-disposition")).toContain(
      'attachment; filename="geotematik-facilities.csv"',
    );
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvText = await csvRes.text();
    const lines = csvText.trim().split("\r\n");
    expect(lines[0]).toBe(
      "id,nama,kategori,sub_kategori,alamat,sumber_data,lat,lng,kode_wilayah",
    );
    expect(lines).toHaveLength(1 + 6); // header + 6 transportasi in Beji

    // Invalid format -> 400
    const badFmt = await testApp.request("/api/v1/export?format=xml");
    expect(badFmt.status).toBe(400);
  });

  it("GET /api/openapi and GET /api/docs serve valid OpenAPI 3.1 JSON and Scalar light HTML UI", async () => {
    const specRes = await testApp.request("/api/openapi");
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/health",
        "/api/v1/layers",
        "/api/v1/boundaries",
        "/api/v1/facilities",
        "/api/v1/analysis/region/{kode}",
        "/api/v1/analysis/nearby",
        "/api/v1/export",
      ]),
    );

    const docsRes = await testApp.request("/api/docs");
    expect(docsRes.status).toBe(200);
    expect(docsRes.headers.get("content-type")).toContain("text/html");
    const html = await docsRes.text();
    expect(html).toContain('data-url="/api/openapi"');
    expect(html).toContain("@scalar/api-reference");
  });
});

describe("Vercel Serverless Web Entry (api/index.ts)", () => {
  it("restores rewritten /api/index?__geotematik_path=... URLs while preserving query params", () => {
    const rewritten = new Request(
      "https://geomatik.vercel.app/api/index?__geotematik_path=v1/facilities&category=faskes&search=RSUI",
    );
    const normalized = normalizeVercelRequest(rewritten);
    const parsed = new URL(normalized.url);

    expect(parsed.pathname).toBe("/api/v1/facilities");
    expect(parsed.searchParams.get("__geotematik_path")).toBeNull();
    expect(parsed.searchParams.get("category")).toBe("faskes");
    expect(parsed.searchParams.get("search")).toBe("RSUI");
  });

  it("strips helper query param even when Vercel preserves the original /api/... pathname", () => {
    const preserved = new Request(
      "https://geomatik.vercel.app/api/v1/boundaries?__geotematik_path=v1/boundaries&kota_kab=Kota+Depok",
    );
    const normalized = normalizeVercelRequest(preserved);
    const parsed = new URL(normalized.url);

    expect(parsed.pathname).toBe("/api/v1/boundaries");
    expect(parsed.searchParams.get("__geotematik_path")).toBeNull();
    expect(parsed.searchParams.get("kota_kab")).toBe("Kota Depok");
  });

  it("handles Web Request GET and OPTIONS exports cleanly", async () => {
    const openapiRes = await vercelGet(
      new Request("https://geomatik.vercel.app/api/index?__geotematik_path=openapi"),
    );
    expect(openapiRes.status).toBe(200);
    const spec = (await openapiRes.json()) as { openapi: string };
    expect(spec.openapi).toBe("3.1.0");

    const preflightRes = await vercelOptions(
      new Request("https://geomatik.vercel.app/api/index?__geotematik_path=v1/health", {
        method: "OPTIONS",
      }),
    );
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get("access-control-allow-origin")).toBe("*");
  });
});
