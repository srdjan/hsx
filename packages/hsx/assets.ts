// @light-fp adapter -- serves HTTP requests
/**
 * The browser files that an HSX page loads, as part of the module graph.
 *
 * @example
 * ```tsx
 * import { serveComponents } from "@srdjan/hsx";
 * import { serveAssets } from "@srdjan/hsx/assets";
 *
 * Deno.serve((req) =>
 *   serveAssets(req) ?? serveComponents([TodoList], req) ?? Page.render()
 * );
 * ```
 *
 * @module
 */

import busScript from "./runtime/hsx-bus.js" with { type: "text" };
import htmxScript from "./vendor/htmx.min.js" with { type: "text" };

/** The text of each file, by its URL path. */
export type AssetFiles = Readonly<Record<string, string>>;

const SCRIPTS: AssetFiles = {
  "/static/htmx.js": htmxScript,
  "/static/hsx-bus.js": busScript,
};

async function entityTag(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  const hex = Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  );
  return `"${hex.join("")}"`;
}

async function respond(
  req: Request,
  path: string,
  text: string,
): Promise<Response> {
  const etag = await entityTag(text);
  // The browser keeps its copy, and asks on each page load if it is current.
  const headers = { "cache-control": "no-cache", etag };
  const known = (req.headers.get("if-none-match") ?? "").split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""));
  if (known.includes(etag)) return new Response(null, { status: 304, headers });

  const type = path.endsWith(".css") ? "text/css" : "text/javascript";
  return new Response(text, {
    headers: { ...headers, "content-type": `${type}; charset=utf-8` },
  });
}

/**
 * Serve HTMX and the client bus from the paths that HSX adds to a page.
 *
 * Returns `null` when the request is not for an asset, so that the server can
 * try another route.
 *
 * @param extra - More files to serve. A path that ends in `.css` is a
 * stylesheet, and each other path is a script.
 */
export function serveAssets(
  req: Request,
  extra: AssetFiles = {},
): Promise<Response> | null {
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  const path = new URL(req.url).pathname;
  const text = extra[path] ?? SCRIPTS[path];
  return text === undefined ? null : respond(req, path, text);
}
