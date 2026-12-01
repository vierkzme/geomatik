import type { Client, InValue } from "@libsql/client";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import distance from "@turf/distance";
import { feature, point } from "@turf/helpers";
import type { FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import {
  type BBoxTuple,
  type BoundaryFeatureProperties,
  type FacilityCategory,
  type FacilityFeatureProperties,
  toBoundaryFeature,
  toFacilityPointFeature,
  toFeatureCollection,
} from "./geojson.js";

const METERS_PER_DEGREE_LAT = 111_320;
const BBOX_SAFETY_FACTOR = 1.02;

export interface LayerMetadataRow {
  id: number;
  layer_name: string;
  judul: string;
  deskripsi: string;
  sumber: string;
  crs: string;
  skala: string;
  updated_at: string;
}

export interface FacilityRow {
  id: number;
  nama: string;
  kategori: FacilityCategory;
  sub_kategori: string;
  alamat: string;
  sumber_data: string;
  lat: number;
  lng: number;
  kode_wilayah: string | null;
}

export interface NearbyFacilityRow extends FacilityRow {
  distance_m: number;
}

export interface CategoryBreakdown {
  faskes: number;
  pendidikan: number;
  transportasi: number;
}

export interface RegionAnalysisResponse {
  region: {
    kode_wilayah: string;
    nama_kecamatan: string;
    kota_kab: string;
    luas_km2: number;
    bbox: BBoxTuple;
  };
  summary: {
    total_facilities: number;
    density_per_km2: number;
    candidate_rows_scanned: number;
    by_category: CategoryBreakdown;
  };
  facilities: FacilityRow[];
}

export interface NearbyAnalysisResponse {
  query: {
    lat: number;
    lng: number;
    radius_m: number;
    category: string | null;
  };
  summary: {
    total_within_radius: number;
    candidate_rows_scanned: number;
    by_category: CategoryBreakdown;
  };
  facilities: NearbyFacilityRow[];
}

/**
 * Computes a conservative WGS84 (EPSG:4326) bounding box around (lat, lng) for Stage-1 SQL
 * pre-filtering before exact Stage-2 Haversine refinement.
 * Returns GeoJSON BBox order: [minLng, minLat, maxLng, maxLat].
 */
export function computeRadiusBBox(
  lat: number,
  lng: number,
  radiusMeters: number,
): BBoxTuple {
  const expandedRadius = radiusMeters * BBOX_SAFETY_FACTOR;
  const deltaLat = expandedRadius / METERS_PER_DEGREE_LAT;
  const cosLat = Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
  const deltaLng = expandedRadius / (METERS_PER_DEGREE_LAT * cosLat);

  return [
    Math.max(-180, Number((lng - deltaLng).toFixed(6))),
    Math.max(-90, Number((lat - deltaLat).toFixed(6))),
    Math.min(180, Number((lng + deltaLng).toFixed(6))),
    Math.min(90, Number((lat + deltaLat).toFixed(6))),
  ];
}

/**
 * Stage-2 geometric verification: filters candidate points strictly inside the polygon
 * using @turf/boolean-point-in-polygon (RFC 7946 [lng, lat] order).
 */
export function filterPointsInPolygon<T extends { lng: number; lat: number }>(
  candidates: T[],
  polygon: Polygon | MultiPolygon,
): T[] {
  const polyFeature = feature(polygon);
  return candidates.filter((candidate) =>
    booleanPointInPolygon(point([candidate.lng, candidate.lat]), polyFeature),
  );
}

/**
 * Stage-2 geodesic verification: computes exact Haversine distance in meters via
 * @turf/distance, keeps points within radiusMeters, and sorts ascending by distance.
 */
export function rankPointsWithinRadius<T extends { id?: number; lng: number; lat: number }>(
  originLat: number,
  originLng: number,
  radiusMeters: number,
  candidates: T[],
): Array<T & { distance_m: number }> {
  const origin = point([originLng, originLat]);
  const within: Array<{ item: T; rawDistance: number }> = [];

  for (const candidate of candidates) {
    const rawDistance = distance(origin, point([candidate.lng, candidate.lat]), {
      units: "meters",
    });
    if (rawDistance <= radiusMeters) {
      within.push({ item: candidate, rawDistance });
    }
  }

  within.sort((a, b) => {
    if (a.rawDistance !== b.rawDistance) {
      return a.rawDistance - b.rawDistance;
    }
    return (a.item.id ?? 0) - (b.item.id ?? 0);
  });

  return within.map(({ item, rawDistance }) => ({
    ...item,
    distance_m: Number(rawDistance.toFixed(1)),
  }));
}

export function buildCategoryBreakdown(
  items: Array<{ kategori: FacilityCategory }>,
): CategoryBreakdown {
  const counts: CategoryBreakdown = {
    faskes: 0,
    pendidikan: 0,
    transportasi: 0,
  };
  for (const item of items) {
    counts[item.kategori] += 1;
  }
  return counts;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Serializes facility rows into an RFC 4180 UTF-8 CSV string. */
export function formatFacilitiesCsv(rows: FacilityRow[]): string {
  const header =
    "id,nama,kategori,sub_kategori,alamat,sumber_data,lat,lng,kode_wilayah";
  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.id),
      escapeCsvCell(row.nama),
      escapeCsvCell(row.kategori),
      escapeCsvCell(row.sub_kategori),
      escapeCsvCell(row.alamat),
      escapeCsvCell(row.sumber_data),
      escapeCsvCell(row.lat),
      escapeCsvCell(row.lng),
      escapeCsvCell(row.kode_wilayah),
    ].join(","),
  );
  return [header, ...lines].join("\r\n") + "\r\n";
}

function mapFacilityRow(row: Record<string, unknown>): FacilityRow {
  return {
    id: Number(row.id),
    nama: String(row.nama),
    kategori: String(row.kategori) as FacilityCategory,
    sub_kategori: String(row.sub_kategori ?? ""),
    alamat: String(row.alamat ?? ""),
    sumber_data: String(row.sumber_data ?? ""),
    lat: Number(row.lat),
    lng: Number(row.lng),
    kode_wilayah: row.kode_wilayah === null ? null : String(row.kode_wilayah),
  };
}

export async function queryLayerMetadata(db: Client): Promise<LayerMetadataRow[]> {
  const result = await db.execute({
    sql: `
      SELECT id, layer_name, judul, deskripsi, sumber, crs, skala, updated_at
      FROM layer_metadata
      ORDER BY id ASC
    `,
    args: [],
  });

  return result.rows.map((row) => ({
    id: Number(row.id),
    layer_name: String(row.layer_name),
    judul: String(row.judul),
    deskripsi: String(row.deskripsi),
    sumber: String(row.sumber),
    crs: String(row.crs),
    skala: String(row.skala),
    updated_at: String(row.updated_at),
  }));
}

export interface BoundariesFilter {
  bbox?: BBoxTuple;
  kotaKab?: string;
}

export async function queryBoundariesWithDensity(
  db: Client,
  filter: BoundariesFilter = {},
): Promise<FeatureCollection<Polygon | MultiPolygon, BoundaryFeatureProperties>> {
  const clauses: string[] = [];
  const args: InValue[] = [];

  if (filter.bbox) {
    const [minLng, minLat, maxLng, maxLat] = filter.bbox;
    clauses.push(
      "b.max_lng >= ? AND b.min_lng <= ? AND b.max_lat >= ? AND b.min_lat <= ?",
    );
    args.push(minLng, maxLng, minLat, maxLat);
  }

  if (filter.kotaKab) {
    clauses.push("LOWER(b.kota_kab) = LOWER(?)");
    args.push(filter.kotaKab);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

  const result = await db.execute({
    sql: `
      SELECT
        b.id,
        b.kode_wilayah,
        b.nama_kecamatan,
        b.kota_kab,
        b.luas_km2,
        b.min_lng,
        b.min_lat,
        b.max_lng,
        b.max_lat,
        b.geojson_text,
        COUNT(f.id) AS total_facilities
      FROM admin_boundaries b
      LEFT JOIN public_facilities f ON f.kode_wilayah = b.kode_wilayah
      ${whereSql}
      GROUP BY b.id
      ORDER BY b.kota_kab ASC, b.nama_kecamatan ASC
    `,
    args,
  });

  const features = result.rows.map((row) => {
    const luasKm2 = Number(row.luas_km2);
    const totalFacilities = Number(row.total_facilities ?? 0);
    const density =
      luasKm2 > 0 ? Number((totalFacilities / luasKm2).toFixed(2)) : 0;

    const geometry = JSON.parse(String(row.geojson_text)) as Polygon | MultiPolygon;
    const bounds: BBoxTuple = [
      Number(row.min_lng),
      Number(row.min_lat),
      Number(row.max_lng),
      Number(row.max_lat),
    ];

    return toBoundaryFeature(
      {
        id: Number(row.id),
        kode_wilayah: String(row.kode_wilayah),
        nama_kecamatan: String(row.nama_kecamatan),
        kota_kab: String(row.kota_kab),
        luas_km2: luasKm2,
        total_facilities: totalFacilities,
        density_per_km2: density,
      },
      geometry,
      bounds,
    );
  });

  return toFeatureCollection(features);
}

export interface FacilitiesFilter {
  categories?: FacilityCategory[];
  bbox?: BBoxTuple;
  search?: string;
  kodeWilayah?: string;
}

export async function queryFacilityRows(
  db: Client,
  filter: FacilitiesFilter = {},
): Promise<FacilityRow[]> {
  const clauses: string[] = [];
  const args: InValue[] = [];

  if (filter.bbox) {
    const [minLng, minLat, maxLng, maxLat] = filter.bbox;
    clauses.push("lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?");
    args.push(minLat, maxLat, minLng, maxLng);
  }

  if (filter.categories && filter.categories.length > 0) {
    const placeholders = filter.categories.map(() => "?").join(", ");
    clauses.push(`kategori IN (${placeholders})`);
    args.push(...filter.categories);
  }

  if (filter.kodeWilayah) {
    clauses.push("kode_wilayah = ?");
    args.push(filter.kodeWilayah);
  }

  if (filter.search) {
    const pattern = `%${filter.search.toLowerCase()}%`;
    clauses.push(
      "(LOWER(nama) LIKE ? OR LOWER(sub_kategori) LIKE ? OR LOWER(alamat) LIKE ?)",
    );
    args.push(pattern, pattern, pattern);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

  const result = await db.execute({
    sql: `
      SELECT id, nama, kategori, sub_kategori, alamat, sumber_data, lat, lng, kode_wilayah
      FROM public_facilities
      ${whereSql}
      ORDER BY id ASC
    `,
    args,
  });

  return result.rows.map((row) => mapFacilityRow(row as Record<string, unknown>));
}

export async function queryFacilitiesGeoJson(
  db: Client,
  filter: FacilitiesFilter = {},
): Promise<FeatureCollection<Point, FacilityFeatureProperties>> {
  const rows = await queryFacilityRows(db, filter);
  const features = rows.map((row) =>
    toFacilityPointFeature(
      {
        id: row.id,
        nama: row.nama,
        kategori: row.kategori,
        sub_kategori: row.sub_kategori,
        alamat: row.alamat,
        sumber_data: row.sumber_data,
        kode_wilayah: row.kode_wilayah,
      },
      row.lng,
      row.lat,
    ),
  );
  return toFeatureCollection(features);
}

/**
 * 2-Stage Spatial Region Inspection:
 *   Stage 1 (SQL): Pre-filter candidate facilities inside polygon BBox via idx_facilities_lat_lng.
 *   Stage 2 (Turf.js): Verify exact containment via @turf/boolean-point-in-polygon.
 */
export async function analyzeRegionByKode(
  db: Client,
  kodeWilayah: string,
): Promise<RegionAnalysisResponse | null> {
  const boundaryResult = await db.execute({
    sql: `
      SELECT kode_wilayah, nama_kecamatan, kota_kab, luas_km2,
             min_lng, min_lat, max_lng, max_lat, geojson_text
      FROM admin_boundaries
      WHERE kode_wilayah = ?
      LIMIT 1
    `,
    args: [kodeWilayah],
  });

  const boundaryRow = boundaryResult.rows[0];
  if (!boundaryRow) {
    return null;
  }

  const minLng = Number(boundaryRow.min_lng);
  const minLat = Number(boundaryRow.min_lat);
  const maxLng = Number(boundaryRow.max_lng);
  const maxLat = Number(boundaryRow.max_lat);
  const luasKm2 = Number(boundaryRow.luas_km2);
  const polygon = JSON.parse(String(boundaryRow.geojson_text)) as Polygon | MultiPolygon;

  // Stage 1: Indexed SQL bounding-box candidate scan
  const candidatesResult = await db.execute({
    sql: `
      SELECT id, nama, kategori, sub_kategori, alamat, sumber_data, lat, lng, kode_wilayah
      FROM public_facilities
      WHERE lat BETWEEN ? AND ?
        AND lng BETWEEN ? AND ?
      ORDER BY kategori ASC, nama ASC
    `,
    args: [minLat, maxLat, minLng, maxLng],
  });

  const candidates = candidatesResult.rows.map((row) =>
    mapFacilityRow(row as Record<string, unknown>),
  );

  // Stage 2: Exact Turf.js Point-in-Polygon refinement
  const verifiedFacilities = filterPointsInPolygon(candidates, polygon);
  const totalFacilities = verifiedFacilities.length;
  const density =
    luasKm2 > 0 ? Number((totalFacilities / luasKm2).toFixed(2)) : 0;

  return {
    region: {
      kode_wilayah: String(boundaryRow.kode_wilayah),
      nama_kecamatan: String(boundaryRow.nama_kecamatan),
      kota_kab: String(boundaryRow.kota_kab),
      luas_km2: luasKm2,
      bbox: [minLng, minLat, maxLng, maxLat],
    },
    summary: {
      total_facilities: totalFacilities,
      density_per_km2: density,
      candidate_rows_scanned: candidates.length,
      by_category: buildCategoryBreakdown(verifiedFacilities),
    },
    facilities: verifiedFacilities,
  };
}

export interface NearbyQueryInput {
  lat: number;
  lng: number;
  radiusMeters: number;
  categories?: FacilityCategory[];
}

/**
 * 2-Stage Reachability / Buffer Analysis:
 *   Stage 1 (SQL): Conservative WGS84 BBox pre-filter via idx_facilities_lat_lng.
 *   Stage 2 (Turf.js): Exact Haversine distance in meters via @turf/distance, filtered & sorted ASC.
 */
export async function analyzeNearbyFacilities(
  db: Client,
  input: NearbyQueryInput,
): Promise<NearbyAnalysisResponse> {
  const [minLng, minLat, maxLng, maxLat] = computeRadiusBBox(
    input.lat,
    input.lng,
    input.radiusMeters,
  );

  const clauses = ["lat BETWEEN ? AND ?", "lng BETWEEN ? AND ?"];
  const args: InValue[] = [minLat, maxLat, minLng, maxLng];

  if (input.categories && input.categories.length > 0) {
    const placeholders = input.categories.map(() => "?").join(", ");
    clauses.push(`kategori IN (${placeholders})`);
    args.push(...input.categories);
  }

  // Stage 1: Indexed SQL bounding-box candidate scan
  const candidatesResult = await db.execute({
    sql: `
      SELECT id, nama, kategori, sub_kategori, alamat, sumber_data, lat, lng, kode_wilayah
      FROM public_facilities
      WHERE ${clauses.join(" AND ")}
    `,
    args,
  });

  const candidates = candidatesResult.rows.map((row) =>
    mapFacilityRow(row as Record<string, unknown>),
  );

  // Stage 2: Exact Haversine refinement & ascending sort
  const ranked = rankPointsWithinRadius(
    input.lat,
    input.lng,
    input.radiusMeters,
    candidates,
  );

  return {
    query: {
      lat: input.lat,
      lng: input.lng,
      radius_m: input.radiusMeters,
      category:
        input.categories && input.categories.length > 0
          ? input.categories.join(",")
          : null,
    },
    summary: {
      total_within_radius: ranked.length,
      candidate_rows_scanned: candidates.length,
      by_category: buildCategoryBreakdown(ranked),
    },
    facilities: ranked,
  };
}
