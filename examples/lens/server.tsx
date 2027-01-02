// @light-fp adapter -- example app
/**
 * HSX Lens Example
 *
 * A small shop with two faults on purpose. The Lens at /__hsx finds both
 * without a request to the application:
 * - "Show stock" has a target that is not on the page.
 * - "New item" opens /items/new, but the route /items/:item answers first.
 */
import { hsxComponent, hsxPage, id, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { createHsxLens } from "@srdjan/hsx-lens";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const ids = { item: id("item"), stock: id("stock") };

const Item = hsxComponent("/items/:item", {
  handler: (_req, { item }) => ({ item }),
  render: ({ item }) => <p>You see the item "{item}".</p>,
});

const NewItem = hsxComponent("/items/new", {
  handler: () => ({}),
  render: () => (
    <div>
      <label for="item-name">Name of the new item</label>
      <input id="item-name" name="name" />
    </div>
  ),
});

const Stock = hsxComponent("/stock", {
  handler: () => ({ count: 12 }),
  render: ({ count }) => <p>{count} cups available</p>,
});

const components = [Item, NewItem, Stock];

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>HSX Lens</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Shop with two faults</h1>
          <div class="cluster">
            <button
              type="button"
              get={Item.bind({ item: "cup" })}
              target={ids.item}
            >
              Show cup
            </button>
            <button type="button" get={NewItem.bind()} target={ids.item}>
              New item
            </button>
            <button type="button" get={Stock.bind()} target={ids.stock}>
              Show stock
            </button>
            <a href="/__hsx" variant="primary">Open the Lens</a>
          </div>
          <div id="item" aria-live="polite"></div>
        </main>
      </div>
    </body>
  </html>
));

const lens = createHsxLens({
  appName: "Shop",
  pages: [{ name: "Shop", path: "/", render: () => <Page.Component /> }],
  components,
  diagnostics: true,
});

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();
  return lens.handle(req) ??
    serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
