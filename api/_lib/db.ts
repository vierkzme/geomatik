import { createClient, type Client } from "@libsql/client";

export type DatabaseMode = "local" | "turso";

export interface DatabaseConfig {
  url: string;
  authToken?: string;
  mode: DatabaseMode;
}

export const DEFAULT_LOCAL_DB_URL = "file:local.db";

let cachedClient: Client | null = null;
let cachedConfig: DatabaseConfig | null = null;

/**
 * Resolves the libSQL connection parameters from environment variables or overrides.
 * Defaults cleanly to local SQLite (`file:local.db`) when TURSO_DATABASE_URL is unset.
 */
export function resolveDbConfig(
  urlOverride?: string,
  authTokenOverride?: string,
): DatabaseConfig {
  const rawUrl = urlOverride ?? process.env.TURSO_DATABASE_URL?.trim();
  const url = rawUrl && rawUrl.length > 0 ? rawUrl : DEFAULT_LOCAL_DB_URL;

  const rawToken = authTokenOverride ?? process.env.TURSO_AUTH_TOKEN?.trim();
  const authToken = rawToken && rawToken.length > 0 ? rawToken : undefined;

  const isLocal = url.startsWith("file:") || url === ":memory:";
  const mode: DatabaseMode = isLocal ? "local" : "turso";

  return { url, authToken, mode };
}

/**
 * Creates a standalone libSQL client instance (useful for CLI scripts, tests, and benchmarks).
 */
export function createDbClient(
  urlOverride?: string,
  authTokenOverride?: string,
): Client {
  const config = resolveDbConfig(urlOverride, authTokenOverride);
  return createClient({
    url: config.url,
    authToken: config.authToken,
  });
}

/**
 * Returns the shared lazy-initialized libSQL client for the Hono API.
 */
export function getDb(): Client {
  const currentConfig = resolveDbConfig();

  if (
    cachedClient &&
    cachedConfig &&
    cachedConfig.url === currentConfig.url &&
    cachedConfig.authToken === currentConfig.authToken
  ) {
    return cachedClient;
  }

  if (cachedClient) {
    cachedClient.close();
  }

  cachedConfig = currentConfig;
  cachedClient = createClient({
    url: currentConfig.url,
    authToken: currentConfig.authToken,
  });

  return cachedClient;
}

/**
 * Reports whether the active database target is local SQLite or remote Turso.
 */
export function getDbMode(): DatabaseMode {
  return resolveDbConfig().mode;
}

/**
 * Closes and clears the cached singleton client (primarily for Vitest isolation).
 */
export function resetDbClient(): void {
  if (cachedClient) {
    cachedClient.close();
    cachedClient = null;
    cachedConfig = null;
  }
}
