import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { serveAssets } from "./assets.ts";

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
