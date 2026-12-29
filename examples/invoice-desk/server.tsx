// @light-fp adapter -- example app
/**
 * Add two lines. Enter a word for the last quantity. Remove the middle
 * line and send the invoice. Correct the quantity and check the total.
 * All visitors share the last ten invoices.
 */
import {
  type FieldFeedback,
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  idName,
  limitBody,
  type Renderable,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import { toRequest } from "@srdjan/hsx-agent/registry";
import { createMcpHandler } from "@srdjan/hsx-mcp";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const max = 20;
const invoice = formFields({
  customer: { required: true },
  lines: {
    rows: {
      text: { required: true },
      quantity: { required: true, description: "1 to 9999" },
      price: {
        required: true,
        description: "Unit price in dollars, such as 12.50",
      },
    },
    max,
  },
});

type Entry = string | FieldFeedback;
type Line = {
  readonly key: string;
  readonly text: Entry;
  readonly quantity: Entry;
  readonly price: Entry;
};
type Draft = {
  readonly customer: Entry;
  readonly lines: readonly Line[];
  readonly focus?: string;
  readonly sent?: true;
  readonly error?: string;
  readonly message?: string;
};

/** "12.5" gives 1250. */
const centsOf = (text: string): number | undefined => {
  const [match, whole, part = ""] = /^(\d{1,6})(?:\.(\d\d?))?$/.exec(text) ??
    [];
  return match === undefined
    ? undefined
    : Number(whole) * 100 + Number(part.padEnd(2, "0"));
};
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const history: string[] = [];
const blank = (): Line => ({
  key: crypto.randomUUID(),
  text: "",
  quantity: "",
  price: "",
});
const start = (): Draft => ({ customer: "", lines: [blank()] });
const confirmed = (): Draft => ({
  ...start(),
  sent: true,
  message: "Invoice sent.",
  focus: "customer",
});
const invalid = (): Draft => ({
  ...start(),
  error: "Check the invoice and try again.",
  focus: "customer",
});
const labelText = (value: string) =>
  value.trim() && value.length <= 100
    ? undefined
    : "Enter 1 to 100 characters.";

function submit(form: FormData): Draft {
  const actions = form.getAll("edit");
  if (actions.length > 1) return invalid();
  const action = actions[0];
  form.delete("edit");
  const sent = invoice.review(form, {
    keep: ["customer", "lines"],
    check: {
      customer: labelText,
      lines: {
        text: labelText,
        quantity: (v) =>
          /^[1-9]\d{0,3}$/.test(v) ? undefined : "Enter 1 to 9999.",
        price: (v) =>
          centsOf(v) === undefined ? "Enter a price such as 12.50." : undefined,
      },
    },
  });
  if (!sent.ok && sent.error.unexpected) return invalid();
  const draft = sent.ok ? sent.value : {
    customer: sent.error.fields.customer,
    lines: sent.error.fields.lines.map(({ key, fields }) => ({
      key,
      ...fields,
    })),
  };
  const { lines } = draft;
  if (!lines.length) return invalid();
  if (action === "add" && lines.length < max) {
    const line = blank();
    return {
      ...draft,
      lines: [...lines, line],
      focus: invoice.attrs.lines(line.key).text.name,
      message: "Line added.",
    };
  }
  if (action !== undefined) {
    const index = lines.findIndex(({ key }) => action === `remove:${key}`);
    if (index < 0 || lines.length === 1) return invalid();
    const next = lines[index + 1] ?? lines[index - 1];
    return {
      ...draft,
      lines: lines.filter(({ key }) => action !== `remove:${key}`),
      focus: invoice.attrs.lines(next.key).text.name,
      message: "Line removed.",
    };
  }
  if (!sent.ok) return { ...draft, error: "Check the marked fields." };

  const total = sent.value.lines.reduce(
    (sum, line) => sum + Number(line.quantity) * (centsOf(line.price) ?? 0),
    0,
  );
  const count = lines.length === 1 ? "1 line" : `${lines.length} lines`;
  history.unshift(
    `${sent.value.customer} · ${count} · ${dollars.format(total / 100)}`,
  );
  history.splice(10);
  return confirmed();
}

const deskId = id("desk");

function desk(draft: Draft): Renderable {
  const input = (
    label: string,
    attrs: { readonly name: string; readonly required: boolean },
    entry: Entry,
    inputMode: "text" | "numeric" | "decimal" = "text",
  ) => {
    const field = typeof entry === "string" ? undefined : entry;
    const value = typeof entry === "string" ? entry : entry.value ?? "";
    const issue = field?.issue;
    const show = draft.error || issue?.tag === "invalid";
    const message = id(`${attrs.name}-error`);
    const feedback = show ? field?.attrs(message) : undefined;
    return (
      <div>
        <label for={attrs.name}>{label}</label>
        <input
          {...attrs}
          id={attrs.name}
          value={value}
          inputMode={inputMode}
          {...feedback}
          autoFocus={draft.focus
            ? draft.focus === attrs.name
            : feedback?.autoFocus}
        />
        {show && issue && (
          <small id={idName(message)} data-tone="danger">
            {issue.tag === "invalid" ? issue.message : "Enter a value."}
          </small>
        )}
      </div>
    );
  };
  return (
    <div id={idName(deskId)} class="grid" data-page-desk>
      <form
        class="card stack"
        post={Send.bind()}
        target={deskId}
        swap="outerHTML"
        statusSwap={{ "422": "swap:outerHTML" }}
      >
        <header class="cluster" data-page-heading>
          <h1>Invoice desk</h1>
          <button type="submit" data-variant="primary">Send invoice</button>
        </header>
        {draft.error && <p role="alert">{draft.error}</p>}
        {draft.message && <p role="status">{draft.message}</p>}
        {input("Customer", invoice.attrs.customer, draft.customer)}
        {draft.lines.map((line, index) => {
          const attrs = invoice.attrs.lines(line.key);
          return (
            <fieldset key={line.key} class="stack" data-page-line>
              <legend>Line {index + 1}</legend>
              {input("Description", attrs.text, line.text)}
              <div class="grid" data-page-amounts>
                {input("Quantity", attrs.quantity, line.quantity, "numeric")}
                {input("Price in dollars", attrs.price, line.price, "decimal")}
              </div>
              {draft.lines.length > 1 && (
                <button
                  type="submit"
                  name="edit"
                  value={`remove:${line.key}`}
                  formNoValidate
                >
                  Remove
                </button>
              )}
            </fieldset>
          );
        })}
        <button
          type="submit"
          name="edit"
          value="add"
          formNoValidate
          disabled={draft.lines.length >= max}
        >
          Add a line
        </button>
      </form>
      <section class="card stack" aria-labelledby="sent">
        <h2 id="sent">Sent invoices</h2>
        <ul role="list" class="stack">
          {history.map((item, i) => <li key={i}>{item}</li>)}
        </ul>
      </section>
    </div>
  );
}

const Page = hsxPage((draft: Draft) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Invoice desk</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>
        {`
        [data-page-desk] { --grid-min: 18rem; --gap: var(--space-5); align-items: start; overflow-wrap: anywhere; }
        [data-page-heading] { justify-content: space-between; }
        [data-page-line] { border: 0; border-block-start: 1px solid var(--color-border-subtle); border-radius: 0; margin: 0; padding: var(--space-4) 0 0; }
        [data-page-line] legend { float: inline-start; font-weight: 600; padding: 0; }
        [data-page-line] > button { justify-self: start; align-self: start; }
        [data-page-amounts] { --grid-min: 7rem; }
      `}
      </style>
    </head>
    <body>
      <div class="shell">
        <main class="center">{desk(draft)}</main>
      </div>
    </body>
  </html>
));

const headers = { "Cache-Control": "no-store" };
const status = (draft: Draft) => draft.error ? 422 : 200;
const Send = hsxComponent("/invoices", {
  methods: ["POST"],
  agentName: "send_invoice",
  describe: "Send an invoice with one or more lines.",
  input: invoice,
  handler: async (req) => {
    const form = await limitBody(req, 65536).formData().catch((
      error: unknown,
    ) => error instanceof HsxHttpError ? Promise.reject(error) : null);
    return form ? submit(form) : invalid();
  },
  headers,
  status,
  render: desk,
  native: (draft) =>
    draft.sent
      ? route("/?sent").bind()
      : Page.render(draft, { status: status(draft), headers }),
});

// Local demo only. Do not send the shared list to the model.
const mcp = createMcpHandler({
  components: [Send],
  invokeTool: ({ args, component, sourceRequest, signal }) =>
    component.handle(toRequest(component, args, sourceRequest, { signal })),
  observe: (status) => status === 200 ? "Invoice sent." : "Check the invoice.",
});

export const handler = (req: Request): Response | Promise<Response> => {
  const { hostname, pathname, searchParams } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    const sent = history.length > 0 && searchParams.has("sent");
    return Page.render(sent ? confirmed() : start(), { headers });
  }
  if (
    pathname === "/mcp" &&
    (hostname === "localhost" || hostname === "127.0.0.1")
  ) {
    return mcp.handle(req) ?? new Response("Not found", { status: 404 });
  }
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents([Send], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) {
  Deno.serve({ hostname: "127.0.0.1", automaticCompression: true }, handler);
}
