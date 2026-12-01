import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";

export type FacilityCategory = "faskes" | "pendidikan" | "transportasi";
export type BasemapId = "positron" | "osm" | "esri";
export type AnalysisMode = "region" | "buffer";
export type BufferRadiusMeters = 1000 | 3000 | 5000;
export type ExportFormat = "geojson" | "csv";

export const ALL_CATEGORIES: readonly FacilityCategory[] = [
  "faskes",
  "pendidikan",
  "transportasi",
] as const;

export const BUFFER_RADIUS_OPTIONS: readonly BufferRadiusMeters[] = [
  1000,
  3000,
  5000,
] as const;

/** Default initial map view framing Kota Depok & Kabupaten Bogor (Leaflet [lat, lng]). */
export const DEFAULT_MAP_CENTER: [number, number] = [-6.468, 106.845];
export const DEFAULT_MAP_ZOOM = 12;

export interface BoundaryFeatureProperties {
  id: number;
  kode_wilayah: string;
  nama_kecamatan: string;
  kota_kab: string;
  luas_km2: number;
  total_facilities: number;
  density_per_km2: number;
}

export type BoundaryFeature = Feature<Polygon | MultiPolygon, BoundaryFeatureProperties>;
export type BoundaryFeatureCollection = FeatureCollection<
  Polygon | MultiPolygon,
  BoundaryFeatureProperties
>;

export interface FacilityFeatureProperties {
  id: number;
  nama: string;
  kategori: FacilityCategory;
  sub_kategori: string;
  alamat: string;
  sumber_data: string;
  kode_wilayah: string | null;
}

export type FacilityFeature = Feature<Point, FacilityFeatureProperties>;
export type FacilityFeatureCollection = FeatureCollection<Point, FacilityFeatureProperties>;

export interface FacilityRecord {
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

export interface NearbyFacilityRecord extends FacilityRecord {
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
    bbox: [number, number, number, number];
  };
  summary: {
    total_facilities: number;
    density_per_km2: number;
    candidate_rows_scanned: number;
    by_category: CategoryBreakdown;
  };
  facilities: FacilityRecord[];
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
  facilities: NearbyFacilityRecord[];
}

export interface LayerMetadataItem {
  id: number;
  layer_name: string;
  judul: string;
  deskripsi: string;
  sumber: string;
  crs: string;
  skala: string;
  updated_at: string;
}

export interface LayersResponse {
  crs: string;
  total: number;
  layers: LayerMetadataItem[];
}

/**
 * Centralized coordinate-order guard (AGENTS.md Section 6):
 * Converts GeoJSON RFC 7946 [lng, lat] coordinates into Leaflet [lat, lng] tuple.
 */
export function geoJsonToLatLng(coords: readonly number[]): [number, number] {
  return [coords[1], coords[0]];
}

export function formatCoordinate(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

export function formatDistanceMeters(meters: number): string {
  if (meters >= 1000) {
    return `${Math.round(meters).toLocaleString("en-US")} m`;
  }
  return `${Math.round(meters)} m`;
}

export interface ChoroplethClass {
  min: number;
  max: number;
  label: string;
  tier: string;
  color: string;
}

/** 5-class sequential density scale calibrated to Depok & Kab. Bogor facility density (/km²). */
export const CHOROPLETH_CLASSES: readonly ChoroplethClass[] = [
  { min: 0, max: 0.15, label: "< 0.15", tier: "Very Low", color: "#EDF5F5" },
  { min: 0.15, max: 0.3, label: "0.15–0.30", tier: "Low", color: "#C5E1E3" },
  { min: 0.3, max: 0.55, label: "0.30–0.55", tier: "Moderate", color: "#7BBBC2" },
  { min: 0.55, max: 0.9, label: "0.55–0.90", tier: "High", color: "#2E8293" },
  { min: 0.9, max: Number.POSITIVE_INFINITY, label: ">= 0.90", tier: "Very High", color: "#0B3B59" },
] as const;

export function getChoroplethColor(density: number | null | undefined): string {
  if (density === null || density === undefined || !Number.isFinite(density)) {
    return "#E2E0D8";
  }
  for (const cls of CHOROPLETH_CLASSES) {
    if (density < cls.max) {
      return cls.color;
    }
  }
  return CHOROPLETH_CLASSES[CHOROPLETH_CLASSES.length - 1].color;
}

export interface CategoryMeta {
  id: FacilityCategory;
  label: string;
  subtitle: string;
  color: string;
  softBg: string;
}

export const CATEGORY_META: Record<FacilityCategory, CategoryMeta> = {
  faskes: {
    id: "faskes",
    label: "Faskes",
    subtitle: "Healthcare",
    color: "#C83E37",
    softBg: "#FBECEB",
  },
  pendidikan: {
    id: "pendidikan",
    label: "Pendidikan",
    subtitle: "Education",
    color: "#2459A6",
    softBg: "#EAF0FA",
  },
  transportasi: {
    id: "transportasi",
    label: "Transportasi",
    subtitle: "Transportation",
    color: "#C27803",
    softBg: "#FDF4E3",
  },
};

export interface BasemapOption {
  id: BasemapId;
  label: string;
  url: string;
  referenceUrl?: string;
  attribution: string;
  maxZoom: number;
}

export const BASEMAP_OPTIONS: readonly BasemapOption[] = [
  {
    id: "positron",
    label: "Light Cartographic Gray",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    referenceUrl:
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    attribution:
      "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
    maxZoom: 16,
  },
  {
    id: "osm",
    label: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  {
    id: "esri",
    label: "Esri World Imagery",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
    maxZoom: 18,
  },
] as const;
