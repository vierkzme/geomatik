import { useState } from "react";
import { ChevronDown, ChevronUp, Database, Layers } from "lucide-react";
import {
  ALL_CATEGORIES,
  BASEMAP_OPTIONS,
  CATEGORY_META,
  CHOROPLETH_CLASSES,
  type BasemapId,
  type FacilityCategory,
  type LayerMetadataItem,
} from "../types/geospatial";
import { CategoryGlyph } from "./MapLegend";

interface LayerSwitcherProps {
  basemap: BasemapId;
  onBasemapChange: (basemap: BasemapId) => void;
  showChoropleth: boolean;
  onToggleChoropleth: () => void;
  visibleCategories: Record<FacilityCategory, boolean>;
  onToggleCategory: (category: FacilityCategory) => void;
  categoryCounts: Record<FacilityCategory, number>;
  boundaryCount: number;
  layerMetadata: LayerMetadataItem[];
  defaultCollapsed?: boolean;
}

export function LayerSwitcher({
  basemap,
  onBasemapChange,
  showChoropleth,
  onToggleChoropleth,
  visibleCategories,
  onToggleCategory,
  categoryCounts,
  boundaryCount,
  layerMetadata,
  defaultCollapsed = false,
}: LayerSwitcherProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [metadataOpen, setMetadataOpen] = useState(false);

  return (
    <section
      aria-label="Map Layers and Basemap Controls"
      className="w-[264px] max-w-[calc(100vw-24px)] bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-[4px] shadow-[0_1px_3px_rgba(15,23,42,0.08)] text-[13px]"
    >
      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        aria-expanded={!collapsed}
        className="w-full px-3 py-2 flex items-center justify-between text-left border-b border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition-colors duration-150 cursor-pointer"
      >
        <span className="inline-flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-[var(--brand-navy)]" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)]">
            Layers &amp; Basemap
          </span>
        </span>
        {collapsed ? (
          <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
        )}
      </button>

      {!collapsed && (
        <div className="p-3 space-y-3.5">
          {/* Basemap Group */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] mb-1.5">
              Basemap
            </p>
            <div className="space-y-1" role="radiogroup" aria-label="Basemap selection">
              {BASEMAP_OPTIONS.map((option) => {
                const selected = basemap === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex items-center gap-2 px-2 py-1.5 rounded-[3px] cursor-pointer transition-colors duration-150 ${
                      selected
                        ? "bg-[var(--brand-teal-tint)] text-[var(--brand-navy)] font-medium"
                        : "hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="geotematik-basemap"
                      value={option.id}
                      checked={selected}
                      onChange={() => onBasemapChange(option.id)}
                      className="accent-[var(--brand-navy)] w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="text-[12.5px]">{option.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Thematic Overlays */}
          <div className="pt-3 border-t border-[var(--border-subtle)]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] mb-1.5">
              Thematic Overlays
            </p>

            <div className="space-y-1">
              <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-[3px] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors duration-150">
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={showChoropleth}
                    onChange={onToggleChoropleth}
                    className="accent-[var(--brand-navy)] w-3.5 h-3.5 cursor-pointer"
                  />
                  <span
                    className="inline-flex h-3 w-4 rounded-[2px] overflow-hidden border border-[var(--border-default)] shrink-0"
                    aria-hidden="true"
                  >
                    {CHOROPLETH_CLASSES.slice(1).map((c) => (
                      <span
                        key={c.tier}
                        className="flex-1"
                        style={{ backgroundColor: c.color }}
                      />
                    ))}
                  </span>
                  <span className="text-[12.5px] text-[var(--ink-primary)] truncate">
                    Density Choropleth
                  </span>
                </span>
                <span className="tabular-mono text-[11px] text-[var(--ink-muted)]">
                  {boundaryCount}
                </span>
              </label>

              {ALL_CATEGORIES.map((category) => {
                const meta = CATEGORY_META[category];
                const checked = visibleCategories[category];
                return (
                  <label
                    key={category}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-[3px] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors duration-150"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleCategory(category)}
                        className="accent-[var(--brand-navy)] w-3.5 h-3.5 cursor-pointer"
                      />
                      <CategoryGlyph category={category} size={17} />
                      <span className="text-[12.5px] text-[var(--ink-primary)] truncate">
                        {meta.label}
                      </span>
                    </span>
                    <span className="tabular-mono text-[11px] text-[var(--ink-muted)]">
                      {categoryCounts[category]}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Collapsible BIG Geospatial Metadata Section */}
          <div className="pt-2.5 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setMetadataOpen((prev) => !prev)}
              aria-expanded={metadataOpen}
              className="w-full flex items-center justify-between py-1 text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--brand-navy)] hover:text-[var(--brand-teal)] transition-colors duration-150 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5" />
                <span>Layer Metadata (BIG Standard)</span>
              </span>
              {metadataOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {metadataOpen && (
              <div className="mt-2 max-h-44 overflow-y-auto space-y-2 pr-1">
                {layerMetadata.length === 0 ? (
                  <p className="text-[11.5px] text-[var(--ink-muted)]">
                    Loading metadata catalog...
                  </p>
                ) : (
                  layerMetadata.map((item) => (
                    <div
                      key={item.layer_name}
                      className="p-2 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="tabular-mono text-[10.5px] font-semibold text-[var(--brand-navy)]">
                          {item.layer_name}
                        </span>
                        <span className="tabular-mono text-[10px] px-1.5 py-0.5 rounded-[2px] bg-[var(--bg-surface)] border border-[var(--border-default)] text-[var(--ink-secondary)]">
                          {item.crs} · {item.skala}
                        </span>
                      </div>
                      <p className="text-[11.5px] font-medium text-[var(--ink-primary)] mt-1 leading-snug">
                        {item.judul}
                      </p>
                      <p className="text-[10.5px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                        Source: {item.sumber}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
