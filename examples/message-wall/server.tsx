// @light-fp adapter -- example app
/**
 * Send Image. Check Blocked, then select Policy off and read the tab title.
 * Send Button and compare the buttons inside and outside the wall.
 */
import {
  HsxHttpError,
  hsxPage,
  id,
  limitBody,
  pagePolicy,
  render,
  route,
  unsafeHtml,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  changes,
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const samples = new Map([
  ["Bold", "<strong>Hello!</strong>"],
  [
    "Image",
    `<img alt="Blue dot" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Ccircle cx='12' cy='12' r='12' fill='blue'/%3E%3C/svg%3E" onload="document.title='Image ran'">`,
  ],
  [
    "Link",
    `<a href="javascript:void(document.title='Link ran')">Change title</a>`,
  ],
  [
    "Form",
    `<form action="https://example.invalid/"><button type="submit">Send elsewhere</button></form>`,
  ],
  [
    "Button",
    `<button type="button" hx-post="/test" hx-target="#result">Test inside</button>`,
  ],
]);

const MAX_LENGTH = 500;
const MAX_ITEMS = 10;
const headers = {
  "cache-control": "no-store",
  "referrer-policy": "same-origin",
};
const path = route("/:action/:key");
const feed = changes<[key: string]>();

type Wall = {
  readonly key: string;
  readonly messages: string[];
  readonly blocked: string[];
  readonly streams: AbortController;
};

const walls = new Map<string, Wall>();

const openWall = () => {
  const [oldest] = walls.keys();
  if (walls.size >= 100 && oldest) {
    walls.get(oldest)?.streams.abort();
    walls.delete(oldest);
  }
  const key = crypto.randomUUID();
  walls.set(key, {
    key,
    messages: [],
    blocked: [],
    streams: new AbortController(),
  });
  return new Response(null, {
    status: 303,
    headers: { ...headers, location: `/wall/${key}` },
  });
};

// Deliberately incomplete. This leaves the handler and the link in the samples.
const clean = (html: string) =>
  html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");

// Never run arbitrary HTML, even in this demo. Only the fixed samples can
// contain attributes. A visitor can also write text and simple formatting.
const messageOf = (form: FormData) => {
  const value = form.get("message");
  if (
    typeof value !== "string" || value.length > MAX_LENGTH ||
    [...form].length !== 1
  ) return;
  const html = clean(value.trim());
  if (
    [...samples.values()].includes(html) ||
    /^(?:[^<]|<(b|strong|em|i)>[^<]*<\/\1>)+$/.test(html)
  ) return html;
};

const reportOf = (body: unknown) => {
  if (!body || typeof body !== "object" || !("csp-report" in body)) return;
  const report = body["csp-report"];
  if (
    !report || typeof report !== "object" || !("effective-directive" in report)
  ) return;
  const name = report["effective-directive"];
  if (
    typeof name === "string" &&
    /^(?:script-src(?:-attr|-elem)?|form-action)$/.test(name)
  ) return name;
};

const reports = (wall: Wall): Region<readonly string[], never> => ({
  target: id("reports"),
  href: path.bind({ action: "blocked", key: wall.key }),
  source: watch(feed.on(wall.key), () => Promise.resolve(ok(wall.blocked))),
  view: (items) => (
    <ol aria-label="Blocked">
      {items.map((name) => (
        <li>
          <code>{name}</code>
        </li>
      ))}
    </ol>
  ),
  failed: () => <p role="alert">Reports are unavailable.</p>,
});

const editor = (text: string) => (
  <textarea
    id="message"
    name="message"
    rows={4}
    maxLength={MAX_LENGTH}
    required
  >
    {text}
  </textarea>
);

const messages = (wall: Wall, off: boolean, error?: string) => (
  <>
    {error && (
      <div class="callout" tone="danger" role="alert">
        <p>{error}</p>
      </div>
    )}
    <ol aria-label="Messages" ignore>
      {wall.messages.map((html) => (
        <li>
          {off && html === samples.get("Form")
            ? <button type="button" disabled>Send elsewhere</button>
            : unsafeHtml(html)}
        </li>
      ))}
    </ol>
  </>
);

const STYLES = `
  [data-page-wall] { overflow-wrap: anywhere; }
  [data-page-wall] header { justify-content: space-between; }
  [data-page-wall] textarea { font-family: var(--font-family-mono); }
  [data-page-wall] li { padding-block: var(--space-2); }
  [data-page-wall] .grid { align-items: start; }
`;

const show = (wall: Wall, off: boolean, url: URL, error?: string) => {
  const gallery = url.hostname === "message-wall.localhost"
    ? [
      `http://127.0.0.1:${url.port || "80"}`,
      `http://localhost:${url.port || "80"}`,
    ]
    : [];
  const policy = off ? undefined : pagePolicy({
    "report-uri": [`/report/${wall.key}`],
    "frame-ancestors": ["'self'", ...gallery],
  });
  const Page = hsxPage(() => (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Message wall</title>
        <link rel="stylesheet" href={HSX_STYLES_HREF} />
        <style>{STYLES}</style>
      </head>
      <body>
        <div class="shell">
          <main class="center stack" data-width="narrow" data-page-wall>
            <header class="cluster">
              <h1>Message wall</h1>
              <a
                href={`/${off ? "wall" : "off"}/${wall.key}`}
                variant="secondary"
              >
                {off ? "Policy on" : "Policy off"}
              </a>
            </header>
            <div class="cluster">
              {[...samples.keys()].map((name) => (
                <button
                  type="button"
                  get={`/sample/${name}`}
                  target={id("message")}
                  swap="outerHTML"
                >
                  {name}
                </button>
              ))}
            </div>
            <form
              class="stack"
              post={url.pathname}
              target={id("posted")}
              swap="innerMorph"
              statusSwap={{ "422": "swap:innerMorph" }}
            >
              <label for="message">Message</label>
              {editor("")}
              <button type="submit" variant="primary">Send</button>
            </form>
            <div class="grid">
              <section class="card">
                <h2>Messages</h2>
                <div id="posted" role="status">
                  {messages(wall, off, error)}
                </div>
              </section>
              <section class="card">
                <h2>Blocked</h2>
                <div role="status">{place(reports(wall), null, true)}</div>
              </section>
            </div>
            <div class="cluster">
              <button type="button" post="/test" target={id("result")}>
                Test outside
              </button>
              <output id="result">No request yet.</output>
            </div>
          </main>
        </div>
      </body>
    </html>
  ), { policy });
  return Page.render({ headers, status: error ? 422 : 200 });
};

const badBody = (cause: unknown) =>
  new Response(null, {
    status: cause instanceof HsxHttpError ? cause.status : 400,
  });

const report = async (req: Request, wall: Wall) => {
  if (
    req.headers.get("content-type")?.split(";")[0] !== "application/csp-report"
  ) {
    return new Response(null, { status: 415 });
  }
  const body: unknown = await limitBody(req, 8192).json().catch(badBody);
  if (body instanceof Response) return body;
  const name = reportOf(body);
  if (!name) return new Response(null, { status: 400 });
  wall.blocked.unshift(name);
  wall.blocked.splice(MAX_ITEMS);
  feed.notify(wall.key);
  return new Response(null, { status: 204 });
};

const send = async (req: Request, wall: Wall, off: boolean, url: URL) => {
  if (req.headers.get("origin") !== url.origin) {
    return new Response(null, { status: 403 });
  }
  const body = await limitBody(req, 8192).formData().catch(badBody);
  if (body instanceof Response) return body;
  const html = messageOf(body);
  if (html) {
    wall.messages.push(html);
    if (wall.messages.length > MAX_ITEMS) wall.messages.shift();
  }
  const error = html
    ? undefined
    : "Use a sample, plain text, or simple bold or italic text.";
  return req.headers.get("hx-request") === "true"
    ? render(messages(wall, off, error), { headers, status: error ? 422 : 200 })
    : show(wall, off, url, error);
};

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = async (req: Request): Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/" && req.method === "GET") return openWall();
  if (pathname === "/test" && req.method === "POST") {
    return render("Request received.", { headers });
  }
  const asset = serveAssets(req);
  if (asset) return asset;
  const params = path.match(pathname);
  if (!params) return new Response(null, { status: 404 });
  const { action, key } = params;
  const sample = samples.get(key);
  if (action === "sample" && sample && req.method === "GET") {
    return render(editor(sample));
  }
  const wall = walls.get(key);
  if (!wall) return new Response("Wall not found.", { status: 404 });
  if (action === "blocked" && req.method === "GET") {
    const response = await serveRegion(req, reports(wall), {
      until: wall.streams.signal,
    });
    response.headers.set("cache-control", "no-store");
    return response;
  }
  const page = action === "wall" || action === "off";
  if (page && req.method === "GET") return show(wall, action === "off", url);
  if (action === "report" && req.method === "POST") return report(req, wall);
  if (page && req.method === "POST") {
    return send(req, wall, action === "off", url);
  }
  return new Response(null, { status: 404 });
};

if (import.meta.main) Deno.serve({ hostname: "127.0.0.1" }, handler);
