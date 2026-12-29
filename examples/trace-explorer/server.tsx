// @light-fp adapter -- example app
/**
 * Trace Explorer. Filter 10,000 seeded service traces, search for "ledger" or
 * "timeout", load older or newer rows, and open a trace span waterfall.
 */
import {
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  render,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import { fail, ok, place, serveRegion, watch } from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const SERVICES = ["checkout", "payments", "inventory", "auth"] as const;
type Service = typeof SERVICES[number];
type Span = readonly [name: string, start: number, dur: number, note?: string];
type Trace = {
  readonly id: string;
  readonly time: string;
  readonly service: Service;
  readonly route: string;
  readonly status: number;
  readonly ms: number;
  readonly spans: readonly Span[];
  readonly search: string;
};
type Filter = {
  readonly q: string;
  readonly service: Service | "";
  readonly errors: boolean;
};

const ROUTES: Readonly<Record<Service, string>> = {
  checkout: "POST /checkout",
  payments: "POST /charge",
  inventory: "POST /reserve",
  auth: "POST /token",
};
const INITIAL_TRACES = 10_000;
const MAX_TRACES = 10_400;
const PAGE_SIZE = 40;
const MAX_SEARCH_LENGTH = 80;
const BUCKETS = 12;
const BUCKET_MS = 120;
const START_UTC_MS = Date.UTC(2026, 2, 15, 14, 0, 0);
const LOCK_NOTE = "lock wait timeout on ledger_accounts";
const TICKS = ["0 ms", "360 ms", "720 ms", "1080 ms", "1320+ ms"];
const COLS = ["Trace", "Time", "Service", "Route", "Status", "Duration"];

const makeTrace = (seq: number): Trace => {
  const h = Math.imul(seq ^ (seq >>> 15), 2654435761) >>> 0;
  const spike = seq % 11 === 10;
  const service = SERVICES[spike ? seq % 2 : h % 4];
  const path = ROUTES[service];
  const bad = !spike && h % 29 === 0;
  const status = spike ? 504 : bad ? 422 : 200;
  const auth = 8 + (h % 14);
  const work = 24 + ((h >>> 8) % 76);
  const lock = spike ? 880 + ((h >>> 13) % 380) : 0;
  const ms = 12 + auth + work + lock;
  const all: readonly Span[] = [
    ["gateway.ingress", 0, ms, status >= 400 ? `${status}` : undefined],
    ["auth.verify", 2, auth],
    [`${service}.handler`, 4 + auth, work, bad ? "invalid field" : undefined],
    [`${service}.db`, 8 + auth, work - 8],
    ["cache.write", 6 + auth + work, 4],
    ["ledger.lock", 8 + auth + work, lock, LOCK_NOTE],
  ];
  const spans = spike ? all : all.slice(0, 3 + (h % 3));
  const key = `tr-${String(seq).padStart(5, "0")}`;
  const time = new Date(START_UTC_MS + seq * 120).toISOString().slice(11, 23);
  const notes = spans.map((s) => `${s[0]} ${s[3] ?? ""}`).join(" ");
  const search = `${key} ${service} ${path} ${status} ${notes}`.toLowerCase();
  return { id: key, time, service, route: path, status, ms, spans, search };
};

let newestSeq = INITIAL_TRACES;
let store: readonly Trace[] = Array.from(
  { length: INITIAL_TRACES },
  (_, i) => makeTrace(INITIAL_TRACES - i),
);
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
const stopLive = (): void => {
  clearInterval(timer);
  timer = undefined;
};

const watchArrivals = (wake: () => void): () => void => {
  listeners.add(wake);
  if (store.length < MAX_TRACES) {
    timer ??= setInterval(() => {
      const n = Math.min(4, MAX_TRACES - store.length);
      for (let i = 0; i < n; i++) store = [makeTrace(++newestSeq), ...store];
      if (store.length >= MAX_TRACES) stopLive();
      listeners.forEach((fn) => fn());
    }, 350);
  }
  return () => {
    listeners.delete(wake);
    if (listeners.size === 0) stopLive();
  };
};

const { attrs, link } = formFields({
  q: {},
  service: { choices: SERVICES },
  errors: { choices: ["1"] },
  trace: {},
  after: {},
});

// Accept the first value and the native checkbox value "on" in incoming URLs.
const parseFilter = (p: URLSearchParams) => {
  const q = (p.get(attrs.q.name) ?? "").trim();
  const raw = p.get(attrs.service.name) ?? "";
  const service = raw === "" ? "" : SERVICES.find((s) => s === raw);
  const err = p.get(attrs.errors.name) ?? "";
  if (q.length > MAX_SEARCH_LENGTH) return fail("Search text is too long");
  if (service === undefined) return fail("Unknown service");
  if (!["", "1", "on"].includes(err)) return fail("Invalid error flag");
  return ok<Filter>({ q, service, errors: err !== "" });
};

const findTrace = (key: string): Trace | undefined =>
  /^tr-\d{5}$/.test(key) ? store.find((t) => t.id === key) : undefined;

const filterTraces = (rows: readonly Trace[], f: Filter): readonly Trace[] => {
  if (!f.errors && !f.service && !f.q) return rows;
  const needle = f.q.toLowerCase();
  return rows.filter((t) =>
    (!f.errors || t.status >= 400) &&
    (!f.service || t.service === f.service) &&
    (!needle || t.search.includes(needle))
  );
};

const params = (f: Filter) => ({
  q: f.q || undefined,
  service: f.service || undefined,
  errors: f.errors ? "1" : undefined,
} as const);

const countLabel = (n: number): string =>
  `${n.toLocaleString("en-US")} matching ${n === 1 ? "trace" : "traces"}`;

const resultsId = id("results");
const rowsId = id("rows");
const dialogId = id("trace-dialog");
const filterId = id("filter-form");
const home = route("/").bind();
const traces = route("/traces").bind();
const newerRoute = route("/traces/newer/:since/:filter");

const newerRegion = (since: number, f: Filter) => ({
  target: id("newer"),
  href: newerRoute.bind({ since, filter: link(home, params(f)).query || "_" }),
  source: watch(watchArrivals, () => {
    const added = store.slice(0, Math.max(0, newestSeq - since));
    return Promise.resolve(ok(filterTraces(added, f).length));
  }),
  view: (n: number) =>
    n === 0 ? null : (
      <div class="callout" data-tone="info" data-page-head>
        <p>{n} newer {n === 1 ? "trace" : "traces"}</p>
        <button
          type="button"
          get={link(traces, params(f))}
          target={resultsId}
          sync={`${filterId}:drop`}
        >
          Load newer traces
        </button>
      </div>
    ),
  failed: () => <p role="alert">Live updates stopped.</p>,
});

const Histogram = ({ rows }: { readonly rows: readonly Trace[] }) => {
  const bins = Array.from({ length: BUCKETS }, () => 0);
  for (const r of rows) {
    bins[Math.min(BUCKETS - 1, Math.floor(r.ms / BUCKET_MS))] += 1;
  }
  const max = Math.max(1, ...bins);
  const peak = bins.indexOf(max);
  const range = `${peak * BUCKET_MS}-${(peak + 1) * BUCKET_MS} ms`;
  const text = rows.length
    ? `${rows.length} traces, peak ${range} (${max}).`
    : "No matching traces.";
  return (
    <figure class="card stack" data-page-chart>
      <figcaption data-page-count>Duration histogram</figcaption>
      <svg role="img" aria-labelledby="ht hd" viewBox="0 0 600 72">
        <title id="ht">Request duration histogram</title>
        <desc id="hd">{text}</desc>
        {bins.map((n, i) => {
          const h = n && Math.max(3, Math.round((n / max) * 68));
          return (
            <rect key={i} x={i * 50 + 4} y={70 - h} width={42} height={h} />
          );
        })}
      </svg>
      <div data-page-ticks aria-hidden="true">
        {TICKS.map((t) => <small key={t}>{t}</small>)}
      </div>
    </figure>
  );
};

const toneFor = (s: number) =>
  s >= 500 ? "danger" : s >= 400 ? "info" : "success";

const renderRow = (t: Trace, f: Filter) => (
  <tr key={t.id} data-page-row>
    <td>
      <button
        type="button"
        commandFor={dialogId}
        command="show-modal"
        get={TraceDetail.bind({ traceId: t.id })}
        sync={`${dialogId}:replace`}
        pushUrl={link(home, { ...params(f), trace: t.id }).path}
      >
        {t.id}
      </button>
    </td>
    <td>{t.time}</td>
    <td>{t.service}</td>
    <td data-page-mono>{t.route}</td>
    <td data-tone={toneFor(t.status)}>{t.status}</td>
    <td data-page-num>{t.ms} ms</td>
  </tr>
);

const ResultsView = (
  p: { readonly f: Filter; readonly after?: string; readonly oob?: boolean },
) => {
  const { f: filter, after = "", oob = false } = p;
  const matching = filterTraces(store, filter);
  const i = after ? matching.findIndex((t) => t.id < after) : 0;
  const slice = i < 0 ? [] : matching.slice(i, i + PAGE_SIZE);
  const next = i >= 0 && i + PAGE_SIZE < matching.length
    ? slice.at(-1)?.id
    : undefined;
  const isNext = Boolean(after) || undefined;
  const more = next
    ? (
      <button
        id="more"
        type="button"
        get={link(traces, { ...params(filter), after: next })}
        trigger="revealed, click"
        target={rowsId}
        swap="beforeend"
        sync="this:drop"
        swapOob={isNext}
      >
        Load next 40 traces
      </button>
    )
    : <span id="more" hidden swapOob={isNext} />;
  if (after) return <>{slice.map((t) => renderRow(t, filter))}{more}</>;
  return (
    <div class="stack">
      {oob && (
        <>
          <div id="newer-live" swapOob="innerHTML">
            {place(newerRegion(newestSeq, filter), null, true)}
          </div>
          <p id="trace-count" swapOob="innerHTML">
            {countLabel(matching.length)}
          </p>
        </>
      )}
      <Histogram rows={matching} />
      <div class="card" role="region" aria-label="Traces" tabIndex={0}>
        <table data-size="sm">
          <thead>
            <tr>{COLS.map((h) => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody id="rows" targetInherited={dialogId}>
            {slice.map((t) => renderRow(t, filter))}
          </tbody>
        </table>
      </div>
      {more}
    </div>
  );
};

const barStyle = (start: number, dur: number, total: number) => ({
  "--start": `${Math.min(96, Math.round((start / total) * 100))}%`,
  "--span": `${Math.max(3, Math.round((dur / total) * 100))}%`,
});

const TraceDetail = hsxComponent("/traces/:traceId", {
  handler(_req, { traceId }) {
    const found = findTrace(traceId);
    if (!found) throw new HsxHttpError(404, "Trace not found");
    return found;
  },
  render: (t) => (
    <section>
      <header>
        <h2 id="trace-title">{t.id}: {t.route} ({t.status}, {t.ms} ms)</h2>
        <button type="button" commandFor={dialogId} command="close">
          Close
        </button>
      </header>
      <ol role="list" class="stack">
        {t.spans.map(([name, start, dur, note], i) => (
          <li key={i}>
            <p data-page-head>
              <b>{name}</b>
              <small>+{start} ms, {dur} ms</small>
            </p>
            <div data-page-track>
              <div data-err={note && ""} style={barStyle(start, dur, t.ms)} />
            </div>
            {note && <small data-tone="danger">{note}</small>}
          </li>
        ))}
      </ol>
    </section>
  ),
});

const STYLES = `
  [data-page-filters] { display: grid; gap: var(--space-3); grid-template-columns: 1fr; }
  @media (min-width: 720px) { [data-page-filters] { grid-template-columns: 2fr 1fr auto; align-items: end; } }
  [data-page-filters] :is(input:not([type=checkbox]), select) { margin-block-start: var(--space-1); }
  [data-page-check] { min-block-size: var(--control-height); } [data-page-main] #more { margin-inline: auto; }
  [data-page-head], [data-page-ticks] { display: flex; justify-content: space-between; }
  [data-page-count], [data-page-main] td[data-tone], [data-page-num] { font-weight: var(--font-weight-semibold); }
  [data-page-chart] { padding: var(--space-4); --gap: var(--space-2); }
  [data-page-chart] svg { display: block; inline-size: 100%; } [data-page-chart] rect { rx: 3px; fill: var(--color-primary-1); }
  [data-page-main] [role="region"] { padding: 0; min-inline-size: 0; }
  [data-page-main] td { font-variant-numeric: tabular-nums; white-space: nowrap; }
  [data-page-mono] { font-family: var(--font-family-mono); } [data-page-num] { text-align: end; }
  [data-page-row] { position: relative; }
  [data-page-row] button { min-block-size: 0; padding: 0; font-size: inherit; line-height: inherit; background: transparent; border: 0; }
  [data-page-row] button::after { content: ""; position: absolute; inset: 0; }
  [data-page-dialog][open] { --dialog-width: 40rem; position: fixed; inset: 0; margin: auto; z-index: 20; block-size: fit-content; max-block-size: min(88dvb, 42rem); overflow-y: auto; }
  [data-page-track] { position: relative; block-size: 0.625rem; border-radius: var(--radius-4); background: var(--color-bg-sunken); overflow: hidden; }
  [data-page-track] > div { position: absolute; inset-block: 0; inset-inline-start: var(--start); inline-size: var(--span); max-inline-size: calc(100% - var(--start)); border-radius: var(--radius-4); background: var(--color-primary-1); }
  [data-page-track] > [data-err] { background: var(--color-red-1); }
`;

const Page = hsxPage((
  { f, open }: { readonly f: Filter; readonly open: Trace | null },
) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Trace Explorer</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-page-main>
          <h1>Trace Explorer</h1>
          <form
            id="filter-form"
            role="search"
            class="card"
            data-page-filters
            get={traces}
            target={resultsId}
            sync="this:replace"
            trigger="input, submit"
          >
            <label>
              Search<input
                type="search"
                {...attrs.q}
                value={f.q}
                maxLength={MAX_SEARCH_LENGTH}
              />
            </label>
            <label>
              Service
              <select {...attrs.service}>
                {["", ...SERVICES].map((s) => (
                  <option key={s} value={s} selected={f.service === s}>
                    {s || "All services"}
                  </option>
                ))}
              </select>
            </label>
            <label data-page-check>
              <input type="checkbox" {...attrs.errors} checked={f.errors} />
              Errors only
            </label>
          </form>
          <div id="newer-live" role="status">
            {place(newerRegion(newestSeq, f), null, true)}
          </div>
          <p id="trace-count" role="status" data-page-count>
            {countLabel(filterTraces(store, f).length)}
          </p>
          <div id="results">
            <ResultsView f={f} />
          </div>
          <dialog
            id="trace-dialog"
            open={open !== null}
            closedBy="any"
            aria-labelledby="trace-title"
            data-page-dialog
            get={traces}
            include={filterId}
            trigger="close"
            sync="this:replace"
            swap="none"
          >
            {open && <TraceDetail.Component {...open} />}
          </dialog>
        </main>
      </div>
    </body>
  </html>
));

const bad = (msg: string, status = 400) => new Response(msg, { status });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname, searchParams } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (
    (pathname === home.path || pathname === traces.path) && req.method === "GET"
  ) {
    const fRes = parseFilter(searchParams);
    if (!fRes.ok) return bad(fRes.error);
    if (pathname === home.path) {
      const raw = searchParams.get(attrs.trace.name) ?? "";
      const open = raw ? findTrace(raw) ?? null : null;
      return raw && !open
        ? bad("Not found", 404)
        : Page.render({ f: fRes.value, open });
    }
    const after = searchParams.get(attrs.after.name) ?? "";
    if (after && !/^tr-\d{5}$/.test(after)) return bad("Invalid cursor");
    const clean = link(home, params(fRes.value)).path;
    if (req.headers.get("hx-source") === "dialog#trace-dialog") {
      return new Response("", { headers: { "hx-replace-url": clean } });
    }
    const opts = after ? undefined : { headers: { "hx-replace-url": clean } };
    return render(<ResultsView f={fRes.value} after={after} oob />, opts);
  }
  const newer = newerRoute.match(pathname);
  if (newer && req.method === "GET") {
    const q = newer.filter === "_" ? "" : newer.filter;
    const fRes = parseFilter(new URLSearchParams(q));
    const since = Number(newer.since);
    return !fRes.ok || !Number.isInteger(since) || since < 0
      ? bad("Bad request")
      : serveRegion(req, newerRegion(since, fRes.value));
  }
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents([TraceDetail], req) ??
    bad("Not found", 404);
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
