// @light-fp adapter -- example app
/**
 * Status Wall Example
 *
 * A list of services that changes each second. Type a note, then press "Restart
 * the server": the wall answers 503 for 8 seconds. The list keeps its last state
 * and your note, and it is live again with no reload. Press "End my session":
 * the wall shows the sign-in form of the server. Sign in, and it is live again.
 */
import {
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  liveBack,
  liveLost,
  render,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  ok,
  place,
  type Region,
  type Result,
  serveRegion,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data. Each visit has its own outage and session, so one visitor cannot
// stop the wall of another one.

const TICK_MS = 1000;
const OUTAGE_MS = 8000;
const MAX_VISITS = 200;
const MAX_NOTE = 80;
const SERVICES = ["Checkout", "Search", "Payments", "Email"] as const;

type Visit = {
  readonly downUntil: number;
  readonly signedIn: boolean;
  readonly note: string;
  /** Ends the open streams of this visit. */
  readonly streams: AbortController;
};
type Service = { readonly name: string; readonly ms: number };
type Wall = {
  readonly update: number;
  readonly services: readonly Service[];
  readonly note: string;
};

const visits = new Map<string, Visit>();

const visitOf = (key: string): Visit => {
  const found = visits.get(key);
  if (!found) throw new HsxHttpError(404, "Visit not found");
  return found;
};

const openVisit = (): string => {
  const key = crypto.randomUUID().slice(0, 8);
  // A Map keeps the order of insertion, so the first key is the oldest.
  const [oldest] = visits.keys();
  if (visits.size >= MAX_VISITS && oldest) {
    visits.get(oldest)?.streams.abort();
    visits.delete(oldest);
  }
  visits.set(key, {
    downUntil: 0,
    signedIn: true,
    note: "",
    streams: new AbortController(),
  });
  return key;
};

/** Changes the visit, and ends its open streams as a restart does. */
const interrupt = (key: string, change: Partial<Visit>): void => {
  const visit = visitOf(key);
  visit.streams.abort();
  visits.set(key, { ...visit, ...change, streams: new AbortController() });
};

/** The response times come from the clock, so the wall needs no timer. */
const readWall = (key: string, now: number): Wall => {
  const update = Math.floor(now / TICK_MS);
  return {
    update,
    note: visits.get(key)?.note ?? "",
    services: SERVICES.map((name, index) => ({
      name,
      ms: 40 + ((update * (index + 3) * 37) % 460),
    })),
  };
};

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });

// The region

const wallRoute = route("/visits/:visit/wall");
const wallId = id("wall");
const linkId = id("link");

const wall = (visit: string): Region<Wall, never> => ({
  target: wallId,
  href: wallRoute.bind({ visit }),
  source: async function* (signal): AsyncGenerator<Result<Wall, never>> {
    while (!signal.aborted) {
      yield ok(readWall(visit, Date.now()));
      await pause(TICK_MS, signal);
    }
  },
  revision: ({ update }) => update,
  view: ({ update, services, note }) => (
    <div class="stack">
      <p data-page-update>
        Update <data id="update" value={String(update)}>{update % 10_000}</data>
      </p>
      <ul role="list" class="stack" data-page-services>
        {services.map(({ name, ms }) => (
          <li id={`service-${name}`} class="cluster">
            <span>{name}</span>
            <span class="badge" data-tone={ms > 400 ? "danger" : "success"}>
              {ms > 400 ? "Slow" : "OK"}
            </span>
            <span>{ms} ms</span>
          </li>
        ))}
      </ul>
      <form class="cluster" post={SaveNote.bind({ visit })}>
        <label for="note">Note</label>
        <input id="note" name="note" value={note} maxLength={MAX_NOTE} />
        <button type="submit">Save</button>
      </form>
    </div>
  ),
  failed: () => <p role="alert">The wall is not available.</p>,
});

const LinkState = ({ oob }: { readonly oob?: boolean }) => (
  <p
    id="link"
    role="status"
    data-page-link
    swapOob={oob}
    on={liveLost}
    act="set-text Connecting again. The list shows the last state."
  >
  </p>
);

/** The answer of the wall to a visitor without a session. */
const SignInForm = ({ visit }: { readonly visit: string }) => (
  <>
    <form
      class="stack"
      post={SignIn.bind({ visit })}
      target={wallId}
      swap="outerHTML"
    >
      <p role="alert">Your session ended.</p>
      <button type="submit" data-variant="primary" autoFocus>Sign in</button>
    </form>
    <LinkState oob />
  </>
);

// The actions. The live region shows each result, so three answers are empty.

const Restart = hsxComponent("/visits/:visit/restart", {
  methods: ["POST"],
  status: 204,
  handler: (_req, { visit }) =>
    interrupt(visit, { downUntil: Date.now() + OUTAGE_MS }),
  render: () => null,
});

const EndSession = hsxComponent("/visits/:visit/session/end", {
  methods: ["POST"],
  status: 204,
  handler: (_req, { visit }) => interrupt(visit, { signedIn: false }),
  render: () => null,
});

const SaveNote = hsxComponent("/visits/:visit/note", {
  methods: ["POST"],
  status: 204,
  async handler(req, { visit }) {
    const note = String((await req.formData()).get("note") ?? "");
    visits.set(visit, { ...visitOf(visit), note: note.slice(0, MAX_NOTE) });
  },
  render: () => null,
});

/** A new region replaces the ended one, so the wall is live again. */
const SignIn = hsxComponent("/visits/:visit/session", {
  methods: ["POST"],
  handler(_req, { visit }) {
    visits.set(visit, { ...visitOf(visit), signedIn: true });
    return { visit };
  },
  render: ({ visit }) => place(wall(visit), <p>Loading...</p>, "morph"),
});

const serveWall = async (req: Request): Promise<Response> => {
  const key = wallRoute.match(new URL(req.url).pathname)?.visit ?? "";
  const visit = visits.get(key);
  if (!visit) return new Response("Visit not found", { status: 404 });
  if (visit.downUntil > Date.now()) {
    return new Response("The server restarts.", { status: 503 });
  }
  if (!visit.signedIn) {
    return render(<SignInForm visit={key} />, { status: 401 });
  }
  return await serveRegion(req, wall(key), { until: visit.streams.signal });
};

// The page

const STYLES = `
  [data-page-services] li {
    justify-content: space-between;
    border-block-end: 1px solid var(--color-border-subtle);
    padding-block: var(--space-2);
  }
  [data-page-services] li > :first-child {
    flex: 1;
    font-weight: var(--font-weight-semibold);
  }
  [data-page-update] {
    color: var(--color-text-secondary);
  }
  [data-page-link] {
    min-block-size: 1.5em;
  }
  [data-hsx-live="lost"] :is([data-page-services], [data-page-update]) {
    opacity: 0.45;
  }
`;

const Page = hsxPage(({ visit }: { readonly visit: string }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Status wall</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Status wall</h1>
          <LinkState />
          <template
            on={liveBack}
            act={`set-text The list is live again. on ${linkId}`}
          >
          </template>
          {place(wall(visit), <p>Loading...</p>, "morph")}
          <div class="cluster">
            <button type="button" post={Restart.bind({ visit })}>
              Restart the server
            </button>
            <button type="button" post={EndSession.bind({ visit })}>
              End my session
            </button>
          </div>
        </main>
      </div>
    </body>
  </html>
));

const components = [
  Restart,
  EndSession,
  SaveNote,
  SignIn,
  { ...wallRoute, methods: ["GET"] as const, handle: serveWall },
];

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/") {
    const visit = url.searchParams.get("visit") ?? "";
    if (visits.has(visit)) return Page.render({ visit });
    // Each new window gets its own visit.
    url.searchParams.set("visit", openVisit());
    return Response.redirect(url, 303);
  }
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
