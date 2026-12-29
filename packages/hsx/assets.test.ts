import {
  assertEquals,
  assertNotEquals,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import { assetHref, createAssetHandler, serveAssets } from "./assets.ts";
import { BUS_HREF, DRAG_HREF, HTMX_HREF } from "./script-hrefs.ts";

const get = (path: string, init?: RequestInit) =>
  new Request(`http://localhost${path}`, init);

Deno.test("serveAssets() serves both browser scripts", async () => {
  for (const path of ["/static/htmx.js", "/static/hsx-bus.js"]) {
    const res = await serveAssets(get(path));

    assertEquals(res?.status, 200);
    assertEquals(
      res?.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    );
    assertEquals((await res?.text() ?? "").length > 1000, true);
  }
});

Deno.test("serveAssets() serves an extra stylesheet", async () => {
  const res = await serveAssets(get("/static/app.css"), {
    "/static/app.css": "body { margin: 0 }",
  });

  assertEquals(res?.headers.get("content-type"), "text/css; charset=utf-8");
  assertEquals(await res?.text(), "body { margin: 0 }");
});

Deno.test("createAssetHandler() makes the current version immutable", async () => {
  const handle = createAssetHandler({ "/a.css": "a {}" });
  const href = await assetHref("/a.css", "a {}");
  assertEquals(
    href,
    "/a.css?v=9a4487ccbedf68e5",
  );
  const response = await handle(get(href));
  assertEquals(await response?.text(), "a {}");
  assertEquals(
    response?.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );
  const same = await handle(get(href, {
    headers: { "if-none-match": response?.headers.get("etag") ?? "" },
  }));
  assertEquals(same?.status, 304);
  assertEquals(
    same?.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );
});

Deno.test("serveAssets() revalidates an old assetHref or one with extra parameters", async () => {
  const href = await assetHref("/a.css", "a {}");
  const current = await serveAssets(get(href), { "/a.css": "a {}" });
  assertEquals(
    current?.headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );
  const extra = await serveAssets(get(href + "&x=1"), { "/a.css": "a {}" });
  assertEquals(extra?.headers.get("cache-control"), "no-cache");
  const tag =
    '"9a4487ccbedf68e53bfd4feff149a0fb4e7c47af7ebcdd80db1984dc5cf5abdf"';
  assertEquals(current?.headers.get("etag"), tag);
  assertEquals(extra?.headers.get("etag"), tag);
  const changed = await serveAssets(get(href), { "/a.css": "b {}" });
  assertEquals(changed?.headers.get("cache-control"), "no-cache");
  assertEquals(await changed?.text(), "b {}");
  assertEquals(
    changed?.headers.get("etag"),
    '"cf2f3b65895957890cca9e75c01fb700125e11c94019116ea4a0e69434bd0c0c"',
  );
});

Deno.test("a browser that accepts Brotli gets each script compressed, with the same text", async () => {
  for (const href of [HTMX_HREF, BUS_HREF, DRAG_HREF]) {
    const script = await (await serveAssets(get(href)))?.text() ?? "";
    for (const accept of ["gzip, deflate, br, zstd", "br;q=0.5", "BR"]) {
      const headers = { "accept-encoding": accept };
      const res = await serveAssets(get(href, { headers }));
      assertEquals(
        res?.headers.get("content-encoding"),
        "br",
        `${href} has no compressed file. Run \`deno task brotli\`.`,
      );
      assertEquals(res?.headers.get("vary"), "accept-encoding");
      const plain = res?.body?.pipeThrough(new DecompressionStream("brotli"));
      assertEquals(await new Response(plain).text(), script);

      // The bytes differ from the plain file, so the tag must be weak.
      const etag = res?.headers.get("etag") ?? "";
      assertEquals(etag.startsWith('W/"'), true);
      const same = await serveAssets(
        get(href, { headers: { ...headers, "if-none-match": etag } }),
      );
      assertEquals([same?.status, same?.headers.get("etag")], [304, etag]);
    }
    for (const accept of ["", "gzip", "br;q=0", "gzip, br; q=0.000", "brx"]) {
      const res = await serveAssets(
        get(href, { headers: { "accept-encoding": accept } }),
      );
      assertEquals(res?.headers.get("content-encoding"), null, accept);
      assertEquals(res?.headers.get("vary"), "accept-encoding");
      assertEquals(await res?.text(), script);
    }
  }
});

Deno.test("a file of the application at the address of a script keeps its own text", async () => {
  const request = get(HTMX_HREF, { headers: { "accept-encoding": "br" } });
  const files = { "/static/htmx.js": "own()" };
  for (const serve of [createAssetHandler(files), serveAssets]) {
    const res = await serve(request, files);
    assertEquals(await res?.text(), "own()");
  }
});

Deno.test("serveAssets() returns null for a request that is not for an asset", () => {
  assertEquals(serveAssets(get("/todos")), null);
  assertEquals(serveAssets(get("/static/htmx.js", { method: "POST" })), null);
});

Deno.test("serveAssets() answers 304 while the browser copy is current", async () => {
  const first = await serveAssets(get("/a.css"), { "/a.css": "a {}" });
  await first?.text();
  const etag = first?.headers.get("etag") ?? "";
  assertStringIncludes(first?.headers.get("cache-control") ?? "", "no-cache");

  // A server that compresses the body sends the tag back as a weak tag.
  for (const sent of [etag, `W/${etag}`, `"other", W/${etag}`]) {
    const request = get("/a.css", { headers: { "if-none-match": sent } });
    const same = await serveAssets(request, { "/a.css": "a {}" });
    assertEquals([same?.status, await same?.text()], [304, ""]);

    const changed = await serveAssets(request, { "/a.css": "b {}" });
    assertEquals([changed?.status, await changed?.text()], [200, "b {}"]);
  }
});

Deno.test("serveAssets() caches bundled script ETags without caching extra overrides", async () => {
  // Warm both bundled scripts once.
  const htmxWarm = await serveAssets(get("/static/htmx.js"));
  const htmxEtag = htmxWarm?.headers.get("etag") ?? "";
  await htmxWarm?.text();
  const busWarm = await serveAssets(get("/static/hsx-bus.js"));
  const busEtag = busWarm?.headers.get("etag") ?? "";
  await busWarm?.text();

  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  let digestCalls = 0;
  crypto.subtle.digest = (
    algorithm: AlgorithmIdentifier,
    data: BufferSource,
  ) => {
    digestCalls++;
    return originalDigest(algorithm, data);
  };

  try {
    // Repeated 200, 304, and HEAD on bundled scripts reuse the cached ETag.
    const r200 = await serveAssets(get("/static/htmx.js"));
    assertEquals(r200?.status, 200);
    assertEquals(r200?.headers.get("etag"), htmxEtag);
    await r200?.text();

    const r304 = await serveAssets(
      get("/static/htmx.js", { headers: { "if-none-match": `W/${htmxEtag}` } }),
    );
    assertEquals([r304?.status, await r304?.text()], [304, ""]);

    const rHead = await serveAssets(get("/static/hsx-bus.js", {
      method: "HEAD",
      headers: { "if-none-match": busEtag },
    }));
    assertEquals([rHead?.status, await rHead?.text()], [304, ""]);
    assertEquals(digestCalls, 0);

    // An application override on a bundled path hashes the override freshly.
    const override = await serveAssets(
      get("/static/htmx.js", { headers: { "if-none-match": htmxEtag } }),
      { "/static/htmx.js": "console.log('override');" },
    );
    assertEquals(
      [override?.status, await override?.text()],
      [200, "console.log('override');"],
    );
    assertEquals(digestCalls, 1);

    // Restoring the bundled script still hits the cached ETag with 0 extra hashes.
    const restored = await serveAssets(
      get("/static/htmx.js", { headers: { "if-none-match": htmxEtag } }),
    );
    assertEquals([restored?.status, await restored?.text()], [304, ""]);
    assertEquals(digestCalls, 1);
  } finally {
    crypto.subtle.digest = originalDigest;
  }
});

Deno.test("serveAssets() does not pin a rejected bundled ETag promise", async () => {
  const fresh = await import("./assets.ts?retry-check");
  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  let shouldFail = true;
  crypto.subtle.digest = (
    algorithm: AlgorithmIdentifier,
    data: BufferSource,
  ) => {
    if (shouldFail) {
      shouldFail = false;
      return Promise.reject(new Error("transient digest failure"));
    }
    return originalDigest(algorithm, data);
  };

  try {
    await assertRejects(
      () => fresh.serveAssets(get("/static/htmx.js"))!,
      Error,
      "transient digest failure",
    );
    const recovered = await fresh.serveAssets(get("/static/htmx.js"));
    assertEquals(recovered?.status, 200);
    assertEquals((await recovered?.text() ?? "").length > 1000, true);
  } finally {
    crypto.subtle.digest = originalDigest;
  }
});

Deno.test("createAssetHandler() isolates per-handler ETag caches across distinct contents", async () => {
  const firstHandler = createAssetHandler({ "/a.css": "a { color: red; }" });
  const secondHandler = createAssetHandler({ "/a.css": "a { color: blue; }" });

  const first = await firstHandler(get("/a.css"));
  const second = await secondHandler(get("/a.css"));
  const firstEtag = first?.headers.get("etag") ?? "";
  const secondEtag = second?.headers.get("etag") ?? "";

  assertEquals([first?.status, await first?.text()], [
    200,
    "a { color: red; }",
  ]);
  assertEquals(
    [second?.status, await second?.text()],
    [200, "a { color: blue; }"],
  );
  assertEquals(first?.headers.get("content-type"), "text/css; charset=utf-8");
  assertStringIncludes(first?.headers.get("cache-control") ?? "", "no-cache");
  assertNotEquals(firstEtag, secondEtag);

  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  let digestCalls = 0;
  crypto.subtle.digest = (
    algorithm: AlgorithmIdentifier,
    data: BufferSource,
  ) => {
    digestCalls++;
    return originalDigest(algorithm, data);
  };

  try {
    // Matching weak/strong ETags return 304 and reuse the cached digest.
    for (
      const sent of [firstEtag, `W/${firstEtag}`, `"other", W/${firstEtag}`]
    ) {
      const hit = await firstHandler(
        get("/a.css", { headers: { "if-none-match": sent } }),
      );
      assertEquals([hit?.status, await hit?.text()], [304, ""]);

      // The other handler's /a.css must not collide with firstHandler's ETag.
      const miss = await secondHandler(
        get("/a.css", { headers: { "if-none-match": sent } }),
      );
      assertEquals([miss?.status, await miss?.text()], [
        200,
        "a { color: blue; }",
      ]);
    }

    const secondHit = await secondHandler(
      get("/a.css", {
        method: "HEAD",
        headers: { "if-none-match": secondEtag },
      }),
    );
    assertEquals([secondHit?.status, await secondHit?.text()], [304, ""]);
    assertEquals(digestCalls, 0);
  } finally {
    crypto.subtle.digest = originalDigest;
  }
});

Deno.test("createAssetHandler() snapshots extra so later mutations have no effect", async () => {
  const extra: Record<string, string> = {
    "/app.css": "body { color: black; }",
    "/removed.css": "p { margin: 0; }",
  };
  const handler = createAssetHandler(extra);

  extra["/app.css"] = "body { color: green; }";
  delete extra["/removed.css"];
  extra["/added.css"] = "div { display: flex; }";

  const app = await handler(get("/app.css"));
  assertEquals([app?.status, await app?.text()], [
    200,
    "body { color: black; }",
  ]);

  const removed = await handler(get("/removed.css"));
  assertEquals([removed?.status, await removed?.text()], [
    200,
    "p { margin: 0; }",
  ]);

  assertEquals(handler(get("/added.css")), null);
});

Deno.test("createAssetHandler() synchronously returns null for unmatched paths and non-GET/HEAD", () => {
  const handler = createAssetHandler({ "/a.css": "a {}" });

  assertEquals(handler(get("/todos")), null);
  assertEquals(handler(get("/a.css", { method: "POST" })), null);
  assertEquals(handler(get("/static/htmx.js", { method: "PUT" })), null);
  assertEquals(handler(get("/static/hsx-bus.js", { method: "DELETE" })), null);
});

Deno.test("createAssetHandler() serves bundled scripts and supports extra overrides", async () => {
  const defaultHandler = createAssetHandler();
  for (const path of ["/static/htmx.js", "/static/hsx-bus.js"]) {
    const res = await defaultHandler(get(path));
    assertEquals(res?.status, 200);
    assertEquals(
      res?.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    );
    assertEquals((await res?.text() ?? "").length > 1000, true);
  }

  const htmxDefault = await defaultHandler(get("/static/htmx.js"));
  const htmxDefaultEtag = htmxDefault?.headers.get("etag") ?? "";
  await htmxDefault?.text();

  const overrideHandler = createAssetHandler({
    "/static/htmx.js": "console.log('custom htmx');",
  });
  const overridden = await overrideHandler(
    get("/static/htmx.js", { headers: { "if-none-match": htmxDefaultEtag } }),
  );
  assertEquals(
    [overridden?.status, await overridden?.text()],
    [200, "console.log('custom htmx');"],
  );
  assertEquals(
    overridden?.headers.get("content-type"),
    "text/javascript; charset=utf-8",
  );

  // Unoverridden bundled script still serves from the bundled cache.
  const bus = await overrideHandler(get("/static/hsx-bus.js"));
  assertEquals(bus?.status, 200);
  assertEquals((await bus?.text() ?? "").length > 1000, true);

  // Default handler is unaffected by overrideHandler.
  const stillBundled = await defaultHandler(
    get("/static/htmx.js", { headers: { "if-none-match": htmxDefaultEtag } }),
  );
  assertEquals([stillBundled?.status, await stillBundled?.text()], [304, ""]);
});

Deno.test("createAssetHandler() does not pin a rejected extra ETag promise", async () => {
  const handler = createAssetHandler({ "/retry.css": "a { display: block; }" });
  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  let shouldFail = true;
  crypto.subtle.digest = (
    algorithm: AlgorithmIdentifier,
    data: BufferSource,
  ) => {
    if (shouldFail) {
      shouldFail = false;
      return Promise.reject(new Error("transient extra digest failure"));
    }
    return originalDigest(algorithm, data);
  };

  try {
    await assertRejects(
      () => handler(get("/retry.css"))!,
      Error,
      "transient extra digest failure",
    );
    const recovered = await handler(get("/retry.css"));
    assertEquals(
      [recovered?.status, await recovered?.text()],
      [200, "a { display: block; }"],
    );
  } finally {
    crypto.subtle.digest = originalDigest;
  }
});

Deno.test("serveAssets() sends a client bus of less than 8 kB after gzip", async () => {
  const res = await serveAssets(get("/static/hsx-bus.js"));
  const zipped = res?.body?.pipeThrough(new CompressionStream("gzip"));
  const { byteLength } = await new Response(zipped).arrayBuffer();
  assertEquals(byteLength > 1000 && byteLength < 8000, true, `${byteLength}`);
});
