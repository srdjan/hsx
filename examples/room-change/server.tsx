// @light-fp adapter -- example app
/**
 * Open two windows. Send the request in the first window. Open the plan
 * on the site. In the second window, change the attendance and save it.
 * Approve the move twice in the first window. Only the second approval moves
 * the workshop. Without JavaScript, start with Show plan on the site.
 *
 * A real MCP client replaces Chat and the host script. This local example
 * sends its two requests directly to the same handler that serves /mcp.
 */
import {
  hsxComponent,
  hsxPage,
  id,
  idName,
  limitBody,
  type Renderable,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { toRequest } from "@srdjan/hsx-agent/registry";
import { createMcpHandler } from "@srdjan/hsx-mcp";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const home = route("/");
const plan = id("plan");
const headers = { "Cache-Control": "no-store" };
type Workshop = { readonly attendance: number; readonly moved: boolean };
let workshop: Workshop = { attendance: 12, moved: false };

const Plan = ({ attendance }: Workshop) => (
  <article id={idName(plan)} class="stack">
    <h3>Room A to Room B</h3>
    <p>
      <strong>{attendance} of 16 seats</strong>
    </p>
    <details>
      <summary>Who moves?</summary>
      <p>The instructor and {attendance - 1} participants.</p>
    </details>
    <a data-page-link href="/plan#site">Open on the site</a>
  </article>
);

const Moved = () => (
  <div role="status" class="callout" tone="success" tabindex={-1} autofocus>
    <p>The workshop is in Room B.</p>
  </div>
);

const Move = hsxComponent("/move", {
  methods: ["POST"],
  headers,
  agentName: "move",
  describe: "Move the workshop to Room B.",
  input: {
    schema: { type: "object", properties: {}, additionalProperties: false },
  },
  agentView: plan,
  preview: {
    plan: (): Workshop => workshop,
    view: (change) =>
      change.moved ? <Moved /> : (
        <>
          <Plan {...change} />
          <aside class="callout">
            <strong>Private note</strong>
            <p>Keep the front row free for interpreters.</p>
          </aside>
          <button type="submit" variant="primary" autofocus>
            Approve
          </button>
        </>
      ),
    changed: (
      <div class="callout" tone="danger" role="alert">
        <p>The plan changed. Check the new details.</p>
      </div>
    ),
    page: (proposal): Response => Page.render({ proposal }),
  },
  handler: (_req, _params, change) => {
    // Nothing can change between the last comparison and the write.
    if (change === workshop && !change.moved) {
      workshop = { ...change, moved: true };
    }
    return workshop;
  },
  status: ({ moved }) => moved ? 200 : 409,
  render: ({ moved }) =>
    moved
      ? <Moved />
      : <Overview error="Attendance changed. Check the plan again." />,
  native: () => home.bind(),
});

const Attendance = hsxComponent("/attendance", {
  methods: ["POST"],
  headers,
  async handler(req) {
    const fields = new URLSearchParams(await limitBody(req, 256).text());
    const [value, extra] = fields.getAll("attendance");
    if (extra !== undefined || !/^(?:[2-9]|1[0-6])$/.test(value ?? "")) {
      return "Enter the attendance from 2 to 16.";
    }
    workshop = { ...workshop, attendance: Number(value) };
    return undefined;
  },
  status: (error) => error ? 422 : 200,
  render: (error) => <Overview error={error} />,
  native: (error): Response | ReturnType<typeof home.bind> =>
    error
      ? Page.render({ proposal: <Overview error={error} /> }, {
        status: 422,
        headers,
      })
      : home.bind(),
});

const Overview = ({ error }: { readonly error?: string }) =>
  workshop.moved ? <Moved /> : (
    <>
      <p role="status">Room A · {workshop.attendance} attending</p>
      <form
        class="cluster"
        data-page-attendance
        action={Attendance.bind().path}
        method="post"
        post={Attendance.bind()}
        target="#panel"
        statusSwap={{ "422": "swap:innerHTML" }}
      >
        <div>
          <label for="attendance">Attendance</label>
          <input
            id="attendance"
            type="number"
            name="attendance"
            min="2"
            max="16"
            required
            value={workshop.attendance}
          />
        </div>
        <button type="submit" id="save">Save</button>
      </form>
      {error && (
        <div class="callout" tone="danger" role="alert" tabindex={-1} autofocus>
          <p>{error}</p>
        </div>
      )}
      <form
        id="open"
        action={Move.bind().path}
        method="post"
        post={Move.bind()}
        target="#panel"
      >
        <button type="submit">Show plan</button>
      </form>
    </>
  );

const mcp = createMcpHandler({
  components: [Move],
  viewStyles: hsxStyles,
  invokeTool: ({ args, component, sourceRequest, signal }) =>
    workshop.moved
      ? Promise.resolve(new Response("The workshop is in Room B."))
      : component.handle(toRequest(component, args, sourceRequest, { signal })),
});

// The stand-in MCP client.
const record = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object";

const Chat = hsxComponent("/chat", {
  methods: ["POST"],
  headers,
  async handler(req) {
    const call = async (method: string, params: Record<string, unknown>) => {
      const response = await mcp.handle(
        new Request(new URL("/mcp", req.url), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
      );
      const reply: unknown = await response?.json();
      return record(reply) ? reply.result : undefined;
    };
    const resource = await call("resources/read", { uri: "ui://hsx/view" });
    const result = await call("tools/call", { name: "move", arguments: {} });
    const file: unknown = record(resource) &&
      Array.isArray(resource.contents) && resource.contents[0];
    return record(file) && typeof file.text === "string" && record(result)
      ? { document: file.text, result: JSON.stringify(result) }
      : undefined;
  },
  render: (reply) =>
    reply
      ? (
        <iframe
          title="Workshop plan"
          sandbox="allow-scripts"
          srcdoc={reply.document}
          data-result={reply.result}
        />
      )
      : <p role="alert">The plan is unavailable.</p>,
});

const host = `
addEventListener("message", ({ source, data }) => {
  const frame = document.querySelector("#answer iframe");
  if (!frame || source !== frame.contentWindow || data?.jsonrpc !== "2.0") return;
  const send = message => source.postMessage({ jsonrpc: "2.0", ...message }, "*");
  const { id, method, params } = data;
  if (method === "ui/initialize") {
    send({ id, result: {
      protocolVersion: "2026-01-26", hostInfo: { name: "Chat", version: "1" },
      hostCapabilities: { openLinks: {} },
      hostContext: { theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" }
    } });
  }
  if (method === "ui/notifications/initialized") {
    send({ method: "ui/notifications/tool-result", params: JSON.parse(frame.dataset.result) });
  }
  if (method === "ui/notifications/size-changed" && Number.isFinite(params?.height)) {
    frame.height = params.height;
  }
  if (method === "ui/open-link" && params?.url === location.origin + "/plan#site") {
    document.getElementById("site").focus();
    document.getElementById("open")?.requestSubmit();
    send({ id, result: {} });
  }
});`;

const styles = `
  [data-page-columns] { --grid-min: 20rem; align-items: start; }
  [data-page-columns] section { min-inline-size: 0; }
  [data-page-columns] iframe { display: block; inline-size: 100%; border: 0; }
  [data-page-site] [data-page-link] { display: none; }
  [data-page-site] form:not(.cluster) { display: grid; gap: var(--space-4); }
  [data-page-attendance] { align-items: end; }
  [data-page-attendance] input { inline-size: 8rem; }
`;

const Page = hsxPage(({ proposal }: { readonly proposal?: Renderable }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Room change</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{styles}</style>
      <script>{host}</script>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Room change</h1>
          <div class="grid" data-page-columns>
            <section class="card stack" aria-label="Chat">
              <h2>Chat</h2>
              <form class="stack" post={Chat.bind()} target="#answer">
                <p>Move the workshop to Room B</p>
                <button type="submit" variant="primary">Send</button>
              </form>
              <div id="answer" role="log"></div>
            </section>
            <section class="card stack" data-page-site aria-labelledby="site">
              <h2 id="site" tabindex={-1}>Workshop site</h2>
              <div class="stack" id="panel">{proposal ?? <Overview />}</div>
            </section>
          </div>
        </main>
      </div>
    </body>
  </html>
));

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render({}, { headers });
  // A link from a real chat asks for a fresh preview. It carries no approval.
  if (pathname === "/plan" && req.method === "GET") {
    return Move.handle(
      new Request(new URL(Move.bind().path, req.url), {
        method: "POST",
        headers: { Accept: "text/html" },
        body: new URLSearchParams(),
      }),
    );
  }
  return mcp.handle(req) ??
    serveAssets(req) ??
    serveComponents([Move, Attendance, Chat], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) {
  Deno.serve({ hostname: "127.0.0.1", automaticCompression: true }, handler);
}
