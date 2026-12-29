// @light-fp adapter -- example app
/**
 * Start the race and follow runner 17 at the line for eighth place. Open a
 * second window with the other update rate. Both show the same race, and they
 * end with the same result.
 */
import { hsxComponent, hsxPage, id, route, serveComponents } from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  changes,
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

// Recorded times in hundredths of a second, in bib order.
const times = [
  [1256, 1158, 1172, 1322, 1201, 1163, 1286, 1250, 1198, 1212],
  [1178, 1364, 1211, 1183, 1233, 1148, 1200, 1245, 1248, 1231],
  [1205, 1316, 1359, 1311, 1219, 1239, 1282, 1221, 1317, 1266],
  [1225, 1213, 1335, 1247, 1238, 1235, 1305, 1246, 1209, 1264],
  [1284, 1251, 1291, 1234, 1204, 1355, 1259, 1228, 1277, 1197],
].flat();

const RATES = {
  quarter: { name: "4 updates a second", minIntervalMs: 250 },
  every: { name: "Each finish", minIntervalMs: 0 },
} as const;
type Rate = keyof typeof RATES;
const rateOf = (text: string | null): Rate =>
  text === "every" ? "every" : "quarter";

// One race for all viewers. `updates` counts the reads for each rate.
const finishes = changes();
let race = 0;
let finished = 0;
let updates: Record<Rate, number> = { quarter: 0, every: 0 };

const start = (): void => {
  if (race > 0 && finished < times.length) return;
  race++;
  finished = 0;
  updates = { quarter: 0, every: 0 };
  const clock = setInterval(() => {
    finished++;
    if (finished === times.length) clearInterval(clock);
    finishes.notify();
  }, 100);
};

type Standings = {
  readonly race: number;
  readonly finished: number;
  readonly updates: number;
};
const standings = (rate: Rate): Standings => ({
  race,
  finished,
  updates: updates[rate],
});

const home = route("/");
const homeOf = (rate: Rate) => `${home.bind().path}?rate=${rate}`;

const Start = hsxComponent("/start", {
  methods: ["POST"],
  handler: start,
  status: 204,
  render: () => null,
});

const Board = ({ race, finished, updates }: Standings) => {
  const rows = times.slice(0, finished)
    .map((time, index) => ({ bib: index + 1, time }))
    .toSorted((a, b) => a.time - b.time);
  const rank = rows.findIndex(({ bib }) => bib === 17) + 1;
  return (
    <div class="stack" data-page-results>
      <dl class="cluster" data-page-counts>
        <div>
          <dt>Finishes</dt>
          <dd id="finishes">{finished}</dd>
        </div>
        <div>
          <dt>Updates</dt>
          <dd id="updates">{updates}</dd>
        </div>
      </dl>
      <p role="status">
        {race === 0
          ? "The race did not start."
          : rank === 0
          ? "Runner 17 is on the track."
          : `Runner 17 is ${rank}th${
            finished === times.length ? " in the final result" : ""
          }.`}
      </p>
      <table data-size="sm">
        <caption>The first eight qualify</caption>
        <thead>
          <tr>
            <th scope="col">Rank</th>
            <th scope="col">Runner</th>
            <th scope="col">Time (s)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ bib, time }, index) => (
            <tr
              id={`bib-${bib}`}
              data-page-line={index === 7 || undefined}
              data-page-watch={bib === 17 || undefined}
            >
              <td>{index + 1}</td>
              <th scope="row">
                {bib} {bib === 17 && <span aria-hidden="true">◀</span>}
              </th>
              <td>{(time / 100).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const standingsRoute = route("/standings/:rate");
const results = share((rate: Rate): Region<Standings, never> => ({
  target: id("standings"),
  href: standingsRoute.bind({ rate }),
  source: watch(finishes.on(), () => {
    if (finished > 0) updates[rate]++;
    return Promise.resolve(ok(standings(rate)));
  }, RATES[rate]),
  // The page can be newer than the last shared state.
  revision: ({ race, finished }) => race * 1000 + finished,
  view: Board,
  failed: () => <p role="alert">No standings.</p>,
}));

const STYLES = `
  [data-page-race] {
    max-inline-size: 38rem;
    --gap: var(--space-3);
    font-variant-numeric: tabular-nums;
  }
  [data-page-race] header { justify-content: space-between; }
  [data-page-counts] {
    gap: var(--space-5);
    padding-block: var(--space-3);
    border-block-start: 1px solid var(--color-border-subtle);
  }
  [data-page-counts] div { flex: 1; }
  [data-page-counts] dd { margin: 0; font-size: 2rem; font-weight: bold; }
  [data-page-race] [aria-current] { font-weight: bold; text-decoration: none; }
  [data-page-results] caption { text-align: start; font-weight: bold; }
  [data-page-results] :is(th, td):last-child { text-align: end; }
  [data-page-results] [data-page-line] {
    border-block-end: 3px solid var(--color-primary-1);
  }
  [data-page-watch] {
    background: var(--tint-primary-light-1, var(--color-primary-light-1));
    color: var(--ink-primary-dark-1, var(--color-primary-dark-1));
    font-weight: bold;
  }
`;

const Page = hsxPage(({ rate }: { readonly rate: Rate }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Final eight</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-page-race>
          <header class="cluster">
            <h1>Final eight</h1>
            <form post={Start.bind()}>
              <button type="submit" data-variant="primary">Start race</button>
            </form>
          </header>
          <nav class="cluster" aria-label="Update rate">
            {(["quarter", "every"] as const).map((each) => (
              <a
                href={homeOf(each)}
                aria-current={each === rate ? "page" : undefined}
              >
                {RATES[each].name}
              </a>
            ))}
          </nav>
          {place(results(rate), <Board {...standings(rate)} />, "morph")}
        </main>
      </div>
    </body>
  </html>
));

const LiveStandings = {
  ...standingsRoute,
  methods: ["GET"] as const,
  handle: (req: Request) => {
    const rate = standingsRoute.match(new URL(req.url).pathname)?.rate ?? null;
    return serveRegion(req, results(rateOf(rate)));
  },
};

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname, searchParams } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    return Page.render({ rate: rateOf(searchParams.get("rate")) }, {
      headers: { "Cache-Control": "no-store" },
    });
  }
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents([Start, LiveStandings], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
