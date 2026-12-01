import type { Client } from "@libsql/client";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { getDb, getDbMode, type DatabaseMode } from "./db.js";
import {
  type BBoxTuple,
  type FacilityCategory,
  isFacilityCategory,
  parseBBoxParam,
} from "./geojson.js";
import { openApiSpec, renderDocsHtml } from "./openapi.js";
import {
  analyzeNearbyFacilities,
  analyzeRegionByKode,
  formatFacilitiesCsv,
  queryBoundariesWithDensity,
  queryFacilitiesGeoJson,
  queryFacilityRows,
  queryLayerMetadata,
} from "./spatial.js";

export interface AppOptions {
  db?: Client;
  dbMode?: DatabaseMode;
}

interface HealthResponse {
  status: "ok";
  database: {
    connected: boolean;
    mode: DatabaseMode;
  };
  counts: {
    admin_boundaries: number;
    public_facilities: number;
    layer_metadata: number;
  };
  timestamp: string;
}

function sendValidationError(c: Context, issues: z.core.$ZodIssue[]) {
  return c.json(
    {
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid request parameters",
        details: issues.map((issue) => ({
          path: issue.path.join(".") || "query",
          message: issue.message,
        })),
      },
    },
    400,
  );
}

const optionalBBoxSchema = z
  .string()
  .trim()
  .optional()
  .transform((val, ctx): BBoxTuple | undefined => {
    if (!val) return undefined;
    const parsed = parseBBoxParam(val);
    if (!parsed) {
      ctx.addIssue({
        code: "custom",
        message:
          "Invalid bbox format. Expected minLng,minLat,maxLng,maxLat in EPSG:4326 with min < max",
      });
      return z.NEVER;
    }
    return parsed;
  });

const optionalCategoriesSchema = z
  .string()
  .trim()
  .optional()
  .transform((val, ctx): FacilityCategory[] | undefined => {
    if (!val) return undefined;
    const tokens = val
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0);
    if (tokens.length === 0) return undefined;

    const validSet = new Set<FacilityCategory>();
    for (const token of tokens) {
      if (!isFacilityCategory(token)) {
        ctx.addIssue({
          code: "custom",
          message: `Invalid category "${token}". Allowed values: faskes, pendidikan, transportasi`,
        });
        return z.NEVER;
      }
      validSet.add(token);
    }
    return [...validSet];
  });

const optionalSearchSchema = z
  .string()
  .trim()
  .max(100, "Search query must be at most 100 characters")
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

const boundariesQuerySchema = z.object({
  bbox: optionalBBoxSchema,
  kota_kab: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
});

const facilitiesQuerySchema = z.object({
  category: optionalCategoriesSchema,
  bbox: optionalBBoxSchema,
  search: optionalSearchSchema,
});

const regionParamSchema = z.object({
  kode: z
    .string()
    .trim()
    .min(1, "Region code (kode_wilayah) is required")
    .max(32, "Region code is too long")
    .regex(/^[A-Za-z0-9._-]+$/, "Region code contains invalid characters"),
});

function strictNumberSchema(label: string, min: number, max: number) {
  return z
    .string({ message: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .transform((val, ctx) => {
      const num = Number(val);
      if (!Number.isFinite(num)) {
        ctx.addIssue({
          code: "custom",
          message: `${label} must be a valid finite number`,
        });
        return z.NEVER;
      }
      if (num < min || num > max) {
        ctx.addIssue({
          code: "custom",
          message: `${label} must be between ${min} and ${max}`,
        });
        return z.NEVER;
      }
      return num;
    });
}

const nearbyQuerySchema = z.object({
  lat: strictNumberSchema("lat", -90, 90),
  lng: strictNumberSchema("lng", -180, 180),
  radius_m: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return 3000;
      const num = Number(val);
      if (!Number.isFinite(num)) {
        ctx.addIssue({
          code: "custom",
          message: "radius_m must be a valid finite number",
        });
        return z.NEVER;
      }
      if (num < 100 || num > 50000) {
        ctx.addIssue({
          code: "custom",
          message: "radius_m must be between 100 and 50000 meters",
        });
        return z.NEVER;
      }
      return num;
    }),
  category: optionalCategoriesSchema,
});

const exportQuerySchema = z.object({
  format: z.enum(["geojson", "csv"], {
    message: 'format is required and must be "geojson" or "csv"',
  }),
  category: optionalCategoriesSchema,
  kode_wilayah: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  search: optionalSearchSchema,
  bbox: optionalBBoxSchema,
});

async function countRows(
  db: Client,
  table: "admin_boundaries" | "public_facilities" | "layer_metadata",
): Promise<number> {
  const result = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM ${table}`,
    args: [],
  });
  const rawValue = result.rows[0]?.total;
  return typeof rawValue === "number" ? rawValue : Number(rawValue ?? 0);
}

export function createApp(options: AppOptions = {}): Hono {
  const app = new Hono();

  app.use(
    "/api/*",
    cors({
      origin: "*",
      allowMethods: ["GET", "OPTIONS"],
      allowHeaders: ["Content-Type"],
    }),
  );

  // 1. Operational health & table counts
  app.get("/api/v1/health", async (c) => {
    const db = options.db ?? getDb();
    const mode = options.dbMode ?? getDbMode();

    const [adminBoundaries, publicFacilities, layerMetadata] = await Promise.all([
      countRows(db, "admin_boundaries"),
      countRows(db, "public_facilities"),
      countRows(db, "layer_metadata"),
    ]);

    const payload: HealthResponse = {
      status: "ok",
      database: {
        connected: true,
        mode,
      },
      counts: {
        admin_boundaries: adminBoundaries,
        public_facilities: publicFacilities,
        layer_metadata: layerMetadata,
      },
      timestamp: new Date().toISOString(),
    };

    return c.json(payload, 200);
  });

  // 2. Thematic layer metadata catalog (BIG Standard)
  app.get("/api/v1/layers", async (c) => {
    const db = options.db ?? getDb();
    const layers = await queryLayerMetadata(db);
    return c.json(
      {
        crs: "EPSG:4326",
        total: layers.length,
        layers,
      },
      200,
    );
  });

  // 3. Administrative boundaries GeoJSON with choropleth density metrics
  app.get("/api/v1/boundaries", async (c) => {
    const parsed = boundariesQuerySchema.safeParse({
      bbox: c.req.query("bbox"),
      kota_kab: c.req.query("kota_kab"),
    });
    if (!parsed.success) {
      return sendValidationError(c, parsed.error.issues);
    }

    const db = options.db ?? getDb();
    const fc = await queryBoundariesWithDensity(db, {
      bbox: parsed.data.bbox,
      kotaKab: parsed.data.kota_kab,
    });

    c.header("Content-Type", "application/geo+json; charset=utf-8");
    return c.body(JSON.stringify(fc), 200);
  });

  // 4. Public facilities GeoJSON with indexed SQL BBox, category, and search filters
  app.get("/api/v1/facilities", async (c) => {
    const parsed = facilitiesQuerySchema.safeParse({
      category: c.req.query("category"),
      bbox: c.req.query("bbox"),
      search: c.req.query("search"),
    });
    if (!parsed.success) {
      return sendValidationError(c, parsed.error.issues);
    }

    const db = options.db ?? getDb();
    const fc = await queryFacilitiesGeoJson(db, {
      categories: parsed.data.category,
      bbox: parsed.data.bbox,
      search: parsed.data.search,
    });

    c.header("Content-Type", "application/geo+json; charset=utf-8");
    return c.body(JSON.stringify(fc), 200);
  });

  // 5. 2-Stage Spatial Region Inspection (SQL BBox + Turf.js booleanPointInPolygon)
  app.get("/api/v1/analysis/region/:kode", async (c) => {
    const parsed = regionParamSchema.safeParse({
      kode: c.req.param("kode"),
    });
    if (!parsed.success) {
      return sendValidationError(c, parsed.error.issues);
    }

    const db = options.db ?? getDb();
    const analysis = await analyzeRegionByKode(db, parsed.data.kode);
    if (!analysis) {
      return c.json(
        {
          error: {
            code: "NOT_FOUND",
            message: `Subdistrict with kode_wilayah "${parsed.data.kode}" was not found`,
          },
        },
        404,
      );
    }

    return c.json(analysis, 200);
  });

  // 6. 2-Stage Reachability / Buffer Analysis (SQL BBox + Turf.js Haversine)
  app.get("/api/v1/analysis/nearby", async (c) => {
    const parsed = nearbyQuerySchema.safeParse({
      lat: c.req.query("lat"),
      lng: c.req.query("lng"),
      radius_m: c.req.query("radius_m"),
      category: c.req.query("category"),
    });
    if (!parsed.success) {
      return sendValidationError(c, parsed.error.issues);
    }

    const db = options.db ?? getDb();
    const result = await analyzeNearbyFacilities(db, {
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      radiusMeters: parsed.data.radius_m,
      categories: parsed.data.category,
    });

    return c.json(result, 200);
  });

  // 7. Filter-aware Data Export (GeoJSON RFC 7946 or CSV RFC 4180 attachment)
  app.get("/api/v1/export", async (c) => {
    const parsed = exportQuerySchema.safeParse({
      format: c.req.query("format"),
      category: c.req.query("category"),
      kode_wilayah: c.req.query("kode_wilayah"),
      search: c.req.query("search"),
      bbox: c.req.query("bbox"),
    });
    if (!parsed.success) {
      return sendValidationError(c, parsed.error.issues);
    }

    const db = options.db ?? getDb();
    const filter = {
      categories: parsed.data.category,
      kodeWilayah: parsed.data.kode_wilayah,
      search: parsed.data.search,
      bbox: parsed.data.bbox,
    };

    if (parsed.data.format === "geojson") {
      const fc = await queryFacilitiesGeoJson(db, filter);
      c.header("Content-Type", "application/geo+json; charset=utf-8");
      c.header(
        "Content-Disposition",
        'attachment; filename="geotematik-facilities.geojson"',
      );
      return c.body(JSON.stringify(fc, null, 2), 200);
    }

    const rows = await queryFacilityRows(db, filter);
    const csv = formatFacilitiesCsv(rows);
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header(
      "Content-Disposition",
      'attachment; filename="geotematik-facilities.csv"',
    );
    return c.body(csv, 200);
  });

  // 8. OpenAPI 3.1.0 Specification & Scalar Interactive API Documentation
  app.get("/api/openapi", (c) => c.json(openApiSpec, 200));

  app.get("/api/docs", (c) => {
    c.header("Content-Type", "text/html; charset=utf-8");
    return c.body(renderDocsHtml(), 200);
  });

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: `Route not found: ${c.req.method} ${c.req.path}`,
        },
      },
      404,
    ),
  );

  app.onError((err, c) => {
    console.error("[api] Unhandled error:", err);
    return c.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : "Internal server error",
        },
      },
      500,
    );
  });

  return app;
}

export const app = createApp();
export default app;
