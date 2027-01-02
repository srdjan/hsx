// @light-fp adapter -- example app
/**
 * Payout Desk Example
 *
 * Choose the fault "Lose the answer after the payment" and send $125 to Ana.
 * The page sends the form again, and the money goes out one time. Then send
 * another payment with this fault, and change the amount during the wait: the
 * server does not pay the new amount before you check the list.
 */
import {
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  limitBody,
  once,
  route,
  saveBack,
  saveLost,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { fail, ok, type Result } from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const PAYEES = ["Ana", "Ben", "Cy"] as const;
const FAULTS = ["none", "lost", "down"] as const;
const FAULT_NAMES = {
  none: "No fault",
  lost: "Lose the answer after the payment",
  down: "No service for 4 seconds",
} as const;
const headers = { "Cache-Control": "no-store" };

// The account. An amount is a whole number of cents.

type Payment = {
  readonly id: number;
  readonly payee: string;
  readonly cents: number;
};

let balance = 100_000;
let payments: readonly Payment[] = [];

const money = (cents: number): string =>
  `$${Math.trunc(cents / 100).toLocaleString("en-US")}.${
    String(cents % 100).padStart(2, "0")
  }`;

/** "42.5" gives 4250. */
const centsOf = (text: string): number | undefined => {
  const [, whole, part = ""] = /^(\d{1,6})(?:\.(\d\d?))?$/.exec(text.trim()) ??
    [];
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return cents > 0 ? cents : undefined;
};

const pay = (payee: string, cents: number): Result<Payment, string> => {
  if (cents > balance) return fail(`The balance is only ${money(balance)}.`);
  const payment = { id: (payments[0]?.id ?? 0) + 1, payee, cents };
  balance -= cents;
  payments = [payment, ...payments].slice(0, 20);
  return ok(payment);
};

// The faults. Each form meets its fault one time, and its repeat does not.

let faultKey: string | null = null;
let downUntil = 0;

const meetsFault = (key: string | null): boolean => {
  if (key === faultKey) return false;
  faultKey = key;
  return true;
};

const fields = formFields({
  payee: { choices: PAYEES, required: true },
  amount: { required: true },
  fault: { choices: FAULTS, required: true },
});
const payouts = once<Result<Payment, string>>();

type Refusal = {
  readonly status: 409 | 422;
  readonly error: string;
  readonly sent: Readonly<Record<string, string>>;
};
type Answer = { readonly status: 200; readonly payment: Payment } | Refusal;

const Pay = hsxComponent("/payouts", {
  methods: ["POST"],
  headers,
  async handler(req): Promise<Answer> {
    const form = new URLSearchParams(await limitBody(req, 1024).text());
    const refuse = (status: 409 | 422, error: string): Refusal => ({
      status,
      error,
      sent: Object.fromEntries(form),
    });
    const sent = fields.parse(form);
    const cents = centsOf(form.get("amount") ?? "");
    if (!sent.ok || cents === undefined) {
      return refuse(422, "Enter an amount such as 125 or 42.50.");
    }
    const { payee, fault } = sent.value;
    const faulty = fault !== "none" && meetsFault(form.get("hsx-once"));
    if (faulty && fault === "down") downUntil = Date.now() + 4000;
    if (Date.now() < downUntil) {
      throw new HsxHttpError(503, "No service.", {
        headers: { "Retry-After": "1" },
      });
    }
    const paid = await payouts.run(
      form,
      { payee, cents },
      () => pay(payee, cents),
    );
    if (faulty && fault === "lost") {
      throw new HsxHttpError(502, "The answer is lost.");
    }
    if (!paid.ok) {
      return refuse(
        409,
        `Your payment before this change went out. Check the list, then send ${
          money(cents)
        } if you want both.`,
      );
    }
    return paid.value.ok
      ? { status: 200, payment: paid.value.value }
      : refuse(422, paid.value.error);
  },
  status: ({ status }) => status,
  render: (answer) => (
    <>
      <Desk answer={answer} />
      <p id="notice" swapOob="innerHTML">
        {"payment" in answer &&
          `${money(answer.payment.cents)} went to ${answer.payment.payee}.`}
      </p>
    </>
  ),
  native: (answer) =>
    "payment" in answer
      ? route("/").bind()
      : Page.render({ answer }, { status: answer.status, headers }),
});

const Options = (
  { names, chosen }: {
    readonly names: Readonly<Record<string, string>>;
    readonly chosen?: string;
  },
) => (
  <>
    {Object.entries(names).map(([value, name]) => (
      <option value={value} selected={value === chosen}>{name}</option>
    ))}
  </>
);

/** The form and the account. Each answer replaces both. */
const Desk = ({ answer }: { readonly answer?: Answer }) => {
  const refusal = answer && "error" in answer ? answer : undefined;
  return (
    <div id="desk" class="grid" data-page-desk>
      <form
        id="pay"
        class="card stack"
        post={Pay.bind()}
        target={id("desk")}
        swap="outerHTML"
        statusSwap={{ "409": "swap:outerHTML", "422": "swap:outerHTML" }}
      >
        <input {...payouts.field()} />
        {refusal && (
          <div id="refusal" class="callout" tone="danger" role="alert">
            <p>{refusal.error}</p>
          </div>
        )}
        <div>
          <label for="payee">Payee</label>
          <select id="payee" {...fields.attrs.payee}>
            <Options
              names={Object.fromEntries(PAYEES.map((name) => [name, name]))}
              chosen={refusal?.sent.payee}
            />
          </select>
        </div>
        <div>
          <label for="amount">Amount in dollars</label>
          <input
            id="amount"
            {...fields.attrs.amount}
            inputmode="decimal"
            autocomplete="off"
            value={refusal?.sent.amount}
            autofocus={answer !== undefined}
            aria-invalid={refusal ? "true" : undefined}
            aria-describedby={refusal ? "refusal" : undefined}
          />
        </div>
        <div>
          <label for="fault">Fault to test</label>
          <select id="fault" {...fields.attrs.fault}>
            <Options names={FAULT_NAMES} chosen={refusal?.sent.fault} />
          </select>
        </div>
        <button type="submit" variant="primary">Send payment</button>
      </form>
      <section class="card stack" aria-labelledby="account">
        <h2 id="account">Account</h2>
        <p>
          <strong>{money(balance)}</strong> left
        </p>
        <ul role="list" class="stack" aria-label="Payments">
          {payments.map(({ id, payee, cents }) => (
            <li key={id} class="cluster">
              <span>{payee}</span>
              <span>{money(cents)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

const STYLES = `
  [data-page-desk] { --grid-min: 18rem; --gap: var(--space-5); align-items: start; }
  [data-page-desk] strong { font-size: var(--font-size-h3); }
  [data-page-desk] li { justify-content: space-between; border-block-start: 1px solid var(--color-border-subtle); padding-block-start: var(--space-2); }
  [data-page-notice] { min-block-size: 1lh; }
`;

// The answer replaces the form. A person who changed it during the wait keeps
// each choice, because a new amount must not go to the old payee. The new form
// has its own `hsx-once` key.
const SCRIPT_PATH = "/keep-changes.js";
const SCRIPT = `
let kept = [];
const form = () => document.getElementById("pay");
document.addEventListener("htmx:before:swap", ({ detail: { ctx } }) => {
  const sent = ctx.request.body;
  const now = [...new FormData(form())].filter(([name]) => name !== "hsx-once");
  kept = now.some(([name, value]) => sent.get(name) !== value) ? now : [];
});
document.addEventListener("htmx:after:swap", () => {
  for (const [name, value] of kept) form().elements[name].value = value;
});
`;

const Page = hsxPage(({ answer }: { readonly answer?: Answer }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Payout desk</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
      <script src={SCRIPT_PATH} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Payout desk</h1>
          <p
            id="notice"
            role="status"
            data-page-notice
            on={saveLost}
            act="set-text No answer yet. The page sends your payment again."
          />
          <template on={saveBack} act="set-text  on #notice" />
          <Desk answer={answer} />
        </main>
      </div>
    </body>
  </html>
));

const serveAssets = createAssetHandler({
  [HSX_STYLES_PATH]: hsxStyles,
  [SCRIPT_PATH]: SCRIPT,
});

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render({}, { headers });
  return serveAssets(req) ??
    serveComponents([Pay], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
