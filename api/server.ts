import "dotenv/config";
import { serve } from "@hono/node-server";
import { app } from "./app";
import { resolveDbConfig } from "./db";

const port = Number(process.env.API_PORT || 3001);
const dbConfig = resolveDbConfig();

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(
      `[api] GeoTematik Hono server listening on http://localhost:${info.port} (db: ${dbConfig.url} [${dbConfig.mode}])`,
    );
  },
);
