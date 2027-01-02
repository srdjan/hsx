// @light-fp adapter -- example app
/**
 * Low-Level API Example
 *
 * Demonstrates manual use of render/renderHtml without hsxPage/hsxComponent.
 */
import { HtmxConfig, id, render, renderHtml, route } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const routes = {
  time: route("/time"),
  joke: route("/joke"),
};

const ids = {
  output: id("output"),
};

function Page() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* hsxPage adds this for you; the low-level path declares it. */}
        <HtmxConfig />
        <title>Low-Level HSX API</title>
        <link rel="stylesheet" href={HSX_STYLES_HREF} />
      </head>
      <body>
        <div class="shell">
          <main class="center stack" data-width="narrow">
            <h1>Low-Level HSX API</h1>
            <p>Directly using render/renderHtml and manual route handling.</p>
            <div class="cluster">
              <button
                type="button"
                get={routes.time.bind()}
                target={ids.output}
                swap="innerHTML"
              >
                Show Time
              </button>
              <button
                type="button"
                get={routes.joke.bind()}
                target={ids.output}
                swap="innerHTML"
              >
                Tell Joke
              </button>
            </div>
            <div id="output" class="card">Click a button to load content.</div>
          </main>
        </div>
      </body>
    </html>
  );
}

// Simple handlers
function handleTime(): Response {
  const now = new Date();
  return render(<div>The time is {now.toLocaleTimeString()}.</div>);
}

function handleJoke(): Response {
  const jokes = [
    "Why do programmers prefer dark mode? Because light attracts bugs!",
    "There are 10 kinds of people: those who understand binary and those who don’t.",
    "It’s not a bug, it’s an undocumented feature.",
  ];
  const pick = jokes[Math.floor(Math.random() * jokes.length)];
  const html = renderHtml(<div>{pick}</div>);
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/") {
    // hsxPage adds the doctype for you; the low-level path declares it.
    return new Response(`<!DOCTYPE html>${renderHtml(<Page />)}`, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
  if (url.pathname === routes.time.path) return handleTime();
  if (url.pathname === routes.joke.path) return handleJoke();

  return serveAssets(req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
