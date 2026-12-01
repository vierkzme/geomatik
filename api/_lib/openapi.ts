export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "GeoTematik — Thematic Geospatial Public Facility API",
    version: "1.0.0",
    description:
      "Standards-compliant REST & GeoJSON (RFC 7946, EPSG:4326) API for public facility mapping and 2-stage spatial analysis (Turso SQL BBox pre-filtering + Turf.js geometry precision) across Kota Depok and Kabupaten Bogor. Designed for the Badan Informasi Geospasial (BIG) Pranata Komputer (APIG 01) portfolio.",
  },
  servers: [
    {
      url: "/",
      description: "Active Origin (Vercel Serverless or Local Dev Proxy)",
    },
  ],
  tags: [
    { name: "System", description: "Operational health and database connectivity" },
    {
      name: "Metadata",
      description: "Thematic layer registry aligned with Standar Data Geospasial BIG",
    },
    {
      name: "Geospatial Layers",
      description: "RFC 7946 GeoJSON boundary polygons and public facility points",
    },
    {
      name: "Spatial Analysis",
      description: "2-Stage SQL BBox + Turf.js Point-in-Polygon & Haversine buffer queries",
    },
    {
      name: "Data Export",
      description: "Filter-aware GeoJSON (RFC 7946) and CSV (RFC 4180) downloads",
    },
  ],
  paths: {
    "/api/v1/health": {
      get: {
        tags: ["System"],
        summary: "Verify libSQL/Turso connectivity and table counts",
        responses: {
          "200": {
            description: "Healthy database connection with table row counts",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HealthResponse" },
              },
            },
          },
          "500": { $ref: "#/components/responses/InternalError" },
        },
      },
    },
    "/api/v1/layers": {
      get: {
        tags: ["Metadata"],
        summary: "List thematic layer metadata aligned with Standar Data Geospasial BIG",
        responses: {
          "200": {
            description: "Thematic layer metadata catalog",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/LayersResponse" },
              },
            },
          },
          "500": { $ref: "#/components/responses/InternalError" },
        },
      },
    },
    "/api/v1/boundaries": {
      get: {
        tags: ["Geospatial Layers"],
        summary: "Retrieve subdistrict polygons with facility counts & density/km2",
        parameters: [
          {
            name: "bbox",
            in: "query",
            required: false,
            description: "Viewport bounding box in EPSG:4326 (`minLng,minLat,maxLng,maxLat`)",
            schema: { type: "string" },
            example: "106.74,-6.60,106.95,-6.34",
          },
          {
            name: "kota_kab",
            in: "query",
            required: false,
            description: "Municipality filter (`Kota Depok` or `Kabupaten Bogor`)",
            schema: { type: "string" },
            example: "Kota Depok",
          },
        ],
        responses: {
          "200": {
            description: "GeoJSON FeatureCollection of subdistrict polygons",
            content: {
              "application/geo+json": {
                schema: { $ref: "#/components/schemas/BoundaryFeatureCollection" },
              },
            },
          },
          "400": { $ref: "#/components/responses/ValidationError" },
        },
      },
    },
    "/api/v1/facilities": {
      get: {
        tags: ["Geospatial Layers"],
        summary: "Query public facility points with SQL BBox, category, and keyword filters",
        parameters: [
          {
            name: "category",
            in: "query",
            required: false,
            description:
              "Single or comma-separated category (`faskes`, `pendidikan`, `transportasi`)",
            schema: { type: "string" },
            example: "faskes,transportasi",
          },
          {
            name: "bbox",
            in: "query",
            required: false,
            description: "Bounding box filter (`minLng,minLat,maxLng,maxLat`)",
            schema: { type: "string" },
            example: "106.79,-6.41,106.85,-6.35",
          },
          {
            name: "search",
            in: "query",
            required: false,
            description: "Case-insensitive keyword search on nama, sub_kategori, or alamat",
            schema: { type: "string", maxLength: 100 },
            example: "RSUI",
          },
        ],
        responses: {
          "200": {
            description: "GeoJSON FeatureCollection of public facility points",
            content: {
              "application/geo+json": {
                schema: { $ref: "#/components/schemas/FacilityFeatureCollection" },
              },
            },
          },
          "400": { $ref: "#/components/responses/ValidationError" },
        },
      },
    },
    "/api/v1/analysis/region/{kode}": {
      get: {
        tags: ["Spatial Analysis"],
        summary: "2-Stage Region Inspection (SQL BBox + Turf.js Point-in-Polygon)",
        parameters: [
          {
            name: "kode",
            in: "path",
            required: true,
            description: "Subdistrict administrative code (`kode_wilayah`)",
            schema: { type: "string" },
            example: "32.76.06",
          },
        ],
        responses: {
          "200": {
            description: "Verified subdistrict facility summary, category breakdown, and list",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/RegionAnalysisResponse" },
              },
            },
          },
          "400": { $ref: "#/components/responses/ValidationError" },
          "404": { $ref: "#/components/responses/NotFoundError" },
        },
      },
    },
    "/api/v1/analysis/nearby": {
      get: {
        tags: ["Spatial Analysis"],
        summary: "2-Stage Reachability / Buffer Analysis (SQL BBox + Turf.js Haversine)",
        parameters: [
          {
            name: "lat",
            in: "query",
            required: true,
            description: "Origin latitude in EPSG:4326 (`-90` to `90`)",
            schema: { type: "number", minimum: -90, maximum: 90 },
            example: -6.3911,
          },
          {
            name: "lng",
            in: "query",
            required: true,
            description: "Origin longitude in EPSG:4326 (`-180` to `180`)",
            schema: { type: "number", minimum: -180, maximum: 180 },
            example: 106.8216,
          },
          {
            name: "radius_m",
            in: "query",
            required: false,
            description: "Search radius in meters (`100` to `50000`, default `3000`)",
            schema: { type: "number", minimum: 100, maximum: 50000, default: 3000 },
            example: 3000,
          },
          {
            name: "category",
            in: "query",
            required: false,
            description: "Optional single or comma-separated facility category filter",
            schema: { type: "string" },
            example: "faskes",
          },
        ],
        responses: {
          "200": {
            description: "Facilities within radius sorted ascending by exact Haversine meters",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/NearbyAnalysisResponse" },
              },
            },
          },
          "400": { $ref: "#/components/responses/ValidationError" },
        },
      },
    },
    "/api/v1/export": {
      get: {
        tags: ["Data Export"],
        summary: "Download filtered public facilities as GeoJSON or CSV attachment",
        parameters: [
          {
            name: "format",
            in: "query",
            required: true,
            description: "Export serialization format",
            schema: { type: "string", enum: ["geojson", "csv"] },
            example: "geojson",
          },
          {
            name: "category",
            in: "query",
            required: false,
            description: "Optional single or comma-separated category filter",
            schema: { type: "string" },
            example: "faskes",
          },
          {
            name: "kode_wilayah",
            in: "query",
            required: false,
            description: "Optional subdistrict code filter",
            schema: { type: "string" },
            example: "32.76.06",
          },
          {
            name: "search",
            in: "query",
            required: false,
            description: "Optional case-insensitive keyword filter",
            schema: { type: "string", maxLength: 100 },
          },
          {
            name: "bbox",
            in: "query",
            required: false,
            description: "Optional bounding box filter (`minLng,minLat,maxLng,maxLat`)",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "File download (`Content-Disposition: attachment`)",
            content: {
              "application/geo+json": {
                schema: { $ref: "#/components/schemas/FacilityFeatureCollection" },
              },
              "text/csv": {
                schema: { type: "string" },
              },
            },
          },
          "400": { $ref: "#/components/responses/ValidationError" },
        },
      },
    },
  },
  components: {
    responses: {
      ValidationError: {
        description: "Invalid query or path parameter",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorEnvelope" },
          },
        },
      },
      NotFoundError: {
        description: "Requested geospatial resource not found",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorEnvelope" },
          },
        },
      },
      InternalError: {
        description: "Unexpected server or database error",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorEnvelope" },
          },
        },
      },
    },
    schemas: {
      ErrorEnvelope: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    path: { type: "string" },
                    message: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
      CategoryBreakdown: {
        type: "object",
        required: ["faskes", "pendidikan", "transportasi"],
        properties: {
          faskes: { type: "integer" },
          pendidikan: { type: "integer" },
          transportasi: { type: "integer" },
        },
      },
      FacilityRecord: {
        type: "object",
        required: [
          "id",
          "nama",
          "kategori",
          "sub_kategori",
          "alamat",
          "sumber_data",
          "lat",
          "lng",
          "kode_wilayah",
        ],
        properties: {
          id: { type: "integer" },
          nama: { type: "string" },
          kategori: { type: "string", enum: ["faskes", "pendidikan", "transportasi"] },
          sub_kategori: { type: "string" },
          alamat: { type: "string" },
          sumber_data: { type: "string" },
          lat: { type: "number" },
          lng: { type: "number" },
          kode_wilayah: { type: ["string", "null"] },
        },
      },
      NearbyFacilityRecord: {
        allOf: [
          { $ref: "#/components/schemas/FacilityRecord" },
          {
            type: "object",
            required: ["distance_m"],
            properties: {
              distance_m: { type: "number", description: "Exact Haversine distance in meters" },
            },
          },
        ],
      },
      HealthResponse: {
        type: "object",
        required: ["status", "database", "counts", "timestamp"],
        properties: {
          status: { type: "string", const: "ok" },
          database: {
            type: "object",
            properties: {
              connected: { type: "boolean" },
              mode: { type: "string", enum: ["local", "turso"] },
            },
          },
          counts: {
            type: "object",
            properties: {
              admin_boundaries: { type: "integer" },
              public_facilities: { type: "integer" },
              layer_metadata: { type: "integer" },
            },
          },
          timestamp: { type: "string", format: "date-time" },
        },
      },
      LayersResponse: {
        type: "object",
        required: ["crs", "total", "layers"],
        properties: {
          crs: { type: "string", const: "EPSG:4326" },
          total: { type: "integer" },
          layers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "integer" },
                layer_name: { type: "string" },
                judul: { type: "string" },
                deskripsi: { type: "string" },
                sumber: { type: "string" },
                crs: { type: "string" },
                skala: { type: "string" },
                updated_at: { type: "string" },
              },
            },
          },
        },
      },
      BoundaryFeatureCollection: {
        type: "object",
        required: ["type", "features"],
        properties: {
          type: { type: "string", const: "FeatureCollection" },
          features: { type: "array", items: { type: "object" } },
        },
      },
      FacilityFeatureCollection: {
        type: "object",
        required: ["type", "features"],
        properties: {
          type: { type: "string", const: "FeatureCollection" },
          features: { type: "array", items: { type: "object" } },
        },
      },
      RegionAnalysisResponse: {
        type: "object",
        required: ["region", "summary", "facilities"],
        properties: {
          region: {
            type: "object",
            properties: {
              kode_wilayah: { type: "string" },
              nama_kecamatan: { type: "string" },
              kota_kab: { type: "string" },
              luas_km2: { type: "number" },
              bbox: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
            },
          },
          summary: {
            type: "object",
            properties: {
              total_facilities: { type: "integer" },
              density_per_km2: { type: "number" },
              candidate_rows_scanned: { type: "integer" },
              by_category: { $ref: "#/components/schemas/CategoryBreakdown" },
            },
          },
          facilities: {
            type: "array",
            items: { $ref: "#/components/schemas/FacilityRecord" },
          },
        },
      },
      NearbyAnalysisResponse: {
        type: "object",
        required: ["query", "summary", "facilities"],
        properties: {
          query: {
            type: "object",
            properties: {
              lat: { type: "number" },
              lng: { type: "number" },
              radius_m: { type: "number" },
              category: { type: ["string", "null"] },
            },
          },
          summary: {
            type: "object",
            properties: {
              total_within_radius: { type: "integer" },
              candidate_rows_scanned: { type: "integer" },
              by_category: { $ref: "#/components/schemas/CategoryBreakdown" },
            },
          },
          facilities: {
            type: "array",
            items: { $ref: "#/components/schemas/NearbyFacilityRecord" },
          },
        },
      },
    },
  },
} as const;

/**
 * Renders a lightweight standalone HTML page mounting Scalar API Reference
 * in an editorial light theme aligned with GeoTematik's Atlas Instansi Modern palette.
 */
export function renderDocsHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>GeoTematik API Documentation (OpenAPI 3.1)</title>
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'%3E%3Crect x='2' y='2' width='20' height='20' rx='3' fill='%23FFFFFF' stroke='%230B3B59' stroke-width='2'/%3E%3Cpath d='M5 15.5C8 14 10 9.5 13 9.5C16 9.5 16.5 13 19 12' stroke='%230B3B59' stroke-width='1.75' stroke-linecap='round'/%3E%3Ccircle cx='13' cy='9.5' r='2.2' fill='%230F6B78'/%3E%3C/svg%3E"
    />
    <style>
      :root {
        --scalar-font: "IBM Plex Sans", system-ui, -apple-system, sans-serif;
        --scalar-font-code: "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace;
        --scalar-color-accent: #0B3B59;
        --scalar-background-1: #FFFFFF;
        --scalar-background-2: #F7F6F2;
        --scalar-background-3: #EFECE6;
        --scalar-border-color: #D8D5CC;
      }
      body {
        margin: 0;
        background: #F7F6F2;
      }
    </style>
  </head>
  <body>
    <script
      id="api-reference"
      data-url="/api/openapi"
      data-configuration='{"theme":"default","darkMode":false,"forceDarkModeState":"light","hideDarkModeToggle":true,"layout":"modern"}'
    ></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;
}
