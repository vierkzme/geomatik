import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  ALL_CATEGORIES,
  CATEGORY_META,
  CHOROPLETH_CLASSES,
  type FacilityCategory,
} from "../types/geospatial";

/**
 * Generates an inline SVG string for Leaflet L.divIcon facility markers
 * (distinct silhouette + color + 1.5px white halo for contrast across Positron, OSM, and Esri Satellite).
 */
export function buildFacilityMarkerSvg(
  category: FacilityCategory,
  isFocused = false,
): string {
  const fill = CATEGORY_META[category].color;
  const ring = isFocused
    ? `<circle cx="12" cy="12" r="11" fill="none" stroke="#0B3B59" stroke-width="2" />`
    : "";

  if (category === "faskes") {
    // Circle badge with medical cross (+)
    return `<svg class="geotematik-marker-svg" width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      ${ring}
      <circle cx="12" cy="12" r="8.5" fill="${fill}" stroke="#FFFFFF" stroke-width="1.75" />
      <path d="M12 8.2V15.8M8.2 12H15.8" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="square" />
    </svg>`;
  }

  if (category === "pendidikan") {
    // Rounded-square badge with crisp academic glyph
    return `<svg class="geotematik-marker-svg" width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      ${ring}
      <rect x="4" y="4" width="16" height="16" rx="3.2" fill="${fill}" stroke="#FFFFFF" stroke-width="1.75" />
      <path d="M7.5 11L12 8.5L16.5 11L12 13.5L7.5 11Z" fill="#FFFFFF" />
      <path d="M9.2 12.6V15.1C10.8 16.1 13.2 16.1 14.8 15.1V12.6" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" />
    </svg>`;
  }

  // transportasi: Hexagon badge with crisp transit chevron
  return `<svg class="geotematik-marker-svg" width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    ${ring}
    <polygon points="12,3 19.8,7.5 19.8,16.5 12,21 4.2,16.5 4.2,7.5" fill="${fill}" stroke="#FFFFFF" stroke-width="1.75" stroke-linejoin="round" />
    <path d="M8.8 14.5L12 9.2L15.2 14.5" fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="12" cy="15.3" r="1.2" fill="#FFFFFF" />
  </svg>`;
}

/** Shared React SVG glyph matching map marker shapes 1:1 for Legend, LayerSwitcher, and RegionPanel. */
export function CategoryGlyph({
  category,
  size = 18,
}: {
  category: FacilityCategory;
  size?: number;
}) {
  const fill = CATEGORY_META[category].color;

  if (category === "faskes") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="12" cy="12" r="9.5" fill={fill} stroke="#FFFFFF" strokeWidth="1.5" />
        <path
          d="M12 7.8V16.2M7.8 12H16.2"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="square"
        />
      </svg>
    );
  }

  if (category === "pendidikan") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="3.5"
          y="3.5"
          width="17"
          height="17"
          rx="3.2"
          fill={fill}
          stroke="#FFFFFF"
          strokeWidth="1.5"
        />
        <path d="M7.3 10.8L12 8.2L16.7 10.8L12 13.4L7.3 10.8Z" fill="#FFFFFF" />
        <path
          d="M9.1 12.6V15.2C10.8 16.2 13.2 16.2 14.9 15.2V12.6"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <polygon
        points="12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2"
        fill={fill}
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M8.6 14.8L12 9L15.4 14.8"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="15.8" r="1.25" fill="#FFFFFF" />
    </svg>
  );
}

interface MapLegendProps {
  showChoropleth: boolean;
  visibleCategories: Record<FacilityCategory, boolean>;
  defaultCollapsed?: boolean;
}

export function MapLegend({
  showChoropleth,
  visibleCategories,
  defaultCollapsed = false,
}: MapLegendProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  return (
    <aside
      aria-label="Map Legend"
      className={`${
        collapsed ? "w-auto" : "w-[216px] sm:w-[228px]"
      } max-w-[calc(100vw-24px)] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[4px] shadow-[0_1px_3px_rgba(15,23,42,0.08)] text-[12px]`}
    >
      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        aria-expanded={!collapsed}
        className={`w-full px-3 py-2 flex items-center justify-between gap-3 text-left ${
          collapsed ? "" : "border-b border-[var(--border-subtle)]"
        } hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer`}
      >
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)]">
          Legend
        </span>
        {collapsed ? (
          <ChevronUp className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
        )}
      </button>

      {!collapsed && (
        <div className="p-3 space-y-3">
          {showChoropleth && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-medium text-[var(--ink-secondary)]">
                  Facility Density
                </span>
                <span className="tabular-mono text-[10px] text-[var(--ink-muted)]">
                  unit / km²
                </span>
              </div>

              <div className="grid grid-cols-5 h-2.5 border border-[var(--border-default)] rounded-[2px] overflow-hidden">
                {CHOROPLETH_CLASSES.map((cls) => (
                  <div
                    key={cls.tier}
                    style={{ backgroundColor: cls.color }}
                    title={`${cls.tier}: ${cls.label} / km²`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between mt-1 tabular-mono text-[10px] text-[var(--ink-muted)]">
                <span>&lt;0.15</span>
                <span>0.30</span>
                <span>0.55</span>
                <span>&gt;=0.90</span>
              </div>
            </div>
          )}

          <div className={showChoropleth ? "pt-2.5 border-t border-[var(--border-subtle)]" : ""}>
            <p className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1.5">
              Public Facilities
            </p>
            <ul className="space-y-1.5">
              {ALL_CATEGORIES.map((cat) => {
                const active = visibleCategories[cat];
                const meta = CATEGORY_META[cat];
                return (
                  <li
                    key={cat}
                    className={`flex items-center justify-between gap-2 ${
                      active ? "opacity-100" : "opacity-40"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <CategoryGlyph category={cat} size={17} />
                      <span className="text-[12px] text-[var(--ink-primary)] font-medium truncate">
                        {meta.label}
                      </span>
                    </span>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {meta.subtitle}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </aside>
  );
}
