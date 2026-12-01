import { Download } from "lucide-react";
import { buildExportUrl } from "../services/api";
import type { FacilityCategory } from "../types/geospatial";

interface ExportButtonsProps {
  activeCategories: FacilityCategory[];
  selectedKodeWilayah: string | null;
  searchQuery: string;
}

export function ExportButtons({
  activeCategories,
  selectedKodeWilayah,
  searchQuery,
}: ExportButtonsProps) {
  const scopeLabel = selectedKodeWilayah
    ? `Region ${selectedKodeWilayah}`
    : "All visible filters";

  const geojsonHref = buildExportUrl({
    format: "geojson",
    categories: activeCategories,
    kodeWilayah: selectedKodeWilayah,
    search: searchQuery,
  });

  const csvHref = buildExportUrl({
    format: "csv",
    categories: activeCategories,
    kodeWilayah: selectedKodeWilayah,
    search: searchQuery,
  });

  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label="Export spatial data">
      <a
        href={geojsonHref}
        download="geotematik-facilities.geojson"
        title={`Export GeoJSON (${scopeLabel})`}
        aria-label={`Export GeoJSON (${scopeLabel})`}
        className="inline-flex items-center gap-1 p-1.5 md:px-2.5 md:py-1 text-[11.5px] font-medium rounded-[3px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)] transition-colors duration-150"
      >
        <Download className="w-3.5 h-3.5 text-[var(--brand-navy)]" />
        <span className="hidden md:inline">GeoJSON</span>
      </a>
      <a
        href={csvHref}
        download="geotematik-facilities.csv"
        title={`Export CSV (${scopeLabel})`}
        aria-label={`Export CSV (${scopeLabel})`}
        className="inline-flex items-center gap-1 p-1.5 md:px-2.5 md:py-1 text-[11.5px] font-medium rounded-[3px] border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)] transition-colors duration-150"
      >
        <Download className="w-3.5 h-3.5 text-[var(--brand-teal)]" />
        <span className="hidden md:inline">CSV</span>
      </a>
    </div>
  );
}
