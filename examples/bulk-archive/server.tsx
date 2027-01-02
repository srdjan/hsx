// @light-fp adapter -- example app
/**
 * Send the message, and press Stop after some orders. The others stay open.
 * Send the message again to archive the rest. A new page starts again when all
 * orders are in the archive.
 *
 * The provider is a script, so the example needs no API key.
 */
import { hsxComponent, hsxPage } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { createAppAgent, toRequest } from "@srdjan/hsx-agent";
import {
  createGenUIRoutes,
  createInMemoryConversationRepository,
  GenUIConversationField,
} from "@srdjan/hsx-genui";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const ORDERS = 24;
/** The agent archives the oldest order first. */
let archived = 0;

type Part = { readonly swapOob?: true };

const State = ({ index, swapOob }: Part & { readonly index: number }) => (
  <span
    id={`state-${index}`}
    class="badge"
    tone={index < archived ? "success" : undefined}
    swapOob={swapOob}
  >
    {index < archived ? "Archived" : "Open"}
  </span>
);

const Progress = ({ swapOob }: Part) => (
  <span id="progress" swapOob={swapOob}>{archived} of {ORDERS} archived</span>
);

const Archive = hsxComponent("/archive", {
  methods: ["POST"],
  agentName: "archive",
  describe: "Archive the oldest open order.",
  input: {
    schema: { type: "object", properties: {}, additionalProperties: false },
  },
  handler: () => {
    archived = Math.min(archived + 1, ORDERS);
    return archived - 1;
  },
  render: (index) => (
    <>
      <State index={index} swapOob />
      <Progress swapOob />
    </>
  ),
});

const chat = createGenUIRoutes({
  basePath: "/chat",
  repository: createInMemoryConversationRepository(),
  handler: createAppAgent({
    components: [Archive],
    maxTurns: ORDERS + 1,
    invokeTool: ({ args, component, sourceRequest, signal }) =>
      component.handle(toRequest(component, args, sourceRequest, { signal })),
    provider: {
      async *stream() {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (archived < ORDERS) {
          yield {
            tag: "tool_call",
            call: { id: crypto.randomUUID(), name: "archive", arguments: {} },
          };
        } else yield { tag: "text", content: "All orders are archived." };
        yield { tag: "done" };
      },
    },
  }),
});

const styles = `
  [data-page-orders] { --grid-min: 13rem; }
  [data-page-message] input { flex: 1; min-inline-size: 0; }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Bulk archive</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{styles}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Bulk archive</h1>
          <section class="card stack" aria-label="Chat">
            <div id="chat" class="stack" role="log"></div>
            <form
              class="cluster"
              data-page-message
              post="/chat/send"
              target="#chat"
              swap="beforeend"
            >
              <GenUIConversationField />
              <input
                name="message"
                aria-label="Message"
                value="Archive the old orders"
                required
              />
              <button type="submit" variant="primary">Send</button>
            </form>
          </section>
          <h2>Old orders</h2>
          <Progress />
          <ul class="grid" role="list" data-page-orders>
            {Array.from({ length: ORDERS }, (_, index) => (
              <li class="cluster">
                Order {1001 + index} <State index={index} />
              </li>
            ))}
          </ul>
        </main>
      </div>
    </body>
  </html>
), { injectBus: true });

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    if (archived === ORDERS) archived = 0;
    return Page.render();
  }
  if (chat.send.match(pathname)) return chat.send.handle(req);
  if (chat.stream.match(pathname)) return chat.stream.handle(req);
  return serveAssets(req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
