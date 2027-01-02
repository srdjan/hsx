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
import { entityTag, entityTagAsync, holdsTag } from "./entity-tag.ts";
import { SCRIPT_BROTLI } from "./script-brotli.ts";

/** The text of each file, by its URL path. */
export type AssetFiles = Readonly<Record<string, string>>;

// The browser does not need the full-line comments, the indentation, and a
// line break after a character that always continues.
const compact = (script: string): string =>
  script
    .replace(/^(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/gm, "")
    .replace(/(?<=[;,{([])\n/g, "");

/** Precomputed immutable metadata for one static asset. */
type AssetEntry = {
  readonly text: string;
  readonly etag: string;
  readonly weakEtag: string;
  readonly version: string;
  readonly contentType: string;
  readonly brotli?: Uint8Array<ArrayBuffer>;
};

/** The start of the content hash. It is short, because each page has it. */
const versionQuery = (etag: string): string => `?v=${etag.slice(1, 17)}`;

const decodeBase64 = (base64: string): Uint8Array<ArrayBuffer> => {
  // Uint8Array.fromBase64 is native in Deno 2+ and modern runtimes; fall back for Bun.
  const ctor = Uint8Array as typeof Uint8Array & {
    fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
  };
  if (typeof ctor.fromBase64 === "function") return ctor.fromBase64(base64);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const contentTypeOf = (path: string): string =>
  path.endsWith(".css")
    ? "text/css; charset=utf-8"
    : "text/javascript; charset=utf-8";

const makeEntry = (
  path: string,
  text: string,
  includeBrotli: boolean,
): AssetEntry => {
  const etag = entityTag(text);
  const version = versionQuery(etag);
  const b64 = includeBrotli ? SCRIPT_BROTLI[path + version] : undefined;
  return {
    text,
    etag,
    weakEtag: `W/${etag}`,
    version,
    contentType: contentTypeOf(path),
    brotli: b64 === undefined ? undefined : decodeBase64(b64),
  };
};

const BUNDLED_ASSETS: Readonly<Record<string, AssetEntry>> = Object.freeze({
  "/static/htmx.js": makeEntry(
    "/static/htmx.js",
    `if(!window.htmx){${htmxScript}\n${compact(pageScript)}}`,
    true,
  ),
  "/static/hsx-bus.js": makeEntry(
    "/static/hsx-bus.js",
    compact(busScript),
    true,
  ),
  "/static/hsx-drag.js": makeEntry(
    "/static/hsx-drag.js",
    compact(dragScript),
    true,
  ),
});

/** Add the content version to an asset path without a query or fragment. */
export const assetHref = (path: string, text: string): Promise<string> =>
  Promise.resolve(path + versionQuery(entityTag(text)));

const BROTLI_ENTRY_RE = /^\s*br\s*(?:;\s*q=(?!0(?:\.0*)?\s*$).*)?$/i;

const acceptsBrotli = (req: Request): boolean => {
  const header = req.headers.get("accept-encoding");
  if (header === null || !/br/i.test(header)) return false;
  return header.split(",").some((entry) => BROTLI_ENTRY_RE.test(entry));
};

function respond(
  req: Request,
  search: string,
  entry: AssetEntry,
): Response {
  const current = search === entry.version;
  const brotli = current && entry.brotli !== undefined && acceptsBrotli(req)
    ? entry.brotli
    : undefined;
  const cacheControl = current
    ? "public, max-age=31536000, immutable"
    : "no-cache";
  // Two encodings of one content share a weak tag.
  const etag = brotli !== undefined ? entry.weakEtag : entry.etag;
  if (holdsTag(req, entry.etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        "cache-control": cacheControl,
        etag,
        vary: "accept-encoding",
      },
    });
  }

  return new Response(brotli ?? entry.text, {
    headers: brotli !== undefined
      ? {
        "cache-control": cacheControl,
        etag,
        vary: "accept-encoding",
        "content-type": entry.contentType,
        "content-encoding": "br",
      }
      : {
        "cache-control": cacheControl,
        etag,
        vary: "accept-encoding",
        "content-type": entry.contentType,
      },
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
  const url = new URL(req.url);
  const path = url.pathname;
  const extraText = Object.hasOwn(extra, path) ? extra[path] : undefined;
  if (extraText !== undefined) {
    if (extraText.length > 2048) {
      return entityTagAsync(extraText).then((etag) =>
        respond(req, url.search, {
          text: extraText,
          etag,
          weakEtag: `W/${etag}`,
          version: versionQuery(etag),
          contentType: contentTypeOf(path),
        })
      );
    }
    return Promise.resolve(
      respond(req, url.search, makeEntry(path, extraText, false)),
    );
  }
  const bundled = Object.hasOwn(BUNDLED_ASSETS, path)
    ? BUNDLED_ASSETS[path]
    : undefined;
  return bundled === undefined
    ? null
    : Promise.resolve(respond(req, url.search, bundled));
}

/**
 * Create a handler that serves HTMX, the client bus, and a fixed snapshot of
 * extra files with precomputed ETags.
 *
 * Returns `null` synchronously when the request is not for an asset, so that
 * the server can try another route.
 *
 * @param extra - Additional files to serve. A path that ends in `.css` is a
 * stylesheet, and each other path is a script. The object is shallow-copied and
 * precomputed at creation time so later mutations have no effect.
 */
export function createAssetHandler(
  extra: AssetFiles = {},
): (req: Request) => Promise<Response> | null {
  const entries: Record<string, AssetEntry> = Object.create(null);
  for (const path of Object.keys(extra)) {
    entries[path] = makeEntry(path, extra[path], false);
  }
  return (req: Request): Promise<Response> | null => {
    if (req.method !== "GET" && req.method !== "HEAD") return null;
    const url = new URL(req.url);
    const path = url.pathname;
    const extraEntry = entries[path];
    if (extraEntry !== undefined) {
      return Promise.resolve(respond(req, url.search, extraEntry));
    }
    const bundled = Object.hasOwn(BUNDLED_ASSETS, path)
      ? BUNDLED_ASSETS[path]
      : undefined;
    return bundled === undefined
      ? null
      : Promise.resolve(respond(req, url.search, bundled));
  };
}
