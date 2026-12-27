// @light-fp adapter -- benchmark
/**
 * Measures warm serveAssets() 200 and 304 latency for bundled browser scripts.
 *
 * Run: deno bench tools/assets.bench.ts
 */
import { serveAssets } from "@srdjan/hsx/assets";

const htmxInit = await serveAssets(
  new Request("http://localhost/static/htmx.js"),
);
const htmxEtag = htmxInit?.headers.get("etag") ?? "";
await htmxInit?.text();

const busInit = await serveAssets(
  new Request("http://localhost/static/hsx-bus.js"),
);
const busEtag = busInit?.headers.get("etag") ?? "";
await busInit?.text();

Deno.bench("serveAssets /static/htmx.js (304 warm)", async () => {
  const res = await serveAssets(
    new Request("http://localhost/static/htmx.js", {
      headers: { "if-none-match": htmxEtag },
    }),
  );
  await res?.text();
});

Deno.bench("serveAssets /static/htmx.js (200 warm)", async () => {
  const res = await serveAssets(new Request("http://localhost/static/htmx.js"));
  await res?.text();
});

Deno.bench("serveAssets /static/hsx-bus.js (304 warm)", async () => {
  const res = await serveAssets(
    new Request("http://localhost/static/hsx-bus.js", {
      headers: { "if-none-match": busEtag },
    }),
  );
  await res?.text();
});
