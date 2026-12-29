// @light-fp adapter -- example app
/**
 * Open two windows. Type delivery instructions for press 3. In the other
 * window, stop press 6. Compare the copy counts. Close one window and
 * watch the connection count change in the other.
 */
import { hsxComponent, hsxPage, id, route, serveComponents } from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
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

const home = route("/");
const live = route("/live");
const headers = { "Cache-Control": "no-store" };
const batch = 1000;

const Stop = hsxComponent("/presses/:press/stop", {
  methods: ["POST"],
  handler: (_req, { press }) => {
    const selected = presses.find(({ key }) => key === press);
    selected?.stop();
    return Boolean(selected);
  },
  status: (found) => found ? 204 : 404,
  render: () => null,
  native: (found) =>
    found ? home.bind() : new Response("Not found", { status: 404 }),
});

type State = {
  readonly copies: number;
  readonly stopped: boolean;
};

// The clock drives each press even when no one watches it. A new batch
// starts after each 1,000 copies. Only a Stop request freezes the count.
const press = (title: string, index: number) => {
  const key = String(index + 1);
  const interval = 600 + index * 100;
  const copies = () => Math.floor(performance.now() / interval);
  const listeners = new Set<() => void>();
  let state: State | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  // A new window starts with the same count as the other windows.
  const read = (): State => state ?? { copies: copies(), stopped: false };
  const publish = (stopped: boolean) => {
    state = { copies: copies(), stopped };
    listeners.forEach((wake) => wake());
  };
  const stop = () => {
    if (state?.stopped) return;
    clearInterval(timer);
    publish(true);
  };

  const subscribe = (wake: () => void) => {
    if (!state) {
      state = read();
      timer = setInterval(() => publish(false), interval);
    }
    listeners.add(wake);
    return () => {
      listeners.delete(wake);
      if (!listeners.size && !state?.stopped) {
        clearInterval(timer);
        state = undefined;
      }
    };
  };

  const card = ({ copies, stopped }: State) => (
    <article
      class="card stack"
      aria-labelledby={`title-${key}`}
      data-page-press
    >
      <header>
        <h2 id={`title-${key}`}>Press {key}</h2>
        <span
          class="badge"
          role="status"
          data-tone={stopped ? "warning" : "success"}
        >
          {stopped ? "Stopped" : "Printing"}
        </span>
      </header>
      <p>{title}</p>
      <strong>{copies} copies</strong>
      <label for={`batch-${key}`}>Batch {Math.floor(copies / batch) + 1}</label>
      <progress id={`batch-${key}`} value={copies % batch} max={batch} />
      <label for={`delivery-${key}`}>Delivery instructions</label>
      <textarea id={`delivery-${key}`} rows={2} maxLength={240} morphSkip />
      <form post={Stop.bind({ press: key })}>
        <button
          type={stopped ? "button" : "submit"}
          id={`stop-${key}`}
          aria-label={`Stop press ${key}`}
          aria-disabled={stopped ? "true" : undefined}
        >
          Stop
        </button>
      </form>
    </article>
  );

  const open = share((): Region<State, never> => ({
    target: id(`press-${key}`),
    href: live.bind(),
    source: watch(subscribe, () => Promise.resolve(ok(read()))),
    revision: ({ copies, stopped }) => copies * 2 + Number(stopped),
    view: card,
    failed: () => <p role="alert">Press {key} is unavailable.</p>,
  }));
  return { key, stop, region: open(), snapshot: () => card(read()) };
};

const presses = [
  "Concert posters",
  "Rail timetables",
  "Museum guides",
  "Market flyers",
  "Exhibition maps",
  "Theatre tickets",
  "Lunch menus",
  "Book covers",
].map(press);

const viewers = new Set<() => void>();
const counts = watch((wake) => {
  viewers.forEach((notify) => notify());
  viewers.add(wake);
  return () => {
    viewers.delete(wake);
    viewers.forEach((notify) => notify());
  };
}, () => Promise.resolve(ok(viewers.size)));

const connections: Region<number, never> = {
  target: id("connections"),
  href: live.bind(),
  async *source() {
    yield ok(viewers.size);
  },
  view: (count) => {
    const label = count === 1 ? "connection" : "connections";
    return `${count} ${label}, ${count * wall.length} live panels`;
  },
  failed: () => "Connection count unavailable",
};
const panels = presses.map(({ region }) => region);
const wall = [...panels, connections];
// Count a stream before its first update. An HTML snapshot adds no viewer.
const liveWall = [...panels, { ...connections, source: counts }];

const STYLES = `
  [data-tone="warning"] { --tone: #b45309; }
  [data-page-tools] { justify-content: space-between; }
  [data-page-tools] a { display: inline-flex; align-items: center; }
  [data-page-tools] a, [data-page-press] button {
    min-block-size: var(--control-height-lg);
  }
  [data-page-wall] { --grid-min: 16rem; --gap: var(--space-4); }
  [data-page-press] { --gap: var(--space-2); font-variant-numeric: tabular-nums; }
  [data-page-press] header { margin: 0; }
  [data-page-press] strong { font-size: var(--font-size-h5); }
  [data-page-press] progress { inline-size: 100%; accent-color: var(--color-primary-1); }
  [data-page-press] [aria-disabled] { color: var(--color-text-secondary); cursor: default; }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Print room</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <header class="cluster" data-page-tools>
            <h1>Print room</h1>
            <div class="cluster">
              <div role="status">
                {place(connections, connections.view(viewers.size), "morph")}
              </div>
              <a href="/">Refresh</a>
            </div>
          </header>
          <div class="grid" data-page-wall>
            {presses.map(({ region, snapshot }) =>
              place(region, snapshot(), "morph")
            )}
          </div>
        </main>
      </div>
    </body>
  </html>
));

const components = [
  Stop,
  {
    ...live,
    methods: ["GET"] as const,
    handle: (req: Request) => {
      const stream = req.headers.get("accept")?.includes("text/event-stream");
      return serveRegion(req, stream ? liveWall : wall);
    },
  },
];

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render({ headers });
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
