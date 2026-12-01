import "dotenv/config";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { feature, point } from "@turf/helpers";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createDbClient, resolveDbConfig } from "../api/_lib/db.js";
import {
  type BBoxTuple,
  type FacilityCategory,
  isFacilityCategory,
  validateAndNormalizePolygon,
  validatePointGeometry,
} from "../api/_lib/geojson.js";

type IngestMode = "auto" | "boundaries" | "facilities";

interface IngestCliOptions {
  file?: string;
  type: IngestMode;
  dryRun: boolean;
  strictBounds: boolean;
  dbUrl?: string;
}

interface CachedBoundary {
  kode_wilayah: string;
  bbox: BBoxTuple;
  feature: Feature<Polygon | MultiPolygon>;
}

interface FileAuditReport {
  filePath: string;
  total: number;
  valid: number;
  skipped: number;
  warnings: number;
  boundariesValid: number;
  facilitiesValid: number;
  skipReasons: string[];
  warningMessages: string[];
}

function readStringProp(
  props: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      return String(val);
    }
  }
  return null;
}

/**
 * Maps canonical GeoTematik categories or OpenStreetMap Geofabrik tags
 * (`amenity`, `healthcare`, `railway`, `public_transport`, `highway`) to the 3 domain categories.
 */
function resolveFacilityCategory(props: Record<string, unknown>): {
  kategori: FacilityCategory;
  sub_kategori: string;
} | null {
  const direct = readStringProp(props, ["kategori", "category"])?.toLowerCase();
  if (direct && isFacilityCategory(direct)) {
    const sub =
      readStringProp(props, ["sub_kategori", "sub_category", "amenity", "healthcare", "railway"]) ??
      "Umum";
    return { kategori: direct, sub_kategori: sub };
  }

  const healthcare = readStringProp(props, ["healthcare"])?.toLowerCase();
  const amenity = readStringProp(props, ["amenity"])?.toLowerCase();
  const railway = readStringProp(props, ["railway"])?.toLowerCase();
  const publicTransport = readStringProp(props, ["public_transport"])?.toLowerCase();
  const highway = readStringProp(props, ["highway"])?.toLowerCase();

  // Healthcare (faskes)
  const faskesTags = new Set([
    "hospital",
    "clinic",
    "doctors",
    "pharmacy",
    "dentist",
    "health_post",
    "puskesmas",
    "centre",
  ]);
  if (healthcare && faskesTags.has(healthcare)) {
    return { kategori: "faskes", sub_kategori: healthcare };
  }
  if (amenity && faskesTags.has(amenity)) {
    return { kategori: "faskes", sub_kategori: amenity };
  }

  // Education (pendidikan)
  const pendidikanTags = new Set([
    "school",
    "university",
    "college",
    "kindergarten",
    "madrasah",
    "library",
  ]);
  if (amenity && pendidikanTags.has(amenity)) {
    return { kategori: "pendidikan", sub_kategori: amenity };
  }

  // Transportation (transportasi)
  const railTags = new Set(["station", "halt", "tram_stop", "subway_entrance"]);
  if (railway && railTags.has(railway)) {
    return { kategori: "transportasi", sub_kategori: `railway:${railway}` };
  }
  const transitTags = new Set(["station", "stop_position", "platform", "bus_station", "ferry_terminal"]);
  if (publicTransport && transitTags.has(publicTransport)) {
    return { kategori: "transportasi", sub_kategori: publicTransport };
  }
  if (amenity && (amenity === "bus_station" || amenity === "ferry_terminal")) {
    return { kategori: "transportasi", sub_kategori: amenity };
  }
  if (highway === "bus_stop") {
    return { kategori: "transportasi", sub_kategori: "bus_stop" };
  }

  return null;
}

/** 2-Stage lookup (BBox pre-filter + exact Turf booleanPointInPolygon) against loaded boundaries. */
function resolveKodeWilayahByPip(
  lng: number,
  lat: number,
  boundaries: CachedBoundary[],
): string | null {
  const pt = point([lng, lat]);
  for (const b of boundaries) {
    const [minLng, minLat, maxLng, maxLat] = b.bbox;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) {
      continue;
    }
    if (booleanPointInPolygon(pt, b.feature)) {
      return b.kode_wilayah;
    }
  }
  return null;
}

function parseCliArgs(argv: string[]): IngestCliOptions {
  const options: IngestCliOptions = {
    type: "auto",
    dryRun: false,
    strictBounds: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--file") {
      options.file = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--file=")) {
      options.file = arg.slice("--file=".length);
    } else if (arg === "--type") {
      const next = argv[i + 1];
      if (next === "auto" || next === "boundaries" || next === "facilities") {
        options.type = next;
      } else {
        throw new Error(`Invalid --type value: ${String(next)}`);
      }
      i += 1;
    } else if (arg.startsWith("--type=")) {
      const val = arg.slice("--type=".length);
      if (val === "auto" || val === "boundaries" || val === "facilities") {
        options.type = val;
      } else {
        throw new Error(`Invalid --type value: ${val}`);
      }
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--strict-bounds") {
      options.strictBounds = true;
    } else if (arg === "--db") {
      options.dbUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--db=")) {
      options.dbUrl = arg.slice("--db=".length);
    }
  }

  return options;
}

async function discoverInputFiles(explicitFile?: string): Promise<string[]> {
  if (explicitFile) {
    return [path.resolve(explicitFile)];
  }

  const rawDir = path.resolve("data/raw");
  const entries = await readdir(rawDir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".geojson"))
    .map((entry) => path.join(rawDir, entry.name))
    .sort();
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  const files = await discoverInputFiles(options.file);

  if (files.length === 0) {
    console.log(
      "[db:ingest] No .geojson files found in data/raw/. Drop EPSG:4326 GeoJSON files there or pass --file <path>.",
    );
    return;
  }

  const config = resolveDbConfig(options.dbUrl);
  const db = createDbClient(config.url, config.authToken);

  try {
    console.log(
      `[db:ingest] Target: ${config.url} (${config.mode}) | mode=${options.type} | dryRun=${options.dryRun} | strictBounds=${options.strictBounds}`,
    );

    // Load existing admin_boundaries for PIP kode_wilayah auto-resolution
    const boundaryRows = await db.execute({
      sql: `
        SELECT kode_wilayah, min_lng, min_lat, max_lng, max_lat, geojson_text
        FROM admin_boundaries
      `,
      args: [],
    });

    const cachedBoundaries: CachedBoundary[] = [];
    const knownBoundaryCodes = new Set<string>();

    for (const row of boundaryRows.rows) {
      const kode = String(row.kode_wilayah);
      const parsedGeom = JSON.parse(String(row.geojson_text)) as Polygon | MultiPolygon;
      cachedBoundaries.push({
        kode_wilayah: kode,
        bbox: [
          Number(row.min_lng),
          Number(row.min_lat),
          Number(row.max_lng),
          Number(row.max_lat),
        ],
        feature: feature(parsedGeom),
      });
      knownBoundaryCodes.add(kode);
    }

    const nowIso = new Date().toISOString();
    let aggTotal = 0;
    let aggValid = 0;
    let aggSkipped = 0;
    let aggWarnings = 0;

    for (const filePath of files) {
      const report: FileAuditReport = {
        filePath,
        total: 0,
        valid: 0,
        skipped: 0,
        warnings: 0,
        boundariesValid: 0,
        facilitiesValid: 0,
        skipReasons: [],
        warningMessages: [],
      };

      const rawText = await readFile(filePath, "utf8");
      const parsed = JSON.parse(rawText) as {
        type?: unknown;
        features?: unknown;
      };

      if (parsed.type !== "FeatureCollection" || !Array.isArray(parsed.features)) {
        throw new Error(`File ${filePath} is not a valid GeoJSON FeatureCollection`);
      }

      const boundaryStatements: Array<{ sql: string; args: Array<string | number | null> }> = [];
      const facilityStatements: Array<{ sql: string; args: Array<string | number | null> }> = [];

      report.total = parsed.features.length;

      for (let idx = 0; idx < parsed.features.length; idx += 1) {
        const rawFeat = parsed.features[idx] as {
          id?: unknown;
          geometry?: { type?: unknown };
          properties?: Record<string, unknown> | null;
        };
        const props = rawFeat?.properties ?? {};
        const geomType = rawFeat?.geometry?.type;

        const treatAsBoundary =
          options.type === "boundaries" ||
          (options.type === "auto" &&
            (geomType === "Polygon" || geomType === "MultiPolygon"));
        const treatAsFacility =
          options.type === "facilities" ||
          (options.type === "auto" && geomType === "Point");

        if (treatAsBoundary) {
          const polyRes = validateAndNormalizePolygon(rawFeat.geometry);
          if (!polyRes.valid) {
            report.skipped += 1;
            report.skipReasons.push(`Feature #${idx}: ${polyRes.reason}`);
            continue;
          }

          if (!polyRes.withinStudyArea) {
            if (options.strictBounds) {
              report.skipped += 1;
              report.skipReasons.push(
                `Feature #${idx}: Polygon outside study-area envelope (--strict-bounds)`,
              );
              continue;
            }
            report.warnings += 1;
            report.warningMessages.push(
              `Feature #${idx}: Polygon vertices fall outside Depok-Bogor study envelope`,
            );
          }

          const namaKecamatan = readStringProp(props, [
            "nama_kecamatan",
            "WADMKC",
            "NAMOBJ",
            "name",
          ]);
          const kodeWilayah =
            readStringProp(props, ["kode_wilayah", "KDEPUM", "KDCPUM", "ID_KEC"]) ??
            (rawFeat.id !== undefined ? String(rawFeat.id) : null);
          const kotaKab =
            readStringProp(props, ["kota_kab", "WADMKK", "KAB_KOTA", "city"]) ??
            "Unknown";

          if (!namaKecamatan || !kodeWilayah) {
            report.skipped += 1;
            report.skipReasons.push(
              `Feature #${idx}: Missing required boundary properties (kode_wilayah/KDEPUM and nama_kecamatan/WADMKC)`,
            );
            continue;
          }

          report.valid += 1;
          report.boundariesValid += 1;

          knownBoundaryCodes.add(kodeWilayah);
          cachedBoundaries.push({
            kode_wilayah: kodeWilayah,
            bbox: polyRes.bbox,
            feature: feature(polyRes.geometry),
          });

          boundaryStatements.push({
            sql: `
              INSERT INTO admin_boundaries (
                kode_wilayah, nama_kecamatan, kota_kab, luas_km2,
                min_lng, min_lat, max_lng, max_lat, geojson_text, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(kode_wilayah) DO UPDATE SET
                nama_kecamatan = excluded.nama_kecamatan,
                kota_kab = excluded.kota_kab,
                luas_km2 = excluded.luas_km2,
                min_lng = excluded.min_lng,
                min_lat = excluded.min_lat,
                max_lng = excluded.max_lng,
                max_lat = excluded.max_lat,
                geojson_text = excluded.geojson_text
            `,
            args: [
              kodeWilayah,
              namaKecamatan,
              kotaKab,
              polyRes.luasKm2,
              polyRes.bbox[0],
              polyRes.bbox[1],
              polyRes.bbox[2],
              polyRes.bbox[3],
              JSON.stringify(polyRes.geometry),
              nowIso,
            ],
          });
        } else if (treatAsFacility) {
          const ptRes = validatePointGeometry(rawFeat.geometry);
          if (!ptRes.valid) {
            report.skipped += 1;
            report.skipReasons.push(`Feature #${idx}: ${ptRes.reason}`);
            continue;
          }

          if (!ptRes.withinStudyArea) {
            if (options.strictBounds) {
              report.skipped += 1;
              report.skipReasons.push(
                `Feature #${idx}: Point [${ptRes.lng}, ${ptRes.lat}] outside study-area envelope (--strict-bounds)`,
              );
              continue;
            }
            report.warnings += 1;
            report.warningMessages.push(
              `Feature #${idx}: Point [${ptRes.lng}, ${ptRes.lat}] is valid EPSG:4326 but outside Depok-Bogor study envelope`,
            );
          }

          const nama = readStringProp(props, ["nama", "name", "NAMOBJ"]);
          const resolvedCategory = resolveFacilityCategory(props);
          if (!nama || !resolvedCategory) {
            report.skipped += 1;
            report.skipReasons.push(
              `Feature #${idx}: Missing facility name or unmappable category/OSM tags`,
            );
            continue;
          }

          const alamat =
            readStringProp(props, ["alamat", "addr:full", "addr:street", "address"]) ?? "";
          const sumberData =
            readStringProp(props, ["sumber_data", "source"]) ?? "Open-Data GeoJSON Ingest";

          const propKode = readStringProp(props, ["kode_wilayah", "KDEPUM", "KDCPUM"]);
          let kodeWilayah: string | null =
            propKode && knownBoundaryCodes.has(propKode) ? propKode : null;
          if (!kodeWilayah) {
            kodeWilayah = resolveKodeWilayahByPip(ptRes.lng, ptRes.lat, cachedBoundaries);
          }

          report.valid += 1;
          report.facilitiesValid += 1;

          facilityStatements.push({
            sql: `
              INSERT INTO public_facilities (
                nama, kategori, sub_kategori, alamat, sumber_data,
                lat, lng, kode_wilayah, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            args: [
              nama,
              resolvedCategory.kategori,
              resolvedCategory.sub_kategori,
              alamat,
              sumberData,
              ptRes.lat,
              ptRes.lng,
              kodeWilayah,
              nowIso,
            ],
          });
        } else {
          report.skipped += 1;
          report.skipReasons.push(
            `Feature #${idx}: Unsupported geometry type "${String(geomType)}" for mode=${options.type}`,
          );
        }
      }

      if (!options.dryRun) {
        if (boundaryStatements.length > 0) {
          await db.batch(boundaryStatements, "write");
        }
        const CHUNK_SIZE = 500;
        for (let offset = 0; offset < facilityStatements.length; offset += CHUNK_SIZE) {
          await db.batch(facilityStatements.slice(offset, offset + CHUNK_SIZE), "write");
        }
      }

      aggTotal += report.total;
      aggValid += report.valid;
      aggSkipped += report.skipped;
      aggWarnings += report.warnings;

      console.log(`\n[db:ingest] File: ${path.relative(process.cwd(), report.filePath)}`);
      console.log(
        `  Summary: total=${report.total}, valid=${report.valid} (boundaries=${report.boundariesValid}, facilities=${report.facilitiesValid}), skipped=${report.skipped}, warnings=${report.warnings}`,
      );
      for (const warn of report.warningMessages) {
        console.log(`  [WARN] ${warn}`);
      }
      for (const reason of report.skipReasons) {
        console.log(`  [SKIP] ${reason}`);
      }
    }

    console.log(
      `\n[db:ingest] Complete (${options.dryRun ? "DRY RUN — no rows written" : "COMMITTED"}): total=${aggTotal}, valid=${aggValid}, skipped=${aggSkipped}, warnings=${aggWarnings}`,
    );
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error("[db:ingest] Ingestion failed:", error);
  process.exit(1);
});
