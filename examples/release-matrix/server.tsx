// @light-fp adapter -- example app
/**
 * Release Matrix. Select text in a service row and wait 2 seconds for a poll.
 * Switch to another region, then return to the first region. Select Deploy to
 * update services in the active region. Repeat with JavaScript off.
 */
import {
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  limitBody,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  changes,
  fail,
  ok,
  place,
  type Region,
  type Result,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const REGIONS = ["us-east", "eu-west", "ap-south", "us-west"] as const;
type RegionKey = typeof REGIONS[number];
const LABELS: Readonly<Record<RegionKey, string>> = {
  "us-east": "US East",
  "eu-west": "EU West",
  "ap-south": "AP South",
  "us-west": "US West",
};
const DOMAINS =
  "auth billing catalog checkout edge fulfill identity ledger notify search"
    .split(" ");
const ROLES = ["api", "worker", "proxy", "sync", "ingester"] as const;
const BATCHES = ["25", "100", "250"] as const;
const LOG_COLS = ["Region", "Status", "Body", "Server time"] as const;
const SVC_COLS = [
  "Service",
  "Version",
  "Commit",
  "Instances",
  "Status",
] as const;
const SERVICE_COUNT = 1_000;
const MAX_VISITORS = 32;
const MAX_LOG_ENTRIES = 6;

type ServiceRow = readonly [
  id: string,
  name: string,
  version: string,
  commit: string,
  instances: number,
  updated: boolean,
];
type LogEntry = readonly [
  seq: number,
  region: RegionKey,
  status: number,
  bytes: number,
  ms: number,
];
type RegionState = {
  readonly region: RegionKey;
  readonly revision: number;
  readonly lastBatch: number;
  readonly lastVersion: string;
  readonly services: readonly ServiceRow[];
};
type MatrixProps = {
  readonly visitor: string;
  readonly state: RegionState;
  readonly error?: string;
};

const commitHash = (rIdx: number, sIdx: number, rev: number): string =>
  (Math.imul((rIdx + 1) * 4099 ^ (sIdx + 1) * 131 ^ rev * 8191, 2654435761) >>>
    0).toString(16).padStart(8, "0").slice(0, 7);

const seedRegion = (region: RegionKey, rIdx: number): RegionState => ({
  region,
  revision: 1,
  lastBatch: 0,
  lastVersion: "24.1.0",
  services: Array.from({ length: SERVICE_COUNT }, (_, i): ServiceRow => {
    const code = String(i + 1).padStart(4, "0");
    const name = `${DOMAINS[i % DOMAINS.length]}-${ROLES[i % 5]}-${code}`;
    return [code, name, "24.1.0", commitHash(rIdx, i, 1), 4 + (i % 9), false];
  }),
});

const regions = new Map<RegionKey, RegionState>(
  REGIONS.map((key, index) => [key, seedRegion(key, index)]),
);
const logs = new Map<string, readonly LogEntry[]>();
const logChanges = changes<[visitor: string]>();
let nextVisitorId = 1;
let nextLogSeq = 0;

const isRegion = (v: string): v is RegionKey => REGIONS.some((k) => k === v);
const isVisitorId = (v: string): boolean => /^v[1-9]\d{0,5}$/.test(v);

const regionOf = (value: string): RegionState => {
  const found = isRegion(value) ? regions.get(value) : undefined;
  if (!found) throw new HsxHttpError(404, "Region not found");
  return found;
};

const validVisitor = (value: string): string => {
  if (!isVisitorId(value)) throw new HsxHttpError(404, "Visitor not found");
  return value;
};

const recordLog = (visitor: string, entry: LogEntry): void => {
  if (!logs.has(visitor) && logs.size >= MAX_VISITORS) {
    const oldest = logs.keys().next();
    if (!oldest.done) logs.delete(oldest.value);
  }
  const next = [...(logs.get(visitor) ?? []), entry].slice(-MAX_LOG_ENTRIES);
  logs.set(visitor, next);
  logChanges.notify(visitor);
};

const deployBatch = (region: RegionKey, lastBatch: number): RegionState => {
  const current = regionOf(region);
  const rIdx = REGIONS.indexOf(region);
  const revision = current.revision + 1;
  const lastVersion = `24.${revision}.0`;
  const services = current.services.map((r, i): ServiceRow =>
    i < lastBatch
      ? [r[0], r[1], lastVersion, commitHash(rIdx, i, revision), r[4], true]
      : r[5]
      ? [r[0], r[1], r[2], r[3], r[4], false]
      : r
  );
  const next = { region, revision, lastBatch, lastVersion, services };
  regions.set(region, next);
  return next;
};

const formatBytes = (n: number): string =>
  n === 0
    ? "0 bytes"
    : n < 1_024
    ? `${n} bytes`
    : `${Math.round(n / 1_024)} KB`;

const summaryText = (s: RegionState): string => {
  const count = SERVICE_COUNT.toLocaleString("en-US");
  const base = `${
    LABELS[s.region]
  }: release ${s.revision}, ${count} services, version ${s.lastVersion}`;
  return s.lastBatch > 0 ? `${base} (${s.lastBatch} updated).` : `${base}.`;
};

const panelId = id("matrix-panel");
const logRoute = route("/v/:visitor/log");
const deployFields = formFields({
  batch: { required: true, choices: BATCHES },
});

const logRow = ([seq, region, status, bytes, ms]: LogEntry) => (
  <tr key={seq}>
    <td>{LABELS[region]}</td>
    <td>
      <span class="badge" data-tone={status === 304 ? "info" : "success"}>
        {status}
      </span>
    </td>
    <td>
      <data value={String(bytes)}>{formatBytes(bytes)}</data>
    </td>
    <td>
      <data value={ms.toFixed(2)}>{ms.toFixed(2)} ms</data>
    </td>
  </tr>
);

const RequestLog = ({ entries }: { readonly entries: readonly LogEntry[] }) => (
  <div class="card stack" data-page-log>
    <h2 id="log-title">Recent requests</h2>
    {entries.length === 0
      ? <p>Waiting for the first request.</p>
      : (
        <div role="region" aria-labelledby="log-title" tabIndex={0}>
          <table data-size="sm">
            <thead>
              <tr>{LOG_COLS.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
            </thead>
            <tbody>{entries.map(logRow)}</tbody>
          </table>
        </div>
      )}
  </div>
);

const logRegion = (visitor: string): Region<readonly LogEntry[], never> => ({
  target: id("request-log"),
  href: logRoute.bind({ visitor }),
  source: watch(
    logChanges.on(visitor),
    () => Promise.resolve(ok(logs.get(visitor) ?? [])),
  ),
  view: (entries) => <RequestLog entries={entries} />,
  failed: () => <p role="alert">Recent requests are unavailable.</p>,
});

const serviceRow = ([code, name, ver, hash, count, updated]: ServiceRow) => (
  <tr key={code} id={`svc-${code}`}>
    <td>
      <code>{name}</code>
    </td>
    <td>{ver}</td>
    <td>
      <code>{hash}</code>
    </td>
    <td>
      <data value={String(count)}>{count} / {count}</data>
    </td>
    <td>
      <span class="badge" data-tone={updated ? "accent" : "success"}>
        {updated ? "Updated" : "Healthy"}
      </span>
    </td>
  </tr>
);

const regionTab = (visitor: string, active: RegionKey) => (key: RegionKey) => (
  <a
    key={key}
    id={`tab-${key}`}
    get={Matrix.bind({ visitor, region: key })}
    target={panelId}
    swap="innerMorph"
    sync={`${panelId}:replace`}
    pushUrl
    aria-current={key === active ? "page" : undefined}
  >
    {LABELS[key]}
  </a>
);

const MatrixPanel = ({ visitor, state, error }: MatrixProps) => {
  const chosen = BATCHES.find((b) => Number(b) === state.lastBatch) ?? "25";
  const label = LABELS[state.region];
  const pollUrl = Matrix.bind({ visitor, region: state.region });
  return (
    <div class="tabs" data-page-matrix>
      <nav aria-label="Regions">
        {REGIONS.map(regionTab(visitor, state.region))}
      </nav>
      <section class="stack" aria-label={label} data-page-panel>
        <div
          id={`poll-${state.region}`}
          hidden
          get={pollUrl}
          trigger="every 2s"
          target={panelId}
          swap="innerMorph"
          sync={`${panelId}:drop`}
        />
        <div class="cluster" data-page-bar>
          <p role="status">{summaryText(state)}</p>
          <form
            class="cluster"
            data-page-deploy
            post={Deploy.bind({ visitor, region: state.region })}
            target={panelId}
            swap="innerMorph"
            sync={`${panelId}:replace`}
            statusSwap={{ "422": "target:#deploy-error swap:innerHTML" }}
          >
            <label for="batch">Services to update</label>
            <select id="batch" {...deployFields.attrs.batch} data-size="sm">
              {BATCHES.map((b) => (
                <option key={b} value={b} selected={b === chosen}>
                  {b} services
                </option>
              ))}
            </select>
            <button
              id="deploy-button"
              type="submit"
              data-variant="primary"
              data-size="sm"
            >
              Deploy
            </button>
          </form>
        </div>
        <p id="deploy-error" role="alert" data-tone="danger" data-page-error>
          {error}
        </p>
        <div
          class="card"
          role="region"
          aria-label={`${label} services`}
          tabIndex={0}
          data-page-table
        >
          <table data-size="sm">
            <thead>
              <tr>{SVC_COLS.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
            </thead>
            <tbody>{state.services.map(serviceRow)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const STYLES = `
  [data-page-log] { --gap: var(--space-3); padding: var(--space-4); }
  [data-page-log] h2 { font-size: var(--font-size-h6); margin: 0; }
  [data-page-log] [role="region"], [data-page-table] { min-inline-size: 0; padding: 0; }
  [data-page-panel] { padding: var(--space-4); } [data-page-bar] { justify-content: space-between; }
  [data-page-deploy] label { margin: 0; } [data-page-deploy] select { inline-size: auto; }
  [data-page-error]:empty { display: none; } [data-page-table] { max-block-size: 28rem; overflow: auto; }
  [data-page-table] td, [data-page-log] td { font-variant-numeric: tabular-nums; white-space: nowrap; }
  [data-page-log] th:nth-child(n + 3), [data-page-table] th:nth-child(4) { text-align: end; }
`;

const Page = hsxPage((p: MatrixProps) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Release matrix</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Release matrix</h1>
          {place(
            logRegion(p.visitor),
            <RequestLog entries={logs.get(p.visitor) ?? []} />,
            true,
          )}
          <div
            id="matrix-panel"
            get={Matrix.bind({ visitor: p.visitor, region: p.state.region })}
            trigger="load"
            target="this"
            swap="innerMorph"
            sync="this:replace"
          >
            <MatrixPanel {...p} />
          </div>
        </main>
      </div>
    </body>
  </html>
));

const Matrix = hsxComponent("/v/:visitor/regions/:region", {
  handler: (_req, { visitor, region }) => ({
    visitor: validVisitor(visitor),
    state: regionOf(region),
  }),
  etag: ({ visitor, state }) => `${visitor}.${state.region}.${state.revision}`,
  render: (props) => <MatrixPanel {...props} />,
  native: (props) => Page.render(props),
});

const parseDeploy = async (
  req: Request,
  visitor: string,
  region: string,
): Promise<Result<MatrixProps, MatrixProps>> => {
  const checked = validVisitor(visitor);
  const current = regionOf(region);
  const body = await limitBody(req, 4_096).text();
  const parsed = deployFields.parse(new URLSearchParams(body));
  return parsed.ok
    ? ok({
      visitor: checked,
      state: deployBatch(current.region, Number(parsed.value.batch)),
    })
    : fail({
      visitor: checked,
      state: current,
      error: "Choose a valid service batch.",
    });
};

const Deploy = hsxComponent("/v/:visitor/regions/:region/deploy", {
  methods: ["POST"],
  handler: (req, { visitor, region }) => parseDeploy(req, visitor, region),
  status: (r) => r.ok ? 200 : 422,
  render: (r) =>
    r.ok ? <MatrixPanel {...r.value} /> : <span>{r.error.error}</span>,
  native: (r) =>
    r.ok
      ? Matrix.bind({ visitor: r.value.visitor, region: r.value.state.region })
      : Page.render(r.error, {
        status: 422,
        headers: { "Cache-Control": "no-store" },
      }),
});

const handleMatrix = async (req: Request): Promise<Response> => {
  const matched = Matrix.match(new URL(req.url).pathname);
  const started = performance.now();
  const res = await Matrix.handle(req);
  const ms = performance.now() - started;
  if (
    !matched || !isVisitorId(matched.visitor) || !isRegion(matched.region) ||
    (res.status !== 200 && res.status !== 304)
  ) return res;
  const body = res.body === null || req.method === "HEAD"
    ? null
    : new Uint8Array(await res.arrayBuffer());
  recordLog(matched.visitor, [
    ++nextLogSeq,
    matched.region,
    res.status,
    body?.byteLength ?? 0,
    ms,
  ]);
  return body === null
    ? res
    : new Response(body, { status: res.status, headers: res.headers });
};

const assets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });
const components = [
  { ...Matrix, handle: handleMatrix },
  Deploy,
  {
    ...logRoute,
    methods: ["GET"] as const,
    handle: async (req: Request) => {
      const visitor = logRoute.match(new URL(req.url).pathname)?.visitor ?? "";
      return isVisitorId(visitor)
        ? await serveRegion(req, logRegion(visitor))
        : new Response("Visitor not found", { status: 404 });
    },
  },
];

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/") {
    const v = url.searchParams.get("v") ?? "";
    if (isVisitorId(v)) {
      return Page.render({ visitor: v, state: regionOf("us-east") });
    }
    url.searchParams.set("v", `v${nextVisitorId++}`);
    return Response.redirect(url, 303);
  }
  return assets(req) ?? serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
