// @light-fp adapter -- example app
/**
 * Book seats for a show. Then check the old address. Both requests succeed,
 * but the booking without JavaScript takes seats from the wrong show.
 */
import {
  type BoundRoute,
  hsxComponent,
  hsxPage,
  id,
  limitBody,
  renderHtml,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { formRequests } from "@srdjan/hsx-lens/testing";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const shows = ["15", "19"] as const;
type Show = typeof shows[number];
type Seats = Readonly<Record<Show, number>>;
const versions = [
  "Correct",
  "Old address",
  "Renamed field",
  "Wrong show",
] as const;
type Version = typeof versions[number];
const headers = { "Cache-Control": "no-store" };
const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

const remaining = (seats: Seats) => (
  <div class="cluster" data-page-counts>
    {shows.map((show) => <span key={show}>{show}:00 · {seats[show]} left
    </span>)}
  </div>
);

const problem = (message: string) => (
  <div class="callout" tone="danger" role="alert">
    <p>{message}</p>
  </div>
);

const trial = async (request: Request, expected: number) => {
  const office = boxOffice();
  const { pathname, search } = new URL(request.url);
  const body = await request.clone().text();
  const { status } = await office.handler(request);
  const seats = office.seats();
  const passed = status === expected && seats["15"] === 3 && seats["19"] === 1;
  return {
    address: request.method + " " + pathname + search,
    body,
    status,
    seats,
    passed,
  };
};

type Trial = Awaited<ReturnType<typeof trial>>;
type PageState = {
  readonly bookingError?: string;
  readonly sample?: Version;
  readonly error?: string;
  readonly version?: Version;
  readonly checks?: readonly Trial[];
};

const results = (checks?: readonly Trial[]) =>
  checks?.map((result, index) => (
    <article class="stack" data-page-ticket>
      <h3>{index === 0 ? "With JavaScript" : "Without JavaScript"}</h3>
      <div class="cluster">
        <strong class="badge" tone={result.passed ? "success" : "danger"}>
          {result.passed ? "Passed" : "Failed"}
        </strong>
        HTTP {result.status}
      </div>
      <p>
        <code>{result.address}</code>
        <br />
        <code>{result.body}</code>
      </p>
      {remaining(result.seats)}
    </article>
  ));

const styles = `
  [data-page-office], [data-page-results] {
    display: grid; gap: var(--space-5); grid-template-columns: minmax(0, 1fr);
    align-items: start; overflow-wrap: anywhere;
  }
  [data-page-ticket] { border-block-start: 1px dashed var(--color-border-subtle); padding-block-start: var(--space-4); }
  [data-page-ticket] h3 { font-size: 1rem; line-height: 1.4; }
  [data-page-counts] { font-variant-numeric: tabular-nums; font-weight: bold; }
  [data-page-book], [data-page-check] { align-items: end; gap: var(--space-3); }
  [data-page-book] div, [data-page-check] div { flex: 1 1 8rem; min-inline-size: 0; }
  [data-page-office] { --control-height: 3rem; }
  @media (min-width: 42rem) {
    [data-page-results] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 62rem) {
    [data-page-office] { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  }
`;

export const boxOffice = () => {
  let seats: Seats = { "15": 3, "19": 3 };

  const Book = hsxComponent("/book/:show", {
    methods: ["POST"],
    headers,
    async handler(req, { show }) {
      if (show !== "15" && show !== "19") return "Choose a show.";
      const type = req.headers.get("content-type")?.split(";")[0].trim();
      if (type?.toLowerCase() !== "application/x-www-form-urlencoded") {
        return "Use the booking form.";
      }
      const form = new URLSearchParams(await limitBody(req, 256).text());
      // A booking without a seat count reserves one seat.
      const count = form.get("seats") ?? "1";
      if ((count !== "1" && count !== "2") || form.getAll("seats").length > 1) {
        return "Choose one or two seats.";
      }
      const left = seats[show] - Number(count);
      if (left < 0) return "There are not enough seats for this show.";
      seats = { ...seats, [show]: left };
      return undefined;
    },
    status: (error) => error ? 422 : 200,
    render: (error) => (
      <>
        {remaining(seats)}
        {error && problem(error)}
      </>
    ),
    native: (bookingError): Response | BoundRoute =>
      bookingError
        ? Page.render({ bookingError }, { status: 422, headers })
        : route("/").bind(),
  });

  const booking = (show: Show, version: Version = "Correct") => (
    <form
      class="cluster"
      data-page-book
      aria-label={`Book for ${show}:00`}
      post={Book.bind({ show: version === "Wrong show" ? "15" : show })}
      method="post"
      action={version === "Old address"
        ? Book.bind({ show: "15" }).path
        : undefined}
      target={id("remaining")}
      statusSwap={{ "422": "swap:innerHTML" }}
    >
      <div>
        <label for={`seats-${show}`}>Seats at {show}:00</label>
        <select
          id={`seats-${show}`}
          name={version === "Renamed field" ? "tickets" : "seats"}
        >
          <option value="1">1 seat</option>
          <option value="2">2 seats</option>
        </select>
      </div>
      <button id={`book-${show}`} type="submit" variant="primary">
        Book
      </button>
    </form>
  );

  const Check = hsxComponent("/check", {
    headers,
    async handler(req): Promise<PageState> {
      const url = new URL(req.url);
      const [choice, extra] = url.searchParams.getAll("version");
      const version = versions.find((v) => v === choice && extra === undefined);
      if (!version) return { error: "Choose a version." };
      const html = renderHtml(<Page.Component sample={version} />);
      const pair = formRequests(new URL("/", url), html, "#book-19", {
        "seats-19": "2",
      });
      if (!pair.ok) return { error: pair.error.detail };
      return {
        version,
        checks: await Promise.all([
          trial(pair.value.htmx, 200),
          trial(pair.value.native, 303),
        ]),
      };
    },
    render: ({ checks, error }) => error ? problem(error) : results(checks),
    native: (state): Response => Page.render(state, { headers }),
  });

  const Page = hsxPage((
    { bookingError, sample, error, version, checks }: PageState,
  ) => (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Box office</title>
        <link rel="stylesheet" href={HSX_STYLES_HREF} />
        <style>{styles}</style>
      </head>
      <body>
        <div class="shell">
          <main class="center stack">
            <h1>Box office</h1>
            <div data-page-office>
              <section class="card stack">
                <h2>Book seats</h2>
                <div id="remaining" role="status">
                  {remaining(seats)}
                  {bookingError && problem(bookingError)}
                </div>
                {booking("15")}
                {booking("19", sample)}
              </section>
              <section class="card stack">
                <h2 id="check">Form check</h2>
                <p>
                  Test a booking for 2 seats at 19:00. Each test starts with 3
                  seats per show. Your seats stay the same.
                </p>
                <form
                  class="cluster"
                  aria-labelledby="check"
                  data-page-check
                  get={Check.bind()}
                  target={id("results")}
                >
                  <div>
                    <label for="version">Version</label>
                    <select id="version" name="version">
                      {versions.map((v) => (
                        <option selected={v === version}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <button id="run-check" type="submit">Run check</button>
                </form>
                <div id="results" data-page-results role="status">
                  {error ? problem(error) : results(checks)}
                </div>
              </section>
            </div>
          </main>
        </div>
      </body>
    </html>
  ));

  const handler = (req: Request): Response | Promise<Response> => {
    const { pathname } = new URL(req.url);
    if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
    if (pathname === "/") return Page.render({}, { headers });
    return serveAssets(req) ??
      serveComponents([Book, Check], req) ??
      new Response("Not found", { status: 404 });
  };
  return { handler, seats: () => seats };
};

export const { handler } = boxOffice();
if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
