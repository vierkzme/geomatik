import "dotenv/config";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createDbClient, resolveDbConfig } from "../api/_lib/db.js";

async function main(): Promise<void> {
  const config = resolveDbConfig();
  const sqlPath = fileURLToPath(new URL("./init_db.sql", import.meta.url));
  const ddl = await readFile(sqlPath, "utf8");

  const db = createDbClient(config.url, config.authToken);

  try {
    console.log(`[db:init] Target database: ${config.url} (${config.mode})`);
    await db.executeMultiple(ddl);

    const schemaObjects = await db.execute({
      sql: `
        SELECT type, name, tbl_name
        FROM sqlite_master
        WHERE type IN ('table', 'index')
          AND name NOT LIKE 'sqlite_%'
        ORDER BY type DESC, tbl_name ASC, name ASC
      `,
      args: [],
    });

    const tables = schemaObjects.rows.filter((row) => row.type === "table");
    const indexes = schemaObjects.rows.filter((row) => row.type === "index");

    console.log(`[db:init] Tables verified (${tables.length}):`);
    for (const row of tables) {
      console.log(`  - ${String(row.name)}`);
    }

    console.log(`[db:init] Indexes verified (${indexes.length}):`);
    for (const row of indexes) {
      console.log(`  - ${String(row.name)} ON ${String(row.tbl_name)}`);
    }

    console.log("[db:init] Schema initialization complete.");
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error("[db:init] Failed to initialize database schema:", error);
  process.exit(1);
});
