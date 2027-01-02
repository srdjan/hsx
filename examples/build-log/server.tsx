// @light-fp adapter -- example app
/**
 * Build Log Example
 *
 * A stream that ends. The server sends each line of a build when it is ready,
 * and the last frame also changes the status. If the visitor leaves, the build
 * stops.
 */
import {
  hsxComponent,
  hsxPage,
  id,
  renderSSE,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const LINES = [
  "Read 42 files",
  "Check the types",
  "Run 128 tests",
  "Write the bundle, 31 kB",
];

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });

const logRoute = route("/build/log");
const ids = { build: id("build") };

async function* build(signal: AbortSignal) {
  for (const line of LINES) {
    await wait(600, signal);
    yield <li>{line}</li>;
  }
  yield (
    <output
      id="build-status"
      class="badge"
      tone="success"
      swapOob="outerMorph"
    >
      Passed
    </output>
  );
}

const Build = hsxComponent("/build", {
  methods: ["POST"],
  handler: () => ({}),
  render: () => (
    <>
      <p>
        <output id="build-status" class="badge" tone="info">
          Running
        </output>
      </p>
      <ol sseConnect={logRoute.bind().path} swap="beforeend"></ol>
    </>
  ),
});

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Build Log</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Build log</h1>
          <form post={Build.bind()} target={ids.build}>
            <button type="submit" variant="primary">Start a build</button>
          </form>
          <section id="build" class="stack" aria-label="Build"></section>
        </main>
      </div>
    </body>
  </html>
), {
  // The stream arrives in a later swap, so this render cannot find it.
  injectBus: true,
});

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();
  if (logRoute.match(pathname)) return renderSSE(build);
  return serveAssets(req) ??
    serveComponents([Build], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
