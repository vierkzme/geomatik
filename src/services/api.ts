import type {
  BoundaryFeatureCollection,
  ExportFormat,
  FacilityCategory,
  FacilityFeatureCollection,
  LayersResponse,
  NearbyAnalysisResponse,
  RegionAnalysisResponse,
} from "../types/geospatial";

interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as ApiErrorPayload;
      if (payload.error?.message) {
        message = payload.error.message;
      }
    } catch {
      // Fallback to HTTP status message
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function fetchBoundaries(
  params: { bbox?: string; kotaKab?: string } = {},
  signal?: AbortSignal,
): Promise<BoundaryFeatureCollection> {
  const query = new URLSearchParams();
  if (params.bbox) query.set("bbox", params.bbox);
  if (params.kotaKab) query.set("kota_kab", params.kotaKab);
  const qs = query.toString();
  return fetchJson<BoundaryFeatureCollection>(
    `/api/v1/boundaries${qs ? `?${qs}` : ""}`,
    signal,
  );
}

export async function fetchFacilities(
  params: {
    categories?: FacilityCategory[];
    bbox?: string;
    search?: string;
  } = {},
  signal?: AbortSignal,
): Promise<FacilityFeatureCollection> {
  const query = new URLSearchParams();
  if (params.categories && params.categories.length > 0) {
    query.set("category", params.categories.join(","));
  }
  if (params.bbox) query.set("bbox", params.bbox);
  if (params.search && params.search.trim().length > 0) {
    query.set("search", params.search.trim());
  }
  const qs = query.toString();
  return fetchJson<FacilityFeatureCollection>(
    `/api/v1/facilities${qs ? `?${qs}` : ""}`,
    signal,
  );
}

export async function fetchRegionAnalysis(
  kodeWilayah: string,
  signal?: AbortSignal,
): Promise<RegionAnalysisResponse> {
  return fetchJson<RegionAnalysisResponse>(
    `/api/v1/analysis/region/${encodeURIComponent(kodeWilayah)}`,
    signal,
  );
}

export async function fetchNearbyAnalysis(
  params: {
    lat: number;
    lng: number;
    radiusM: number;
    categories?: FacilityCategory[];
  },
  signal?: AbortSignal,
): Promise<NearbyAnalysisResponse> {
  const query = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    radius_m: String(params.radiusM),
  });
  if (params.categories && params.categories.length > 0) {
    query.set("category", params.categories.join(","));
  }
  return fetchJson<NearbyAnalysisResponse>(
    `/api/v1/analysis/nearby?${query.toString()}`,
    signal,
  );
}

export async function fetchLayers(signal?: AbortSignal): Promise<LayersResponse> {
  return fetchJson<LayersResponse>("/api/v1/layers", signal);
}

export function buildExportUrl(params: {
  format: ExportFormat;
  categories?: FacilityCategory[];
  kodeWilayah?: string | null;
  search?: string;
}): string {
  const query = new URLSearchParams({ format: params.format });
  if (params.categories && params.categories.length > 0) {
    query.set("category", params.categories.join(","));
  }
  if (params.kodeWilayah) {
    query.set("kode_wilayah", params.kodeWilayah);
  }
  if (params.search && params.search.trim().length > 0) {
    query.set("search", params.search.trim());
  }
  return `/api/v1/export?${query.toString()}`;
}
