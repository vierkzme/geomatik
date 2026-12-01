import { Crosshair, RotateCcw } from "lucide-react";
import {
  BUFFER_RADIUS_OPTIONS,
  formatCoordinate,
  type BufferRadiusMeters,
} from "../types/geospatial";

interface BufferControlProps {
  radiusM: BufferRadiusMeters;
  onRadiusChange: (radius: BufferRadiusMeters) => void;
  origin: { lat: number; lng: number } | null;
  onClearOrigin: () => void;
}

export function BufferControl({
  radiusM,
  onRadiusChange,
  origin,
  onClearOrigin,
}: BufferControlProps) {
  return (
    <section
      aria-label="Buffer Radius Analysis Controls"
      className="w-[264px] max-w-[calc(100vw-24px)] bg-[var(--bg-surface)] border border-[var(--brand-teal)]/50 rounded-[4px] shadow-[0_1px_3px_rgba(15,23,42,0.08)] p-3 space-y-2.5"
    >
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--brand-teal)]">
          <Crosshair className="w-3.5 h-3.5" />
          <span>Reachability Buffer</span>
        </span>
        {origin && (
          <button
            type="button"
            onClick={onClearOrigin}
            aria-label="Clear buffer origin point"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors duration-150 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <p className="text-[11.5px] leading-snug px-2.5 py-2 rounded-[3px] bg-[var(--brand-teal-tint)] text-[var(--brand-navy)] border border-[var(--brand-teal)]/20">
        Click anywhere on the map to evaluate public facility reachability within the selected radius.
      </p>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] mb-1.5">
          Service Radius
        </p>
        <div
          className="grid grid-cols-3 gap-1.5"
          role="group"
          aria-label="Select buffer radius"
        >
          {BUFFER_RADIUS_OPTIONS.map((option) => {
            const active = radiusM === option;
            return (
              <button
                key={option}
                type="button"
                onClick={() => onRadiusChange(option)}
                aria-pressed={active}
                className={`tabular-mono py-1.5 text-[12px] font-medium rounded-[3px] border transition-colors duration-150 cursor-pointer ${
                  active
                    ? "bg-[var(--brand-teal)] border-[var(--brand-teal)] text-white"
                    : "bg-[var(--bg-surface)] border-[var(--border-default)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {option / 1000} km
              </button>
            );
          })}
        </div>
      </div>

      {origin && (
        <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px]">
          <span className="text-[var(--ink-muted)]">Origin (EPSG:4326)</span>
          <span className="tabular-mono font-medium text-[var(--ink-primary)]">
            {formatCoordinate(origin.lat, origin.lng)}
          </span>
        </div>
      )}
    </section>
  );
}
