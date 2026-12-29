// @light-fp adapter -- example app
/**
 * HSX Widget Example Server
 *
 * Serves two widgets as HSX routes through widgetToHsxComponent.
 *
 * Run: deno task example:hsx-widget
 */

import { hsxPage } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { widgetToHsxComponent } from "@srdjan/hsx-widgets/ssr";
import { greetingWidget } from "../../packages/hsx-widgets/examples/greeting-widget.tsx";
import { statusWidget } from "../../packages/hsx-widgets/examples/status-widget.tsx";

// =============================================================================
// SSR Route - Widget rendered through HSX pipeline
// =============================================================================

const GreetingRoute = widgetToHsxComponent(greetingWidget, {
  path: "/widgets/greeting/:name",
});

const StatusRoute = widgetToHsxComponent(statusWidget, {
  path: "/widgets/status/:label",
});

// A widget route returns a fragment. The links below open it as a page, so add
// the doctype to keep the browser in standards mode.
const asPage = async (fragment: Response): Promise<Response> =>
  new Response(`<!DOCTYPE html>${await fragment.text()}`, fragment);

// =============================================================================
// Page Layout
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>HSX Widget Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>HSX Widget Demo</h1>

          <p class="card">
            These widgets are rendered server-side through the HSX pipeline.
            Try: <a href="/widgets/greeting/World">/widgets/greeting/World</a>
            {" "}
            and{" "}
            <a href="/widgets/status/Build%20Healthy?tone=ok">
              /widgets/status/Build%20Healthy?tone=ok
            </a>
          </p>
        </main>
      </div>
    </body>
  </html>
));

// =============================================================================
// Server
// =============================================================================

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }

  // Home page
  if (pathname === "/") {
    return Page.render();
  }

  // SSR widget route
  if (GreetingRoute.match(pathname)) {
    return GreetingRoute.handle(req).then(asPage);
  }
  if (StatusRoute.match(pathname)) {
    return StatusRoute.handle(req).then(asPage);
  }

  return serveAssets(req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
