// @light-fp adapter -- example app
/**
 * Import Desk Example
 *
 * An import of 5,000 rows that takes about 20 seconds. Some rows have an error.
 *
 * Click Import, and close the window. Open the page again: the import
 * continued. Open two windows, and click Stop in one of them: the two windows
 * show the same row. Click Continue: the import starts after the last row that
 * it wrote.
 *
 * The page works without JavaScript. Load it again to see the present state.
 */
import { hsxComponent, hsxPage, id, route, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  place,
  type Region,
  serveRegion,
  share,
  work,
  type WorkState,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The file, and the data. The data holds the position of the import.

const ROWS = 5000;
const BATCH_ROWS = 50;
const BATCH_MS = 200;

type Contact = { readonly name: string; readonly email: string };

/** A row of the file, from 1 to ROWS. Each 83rd row has a bad email. */
const fileRow = (row: number): Contact => ({
  name: `Contact ${row}`,
  email: `contact${row}${row % 83 === 0 ? "." : "@"}example.com`,
});

const contacts: Contact[] = [];
const badRows: number[] = [];
const rowsRead = (): number => contacts.length + badRows.length;

type Progress = {
  readonly rows: number;
  readonly written: number;
  readonly bad: number;
  readonly firstBad: readonly number[];
  readonly newest: readonly Contact[];
};

const progress = (): Progress => ({
  rows: rowsRead(),
  written: contacts.length,
  bad: badRows.length,
  firstBad: badRows.slice(0, 3),
  newest: contacts.slice(-5).reverse(),
});

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// The import. Two runs at the same time would write each batch twice.

const imports = work(async function* () {
  while (rowsRead() < ROWS) {
    const from = rowsRead();
    // The time to read one batch of the file.
    await pause(BATCH_MS);
    Array.from({ length: BATCH_ROWS }, (_, index) => from + index + 1)
      .forEach((row) => {
        const contact = fileRow(row);
        if (contact.email.includes("@")) contacts.push(contact);
        else badRows.push(row);
      });
    yield progress();
  }
});

const Start = hsxComponent("/start", {
  methods: ["POST"],
  handler: () => {
    // A complete import starts again with no contacts.
    if (rowsRead() === ROWS) {
      contacts.length = 0;
      badRows.length = 0;
    }
    imports.start();
    return {};
  },
  status: 204,
  render: () => null,
});

const Stop = hsxComponent("/stop", {
  methods: ["POST"],
  // The answer waits for the end of the batch, so the next page shows "Stopped".
  async handler(req) {
    imports.stop();
    for await (const state of imports.source()(req.signal)) {
      if (state.ok && state.value.status !== "stopping") break;
    }
    return {};
  },
  status: 204,
  render: () => null,
});

// The view. Each status has its own text and its own button.

const CONTROLS = {
  idle: { text: "No import has run.", label: "Import", to: Start },
  running: { text: "The import runs.", label: "Stop", to: Stop },
  stopping: { text: "The import stops.", label: "Stop", to: Stop },
  stopped: { text: "Stopped.", label: "Continue", to: Start },
  failed: { text: "The import failed.", label: "Continue", to: Start },
  done: { text: "The import is complete.", label: "Import again", to: Start },
} as const;

const count = (value: number): string => value.toLocaleString("en-US");

const deskRoute = route("/desk");

const desk = share((): Region<WorkState<Progress>, never> => ({
  target: id("desk"),
  href: deskRoute.bind(),
  source: imports.source(),
  // A run has no value before its first batch. The data has the position.
  view: ({ status, value = progress() }) => {
    const { text, label, to } = CONTROLS[status];
    return (
      <div class="stack">
        {/* Only this text is announced. It changes with the status. */}
        <div
          id="status"
          role="status"
          class="callout"
          tone={status === "failed" ? "danger" : "info"}
        >
          <p>{text}</p>
        </div>
        <div class="stack" data-page-bar>
          <label for="bar">Rows read</label>
          <progress id="bar" value={value.rows} max={ROWS} />
          <p id="rows">{count(value.rows)} of {count(ROWS)} rows</p>
        </div>
        {
          /*
          One button with one ID: the keyboard focus stays on it. A disabled
          button loses the focus, so the button only says that it is disabled.
        */
        }
        <form
          id="controls"
          method="post"
          action={to.bind().path}
          post={to.bind()}
        >
          <button
            id="action"
            type="submit"
            variant="primary"
            aria-disabled={status === "stopping" ? "true" : undefined}
          >
            {label}
          </button>
        </form>
        <p id="written">
          <strong>{count(value.written)}</strong> contacts
        </p>
        <p id="bad">
          <strong>{count(value.bad)}</strong> rows with an error
        </p>
        <ul id="first-bad" aria-label="First rows with an error">
          {value.firstBad.map((row) => (
            <li id={`bad-${row}`}>Row {count(row)}: the email has no @</li>
          ))}
        </ul>
        <h2>Newest contacts</h2>
        <ul id="newest" role="list" data-page-contacts>
          {value.newest.map(({ name, email }) => (
            <li class="cluster">
              <span>{name}</span>
              <small>{email}</small>
            </li>
          ))}
        </ul>
      </div>
    );
  },
  failed: () => <p role="alert">The import desk is not available.</p>,
}));

const STYLES = `
  [data-page-bar] {
    --gap: var(--space-2);
  }
  [data-page-bar] progress {
    inline-size: 100%;
  }
  [data-page-contacts] {
    min-block-size: 9rem;
  }
  [data-page-contacts] li {
    justify-content: space-between;
  }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Import desk</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Import desk</h1>
          {place(desk(), <p>Loading...</p>, "morph")}
        </main>
      </div>
    </body>
  </html>
));

const components = [
  Start,
  Stop,
  {
    ...deskRoute,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, desk()),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.stream();
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
