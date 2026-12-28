// @light-fp adapter -- exercise release-matrix over HTTP
import { DOMParser } from "@b-fuze/deno-dom";
import { formRequests } from "@srdjan/hsx-lens/testing";
import {
  assert,
  assertEquals,
  assertNotEquals,
  assertStringIncludes,
} from "@std/assert";

const call = (
  handler: (req: Request) => Response | Promise<Response>,
  path: string,
  init: RequestInit = {},
) => Promise.resolve(handler(new Request(`http://example.test${path}`, init)));

Deno.test("release-matrix HTTP: revalidates fragments and native pages, logs bytes, and isolates deploys", async () => {
  const { handler } = await import("./server.tsx?http");

  const entry = await call(handler, "/");
  assertEquals(entry.status, 303);
  const home = entry.headers.get("location");
  assertEquals(home, "http://example.test/?v=v1");

  const shell = await call(handler, "/?v=v1");
  assertEquals(shell.status, 200);
  const shellDoc = new DOMParser().parseFromString(
    await shell.text(),
    "text/html",
  );
  assertEquals(shellDoc.querySelectorAll("tbody tr").length, 1_000);
  assertEquals(shellDoc.querySelector('label[for="batch"]') !== null, true);

  // First fragment poll gets ~200 KB and an entity tag.
  const poll1 = await call(handler, "/v/v1/regions/us-east", {
    headers: { "HX-Request": "true", "Sec-Fetch-Mode": "cors" },
  });
  assertEquals(poll1.status, 200);
  const fragBytes = (await poll1.arrayBuffer()).byteLength;
  assert(fragBytes >= 190_000 && fragBytes <= 230_000, String(fragBytes));
  const fragTag = poll1.headers.get("etag");
  assert(fragTag !== null);

  // Second fragment poll answers 304 with 0 bytes.
  const poll2 = await call(handler, "/v/v1/regions/us-east", {
    headers: {
      "HX-Request": "true",
      "Sec-Fetch-Mode": "cors",
      "If-None-Match": fragTag,
    },
  });
  assertEquals(poll2.status, 304);
  assertEquals(poll2.body, null);

  // Direct browser navigation with the cached fragment tag still gets the full 200 page, then 304 on reload.
  const nav1 = await call(handler, "/v/v1/regions/us-east", {
    headers: { "Sec-Fetch-Mode": "navigate", "If-None-Match": fragTag },
  });
  assertEquals(nav1.status, 200);
  const pageHtml = await nav1.text();
  assertStringIncludes(pageHtml, "<!DOCTYPE html>");
  const pageTag = nav1.headers.get("etag");
  assert(pageTag !== null);
  assertNotEquals(pageTag, fragTag);

  const nav2 = await call(handler, "/v/v1/regions/us-east", {
    headers: { "Sec-Fetch-Mode": "navigate", "If-None-Match": pageTag },
  });
  assertEquals(nav2.status, 304);
  assertEquals(nav2.body, null);

  // EU West loads independently, and deploying in US East leaves EU West at 304.
  const eu1 = await call(handler, "/v/v1/regions/eu-west", {
    headers: { "HX-Request": "true", "Sec-Fetch-Mode": "cors" },
  });
  assertEquals(eu1.status, 200);
  const euTag = eu1.headers.get("etag")!;

  const deploy = formRequests(
    new URL("http://example.test/v/v1/regions/us-east"),
    pageHtml,
    "form",
    { batch: "25" },
  );
  assert(deploy.ok);
  const { htmx, native } = deploy.value;
  assertEquals(htmx.method, "POST");
  assertEquals(htmx.url, "http://example.test/v/v1/regions/us-east/deploy");
  assertEquals(await htmx.text(), "batch=25");
  const deployed = await handler(native);
  assertEquals(deployed.status, 303);
  assertEquals(deployed.headers.get("etag"), null);
  assertEquals(deployed.headers.get("location"), "/v/v1/regions/us-east");

  const usAfter = await call(handler, "/v/v1/regions/us-east", {
    headers: {
      "HX-Request": "true",
      "Sec-Fetch-Mode": "cors",
      "If-None-Match": fragTag,
    },
  });
  assertEquals(usAfter.status, 200);
  assertStringIncludes(await usAfter.text(), "24.2.0 (25 updated)");

  const euAfter = await call(handler, "/v/v1/regions/eu-west", {
    headers: {
      "HX-Request": "true",
      "Sec-Fetch-Mode": "cors",
      "If-None-Match": euTag,
    },
  });
  assertEquals(euAfter.status, 304);

  // The visitor request log shows 200 (~200 KB) followed by 304 (0 bytes).
  const logFragment = await call(handler, "/v/v1/log", {
    headers: { "HX-Request": "true" },
  });
  assertEquals(logFragment.status, 200);
  const logText = await logFragment.text();
  assert(/\b20\d KB\b/.test(logText), logText);
  assertStringIncludes(logText, "304");
  assertStringIncludes(logText, "0 bytes");
});
