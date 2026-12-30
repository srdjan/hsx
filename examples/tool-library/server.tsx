// @light-fp adapter -- example app
/**
 * Tool Library Example
 *
 * The page uses the four components in components.tsx: a dialog with a form, a
 * field, a stacked table, and a toast. The form also works without JavaScript.
 */
import {
  event,
  formFields,
  hsxComponent,
  hsxPage,
  id,
  idName,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { Dialog, Field, StackedTable, Toast } from "./components.tsx";

const TOOLS = ["Ladder", "Drill", "Hedge trimmer"] as const;

type Loan = {
  readonly tool: string;
  readonly neighbor: string;
  readonly since: Temporal.PlainDate;
};

let loans: readonly Loan[] = [
  {
    tool: "Ladder",
    neighbor: "Ana",
    since: Temporal.PlainDate.from("2026-12-12"),
  },
  {
    tool: "Drill",
    neighbor: "Ben",
    since: Temporal.PlainDate.from("2026-12-20"),
  },
];

const hasTool = (neighbor: string): boolean =>
  loans.some((loan) => loan.neighbor.toLowerCase() === neighbor.toLowerCase());

const home = route("/");
const loansRegion = id("loans");
const lendDialog = id("lend");
const toolLent = event<{ readonly message: string }>("tool:lent");

const lend = formFields({
  tool: { required: true, choices: TOOLS },
  neighbor: { required: true },
});

type Review = ReturnType<typeof lend.review>;

const LendFields = ({ review }: { readonly review?: Review }) => {
  const fields = review?.ok === false ? review.error.fields : undefined;
  return (
    <>
      <Field
        label="Tool"
        options={TOOLS}
        {...lend.attrs.tool}
        feedback={fields?.tool}
      />
      <Field
        label="Neighbor"
        {...lend.attrs.neighbor}
        feedback={fields?.neighbor}
      />
    </>
  );
};

const LOAN_COLUMNS = {
  Tool: (loan: Loan) => <b>{loan.tool}</b>,
  Neighbor: (loan: Loan) => loan.neighbor,
  Since: (loan: Loan) => (
    <time datetime={loan.since.toString()}>
      {loan.since.toLocaleString("en", { day: "numeric", month: "short" })}
    </time>
  ),
};

/** After a loan, the focus goes from the closed dialog to its button. */
const Loans = ({ lent }: { readonly lent?: boolean }) => (
  <section id={idName(loansRegion)} class="card stack">
    <header>
      <h2 id="loans-title">Loans</h2>
      <button
        type="button"
        variant="primary"
        aria-haspopup="dialog"
        commandfor={lendDialog}
        command="show-modal"
        autoFocus={lent}
      >
        Lend a tool
      </button>
    </header>
    <StackedTable
      labelledby="loans-title"
      columns={LOAN_COLUMNS}
      rows={loans}
    />
    <Dialog
      name={lendDialog}
      title="Lend a tool"
      submit="Lend"
      post={Lend.bind()}
      target={loansRegion}
    >
      <LendFields />
    </Dialog>
  </section>
);

const Lend = hsxComponent("/loans", {
  methods: ["POST"],
  async handler(req) {
    const review = lend.review(await req.formData(), {
      keep: ["tool", "neighbor"],
      check: {
        neighbor: (neighbor) => {
          if (!neighbor.trim()) return "Enter a name.";
          if (hasTool(neighbor.trim())) return "This neighbor has a tool.";
        },
      },
    });
    if (review.ok) {
      const { tool, neighbor } = review.value;
      loans = [...loans, {
        tool,
        neighbor: neighbor.trim(),
        since: Temporal.Now.plainDateISO(),
      }];
    }
    return review;
  },
  status: (review) => review.ok ? 200 : 422,
  headers: (review): HeadersInit =>
    review.ok
      ? {
        "HX-Trigger": JSON.stringify({
          [toolLent]: { message: `${review.value.tool} is on loan.` },
        }),
      }
      : {},
  render: (review) =>
    review.ok ? <Loans lent /> : <LendFields review={review} />,
  native: (review) =>
    review.ok ? home.bind() : Page.render({ review }, { status: 422 }),
});

/** Without JavaScript, a refused form comes back as a page. */
const LendPage = ({ review }: { readonly review: Review }) => (
  <form method="post" action={Lend.bind()} class="card stack">
    <h2>Lend a tool</h2>
    <LendFields review={review} />
    <div class="cluster">
      <button type="submit" variant="primary">Lend</button>
      <a href={home.bind()}>Cancel</a>
    </div>
  </form>
);

const Page = hsxPage(({ review }: { readonly review?: Review }) => (
  <html lang="en">
    <head>
      <title>Tool library</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Tool library</h1>
          {review ? <LendPage review={review} /> : <Loans />}
        </main>
      </div>
      <Toast name={id("lent")} on={toolLent} />
    </body>
  </html>
));

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (home.match(pathname)) return Page.render({});
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents([Lend], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ hostname: "127.0.0.1" }, handler);
