import area from "@turf/area";
import bbox from "@turf/bbox";
import { feature } from "@turf/helpers";
import type {
  Feature,
  FeatureCollection,
  GeoJsonProperties,
  Geometry,
  MultiPolygon,
  Point,
  Polygon,
  Position,
} from "geojson";

export const FACILITY_CATEGORIES = [
  "faskes",
  "pendidikan",
  "transportasi",
] as const;

export type FacilityCategory = (typeof FACILITY_CATEGORIES)[number];

/** GeoJSON / OGC bounding box order: [minLng, minLat, maxLng, maxLat] in EPSG:4326 */
export type BBoxTuple = [number, number, number, number];

/** Jabodetabek / Depok-Bogor sanity check envelope for ingestion warnings */
export const STUDY_AREA_ENVELOPE = {
  minLng: 106.5,
  maxLng: 107.2,
  minLat: -6.8,
  maxLat: -6.1,
} as const;

export function isFacilityCategory(value: unknown): value is FacilityCategory {
  return (
    typeof value === "string" &&
    (FACILITY_CATEGORIES as readonly string[]).includes(value)
  );
}

/** Validates a WGS84 (EPSG:4326) coordinate pair in GeoJSON [lng, lat] order. */
export function isValidCoordinate(lng: number, lat: number): boolean {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/** Non-blocking sanity check for the Kota Depok & Kabupaten Bogor / Jabodetabek envelope. */
export function isWithinStudyArea(lng: number, lat: number): boolean {
  return (
    lng >= STUDY_AREA_ENVELOPE.minLng &&
    lng <= STUDY_AREA_ENVELOPE.maxLng &&
    lat >= STUDY_AREA_ENVELOPE.minLat &&
    lat <= STUDY_AREA_ENVELOPE.maxLat
  );
}

/** Parses `minLng,minLat,maxLng,maxLat` into a validated WGS84 BBox tuple. */
export function parseBBoxParam(raw: string): BBoxTuple | null {
  const parts = raw.split(",").map((segment) => Number(segment.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }

  const [minLng, minLat, maxLng, maxLat] = parts;
  if (
    !isValidCoordinate(minLng, minLat) ||
    !isValidCoordinate(maxLng, maxLat) ||
    minLng >= maxLng ||
    minLat >= maxLat
  ) {
    return null;
  }

  return [minLng, minLat, maxLng, maxLat];
}

export type PointValidationResult =
  | {
      valid: true;
      lng: number;
      lat: number;
      geometry: Point;
      withinStudyArea: boolean;
    }
  | { valid: false; reason: string };

export function validatePointGeometry(geometry: unknown): PointValidationResult {
  if (
    !geometry ||
    typeof geometry !== "object" ||
    (geometry as { type?: unknown }).type !== "Point"
  ) {
    return { valid: false, reason: "Geometry must be a GeoJSON Point" };
  }

  const coords = (geometry as { coordinates?: unknown }).coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    return { valid: false, reason: "Point coordinates must be [lng, lat]" };
  }

  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!isValidCoordinate(lng, lat)) {
    return {
      valid: false,
      reason: `Coordinates [${String(coords[0])}, ${String(coords[1])}] are outside valid EPSG:4326 bounds`,
    };
  }

  return {
    valid: true,
    lng,
    lat,
    geometry: {
      type: "Point",
      coordinates: [lng, lat],
    },
    withinStudyArea: isWithinStudyArea(lng, lat),
  };
}

/** Shoelace signed area in planar degrees (> 0 means counter-clockwise). */
function ringSignedArea(ring: Position[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function normalizeRing(
  rawRing: unknown,
  isExterior: boolean,
): { valid: true; ring: Position[]; withinStudyArea: boolean } | { valid: false; reason: string } {
  if (!Array.isArray(rawRing) || rawRing.length < 3) {
    return { valid: false, reason: "Polygon ring must contain at least 3 positions" };
  }

  const positions: Position[] = [];
  let allWithinStudyArea = true;

  for (const pos of rawRing) {
    if (!Array.isArray(pos) || pos.length < 2) {
      return { valid: false, reason: "Polygon position must be a [lng, lat] array" };
    }
    const lng = Number(pos[0]);
    const lat = Number(pos[1]);
    if (!isValidCoordinate(lng, lat)) {
      return {
        valid: false,
        reason: `Polygon vertex [${String(pos[0])}, ${String(pos[1])}] is outside EPSG:4326 bounds`,
      };
    }
    if (!isWithinStudyArea(lng, lat)) {
      allWithinStudyArea = false;
    }
    positions.push([lng, lat]);
  }

  // Ensure ring closure per RFC 7946
  const first = positions[0];
  const last = positions[positions.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    positions.push([first[0], first[1]]);
  }

  if (positions.length < 4) {
    return { valid: false, reason: "Closed polygon ring must have at least 4 positions" };
  }

  // Enforce RFC 7946 right-hand winding rule: exterior CCW (> 0), holes CW (< 0)
  const signed = ringSignedArea(positions);
  if ((isExterior && signed < 0) || (!isExterior && signed > 0)) {
    positions.reverse();
  }

  return {
    valid: true,
    ring: positions,
    withinStudyArea: allWithinStudyArea,
  };
}

export type PolygonValidationResult =
  | {
      valid: true;
      geometry: Polygon | MultiPolygon;
      bbox: BBoxTuple;
      luasKm2: number;
      withinStudyArea: boolean;
    }
  | { valid: false; reason: string };

export function validateAndNormalizePolygon(
  geometry: unknown,
): PolygonValidationResult {
  if (!geometry || typeof geometry !== "object") {
    return { valid: false, reason: "Missing polygon geometry" };
  }

  const typed = geometry as { type?: unknown; coordinates?: unknown };
  let normalized: Polygon | MultiPolygon;
  let allWithinStudyArea = true;

  if (typed.type === "Polygon") {
    if (!Array.isArray(typed.coordinates) || typed.coordinates.length === 0) {
      return { valid: false, reason: "Polygon must have at least one linear ring" };
    }
    const rings: Position[][] = [];
    for (let i = 0; i < typed.coordinates.length; i += 1) {
      const res = normalizeRing(typed.coordinates[i], i === 0);
      if (!res.valid) return res;
      if (!res.withinStudyArea) allWithinStudyArea = false;
      rings.push(res.ring);
    }
    normalized = { type: "Polygon", coordinates: rings };
  } else if (typed.type === "MultiPolygon") {
    if (!Array.isArray(typed.coordinates) || typed.coordinates.length === 0) {
      return { valid: false, reason: "MultiPolygon must contain at least one polygon" };
    }
    const polygons: Position[][][] = [];
    for (const rawPoly of typed.coordinates) {
      if (!Array.isArray(rawPoly) || rawPoly.length === 0) {
        return { valid: false, reason: "MultiPolygon element must contain rings" };
      }
      const rings: Position[][] = [];
      for (let i = 0; i < rawPoly.length; i += 1) {
        const res = normalizeRing(rawPoly[i], i === 0);
        if (!res.valid) return res;
        if (!res.withinStudyArea) allWithinStudyArea = false;
        rings.push(res.ring);
      }
      polygons.push(rings);
    }
    normalized = { type: "MultiPolygon", coordinates: polygons };
  } else {
    return {
      valid: false,
      reason: `Unsupported polygon geometry type: ${String(typed.type)}`,
    };
  }

  const geoFeature = feature(normalized);
  const rawBbox = bbox(geoFeature);
  const computedBbox: BBoxTuple = [
    Number(rawBbox[0].toFixed(6)),
    Number(rawBbox[1].toFixed(6)),
    Number(rawBbox[2].toFixed(6)),
    Number(rawBbox[3].toFixed(6)),
  ];

  const areaSqMeters = area(geoFeature);
  const luasKm2 = Number((areaSqMeters / 1_000_000).toFixed(4));
  if (!Number.isFinite(luasKm2) || luasKm2 <= 0) {
    return { valid: false, reason: "Polygon geometry has zero or invalid area" };
  }

  return {
    valid: true,
    geometry: normalized,
    bbox: computedBbox,
    luasKm2,
    withinStudyArea: allWithinStudyArea,
  };
}

export interface BoundaryFeatureProperties {
  id: number;
  kode_wilayah: string;
  nama_kecamatan: string;
  kota_kab: string;
  luas_km2: number;
  total_facilities: number;
  density_per_km2: number;
}

export function toBoundaryFeature(
  props: BoundaryFeatureProperties,
  geometry: Polygon | MultiPolygon,
  bounds: BBoxTuple,
): Feature<Polygon | MultiPolygon, BoundaryFeatureProperties> {
  return {
    type: "Feature",
    id: props.kode_wilayah,
    bbox: bounds,
    geometry,
    properties: props,
  };
}

export interface FacilityFeatureProperties {
  id: number;
  nama: string;
  kategori: FacilityCategory;
  sub_kategori: string;
  alamat: string;
  sumber_data: string;
  kode_wilayah: string | null;
  distance_m?: number;
}

export function toFacilityPointFeature(
  props: FacilityFeatureProperties,
  lng: number,
  lat: number,
): Feature<Point, FacilityFeatureProperties> {
  return {
    type: "Feature",
    id: props.id,
    geometry: {
      type: "Point",
      coordinates: [lng, lat],
    },
    properties: props,
  };
}

export function toFeatureCollection<
  G extends Geometry = Geometry,
  P extends GeoJsonProperties = GeoJsonProperties,
>(features: Feature<G, P>[]): FeatureCollection<G, P> {
  return {
    type: "FeatureCollection",
    features,
  };
}
