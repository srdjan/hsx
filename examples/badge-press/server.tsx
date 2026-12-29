// @light-fp adapter -- example app
/**
 * Select Prepare badges. On line 2, change P-001 to P-002 and try again.
 * Open the job and reload it. Repeat with JavaScript off.
 */
import {
  formFields,
  hsxComponent,
  hsxPage,
  limitBody,
  type Renderable,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { fail, ok, type Result } from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const MAX_ROWS = 300;
const MAX_LENGTH = 24_000;
const PER_SHEET = 12;
const roles = ["Speaker", "Visitor", "Sponsor"];
const number = (n: number) => String(n).padStart(3, "0");
const sample = Array.from(
  { length: MAX_ROWS },
  (_, i) =>
    `P-${number(i === 1 ? 1 : i + 1)},Guest ${number(i + 1)},${
      roles[i % roles.length]
    }`,
).join("\n");

type Badge = {
  readonly code: string;
  readonly name: string;
  readonly role: string;
};
type Job = { readonly id: string; readonly badges: readonly Badge[] };
type Draft = { readonly roster: string; readonly error?: string };
const jobs = new Map<string, Job>();
const fields = formFields({ roster: { required: true } });
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "same-origin",
};

const readRoster = (roster: string): Result<readonly Badge[], string> => {
  if (roster.length > MAX_LENGTH) {
    return fail(`Use at most ${MAX_LENGTH} characters.`);
  }
  const lines = roster.replace(/\n$/, "").split("\n", MAX_ROWS + 1);
  if (lines.length > MAX_ROWS) return fail(`Use at most ${MAX_ROWS} lines.`);
  const badges: Badge[] = [];
  const used = new Set<string>();
  for (const [i, line] of lines.entries()) {
    const [code, name, role, extra] = line.split(",").map((part) =>
      part.trim()
    );
    if (
      !/^P-\d{3}$/.test(code) || !name || name.length > 60 ||
      !roles.includes(role) || extra !== undefined
    ) {
      return fail(
        `Check line ${
          i + 1
        }. Use a number, a name of up to 60 characters and a type.`,
      );
    }
    if (used.has(code)) {
      const next = `P-${number(i + 1)}`;
      const fix = lines.some((line) => line.split(",")[0].trim() === next)
        ? "Use a different number."
        : `Change it to ${next}.`;
      return fail(`Line ${i + 1} repeats ${code}. ${fix}`);
    }
    used.add(code);
    badges.push({ code, name, role });
  }
  return ok(badges);
};

const prepare = async (req: Request): Promise<Result<Job, Draft>> => {
  const type = req.headers.get("content-type")?.split(";")[0].trim()
    .toLowerCase();
  if (type !== "application/x-www-form-urlencoded") {
    return fail({ roster: "", error: "Submit the roster with this form." });
  }
  const body = await limitBody(req, 256 * 1024).text();
  const data = fields.parse(new URLSearchParams(body));
  if (!data.ok) return fail({ roster: "", error: "Enter one roster." });
  const roster = data.value.roster.replace(/\r\n?/g, "\n");
  const badges = readRoster(roster);
  if (!badges.ok) return fail({ roster, error: badges.error });

  const job = { id: crypto.randomUUID(), badges: badges.value };
  jobs.set(job.id, job);
  const oldest = jobs.keys().next();
  if (jobs.size > 20 && !oldest.done) jobs.delete(oldest.value);
  return ok(job);
};

const editor = ({ roster, error }: Draft): Renderable => (
  <form
    class="card stack"
    post={Prepare.bind()}
    target="this"
    swap="outerHTML"
    statusSwap={{ "422": "swap:outerHTML" }}
    disableElt="find button"
    data-page-editor
  >
    <label for="roster">Roster</label>
    <p id="format">
      Up to 300 lines. Enter the badge number, name and type (Speaker, Visitor
      or Sponsor).
    </p>
    {error && (
      <p role="alert" id="error" class="callout" data-tone="danger">{error}</p>
    )}
    <textarea
      {...fields.attrs.roster}
      id="roster"
      rows={10}
      maxLength={MAX_LENGTH}
      spellCheck="false"
      autoFocus={!!error}
      aria-invalid={error ? "true" : undefined}
      aria-describedby={error ? "format error" : "format"}
    >
      {roster.startsWith("\n") ? "\n" : ""}
      {roster}
    </textarea>
    <button type="submit" data-variant="primary">Prepare badges</button>
  </form>
);

const sheetCount = (job: Job) => Math.ceil(job.badges.length / PER_SHEET);

const summary = (job: Job) => (
  <div class="stack" role="status">
    <strong>
      {job.badges.length} {job.badges.length === 1 ? "badge" : "badges"} on{" "}
      {sheetCount(job)} {sheetCount(job) === 1 ? "sheet" : "sheets"}
    </strong>
    <div class="cluster">
      {roles.map((role) => {
        const count = job.badges.filter((badge) => badge.role === role).length;
        return (
          <span class="badge">
            {count} {role.toLowerCase()}
            {count === 1 ? "" : "s"}
          </span>
        );
      })}
    </div>
    <small>{jobs.size} saved {jobs.size === 1 ? "job" : "jobs"}</small>
  </div>
);

const sheets = (job: Job) => (
  <>
    <div class="cluster" data-page-summary>
      {summary(job)}
      <a href="/">New roster</a>
    </div>
    {Array.from(
      { length: sheetCount(job) },
      (_, i) => (
        <section class="stack" data-page-sheet>
          <h2>Sheet {i + 1}</h2>
          <div class="grid">
            {job.badges.slice(i * PER_SHEET, (i + 1) * PER_SHEET).map((
              badge,
            ) => (
              <article class="card stack" data-page-badge>
                <header>
                  <code>{badge.code}</code>
                  <span class="badge" data-tone="accent">{badge.role}</span>
                </header>
                <strong>{badge.name}</strong>
              </article>
            ))}
          </div>
        </section>
      ),
    )}
  </>
);

const STYLES = `
  [data-page-editor] {
    --gap: var(--space-3);
  }
  [data-page-editor] textarea {
    field-sizing: fixed;
    font-family: var(--font-family-mono);
    font-size: 1rem;
    inline-size: 100%;
  }
  [data-page-editor] button, [data-page-summary] a {
    min-block-size: 3rem;
  }
  [data-page-summary] {
    justify-content: space-between;
  }
  [data-page-sheet] .grid {
    --grid-min: 14rem;
    --gap: var(--space-3);
  }
  [data-page-sheet] h2 {
    font-size: var(--font-size-h5);
  }
  [data-page-badge] {
    border-block-start: var(--space-1) solid var(--color-primary-1);
    overflow-wrap: anywhere;
  }
  [data-page-badge] strong {
    font-size: var(--font-size-h5);
  }
  @media print {
    [data-page-heading], [data-page-summary] { display: none; }
    [data-page-sheet] { break-after: page; }
    [data-page-sheet] .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
`;

const Page = hsxPage(({ content }: { readonly content: Renderable }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Badge Press</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1 data-page-heading>Badge Press</h1>
          {content}
        </main>
      </div>
    </body>
  </html>
));

const Completed = hsxComponent("/jobs/:id", {
  handler: (_req, { id }) => jobs.get(id),
  status: (job) => job ? 200 : 404,
  headers,
  render: (job) => (
    <Page.Component
      content={job ? sheets(job) : (
        <p role="alert">
          Job not found. <a href="/">New roster</a>
        </p>
      )}
    />
  ),
});

const Prepare = hsxComponent("/jobs", {
  methods: ["POST"],
  handler: prepare,
  headers,
  status: (result) => result.ok ? 200 : 422,
  render: (result) =>
    result.ok
      ? (
        <div class="card cluster" data-page-summary>
          {summary(result.value)}
          <a
            href={Completed.bind({ id: result.value.id })}
            autoFocus
            data-variant="primary"
          >
            Open job
          </a>
        </div>
      )
      : editor(result.error),
  native: (result) =>
    result.ok
      ? Completed.bind({ id: result.value.id })
      : Page.render({ content: editor(result.error) }, {
        status: 422,
        headers,
      }),
});

const assets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    return Page.render({ content: editor({ roster: sample }) });
  }
  return assets(req) ?? serveComponents([Prepare, Completed], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
