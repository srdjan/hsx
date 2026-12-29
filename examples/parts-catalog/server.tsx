// @light-fp adapter -- example app
/**
 * Parts Catalog Example
 *
 * A list of parts with live stock, and one page for each part. Filter the
 * list, press "Load more" two times, type in the filter, and open a part near
 * the end. Take one from the stock, and go back with the browser: the list has
 * its rows, its position, your text, the focus, and the present stock. Then
 * press "Next part" ten times: each page loads, and the line "Open streams"
 * stays at 1, because a page that nobody sees closes its stream.
 */
import {
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  type Renderable,
  route,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  changes,
  ok,
  place,
  type Region,
  serveRegion,
  type Source,
  watch,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data. The number of parts is fixed, and only the stock changes.

const PART_COUNT = 360;
const STEP = 30;
const MAX_FILTER = 40;
const KINDS = ["Bolt", "Nut", "Washer"] as const;
const SIZES = [3, 4, 5, 6, 8, 10, 12, 16] as const;
const FINISHES = ["zinc", "black", "steel", "brass", "nylon"] as const;

type Part = {
  readonly number: number;
  readonly name: string;
  readonly bin: string;
};
type Row = Part & { readonly stock: number };
type List = {
  readonly rows: readonly Row[];
  readonly total: number;
  readonly streams: number;
};

const parts: readonly Part[] = Array.from({ length: PART_COUNT }, (_, at) => ({
  number: at + 1,
  name: `P-${String(at + 1).padStart(3, "0")} ${KINDS[at % 3]} M${
    SIZES[Math.floor(at / 3) % 8]
  } ${FINISHES[Math.floor(at / 24) % 5]}`,
  bin: `${"ABCDEF"[at % 6]}-${1 + (at % 24)}`,
}));
const stock = new Map(parts.map(({ number }) => [number, 5 + number * 7 % 40]));
const stockChanges = changes();

/** One entry for each open live stream. */
const streams = new Set<AbortSignal>();

const findPart = (text: string): Part | undefined =>
  /^[1-9]\d{0,2}$/.test(text) ? parts[Number(text) - 1] : undefined;

const withStock = (part: Part): Row => ({
  ...part,
  stock: stock.get(part.number) ?? 0,
});

const readList = (filter: string, limit: number): List => {
  const found = parts.filter(({ name }) => name.toLowerCase().includes(filter));
  return {
    rows: found.slice(0, limit).map(withStock),
    total: found.length,
    streams: streams.size,
  };
};

const readFilter = (text: string | null): string =>
  (text ?? "").trim().toLowerCase().slice(0, MAX_FILTER);

/** A multiple of the step, from one step to all parts. */
const readLimit = (text: string | null): number => {
  const steps = Math.ceil(Number(text) / STEP);
  return STEP * Math.min(Math.max(steps || 1, 1), PART_COUNT / STEP);
};

const counted = <T,>(source: Source<T>): Source<T> =>
  async function* (signal) {
    streams.add(signal);
    stockChanges.notify();
    try {
      yield* source(signal);
    } finally {
      streams.delete(signal);
      stockChanges.notify();
    }
  };

/** Counts a live stream, but not the read of a fragment. */
const serveCounted = <T,>(
  req: Request,
  region: Region<T, never>,
): Promise<Response> =>
  serveRegion(
    req,
    req.headers.get("accept")?.includes("text/event-stream")
      ? { ...region, source: counted(region.source) }
      : region,
  );

// The addresses

const partRoute = route("/parts/:number");
const stockRoute = route("/parts/:number/stock");
const rowsRoute = route("/rows/:limit");
const filteredRoute = route("/rows/:limit/:filter");

const listPath = (filter: string, limit: number): string =>
  `/?${new URLSearchParams({ q: filter, rows: String(limit) })}`;

// The regions. Each page has one, so each visible page has one stream.

const StreamCount = ({ count }: { readonly count: number }) => (
  <p role="status" data-page-streams>
    Open streams on the server: <data value={String(count)}>{count}</data>
  </p>
);

const listId = id("list");

const list = (filter: string, limit: number): Region<List, never> => ({
  target: listId,
  href: filter
    ? filteredRoute.bind({ limit, filter })
    : rowsRoute.bind({ limit }),
  source: watch(
    stockChanges.on(),
    () => Promise.resolve(ok(readList(filter, limit))),
  ),
  view: ({ rows, total, streams }) => (
    <div class="stack">
      <StreamCount count={streams} />
      <p>{rows.length} of {total} parts</p>
      <ul role="list" data-page-rows>
        {rows.map(({ number, name, bin, stock }) => (
          <li id={`row-${number}`}>
            <a
              id={`part-${number}`}
              href={partRoute.bind({ number }).path}
              prefetch="tap"
            >
              {name}
            </a>
            <span>Bin {bin}</span>
            <span class="badge" data-tone={stock ? "success" : "danger"}>
              {stock} in stock
            </span>
          </li>
        ))}
      </ul>
      {/* After the last rows, the link stays, so its focus stays. */}
      {rows.length < total
        ? (
          <a
            id="more"
            data-variant="secondary"
            href={listPath(filter, limit + STEP)}
            get={listPath(filter, limit + STEP)}
            target={listId}
            select={listId}
            swap="outerMorph"
            replaceUrl
          >
            Load more
          </a>
        )
        : limit > STEP && <a id="more" href="#q">Go to the filter</a>}
    </div>
  ),
  failed: () => <p role="alert">The list is not available.</p>,
});

type PartState = Row & { readonly streams: number };

const partStock = (part: Part): Region<PartState, never> => ({
  target: id("stock"),
  href: stockRoute.bind({ number: part.number }),
  source: watch(
    stockChanges.on(),
    () => Promise.resolve(ok({ ...withStock(part), streams: streams.size })),
  ),
  view: ({ number, stock, streams }) => (
    <div class="stack">
      <StreamCount count={streams} />
      <p data-page-stock>
        <data id="count" value={String(stock)}>{stock}</data> in stock
      </p>
      <form
        method="post"
        action={Take.bind({ number }).path}
        post={Take.bind({ number })}
      >
        {/* A disabled button loses the focus. */}
        <button
          id="take"
          type={stock ? "submit" : "button"}
          aria-disabled={stock ? undefined : "true"}
        >
          Take one
        </button>
      </form>
    </div>
  ),
  failed: () => <p role="alert">The stock is not available.</p>,
});

/** The live region shows the result, so the answer to HTMX is empty. */
const Take = hsxComponent("/parts/:number/take", {
  methods: ["POST"],
  status: 204,
  handler(_req, { number }) {
    const part = findPart(number);
    if (!part) throw new HsxHttpError(404, "Part not found");
    const left = stock.get(part.number) ?? 0;
    if (left === 0) throw new HsxHttpError(409, "No stock");
    stock.set(part.number, left - 1);
    stockChanges.notify();
    return part;
  },
  render: () => null,
  native: ({ number }) => partRoute.bind({ number }),
});

// The pages

const STYLES = `
  [data-page-filter] input {
    flex: 1 1 10rem;
    inline-size: auto;
  }
  [data-page-rows] {
    padding: 0;
  }
  [data-page-rows] li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-block-size: 3rem;
    border-block-end: 1px solid var(--color-border-subtle);
    padding-block: var(--space-2);
  }
  [data-page-rows] a {
    flex: 1 1 14rem;
  }
  [data-page-streams] {
    color: var(--color-text-secondary);
  }
  [data-page-stock] {
    font-size: var(--font-size-xl);
  }
`;

type PageProps = { readonly title: string; readonly children: Renderable };

const Page = hsxPage(({ title, children }: PageProps) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">{children}</main>
      </div>
    </body>
  </html>
));

const ListBody = (
  { filter, limit }: { readonly filter: string; readonly limit: number },
) => (
  <>
    <h1>Parts</h1>
    <form
      class="cluster"
      role="search"
      method="get"
      action="/"
      data-page-filter
    >
      <label for="q">Filter</label>
      <input
        id="q"
        name="q"
        type="search"
        value={filter}
        maxLength={MAX_FILTER}
      />
      <button type="submit">Filter</button>
    </form>
    {place(list(filter, limit), <p>Loading...</p>, "morph")}
  </>
);

const PartBody = ({ part }: { readonly part: Part }) => (
  <>
    <h1>{part.name}</h1>
    <p>Bin {part.bin}</p>
    {place(partStock(part), <p>Loading...</p>, "morph")}
    <nav class="cluster" aria-label="Parts">
      <a href="/" prefetch>All parts</a>
      <a
        id="next"
        href={partRoute.bind({ number: part.number % PART_COUNT + 1 }).path}
        prefetch
      >
        Next part
      </a>
    </nav>
  </>
);

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname, searchParams } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    const filter = readFilter(searchParams.get("q"));
    const limit = readLimit(searchParams.get("rows"));
    return Page.stream({
      title: "Parts",
      children: <ListBody filter={filter} limit={limit} />,
    });
  }
  const asset = serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles });
  if (asset) return asset;
  if (Take.match(pathname)) return Take.handle(req);
  if (req.method !== "GET") return new Response(null, { status: 405 });

  const rows = filteredRoute.match(pathname) ??
    { ...rowsRoute.match(pathname), filter: "" };
  if (rows.limit) {
    return serveCounted(
      req,
      list(readFilter(rows.filter), readLimit(rows.limit)),
    );
  }
  const part = findPart(
    (stockRoute.match(pathname) ?? partRoute.match(pathname))?.number ?? "",
  );
  if (!part) return new Response("Not found", { status: 404 });
  return partRoute.match(pathname)
    ? Page.stream({ title: part.name, children: <PartBody part={part} /> })
    : serveCounted(req, partStock(part));
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
