import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MapPin, X } from "lucide-react";
import {
  ALL_CATEGORIES,
  CATEGORY_META,
  formatCoordinate,
  formatDistanceMeters,
  type AnalysisMode,
  type CategoryBreakdown,
  type FacilityCategory,
  type NearbyAnalysisResponse,
  type RegionAnalysisResponse,
} from "../types/geospatial";
import { CategoryGlyph } from "./MapLegend";

interface RegionPanelProps {
  mode: AnalysisMode;
  regionAnalysis: RegionAnalysisResponse | null;
  nearbyAnalysis: NearbyAnalysisResponse | null;
  loading: boolean;
  onClose: () => void;
  focusedFacilityId: number | null;
  onSelectFacility: (facility: { id: number; lat: number; lng: number }) => void;
}

interface ChartDatum {
  key: FacilityCategory;
  name: string;
  count: number;
  color: string;
}

function getDominantCategory(breakdown: CategoryBreakdown): FacilityCategory | null {
  let best: FacilityCategory | null = null;
  let max = 0;
  for (const cat of ALL_CATEGORIES) {
    if (breakdown[cat] > max) {
      max = breakdown[cat];
      best = cat;
    }
  }
  return best;
}

function CustomChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[3px] px-2.5 py-1.5 shadow-[0_2px_6px_rgba(15,23,42,0.1)] text-[12px]">
      <div className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
        <span
          className="w-2 h-2 rounded-full inline-block"
          style={{ backgroundColor: item.color }}
        />
        <span>{item.name}</span>
      </div>
      <div className="tabular-mono text-[12px] font-semibold text-[var(--ink-secondary)] mt-0.5">
        {item.count} {item.count === 1 ? "facility" : "facilities"}
      </div>
    </div>
  );
}

export function RegionPanel({
  mode,
  regionAnalysis,
  nearbyAnalysis,
  loading,
  onClose,
  focusedFacilityId,
  onSelectFacility,
}: RegionPanelProps) {
  const [listFilter, setListFilter] = useState<FacilityCategory | "all">("all");

  const isRegion = mode === "region" && regionAnalysis !== null;
  const isBuffer = mode === "buffer" && nearbyAnalysis !== null;

  const breakdown: CategoryBreakdown = isRegion
    ? regionAnalysis.summary.by_category
    : isBuffer
      ? nearbyAnalysis.summary.by_category
      : { faskes: 0, pendidikan: 0, transportasi: 0 };

  const chartData: ChartDatum[] = useMemo(
    () =>
      ALL_CATEGORIES.map((cat) => ({
        key: cat,
        name: CATEGORY_META[cat].label,
        count: breakdown[cat],
        color: CATEGORY_META[cat].color,
      })),
    [breakdown.faskes, breakdown.pendidikan, breakdown.transportasi],
  );

  const dominantCategory = getDominantCategory(breakdown);

  const filteredFacilities = useMemo(() => {
    const items = isRegion
      ? regionAnalysis.facilities.map((f) => ({ ...f, distance_m: undefined }))
      : isBuffer
        ? nearbyAnalysis.facilities
        : [];
    if (listFilter === "all") return items;
    return items.filter((item) => item.kategori === listFilter);
  }, [isRegion, isBuffer, regionAnalysis, nearbyAnalysis, listFilter]);

  return (
    <aside
      aria-label={mode === "region" ? "Region Inspection Analysis" : "Buffer Reachability Analysis"}
      className="fixed inset-x-0 bottom-0 z-[1100] max-h-[58vh] rounded-t-[6px] border-t border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[0_-2px_12px_rgba(15,23,42,0.12)] flex flex-col md:inset-x-auto md:top-12 md:right-0 md:bottom-0 md:max-h-none md:w-[360px] md:rounded-none md:border-t-0 md:border-l lg:static lg:w-[384px] lg:h-full lg:shrink-0 lg:shadow-none"
    >
      {/* Subtle 2px top progress hairline during fetch */}
      <div className="h-[2px] w-full bg-transparent overflow-hidden shrink-0">
        {loading && <div className="h-full w-full bg-[var(--brand-teal)]" />}
      </div>

      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          {isRegion ? (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                {regionAnalysis.region.kota_kab}
              </p>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] truncate">
                  Kecamatan {regionAnalysis.region.nama_kecamatan}
                </h2>
                <span className="tabular-mono text-[11px] font-medium px-1.5 py-0.5 rounded-[3px] bg-[var(--bg-recessed)] border border-[var(--border-default)] text-[var(--ink-secondary)]">
                  {regionAnalysis.region.kode_wilayah}
                </span>
              </div>
            </>
          ) : isBuffer ? (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--brand-teal)]">
                Reachability Buffer Analysis
              </p>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                  {(nearbyAnalysis.query.radius_m / 1000).toFixed(0)} km Service Radius
                </h2>
                <span className="tabular-mono text-[11px] font-medium px-1.5 py-0.5 rounded-[3px] bg-[var(--brand-teal-tint)] border border-[var(--brand-teal)]/30 text-[var(--brand-navy)]">
                  {formatCoordinate(nearbyAnalysis.query.lat, nearbyAnalysis.query.lng)}
                </span>
              </div>
            </>
          ) : (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                Spatial Analysis
              </p>
              <h2 className="text-[16px] font-semibold text-[var(--ink-primary)] mt-0.5">
                Loading spatial metrics...
              </h2>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close analysis panel"
          className="p-1 rounded-[3px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {loading && !isRegion && !isBuffer ? (
          <div className="space-y-3" aria-busy="true">
            <div className="grid grid-cols-2 gap-2">
              <div className="h-16 rounded-[3px] bg-[var(--bg-recessed)]" />
              <div className="h-16 rounded-[3px] bg-[var(--bg-recessed)]" />
              <div className="h-16 rounded-[3px] bg-[var(--bg-recessed)]" />
              <div className="h-16 rounded-[3px] bg-[var(--bg-recessed)]" />
            </div>
            <div className="h-36 rounded-[3px] bg-[var(--bg-recessed)]" />
            <div className="space-y-2">
              <div className="h-10 rounded-[3px] bg-[var(--bg-recessed)]" />
              <div className="h-10 rounded-[3px] bg-[var(--bg-recessed)]" />
              <div className="h-10 rounded-[3px] bg-[var(--bg-recessed)]" />
            </div>
          </div>
        ) : (
          <>
            {/* 2x2 Hairline KPI Grid */}
            <div className="grid grid-cols-2 border border-[var(--border-default)] rounded-[3px] bg-[var(--bg-surface)]">
              <div className="p-3 border-r border-b border-[var(--border-subtle)]">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  {isRegion ? "Total Facilities" : "Within Radius"}
                </p>
                <p className="tabular-mono text-[22px] font-semibold leading-tight text-[var(--ink-primary)] mt-1">
                  {isRegion
                    ? regionAnalysis.summary.total_facilities
                    : isBuffer
                      ? nearbyAnalysis.summary.total_within_radius
                      : 0}
                </p>
              </div>

              <div className="p-3 border-b border-[var(--border-subtle)]">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  {isRegion ? "Density / km²" : "Nearest Facility"}
                </p>
                <p className="tabular-mono text-[22px] font-semibold leading-tight text-[var(--brand-navy)] mt-1">
                  {isRegion
                    ? regionAnalysis.summary.density_per_km2.toFixed(2)
                    : isBuffer && nearbyAnalysis.facilities.length > 0
                      ? formatDistanceMeters(nearbyAnalysis.facilities[0].distance_m)
                      : "—"}
                </p>
              </div>

              <div className="p-3 border-r border-[var(--border-subtle)]">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  {isRegion ? "Admin Area" : "Stage-1 Candidates"}
                </p>
                <p className="tabular-mono text-[15px] font-semibold text-[var(--ink-primary)] mt-1">
                  {isRegion
                    ? `${regionAnalysis.region.luas_km2.toFixed(2)} km²`
                    : isBuffer
                      ? `${nearbyAnalysis.summary.candidate_rows_scanned} rows`
                      : "—"}
                </p>
              </div>

              <div className="p-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  Dominant Category
                </p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  {dominantCategory ? (
                    <>
                      <CategoryGlyph category={dominantCategory} size={15} />
                      <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {CATEGORY_META[dominantCategory].label}
                      </span>
                    </>
                  ) : (
                    <span className="tabular-mono text-[13px] text-[var(--ink-muted)]">—</span>
                  )}
                </div>
              </div>
            </div>

            {/* 2-Stage Spatial Transparency Line */}
            {(isRegion || isBuffer) && (
              <div className="px-2.5 py-1.5 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between text-[11px]">
                <span className="text-[var(--ink-muted)] font-medium">
                  2-Stage Spatial Query
                </span>
                <span className="tabular-mono text-[var(--ink-secondary)]">
                  {isRegion
                    ? `BBox ${regionAnalysis.summary.candidate_rows_scanned} -> PIP ${regionAnalysis.summary.total_facilities}`
                    : isBuffer
                      ? `BBox ${nearbyAnalysis.summary.candidate_rows_scanned} -> Haversine ${nearbyAnalysis.summary.total_within_radius}`
                      : ""}
                </span>
              </div>
            )}

            {/* Flat Recharts Category Breakdown */}
            <div className="border border-[var(--border-default)] rounded-[3px] p-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  Category Breakdown
                </p>
                <span className="tabular-mono text-[10.5px] text-[var(--ink-muted)]">
                  count
                </span>
              </div>

              <div className="w-full h-[148px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 6, right: 8, left: -22, bottom: 0 }}
                    barSize={36}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="#E4E1D9"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="name"
                      axisLine={{ stroke: "#D8D5CC" }}
                      tickLine={false}
                      tick={{ fill: "#334155", fontSize: 11.5 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{
                        fill: "#64748B",
                        fontSize: 11,
                        fontFamily: "IBM Plex Mono, monospace",
                      }}
                    />
                    <RechartsTooltip
                      cursor={{ fill: "#F2F0EA" }}
                      content={<CustomChartTooltip />}
                    />
                    <Bar
                      dataKey="count"
                      radius={[2, 2, 0, 0]}
                      isAnimationActive={false}
                    >
                      {chartData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Facility Directory / Ranked Distance List */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
                  {isBuffer ? "Facilities in Radius (Nearest First)" : "Verified Facilities"}
                </p>
                <span className="tabular-mono text-[11px] text-[var(--ink-muted)]">
                  {filteredFacilities.length}
                </span>
              </div>

              {/* Compact local category filter pills */}
              <div className="flex flex-wrap gap-1 mb-2.5">
                <button
                  type="button"
                  onClick={() => setListFilter("all")}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] border transition-colors duration-150 cursor-pointer ${
                    listFilter === "all"
                      ? "bg-[var(--brand-navy)] border-[var(--brand-navy)] text-white"
                      : "bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  All
                </button>
                {ALL_CATEGORIES.map((cat) => {
                  const active = listFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setListFilter(cat)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded-[3px] border transition-colors duration-150 cursor-pointer ${
                        active
                          ? "bg-[var(--brand-navy)] border-[var(--brand-navy)] text-white"
                          : "bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      {CATEGORY_META[cat].label}
                    </button>
                  );
                })}
              </div>

              {filteredFacilities.length === 0 ? (
                <div className="p-4 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--ink-secondary)] leading-relaxed">
                  {isBuffer
                    ? `No facilities found within ${nearbyAnalysis.query.radius_m.toLocaleString("en-US")} m of this coordinate. Try expanding the radius to 3 km or 5 km, or click a denser urban corridor.`
                    : "No facilities match the active category filter in this subdistrict."}
                </div>
              ) : (
                <ul className="border border-[var(--border-default)] rounded-[3px] divide-y divide-[var(--border-subtle)]">
                  {filteredFacilities.map((facility) => {
                    const active = focusedFacilityId === facility.id;
                    return (
                      <li key={facility.id}>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectFacility({
                              id: facility.id,
                              lat: facility.lat,
                              lng: facility.lng,
                            })
                          }
                          className={`w-full px-3 py-2.5 text-left flex items-start justify-between gap-2.5 transition-colors duration-150 cursor-pointer ${
                            active
                              ? "bg-[var(--brand-teal-tint)]"
                              : "hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5">
                              <CategoryGlyph category={facility.kategori} size={16} />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[12.5px] font-medium text-[var(--ink-primary)] leading-snug truncate">
                                {facility.nama}
                              </p>
                              <p className="text-[11px] text-[var(--ink-muted)] mt-0.5 truncate">
                                {facility.sub_kategori}
                                {facility.alamat ? ` · ${facility.alamat}` : ""}
                              </p>
                            </div>
                          </div>

                          {facility.distance_m !== undefined ? (
                            <span className="tabular-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-[3px] bg-[var(--bg-recessed)] text-[var(--brand-navy)] shrink-0">
                              {formatDistanceMeters(facility.distance_m)}
                            </span>
                          ) : (
                            <MapPin className="w-3.5 h-3.5 text-[var(--ink-muted)] mt-0.5 shrink-0" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
