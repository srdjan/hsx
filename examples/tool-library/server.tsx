// @light-fp adapter -- example app
/**
 * Tool Library Example
 *
 * The page uses the four components in components.tsx: a dialog with a form, a
 * field, a stacked table, and a toast. The forms also work without JavaScript.
 */
import {
  event,
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  idName,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { Board, BOARD_STYLES, Drawing, type Tool, TOOLS } from "./board.tsx";
import { Dialog, Field, StackedTable, Toast } from "./components.tsx";

// The data.

type Loan = {
  readonly tool: Tool;
  readonly neighbor: string;
  readonly due: Temporal.PlainDate;
};

const today = () => Temporal.Now.plainDateISO();

let loans: readonly Loan[] = [
  { tool: TOOLS[0], neighbor: "Ana", due: today().subtract({ days: 3 }) },
  { tool: TOOLS[4], neighbor: "Ben", due: today().add({ days: 1 }) },
  { tool: TOOLS[6], neighbor: "Maja", due: today().add({ days: 9 }) },
];

const loanOf = (tool: Tool) => loans.find((loan) => loan.tool === tool);

const toolAt = (toolId: string): Tool => {
  const tool = TOOLS.find((tool) => tool.id === toolId);
  if (!tool) throw new HsxHttpError(404, "Tool not found");
  return tool;
};

// The page.

const home = route("/");
const library = id("library");
const toolMoved = event<{ readonly message: string }>("tool:moved");
const PERIODS = { "3": "3 days", "7": "1 week", "14": "2 weeks" };

const lend = formFields({
  neighbor: { required: true },
  days: { required: true, choices: ["3", "7", "14"] },
});

type Review = ReturnType<typeof lend.review>;

const the = (tool: Tool) => `the ${tool.name.toLowerCase()}`;

/** For example "3 days late", "tomorrow", or "in 9 days". */
const dueText = (due: Temporal.PlainDate) => {
  const { days } = today().until(due);
  return days < 0
    ? <span tone="danger">{-days} {days === -1 ? "day" : "days"} late</span>
    : new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
      days,
      "day",
    );
};

const LendFields = (
  { tool, review }: { readonly tool: Tool; readonly review?: Review },
) => {
  const fields = review?.ok === false ? review.error.fields : undefined;
  const picked = fields?.days.value ?? "7";
  return (
    <>
      <div data-page-peg>
        <Drawing tool={tool} />
      </div>
      <Field
        control={`${tool.id}-neighbor`}
        label="Neighbor"
        {...lend.attrs.neighbor}
        feedback={fields?.neighbor}
      />
      <fieldset class="choices">
        <legend>Back in</legend>
        {Object.entries(PERIODS).map(([days, label]) => (
          <label>
            <input
              type="radio"
              {...lend.attrs.days}
              value={days}
              checked={days === picked}
            />
            {label}
          </label>
        ))}
      </fieldset>
    </>
  );
};

const LOAN_COLUMNS = {
  Tool: ({ tool }: Loan) => (
    <span data-page-chip>
      <Drawing tool={tool} />
      <b>{tool.name}</b>
    </span>
  ),
  Neighbor: (loan: Loan) => loan.neighbor,
  Back: (loan: Loan) => (
    <time datetime={loan.due.toString()}>{dueText(loan.due)}</time>
  ),
};

/** The answer to each form. The focus goes to the place of the moved tool. */
const Library = ({ moved }: { readonly moved?: Tool }) => (
  <div id={idName(library)} class="stack">
    <Board
      title="Tool library"
      place={(tool) => {
        const loan = loanOf(tool);
        return loan
          ? (
            <div data-page-place="out" tabindex={-1} autoFocus={tool === moved}>
              <Drawing tool={tool} />
              <span data-page-label>
                <b>{tool.name}</b> <small>{dueText(loan.due)}</small>
              </span>
            </div>
          )
          : (
            <button
              type="button"
              data-page-place="in"
              aria-haspopup="dialog"
              aria-controls={`lend-${tool.id}`}
              commandfor={`lend-${tool.id}`}
              command="show-modal"
              autoFocus={tool === moved}
            >
              <Drawing tool={tool} />
              <span data-page-label>
                <b>{tool.name}</b> <small>Lend</small>
              </span>
            </button>
          );
      }}
    />
    <section class="card">
      <h2 id="loans">On loan</h2>
      {loans.length > 0
        ? (
          <StackedTable
            labelledby="loans"
            columns={LOAN_COLUMNS}
            rows={loans.toSorted((a, b) =>
              Temporal.PlainDate.compare(a.due, b.due)
            )}
            action={(loan) => (
              <form
                post={Return.bind({ tool: loan.tool.id })}
                target={library}
                swap="outerHTML"
              >
                <button
                  type="submit"
                  size="sm"
                  aria-label={`Return ${the(loan.tool)}`}
                >
                  Return
                </button>
              </form>
            )}
          />
        )
        : <p>Each tool is on the board.</p>}
    </section>
    {TOOLS.filter((tool) =>
      !loanOf(tool)
    ).map((tool) => (
      <Dialog
        name={id(`lend-${tool.id}`)}
        title={`Lend ${the(tool)}`}
        submit="Lend"
        post={Lend.bind({ tool: tool.id })}
        target={library}
      >
        <LendFields tool={tool} />
      </Dialog>
    ))}
  </div>
);

const announce = (message: string): HeadersInit => ({
  "HX-Trigger": JSON.stringify({ [toolMoved]: { message } }),
});

const Lend = hsxComponent("/tools/:tool/lend", {
  methods: ["POST"],
  async handler(req, params) {
    const tool = toolAt(params.tool);
    const review = lend.review(await req.formData(), {
      keep: ["neighbor", "days"],
      check: {
        neighbor: (text) => {
          const neighbor = text.trim();
          const other = loans.find((loan) =>
            loan.neighbor.toLowerCase() === neighbor.toLowerCase()
          );
          if (!neighbor) return "Enter a name.";
          if (loanOf(tool)) return "This tool is on loan.";
          if (other) return `${other.neighbor} has ${the(other.tool)}.`;
        },
      },
    });
    if (review.ok) {
      const { neighbor, days } = review.value;
      const due = today().add({ days: Number(days) });
      loans = [...loans, { tool, neighbor: neighbor.trim(), due }];
    }
    return { tool, review };
  },
  status: ({ review }) => review.ok ? 200 : 422,
  headers: ({ tool, review }) =>
    review.ok ? announce(`${tool.name} is on loan.`) : {},
  render: ({ tool, review }) =>
    review.ok
      ? <Library moved={tool} />
      : <LendFields tool={tool} review={review} />,
  native: ({ tool, review }) =>
    review.ok
      ? home.bind()
      : Page.render({ refused: { tool, review } }, { status: 422 }),
});

const Return = hsxComponent("/tools/:tool/return", {
  methods: ["POST"],
  handler(_req, params) {
    const tool = toolAt(params.tool);
    loans = loans.filter((loan) => loan.tool !== tool);
    return tool;
  },
  headers: (tool) => announce(`${tool.name} is on the board.`),
  render: (tool) => <Library moved={tool} />,
  native: () => home.bind(),
});

/** Without JavaScript, a refused form comes back as a page. */
const LendPage = (
  { tool, review }: { readonly tool: Tool; readonly review: Review },
) => (
  <form
    method="post"
    action={Lend.bind({ tool: tool.id })}
    class="card stack"
  >
    <h1>Lend {the(tool)}</h1>
    <LendFields tool={tool} review={review} />
    <div class="cluster">
      <button type="submit" variant="primary">Lend</button>
      <a href={home.bind()}>Cancel</a>
    </div>
  </form>
);

type PageProps = {
  readonly refused?: { readonly tool: Tool; readonly review: Review };
};

const Page = hsxPage(({ refused }: PageProps) => (
  <html lang="en">
    <head>
      <title>Tool library</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{BOARD_STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center" data-width="narrow">
          {refused ? <LendPage {...refused} /> : <Library />}
        </main>
      </div>
      <Toast name={id("moved")} on={toolMoved} />
    </body>
  </html>
));

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (home.match(pathname)) return Page.render({});
  return serveAssets(req) ??
    serveComponents([Lend, Return], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ hostname: "127.0.0.1" }, handler);
