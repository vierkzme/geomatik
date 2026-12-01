import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Crosshair,
  Map as MapIcon,
  Search,
  X,
} from "lucide-react";
import { BufferControl } from "./components/BufferControl";
import { ExportButtons } from "./components/ExportButtons";
import { LayerSwitcher } from "./components/LayerSwitcher";
import { MapLegend } from "./components/MapLegend";
import { MapView } from "./components/MapView";
import { RegionPanel } from "./components/RegionPanel";
import {
  fetchBoundaries,
  fetchFacilities,
  fetchLayers,
  fetchNearbyAnalysis,
  fetchRegionAnalysis,
} from "./services/api";
import {
  ALL_CATEGORIES,
  type AnalysisMode,
  type BasemapId,
  type BoundaryFeatureCollection,
  type BufferRadiusMeters,
  type FacilityCategory,
  type FacilityFeatureCollection,
  type LayerMetadataItem,
  type NearbyAnalysisResponse,
  type RegionAnalysisResponse,
} from "./types/geospatial";

function readInitialUrlState(): {
  mode: AnalysisMode;
  regionKode: string | null;
  bufferOrigin: { lat: number; lng: number } | null;
  bufferRadiusM: BufferRadiusMeters;
} {
  if (typeof window === "undefined") {
    return { mode: "region", regionKode: null, bufferOrigin: null, bufferRadiusM: 3000 };
  }
  const params = new URLSearchParams(window.location.search);
  const rawMode = params.get("mode");
  const mode: AnalysisMode = rawMode === "buffer" ? "buffer" : "region";
  const regionKode = params.get("region")?.trim() || null;

  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  const bufferOrigin =
    params.has("lat") &&
    params.has("lng") &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
      ? { lat, lng }
      : null;

  const rawRadius = Number(params.get("radius"));
  const bufferRadiusM: BufferRadiusMeters =
    rawRadius === 1000 || rawRadius === 3000 || rawRadius === 5000 ? rawRadius : 3000;

  return { mode, regionKode, bufferOrigin, bufferRadiusM };
}

export default function App() {
  const initialUrl = useMemo(() => readInitialUrlState(), []);

  const [mode, setMode] = useState<AnalysisMode>(initialUrl.mode);
  const [basemap, setBasemap] = useState<BasemapId>("positron");
  const [showChoropleth, setShowChoropleth] = useState<boolean>(true);
  const [visibleCategories, setVisibleCategories] = useState<
    Record<FacilityCategory, boolean>
  >({
    faskes: true,
    pendidikan: true,
    transportasi: true,
  });

  // Search (debounced)
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");

  // Core geospatial datasets
  const [boundaries, setBoundaries] = useState<BoundaryFeatureCollection | null>(null);
  const [facilities, setFacilities] = useState<FacilityFeatureCollection | null>(null);
  const [layerMetadata, setLayerMetadata] = useState<LayerMetadataItem[]>([]);

  // Mode 1: Region Inspection
  const [selectedKode, setSelectedKode] = useState<string | null>(initialUrl.regionKode);
  const [regionAnalysis, setRegionAnalysis] = useState<RegionAnalysisResponse | null>(
    null,
  );

  // Mode 2: Buffer Reachability Analysis
  const [bufferOrigin, setBufferOrigin] = useState<{ lat: number; lng: number } | null>(
    initialUrl.bufferOrigin,
  );
  const [bufferRadiusM, setBufferRadiusM] = useState<BufferRadiusMeters>(
    initialUrl.bufferRadiusM,
  );
  const [nearbyAnalysis, setNearbyAnalysis] = useState<NearbyAnalysisResponse | null>(
    null,
  );

  // Shared UI & Error state
  const [analysisLoading, setAnalysisLoading] = useState<boolean>(false);
  const [focusedFacility, setFocusedFacility] = useState<{
    id: number;
    lat: number;
    lng: number;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const initialCompactViewport =
    typeof window !== "undefined" ? window.innerWidth < 1024 : false;
  const initialMobileViewport =
    typeof window !== "undefined" ? window.innerWidth < 768 : false;

  // Debounce keyword search input (220ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const activeCategories = useMemo(
    () => ALL_CATEGORIES.filter((cat) => visibleCategories[cat]),
    [visibleCategories],
  );

  // Load boundaries and BIG layer metadata on startup / retry
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchBoundaries({}, controller.signal),
      fetchLayers(controller.signal),
    ])
      .then(([boundaryFc, layersRes]) => {
        setBoundaries(boundaryFc);
        setLayerMetadata(layersRes.layers);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Failed to load geospatial boundary layers",
        );
      });

    return () => controller.abort();
  }, [reloadNonce]);

  // Load facilities whenever debounced search changes or retry triggered
  useEffect(() => {
    const controller = new AbortController();
    fetchFacilities({ search: debouncedSearch }, controller.signal)
      .then((facilityFc) => {
        setFacilities(facilityFc);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Failed to load public facility markers",
        );
      });

    return () => controller.abort();
  }, [debouncedSearch, reloadNonce]);

  // Mode 1: Fetch Region Inspection metrics on polygon selection
  useEffect(() => {
    if (mode !== "region" || !selectedKode) {
      return;
    }

    const controller = new AbortController();
    setAnalysisLoading(true);
    setErrorMessage(null);

    fetchRegionAnalysis(selectedKode, controller.signal)
      .then((result) => {
        setRegionAnalysis(result);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to inspect subdistrict region",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setAnalysisLoading(false);
        }
      });

    return () => controller.abort();
  }, [mode, selectedKode, reloadNonce]);

  // Mode 2: Fetch Nearby Buffer metrics when origin, radius, or category filters change
  useEffect(() => {
    if (mode !== "buffer" || !bufferOrigin) {
      return;
    }

    const controller = new AbortController();
    setAnalysisLoading(true);
    setErrorMessage(null);

    const categoriesParam =
      activeCategories.length > 0 && activeCategories.length < ALL_CATEGORIES.length
        ? activeCategories
        : undefined;

    fetchNearbyAnalysis(
      {
        lat: bufferOrigin.lat,
        lng: bufferOrigin.lng,
        radiusM: bufferRadiusM,
        categories: categoriesParam,
      },
      controller.signal,
    )
      .then((result) => {
        setNearbyAnalysis(result);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to compute reachability buffer",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setAnalysisLoading(false);
        }
      });

    return () => controller.abort();
  }, [mode, bufferOrigin, bufferRadiusM, activeCategories, reloadNonce]);

  const categoryCounts = useMemo<Record<FacilityCategory, number>>(() => {
    const counts: Record<FacilityCategory, number> = {
      faskes: 0,
      pendidikan: 0,
      transportasi: 0,
    };
    if (!facilities) return counts;
    for (const feat of facilities.features) {
      counts[feat.properties.kategori] += 1;
    }
    return counts;
  }, [facilities]);

  const nearbyDistancesById = useMemo(() => {
    const map = new Map<number, number>();
    if (nearbyAnalysis) {
      for (const item of nearbyAnalysis.facilities) {
        map.set(item.id, item.distance_m);
      }
    }
    return map;
  }, [nearbyAnalysis]);

  const handleToggleCategory = useCallback((category: FacilityCategory) => {
    setVisibleCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  }, []);

  const handleSelectRegion = useCallback((kodeWilayah: string) => {
    setMode("region");
    setSelectedKode(kodeWilayah);
    setFocusedFacility(null);
  }, []);

  const handleBufferClick = useCallback((lat: number, lng: number) => {
    setBufferOrigin({ lat, lng });
    setFocusedFacility(null);
  }, []);

  const handleClosePanel = useCallback(() => {
    if (mode === "region") {
      setSelectedKode(null);
      setRegionAnalysis(null);
    } else {
      setBufferOrigin(null);
      setNearbyAnalysis(null);
    }
    setFocusedFacility(null);
  }, [mode]);

  const handleClearBuffer = useCallback(() => {
    setBufferOrigin(null);
    setNearbyAnalysis(null);
    setFocusedFacility(null);
  }, []);

  const panelOpen =
    (mode === "region" && (selectedKode !== null || regionAnalysis !== null)) ||
    (mode === "buffer" && (bufferOrigin !== null || nearbyAnalysis !== null));

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Top Institutional Bar — 48px Height + 3px BIG Maritime Navy Rule */}
      <header className="h-12 shrink-0 z-[1200] border-t-[3px] border-t-[var(--brand-navy)] border-b border-b-[var(--border-default)] bg-[var(--bg-surface)] px-2 sm:px-3 lg:px-4 flex items-center justify-between gap-1.5 sm:gap-2">
        {/* Left: Emblem + Wordmark */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-[var(--brand-navy)] shrink-0"
          >
            <rect
              x="2"
              y="2"
              width="20"
              height="20"
              rx="2"
              stroke="currentColor"
              strokeWidth="1.75"
            />
            <path
              d="M5 15.5C8 14 10 9.5 13 9.5C16 9.5 16.5 13 19 12"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle cx="13" cy="9.5" r="2" fill="var(--brand-teal)" />
          </svg>
          <span className="text-[14px] sm:text-[15px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)] truncate hidden min-[430px]:inline">
            GeoTematik
          </span>
          <span
            className="h-4 w-px bg-[var(--border-default)] hidden xl:inline-block"
            aria-hidden="true"
          />
          <span className="text-[12px] text-[var(--ink-muted)] hidden xl:inline truncate">
            Depok &amp; Kab. Bogor
          </span>
        </div>

        {/* Center: Mode Segmented Control */}
        <div
          role="tablist"
          aria-label="Spatial analysis mode"
          className="inline-flex items-center p-0.5 rounded-[4px] bg-[var(--bg-recessed)] border border-[var(--border-default)] shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "region"}
            onClick={() => setMode("region")}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 text-[11.5px] sm:text-[12px] font-medium rounded-[3px] transition-colors duration-150 cursor-pointer ${
              mode === "region"
                ? "bg-[var(--bg-surface)] text-[var(--brand-navy)] border border-[var(--brand-navy)]/35 shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                : "text-[var(--ink-secondary)] border border-transparent hover:text-[var(--ink-primary)]"
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Region Inspection</span>
            <span className="sm:hidden">Region</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "buffer"}
            onClick={() => setMode("buffer")}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 text-[11.5px] sm:text-[12px] font-medium rounded-[3px] transition-colors duration-150 cursor-pointer ${
              mode === "buffer"
                ? "bg-[var(--bg-surface)] text-[var(--brand-teal)] border border-[var(--brand-teal)]/50 shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                : "text-[var(--ink-secondary)] border border-transparent hover:text-[var(--ink-primary)]"
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Buffer Analysis</span>
            <span className="sm:hidden">Buffer</span>
          </button>
        </div>

        {/* Right: Search, Filter-Aware Export, API Docs */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <div className="relative hidden sm:block w-36 lg:w-48">
            <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search facilities..."
              aria-label="Search public facilities by name, type, or address"
              className="w-full h-7 pl-8 pr-6 text-[12px] rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-default)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:bg-[var(--bg-surface)] focus:border-[var(--brand-teal)]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label="Clear search query"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <ExportButtons
            activeCategories={activeCategories}
            selectedKodeWilayah={mode === "region" ? selectedKode : null}
            searchQuery={debouncedSearch}
          />

          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            title="Open interactive OpenAPI 3.1 documentation"
            aria-label="Open API Documentation"
            className="inline-flex items-center gap-1 p-1.5 lg:px-2.5 lg:py-1 text-[11.5px] font-medium rounded-[3px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--brand-navy)] transition-colors duration-150"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">API Docs</span>
          </a>
        </div>
      </header>

      {/* Main Spatial Workspace */}
      <main className="flex-1 min-h-0 relative flex overflow-hidden">
        {/* Non-blocking API Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-[1300] max-w-md w-[calc(100%-24px)] px-3 py-2 rounded-[4px] bg-[#FEF2F2] border border-[var(--status-error)]/50 shadow-[0_2px_8px_rgba(15,23,42,0.12)] flex items-center justify-between gap-2 text-[12.5px] text-[var(--status-error)]"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{errorMessage}</span>
            </span>
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setReloadNonce((n) => n + 1);
                }}
                className="px-2 py-0.5 text-[11px] font-semibold rounded-[3px] border border-[var(--status-error)]/40 bg-white hover:bg-[#FEE2E2] cursor-pointer"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                aria-label="Dismiss error alert"
                className="p-0.5 hover:bg-[#FEE2E2] rounded-[2px] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Full-Bleed Map Viewport Container */}
        <div className="relative flex-1 min-w-0 h-full">
          <MapView
            mode={mode}
            basemap={basemap}
            showChoropleth={showChoropleth}
            boundaries={boundaries}
            facilities={facilities}
            visibleCategories={visibleCategories}
            selectedKodeWilayah={mode === "region" ? selectedKode : null}
            onSelectRegion={handleSelectRegion}
            bufferOrigin={bufferOrigin}
            bufferRadiusM={bufferRadiusM}
            onBufferClick={handleBufferClick}
            nearbyDistancesById={nearbyDistancesById}
            focusedFacility={focusedFacility}
            onFocusFacility={setFocusedFacility}
            panelOpen={panelOpen}
          />

          {/* Floating Left Tool Stack: Layer Switcher + Buffer Control */}
          <div className="absolute top-3 left-3 z-[1050] flex flex-col gap-2.5 pointer-events-none">
            <div className="pointer-events-auto">
              <LayerSwitcher
                basemap={basemap}
                onBasemapChange={setBasemap}
                showChoropleth={showChoropleth}
                onToggleChoropleth={() => setShowChoropleth((prev) => !prev)}
                visibleCategories={visibleCategories}
                onToggleCategory={handleToggleCategory}
                categoryCounts={categoryCounts}
                boundaryCount={boundaries?.features.length ?? 0}
                layerMetadata={layerMetadata}
                defaultCollapsed={initialCompactViewport}
              />
            </div>

            {mode === "buffer" && (
              <div className="pointer-events-auto">
                <BufferControl
                  radiusM={bufferRadiusM}
                  onRadiusChange={setBufferRadiusM}
                  origin={bufferOrigin}
                  onClearOrigin={handleClearBuffer}
                />
              </div>
            )}
          </div>

          {/* Anchored Bottom-Right Dynamic Legend */}
          <div className="absolute bottom-7 right-3 z-[1000] pointer-events-auto">
            <MapLegend
              showChoropleth={showChoropleth}
              visibleCategories={visibleCategories}
              defaultCollapsed={initialMobileViewport}
            />
          </div>
        </div>

        {/* Docked Right (Desktop) / Bottom Sheet (Mobile) Analysis Panel */}
        {panelOpen && (
          <RegionPanel
            mode={mode}
            regionAnalysis={regionAnalysis}
            nearbyAnalysis={nearbyAnalysis}
            loading={analysisLoading}
            onClose={handleClosePanel}
            focusedFacilityId={focusedFacility?.id ?? null}
            onSelectFacility={setFocusedFacility}
          />
        )}
      </main>
    </div>
  );
}
