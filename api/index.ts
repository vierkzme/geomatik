import { app } from "./_lib/app.js";

const REWRITE_PATH_PARAM = "__geotematik_path";

/**
 * Restores the original `/api/...` pathname when Vercel forwards a rewritten request
 * (`destination: "/api/index?__geotematik_path=$1"`) while stripping the internal helper param.
 */
export function normalizeVercelRequest(request: Request): Request {
  const url = new URL(request.url);
  const capturedPath = url.searchParams.get(REWRITE_PATH_PARAM);

  let nextPathname = url.pathname;
  let modified = false;

  if (capturedPath !== null) {
    url.searchParams.delete(REWRITE_PATH_PARAM);
    modified = true;
    if (url.pathname === "/api/index" || url.pathname === "/api") {
      const trimmed = capturedPath.replace(/^\/+/, "");
      nextPathname = trimmed.length > 0 ? `/api/${trimmed}` : "/api";
    }
  } else if (url.pathname === "/api/index") {
    const forwardedUri =
      request.headers.get("x-forwarded-uri") ||
      request.headers.get("x-invoke-path");
    if (forwardedUri) {
      try {
        const parsed = new URL(forwardedUri, url.origin);
        if (parsed.pathname.startsWith("/api") && parsed.pathname !== "/api/index") {
          nextPathname = parsed.pathname;
          modified = true;
        }
      } catch {
        // Ignore malformed forwarded URI headers
      }
    }
  }

  if (!modified && nextPathname === url.pathname) {
    return request;
  }

  url.pathname = nextPathname;
  const isBodyless =
    request.method === "GET" ||
    request.method === "HEAD" ||
    request.method === "OPTIONS";

  return new Request(url.toString(), {
    method: request.method,
    headers: request.headers,
    body: isBodyless ? undefined : request.body,
  });
}

function handleWebRequest(request: Request): Promise<Response> | Response {
  return app.fetch(normalizeVercelRequest(request));
}

// Named HTTP method exports enforce Vercel's Web `fetch`-style Request -> Response API
// (avoiding legacy Node `(req, res) => void` default-export mismatch).
export function GET(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}

export function HEAD(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}

export function OPTIONS(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}

export function POST(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}

export function PUT(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}

export function PATCH(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}

export function DELETE(request: Request): Promise<Response> | Response {
  return handleWebRequest(request);
}
