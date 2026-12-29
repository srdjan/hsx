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
import dragScript from "./runtime/hsx-drag.js" with { type: "text" };
import pageScript from "./runtime/htmx-page.js" with { type: "text" };
import htmxScript from "./vendor/htmx.min.js" with { type: "text" };
import { entityTag, holdsTag } from "./entity-tag.ts";
import { SCRIPT_BROTLI } from "./script-brotli.ts";

/** The text of each file, by its URL path. */
export type AssetFiles = Readonly<Record<string, string>>;

// The browser does not need the full-line comments, the indentation, and a
// line break after a character that always continues.
const compact = (script: string): string =>
  script
    .replace(/^(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/gm, "")
    .replace(/(?<=[;,{([])\n/g, "");

const SCRIPTS: AssetFiles = {
  // HTMX runs the scripts of a swapped body again. A second HTMX in the page
  // sends each request of the Back button again.
  "/static/htmx.js": `if(!window.htmx){${htmxScript}\n${compact(pageScript)}}`,
  "/static/hsx-bus.js": compact(busScript),
  "/static/hsx-drag.js": compact(dragScript),
};

const bundledEtags = new Map<string, Promise<string>>();

/** The start of the content hash. It is short, because each page has it. */
const versionQuery = (etag: string) => `?v=${etag.slice(1, 17)}`;

/** Add the content version to an asset path without a query or fragment. */
export const assetHref = async (path: string, text: string): Promise<string> =>
  path + versionQuery(await entityTag(text));

function cachedEntityTag(
  cache: Map<string, Promise<string>>,
  path: string,
  text: string,
): Promise<string> {
  const existing = cache.get(path);
  if (existing !== undefined) return existing;
  const pending = entityTag(text).catch((cause) => {
    cache.delete(path);
    throw cause;
  });
  cache.set(path, pending);
  return pending;
}

const acceptsBrotli = (req: Request): boolean =>
  (req.headers.get("accept-encoding") ?? "").split(",").some((entry) =>
    /^\s*br\s*(?:;\s*q=(?!0(?:\.0*)?\s*$).*)?$/i.test(entry)
  );

async function respond(
  req: Request,
  url: URL,
  text: string,
  etagPromise: Promise<string>,
): Promise<Response> {
  const etag = await etagPromise;
  const current = url.search === versionQuery(etag);
  // The version in the address names the content of the compressed script.
  const brotli = current && acceptsBrotli(req)
    ? SCRIPT_BROTLI[url.pathname + url.search]
    : undefined;
  const headers = {
    "cache-control": current
      ? "public, max-age=31536000, immutable"
      : "no-cache",
    // Two encodings of one content share a weak tag.
    etag: brotli ? `W/${etag}` : etag,
    vary: "accept-encoding",
  };
  if (holdsTag(req, etag)) return new Response(null, { status: 304, headers });

  const type = url.pathname.endsWith(".css") ? "text/css" : "text/javascript";
  return new Response(
    brotli ? Uint8Array.from(atob(brotli), (c) => c.charCodeAt(0)) : text,
    {
      headers: {
        ...headers,
        "content-type": `${type}; charset=utf-8`,
        ...(brotli && { "content-encoding": "br" }),
      },
    },
  );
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
  const url = new URL(req.url);
  const path = url.pathname;
  const extraText = Object.hasOwn(extra, path) ? extra[path] : undefined;
  if (extraText !== undefined) {
    return respond(req, url, extraText, entityTag(extraText));
  }
  const bundledText = Object.hasOwn(SCRIPTS, path) ? SCRIPTS[path] : undefined;
  return bundledText === undefined ? null : respond(
    req,
    url,
    bundledText,
    cachedEntityTag(bundledEtags, path, bundledText),
  );
}

/**
 * Create a handler that serves HTMX, the client bus, and a fixed snapshot of
 * extra files with isolated per-handler ETag caching.
 *
 * Returns `null` synchronously when the request is not for an asset, so that
 * the server can try another route.
 *
 * @param extra - Additional files to serve. A path that ends in `.css` is a
 * stylesheet, and each other path is a script. The object is shallow-copied and
 * frozen so later mutations have no effect.
 */
export function createAssetHandler(
  extra: AssetFiles = {},
): (req: Request) => Promise<Response> | null {
  const snapshot: AssetFiles = Object.freeze({ ...extra });
  const extraEtags = new Map<string, Promise<string>>();
  return (req: Request): Promise<Response> | null => {
    if (req.method !== "GET" && req.method !== "HEAD") return null;
    const url = new URL(req.url);
    const path = url.pathname;
    const extraText = Object.hasOwn(snapshot, path)
      ? snapshot[path]
      : undefined;
    if (extraText !== undefined) {
      return respond(
        req,
        url,
        extraText,
        cachedEntityTag(extraEtags, path, extraText),
      );
    }
    const bundledText = Object.hasOwn(SCRIPTS, path)
      ? SCRIPTS[path]
      : undefined;
    return bundledText === undefined ? null : respond(
      req,
      url,
      bundledText,
      cachedEntityTag(bundledEtags, path, bundledText),
    );
  };
}
