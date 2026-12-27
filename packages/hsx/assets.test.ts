import { assertEquals, assertStringIncludes } from "@std/assert";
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
