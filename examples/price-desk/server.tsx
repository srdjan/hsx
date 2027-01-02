// @light-fp adapter -- example app
/**
 * Price Desk Example
 *
 * A price list that two windows share, and a copilot that proposes price cuts.
 * The model has fixed answers, so the example needs no API key.
 *
 * Open two windows. In window 1, send "Cut outdoor prices by 20%". No price
 * changes: a card shows each old price and each new price. In window 2, save
 * another price for the tent. Then click Approve in window 1. Nothing is
 * written, and the card shows the new numbers. Click Approve again.
 *
 * The form "Cut prices" gives the same card, also without JavaScript.
 */
import {
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  route,
  serveComponents,
} from "@srdjan/hsx";
import type { Renderable } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  changes,
  ok,
  place,
  type Region,
  serveRegion,
  share,
  watch,
} from "@srdjan/hsx/regions";
import { createAppAgent, toRequest } from "@srdjan/hsx-agent";
import {
  type AIProvider,
  createGenUIRoutes,
  createInMemoryConversationRepository,
  GenUIConversationField,
} from "@srdjan/hsx-genui";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data. A price is a whole number of cents.

const CATEGORIES = ["outdoor", "kitchen"] as const;
type Category = typeof CATEGORIES[number];
type Item = {
  readonly key: string;
  readonly name: string;
  readonly category: Category;
};

const START = [
  ["tent", "Tent", "outdoor", 12000],
  ["stove", "Camp stove", "outdoor", 4500],
  ["lamp", "Lamp", "outdoor", 1990],
  ["kettle", "Kettle", "kitchen", 2500],
  ["pan", "Pan", "kitchen", 3250],
] as const;
const ITEMS: readonly Item[] = START.map(([key, name, category]) => ({
  key,
  name,
  category,
}));
const prices = new Map<string, number>(
  START.map(([key, , , cents]) => [key, cents]),
);
const priceChanges = changes();

const priceOf = (key: string): number => prices.get(key) ?? 0;

const money = (cents: number): string =>
  `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** "12.5" gives 1250. A price is from 0.01 to 99999.99. */
const centsOf = (text: string): number | undefined => {
  const [, whole, part = ""] = /^(\d{1,5})(?:\.(\d\d?))?$/.exec(text) ?? [];
  const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
  return cents > 0 ? cents : undefined;
};

// A price cut: the plan, and the card that shows it

type Cut = {
  readonly category: Category;
  readonly percent: number;
  readonly rows: readonly {
    readonly item: Item;
    readonly from: number;
    readonly to: number;
  }[];
};

const cutFields = formFields({
  category: {
    required: true,
    choices: CATEGORIES,
    description: "The category of the items.",
  },
  percent: {
    required: true,
    description: "The cut in percent: a whole number from 1 to 90.",
  },
});

const planCut = async (req: Request): Promise<Cut> => {
  const fields = cutFields.parse(await req.formData());
  const percent = fields.ok ? Number(fields.value.percent) : 0;
  if (!fields.ok || !Number.isInteger(percent) || percent < 1 || percent > 90) {
    throw new HsxHttpError(400, "Give a category and a percentage of 1 to 90.");
  }
  const { category } = fields.value;
  return {
    category,
    percent,
    rows: ITEMS.filter((item) => item.category === category).map((item) => {
      const from = priceOf(item.key);
      return { item, from, to: Math.round(from * (100 - percent) / 100) };
    }),
  };
};

const CutCard = ({ category, percent, rows }: Cut): Renderable => (
  <div class="card stack" data-page-card>
    <table>
      <caption>Cut {category} prices by {percent}%</caption>
      <thead>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Now</th>
          <th scope="col">New</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ item, from, to }) => (
          <tr>
            <th scope="row">{item.name}</th>
            <td>
              <data value={money(from)}>{money(from)}</data>
            </td>
            <td>
              <data value={money(to)}>{money(to)}</data>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    <div>
      <button type="submit" variant="primary">Approve</button>
    </div>
  </div>
);

/** After an approval, the keyboard focus goes to the note of the result. */
const Note = (
  { done, children }: { readonly done?: true; readonly children?: Renderable },
) => (
  <div
    role={done ? "status" : "alert"}
    class="callout"
    tone={done ? "success" : "danger"}
    tabindex={-1}
    autofocus={done}
  >
    <p>{children}</p>
  </div>
);

const home = route("/");

const CutPrices = hsxComponent("/cuts", {
  methods: ["POST"],
  agentName: "cut_prices",
  describe: "Cut the price of each item in one category by a percentage.",
  input: cutFields,
  preview: {
    plan: planCut,
    view: CutCard,
    changed: <Note>The prices changed. Check the new numbers.</Note>,
    page: (proposal) => Page.stream({ proposal }),
  },
  // One step with no await: the write agrees with the plan, or does not occur.
  handler: (_req, _params, { rows }) => {
    const written = rows.every(({ item, from }) => priceOf(item.key) === from);
    if (written) {
      rows.forEach(({ item, to }) => prices.set(item.key, to));
      priceChanges.notify();
    }
    return { written, count: rows.length };
  },
  status: ({ written }) => written ? 200 : 409,
  render: ({ written, count }) =>
    written
      ? <Note done>{count} prices changed.</Note>
      : <Note>The prices changed again. Send the request again.</Note>,
  native: () => home.bind(),
});

// The price list. All windows share one read and one render.

const listRoute = route("/prices");

const PriceForm = ({ item: { key, name } }: { readonly item: Item }) => (
  <form
    class="cluster"
    method="post"
    action={SetPrice.bind({ key }).path}
    post={SetPrice.bind({ key })}
    target="this"
    swap="outerHTML"
  >
    <label class="visually-hidden" for={`price-${key}`}>
      New price of {name}
    </label>
    <input
      id={`price-${key}`}
      name="price"
      inputmode="decimal"
      pattern="\d{1,5}(\.\d{1,2})?"
      autocomplete="off"
      required
    />
    <button id={`save-${key}`} type="submit" size="sm">Save</button>
  </form>
);

// The answer is an empty form. The live list shows the new price.
const SetPrice = hsxComponent("/prices/:key", {
  methods: ["POST"],
  async handler(req, { key }) {
    const item = ITEMS.find((item) => item.key === key);
    const cents = centsOf(String((await req.formData()).get("price")));
    if (!item || cents === undefined) {
      throw new HsxHttpError(400, "Give a price such as 12.50.");
    }
    prices.set(key, cents);
    priceChanges.notify();
    return { item };
  },
  render: PriceForm,
  native: () => home.bind(),
});

const priceList = share((): Region<readonly number[], never> => ({
  target: id("prices"),
  href: listRoute.bind(),
  source: watch(
    priceChanges.on(),
    () => Promise.resolve(ok(ITEMS.map((item) => priceOf(item.key)))),
  ),
  view: (cents) => (
    <ul role="list" class="stack" data-page-list>
      {ITEMS.map((item, index) => (
        <li id={`item-${item.key}`} class="cluster">
          <span>
            {item.name} <small>{item.category}</small>
          </span>
          <strong>{money(cents[index])}</strong>
          <PriceForm item={item} />
        </li>
      ))}
    </ul>
  ),
  failed: () => <p role="alert">The prices are not available.</p>,
}));

// The copilot. This model has fixed answers.

const provider: AIProvider = {
  async *stream(messages) {
    const last = messages.at(-1);
    const text = last?.role === "user" ? last.content : "";
    const category = CATEGORIES.find((name) =>
      text.toLowerCase().includes(name)
    );
    const percent = /(\d+)\s*%/.exec(text)?.[1];
    if (category && percent) {
      yield {
        tag: "tool_call",
        call: {
          id: crypto.randomUUID(),
          name: "cut_prices",
          arguments: { category, percent },
        },
      };
    } else {
      yield {
        tag: "text",
        content: last?.role === "tool_result"
          ? "I cannot change a price. Approve the card, or ignore it."
          : 'Send a request such as "Cut kitchen prices by 10%".',
      };
    }
    yield { tag: "done" };
  },
};

const { send, stream } = createGenUIRoutes({
  handler: createAppAgent({
    components: [CutPrices],
    provider,
    invokeTool: ({ args, component, sourceRequest, signal }) =>
      component.handle(toRequest(component, args, sourceRequest, { signal })),
  }),
  repository: createInMemoryConversationRepository(),
  basePath: "/copilot",
});

const STYLES = `
  [data-page-columns] {
    --grid-min: 18rem;
    --gap: var(--space-6);
    align-items: start;
  }
  [data-page-list] span {
    flex: 1 1 8rem;
  }
  [data-page-list] input {
    inline-size: 6rem;
  }
  [data-page-cut] {
    align-items: end;
  }
  [data-page-card] {
    padding: var(--space-3);
  }
  [data-page-card] th:not(:first-child) {
    text-align: end;
  }
  :is([data-page-chat], [data-page-proposal]) form {
    display: grid;
    gap: var(--space-3);
  }
  [data-page-chat] .genui-user-message {
    justify-self: end;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--surface-radius);
    background: var(--color-bg-raised);
  }
  [data-page-chat] :is(.genui-turn, .genui-assistant-placeholder) {
    display: grid;
    gap: var(--space-3);
  }
`;

const Page = hsxPage(
  ({ proposal }: { readonly proposal?: Renderable }) => (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Price desk</title>
        <link rel="stylesheet" href={HSX_STYLES_HREF} />
        <style>{STYLES}</style>
      </head>
      <body>
        <div class="shell">
          <main class="center stack">
            <h1>Price desk</h1>
            <div class="grid" data-page-columns>
              <section class="stack" aria-labelledby="prices-title">
                <h2 id="prices-title">Prices</h2>
                {place(priceList(), <p>Loading...</p>, "morph")}
                <h2 id="cut-title">Cut prices</h2>
                <form
                  class="cluster"
                  data-page-cut
                  aria-labelledby="cut-title"
                  method="post"
                  action={CutPrices.bind().path}
                  post={CutPrices.bind()}
                  target="#proposal"
                >
                  <div>
                    <label for="category">Category</label>
                    <select id="category" name="category">
                      {CATEGORIES.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label for="percent">Percent</label>
                    <input
                      id="percent"
                      name="percent"
                      type="number"
                      min="1"
                      max="90"
                      value="10"
                      required
                    />
                  </div>
                  <button type="submit">Show the change</button>
                </form>
                <div id="proposal" data-page-proposal>{proposal}</div>
              </section>
              <section class="stack" aria-labelledby="copilot-title">
                <h2 id="copilot-title">Copilot</h2>
                <div
                  id="messages"
                  class="stack"
                  role="log"
                  aria-label="Chat"
                  data-page-chat
                >
                </div>
                <form
                  class="stack"
                  post="/copilot/send"
                  target="#messages"
                  swap="beforeend"
                >
                  <GenUIConversationField />
                  <div>
                    <label for="message">Message</label>
                    <input
                      id="message"
                      name="message"
                      value="Cut outdoor prices by 20%"
                      autocomplete="off"
                      required
                    />
                  </div>
                  <div>
                    <button type="submit" variant="primary">Send</button>
                  </div>
                </form>
              </section>
            </div>
          </main>
        </div>
      </body>
    </html>
  ),
  {
    // The stream of the chat arrives later, so this render cannot find it.
    injectBus: true,
  },
);

const components = [
  CutPrices,
  SetPrice,
  {
    ...listRoute,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, priceList()),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.stream({});
  if (send.match(pathname)) return send.handle(req);
  if (stream.match(pathname)) return stream.handle(req);
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
