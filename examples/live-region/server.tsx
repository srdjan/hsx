// @light-fp adapter -- example app
/**
 * Live Region Example
 *
 * One region shows the stock. Open the page in two windows: an order in one
 * window changes the count in both.
 */
import { hsxComponent, hsxPage, id, route, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  ok,
  place,
  type Region,
  serveRegion,
  share,
  watch,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data, and its change feed

let count = 10;
const listeners = new Set<() => void>();

const changeStock = (by: number): void => {
  count = Math.max(0, count + by);
  listeners.forEach((listener) => listener());
};

const onStockChange = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// The region

const stockRoute = route("/stock");

// All windows show the same stock, so they share one read of each state.
const stock = share((): Region<number, never> => ({
  target: id("stock"),
  href: stockRoute.bind(),
  source: watch(onStockChange, () => Promise.resolve(ok(count))),
  view: (value) => (
    <output>{value === 0 ? "Sold out" : `${value} available`}</output>
  ),
  failed: () => <p role="alert">The stock is not available.</p>,
}));

// The changes. The live region shows the result, so the response is empty.

const Order = hsxComponent("/orders", {
  methods: ["POST"],
  status: 204,
  handler: () => changeStock(-1),
  render: () => null,
});

const Delivery = hsxComponent("/deliveries", {
  methods: ["POST"],
  status: 204,
  handler: () => changeStock(10),
  render: () => null,
});

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Live Region</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Live Region</h1>
          <div class="card stack">
            {place(stock(), <p>Loading...</p>, "morph")}
            <div class="cluster">
              <form post={Order.bind()}>
                <button type="submit" variant="primary">Order one</button>
              </form>
              <form post={Delivery.bind()}>
                <button type="submit">Deliver ten</button>
              </form>
            </div>
          </div>
        </main>
      </div>
    </body>
  </html>
));

const components = [
  Order,
  Delivery,
  {
    ...stockRoute,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, stock()),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
