// @light-fp adapter -- example app
/**
 * Generative UI Example
 *
 * A chat in which the model answers with widgets from a catalog. The model has
 * fixed answers, so the example needs no API key.
 */
import { hsxPage } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  createGenUIHandler,
  createGenUIRoutes,
  createInMemoryConversationRepository,
  GenUIConversationField,
} from "@srdjan/hsx-genui";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { scriptedProvider } from "./provider.ts";
import { catalog } from "./widgets.tsx";

const { send, stream } = createGenUIRoutes({
  handler: createGenUIHandler({ catalog, provider: scriptedProvider }),
  repository: createInMemoryConversationRepository(),
  basePath: "/chat",
});

const STYLES = `
  [data-page-chat] .genui-turn {
    display: grid;
    gap: var(--space-3);
  }
  [data-page-chat] .genui-user-message {
    justify-self: end;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--surface-radius);
    background: var(--color-bg-raised);
  }
  [data-page-chat] th:last-child {
    text-align: end;
  }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Generative UI</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Generative UI</h1>
          <div
            id="messages"
            class="stack"
            role="log"
            aria-label="Chat"
            data-page-chat
          >
          </div>
          <form
            class="stack"
            post="/chat/send"
            target="#messages"
            swap="beforeend"
          >
            <GenUIConversationField />
            <div>
              <label for="message">Message</label>
              <input
                id="message"
                name="message"
                value="What is the weather in Oslo?"
                autocomplete="off"
                required
              />
            </div>
            <div>
              <button type="submit" variant="primary">Send</button>
            </div>
          </form>
        </main>
      </div>
    </body>
  </html>
), {
  // The stream arrives with the first answer, so this render cannot find it.
  injectBus: true,
});

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();
  if (send.match(pathname)) return send.handle(req);
  if (stream.match(pathname)) return stream.handle(req);
  return serveAssets(req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
