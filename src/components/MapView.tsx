import { useEffect, useMemo, useRef, useState } from "react";
import L, { type Layer, type PathOptions } from "leaflet";
import {
  Circle,
  GeoJSON,
  MapContainer,
  Marker,
  ScaleControl,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { Maximize2, Minus, Plus } from "lucide-react";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import {
  BASEMAP_OPTIONS,
  CATEGORY_META,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  formatCoordinate,
  formatDistanceMeters,
  geoJsonToLatLng,
  getChoroplethColor,
  type AnalysisMode,
  type BasemapId,
  type BoundaryFeatureCollection,
  type BoundaryFeatureProperties,
  type BufferRadiusMeters,
  type FacilityCategory,
  type FacilityFeatureCollection,
} from "../types/geospatial";
import { buildFacilityMarkerSvg } from "./MapLegend";

interface FocusedFacility {
  id: number;
  lat: number;
  lng: number;
}

interface MapViewProps {
  mode: AnalysisMode;
  basemap: BasemapId;
  showChoropleth: boolean;
  boundaries: BoundaryFeatureCollection | null;
  facilities: FacilityFeatureCollection | null;
  visibleCategories: Record<FacilityCategory, boolean>;
  selectedKodeWilayah: string | null;
  onSelectRegion: (kodeWilayah: string) => void;
  bufferOrigin: { lat: number; lng: number } | null;
  bufferRadiusM: BufferRadiusMeters;
  onBufferClick: (lat: number, lng: number) => void;
  nearbyDistancesById: Map<number, number>;
  focusedFacility: FocusedFacility | null;
  onFocusFacility: (facility: FocusedFacility) => void;
  panelOpen: boolean;
}

const BUFFER_ORIGIN_ICON = L.divIcon({
  className: "geotematik-marker-wrapper",
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  html: `<svg class="geotematik-marker-svg" width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">
    <circle cx="14" cy="14" r="11" fill="none" stroke="#FFFFFF" stroke-width="3" />
    <circle cx="14" cy="14" r="11" fill="none" stroke="#0B3B59" stroke-width="1.75" />
    <path d="M14 2V8M14 20V26M2 14H8M20 14H26" stroke="#0B3B59" stroke-width="1.75" stroke-linecap="round" />
    <circle cx="14" cy="14" r="3.2" fill="#0F6B78" stroke="#FFFFFF" stroke-width="1.5" />
  </svg>`,
});

function buildIconCache(): Record<
  FacilityCategory,
  { normal: L.DivIcon; focused: L.DivIcon }
> {
  const make = (cat: FacilityCategory, focused: boolean) =>
    L.divIcon({
      className: `geotematik-marker-wrapper${focused ? " geotematik-marker-active" : ""}`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
      tooltipAnchor: [0, -12],
      html: buildFacilityMarkerSvg(cat, focused),
    });

  return {
    faskes: { normal: make("faskes", false), focused: make("faskes", true) },
    pendidikan: {
      normal: make("pendidikan", false),
      focused: make("pendidikan", true),
    },
    transportasi: {
      normal: make("transportasi", false),
      focused: make("transportasi", true),
    },
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function MapEventsAndEffects({
  mode,
  onBufferClick,
  onCursorMove,
  focusedFacility,
  panelOpen,
}: {
  mode: AnalysisMode;
  onBufferClick: (lat: number, lng: number) => void;
  onCursorMove: (coords: { lat: number; lng: number } | null) => void;
  focusedFacility: FocusedFacility | null;
  panelOpen: boolean;
}) {
  const map = useMap();

  useMapEvents({
    mousemove(e) {
      onCursorMove({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    mouseout() {
      onCursorMove(null);
    },
    click(e) {
      if (mode === "buffer") {
        onBufferClick(e.latlng.lat, e.latlng.lng);
      }
    },
  });

  // Toggle crisp crosshair cursor during Buffer Analysis mode
  useEffect(() => {
    const container = map.getContainer();
    if (mode === "buffer") {
      container.classList.add("geotematik-buffer-cursor");
    } else {
      container.classList.remove("geotematik-buffer-cursor");
    }
    return () => {
      container.classList.remove("geotematik-buffer-cursor");
    };
  }, [map, mode]);

  // Smoothly pan when user selects a facility row from the analysis panel
  useEffect(() => {
    if (!focusedFacility) return;
    map.flyTo(
      [focusedFacility.lat, focusedFacility.lng],
      Math.max(map.getZoom(), 14),
      { duration: 0.45 },
    );
  }, [map, focusedFacility]);

  // Recalculate tile viewport cleanly when docked right drawer opens or closes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [map, panelOpen]);

  return null;
}

function CustomZoomControls() {
  const map = useMap();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (containerRef.current) {
      L.DomEvent.disableClickPropagation(containerRef.current);
      L.DomEvent.disableScrollPropagation(containerRef.current);
    }
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label="Map zoom controls"
      className="absolute bottom-[82px] left-3 z-[1050] flex flex-col bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[4px] shadow-[0_1px_3px_rgba(15,23,42,0.08)] divide-y divide-[var(--border-subtle)]"
    >
      <button
        type="button"
        onClick={() => map.zoomIn()}
        title="Zoom in"
        aria-label="Zoom in"
        className="w-7 h-7 flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => map.zoomOut()}
        title="Zoom out"
        aria-label="Zoom out"
        className="w-7 h-7 flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() =>
          map.flyTo(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, { duration: 0.45 })
        }
        title="Reset extent (Depok & Kab. Bogor)"
        aria-label="Reset map view to Kota Depok and Kabupaten Bogor"
        className="w-7 h-7 flex items-center justify-center text-[var(--brand-navy)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function MapView({
  mode,
  basemap,
  showChoropleth,
  boundaries,
  facilities,
  visibleCategories,
  selectedKodeWilayah,
  onSelectRegion,
  bufferOrigin,
  bufferRadiusM,
  onBufferClick,
  nearbyDistancesById,
  focusedFacility,
  onFocusFacility,
  panelOpen,
}: MapViewProps) {
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  const geoJsonRef = useRef<L.GeoJSON | null>(null);
  const iconCache = useMemo(() => buildIconCache(), []);

  // Refs prevent stale closures inside Leaflet's imperative onEachFeature callbacks
  const modeRef = useRef(mode);
  const selectedKodeRef = useRef(selectedKodeWilayah);
  const basemapRef = useRef(basemap);
  const onSelectRegionRef = useRef(onSelectRegion);
  const onBufferClickRef = useRef(onBufferClick);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    selectedKodeRef.current = selectedKodeWilayah;
  }, [selectedKodeWilayah]);
  useEffect(() => {
    basemapRef.current = basemap;
  }, [basemap]);
  useEffect(() => {
    onSelectRegionRef.current = onSelectRegion;
  }, [onSelectRegion]);
  useEffect(() => {
    onBufferClickRef.current = onBufferClick;
  }, [onBufferClick]);

  const activeBasemap =
    BASEMAP_OPTIONS.find((option) => option.id === basemap) ?? BASEMAP_OPTIONS[0];

  const computePolygonStyle = (
    feat: Feature<Polygon | MultiPolygon, BoundaryFeatureProperties> | undefined,
  ): PathOptions => {
    const props = feat?.properties;
    const isSelected =
      props?.kode_wilayah !== undefined &&
      props.kode_wilayah === selectedKodeRef.current;
    const baseOpacity = basemapRef.current === "esri" ? 0.42 : 0.62;

    return {
      fillColor: getChoroplethColor(props?.density_per_km2),
      fillOpacity: isSelected ? Math.min(baseOpacity + 0.12, 0.78) : baseOpacity,
      color: isSelected ? "#0B3B59" : "#475569",
      weight: isSelected ? 2.75 : 1.1,
      opacity: isSelected ? 1 : 0.7,
    };
  };

  // Re-apply choropleth styles smoothly whenever selected region or basemap changes
  useEffect(() => {
    if (!geoJsonRef.current) return;
    geoJsonRef.current.setStyle((feat) =>
      computePolygonStyle(
        feat as Feature<Polygon | MultiPolygon, BoundaryFeatureProperties> | undefined,
      ),
    );
  }, [selectedKodeWilayah, basemap, boundaries]);

  const handleEachBoundaryFeature = (
    feat: Feature<Polygon | MultiPolygon, BoundaryFeatureProperties>,
    layer: Layer,
  ) => {
    const props = feat.properties;
    layer.bindTooltip(
      `<div style="min-width:140px">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.05em;color:#64748B;font-weight:600">${escapeHtml(props.kota_kab)}</div>
        <div style="font-weight:600;color:#0F172A;margin-top:1px">Kec. ${escapeHtml(props.nama_kecamatan)}</div>
        <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:#334155;margin-top:3px">
          ${props.total_facilities} facilities · ${props.density_per_km2.toFixed(2)}/km²
        </div>
      </div>`,
      {
        sticky: true,
        direction: "top",
        offset: [0, -6],
        className: "geotematik-tooltip",
      },
    );

    layer.on({
      mouseover(e) {
        const target = e.target as L.Path;
        const isSelected = props.kode_wilayah === selectedKodeRef.current;
        target.setStyle({
          color: "#0B3B59",
          weight: isSelected ? 2.75 : 2,
          opacity: 0.95,
        });
        target.bringToFront();
      },
      mouseout(e) {
        const target = e.target as L.Path;
        target.setStyle(computePolygonStyle(feat));
      },
      click(e) {
        if (modeRef.current === "buffer") {
          // Delegate polygon clicks directly to Buffer Analysis so polygons never block drop pins
          L.DomEvent.stopPropagation(e);
          onBufferClickRef.current(e.latlng.lat, e.latlng.lng);
          return;
        }
        L.DomEvent.stopPropagation(e);
        onSelectRegionRef.current(props.kode_wilayah);
      },
    });
  };

  const visibleFacilityFeatures = useMemo(() => {
    if (!facilities) return [];
    return facilities.features.filter(
      (feat) => visibleCategories[feat.properties.kategori],
    );
  }, [facilities, visibleCategories]);

  return (
    <div className="relative w-full h-full">
      <MapContainer
        center={DEFAULT_MAP_CENTER}
        zoom={DEFAULT_MAP_ZOOM}
        minZoom={10}
        maxZoom={18}
        zoomControl={false}
        className="w-full h-full z-0"
      >
        <TileLayer
          key={activeBasemap.id}
          url={activeBasemap.url}
          attribution={activeBasemap.attribution}
          maxZoom={activeBasemap.maxZoom}
        />
        {activeBasemap.referenceUrl && (
          <TileLayer
            key={`${activeBasemap.id}-ref`}
            url={activeBasemap.referenceUrl}
            maxZoom={activeBasemap.maxZoom}
          />
        )}

        <ScaleControl position="bottomleft" imperial={false} maxWidth={110} />

        <CustomZoomControls />

        <MapEventsAndEffects
          mode={mode}
          onBufferClick={onBufferClick}
          onCursorMove={setCursorCoords}
          focusedFacility={focusedFacility}
          panelOpen={panelOpen}
        />

        {/* Choropleth Subdistrict Polygons */}
        {showChoropleth && boundaries && boundaries.features.length > 0 && (
          <GeoJSON
            ref={(instance) => {
              geoJsonRef.current = instance;
            }}
            data={boundaries}
            style={(feat) =>
              computePolygonStyle(
                feat as Feature<Polygon | MultiPolygon, BoundaryFeatureProperties> | undefined,
              )
            }
            onEachFeature={handleEachBoundaryFeature}
          />
        )}

        {/* Mode 2: Reachability Buffer Circle (white casing + teal dashed ring) & Origin Crosshair */}
        {mode === "buffer" && bufferOrigin && (
          <>
            <Circle
              center={[bufferOrigin.lat, bufferOrigin.lng]}
              radius={bufferRadiusM}
              interactive={false}
              pathOptions={{
                color: "#FFFFFF",
                weight: 4.5,
                opacity: 0.78,
                fill: false,
              }}
            />
            <Circle
              center={[bufferOrigin.lat, bufferOrigin.lng]}
              radius={bufferRadiusM}
              interactive={false}
              pathOptions={{
                color: "#0F6B78",
                weight: 2.25,
                dashArray: "6 4",
                fillColor: "#0F6B78",
                fillOpacity: 0.14,
              }}
            />
            <Marker
              position={[bufferOrigin.lat, bufferOrigin.lng]}
              icon={BUFFER_ORIGIN_ICON}
              interactive={false}
              zIndexOffset={600}
            />
          </>
        )}

        {/* Public Facility Vector Markers (GeoJSON [lng, lat] -> Leaflet [lat, lng]) */}
        {visibleFacilityFeatures.map((feat) => {
          const props = feat.properties;
          const [lat, lng] = geoJsonToLatLng(feat.geometry.coordinates);
          const isFocused = focusedFacility?.id === props.id;
          const icon = isFocused
            ? iconCache[props.kategori].focused
            : iconCache[props.kategori].normal;
          const distM =
            mode === "buffer" ? nearbyDistancesById.get(props.id) : undefined;
          const meta = CATEGORY_META[props.kategori];

          return (
            <Marker
              key={props.id}
              position={[lat, lng]}
              icon={icon}
              zIndexOffset={isFocused ? 500 : 100}
              eventHandlers={{
                click(e) {
                  if (mode === "buffer") {
                    L.DomEvent.stopPropagation(e);
                    onBufferClick(lat, lng);
                    return;
                  }
                  onFocusFacility({ id: props.id, lat, lng });
                },
              }}
            >
              <Tooltip direction="top" className="geotematik-tooltip">
                <div className="min-w-[155px]">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[10px] font-semibold uppercase tracking-[0.05em]"
                      style={{ color: meta.color }}
                    >
                      {meta.label} · {props.sub_kategori}
                    </span>
                    {distM !== undefined && (
                      <span className="tabular-mono text-[10.5px] font-semibold text-[var(--brand-teal)]">
                        {formatDistanceMeters(distM)}
                      </span>
                    )}
                  </div>
                  <div className="font-semibold text-[12px] text-[var(--ink-primary)] mt-0.5">
                    {props.nama}
                  </div>
                  {props.alamat && (
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 max-w-[210px] truncate">
                      {props.alamat}
                    </div>
                  )}
                </div>
              </Tooltip>
            </Marker>
          );
        })}
      </MapContainer>

      {/* Bottom-Left Live Coordinate Telemetry Strip */}
      <div
        aria-label="Cursor coordinate telemetry"
        className="pointer-events-none absolute bottom-3 left-3 z-[1000] h-7 px-2.5 inline-flex items-center gap-2 bg-[var(--bg-surface)]/95 border border-[var(--border-default)] rounded-[4px] shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
      >
        <span className="tabular-mono text-[10.5px] font-semibold text-[var(--brand-navy)]">
          EPSG:4326
        </span>
        <span className="h-3 w-px bg-[var(--border-default)]" aria-hidden="true" />
        <span className="tabular-mono text-[11px] text-[var(--ink-secondary)]">
          {cursorCoords
            ? formatCoordinate(cursorCoords.lat, cursorCoords.lng)
            : formatCoordinate(DEFAULT_MAP_CENTER[0], DEFAULT_MAP_CENTER[1])}
        </span>
      </div>
    </div>
  );
}
