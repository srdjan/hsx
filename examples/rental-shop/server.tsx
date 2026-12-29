// @light-fp adapter -- example app
/**
 * Sign in with a name. Rent an item with a last day before the first day: the
 * error is at the field. A correct rental opens the list of rentals. Then open
 * a second window, sign out in one window, and change the search in the other.
 */
import {
  type FieldFeedback,
  formFields,
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  idName,
  localRoute,
  pageOf,
  type Renderable,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data
const KINDS = ["Bike", "Kayak", "Tent"] as const;
const items = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  name: `${KINDS[index % 3]} ${"ABCD"[index % 4]}${index + 1}`,
  kind: KINDS[index % 3],
  cents: 1500 + (index % 5) * 725,
}));
type Item = Readonly<typeof items[number]>;
type Rental = Readonly<
  { id: number; item: Item; user: string; from: string; to: string }
>;
let rentals: readonly Rental[] = [];
let lastRental = 0;
const sessions = new Map<string, string>();

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayError = (day: string) =>
  /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(time(day))
    ? undefined
    : "Enter a day.";
const dayText = (day: string) =>
  new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
    .format(time(day));
const days = (from: string, to: string) =>
  Math.round((time(to) - time(from)) / 86_400_000) + 1;

// The session. A frame of another site, such as the gallery, sends only a
// cookie with SameSite=None and Partitioned. HSX refuses a change from another
// origin, so this cookie does not let another site send a form.
const COOKIE = "Path=/; HttpOnly; SameSite=None; Secure; Partitioned";
const sessionOf = (req: Request) =>
  /(?:^|; )sid=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1] ?? "";

const signInLink = formFields({ next: {} });

/**
 * Each handler calls this. Without a session, the person gets the sign-in page,
 * and then the page that they see now.
 */
const userOf = (req: Request): string => {
  const user = sessions.get(sessionOf(req));
  if (user !== undefined) return user;
  throw new HsxHttpError(401, "Sign in first.", {
    leave: signInLink.link(SignIn.bind(), { next: pageOf(req).path }),
  });
};

// The page
const list = id("items");
const STYLES = `
  [data-page-nav] > form { margin-inline-start: auto; }
  [data-page-search] { display: grid; gap: var(--space-2) var(--space-3); align-items: end; }
  [data-page-search] label { margin: 0; }
  [data-page-rows] { padding: 0; list-style: none; }
  [data-page-rows] > li { display: flex; justify-content: space-between; gap: var(--space-3); padding-block: var(--space-2); border-block-end: 1px solid var(--color-border-subtle); }
  [data-page-rows] small { display: block; }
  @media (min-width: 40rem) {
    [data-page-search] { grid-template-columns: 1fr 10rem auto; }
  }
`;

type Shell = Readonly<{ title: string; user?: string; children: Renderable }>;
const Page = hsxPage(({ title, user, children }: Shell) => (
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
        <main class="center stack" data-width="narrow">
          {user && (
            <nav class="cluster" aria-label="Shop" data-page-nav>
              <a href={Items.bind().path}>Items</a>
              <a href={Rentals.bind().path}>Rentals</a>
              <form class="cluster" method="post" post={SignOut.bind()}>
                <span>{user}</span>
                <button type="submit" data-variant="ghost">Sign out</button>
              </form>
            </nav>
          )}
          <h1>{title}</h1>
          {children}
        </main>
      </div>
    </body>
  </html>
));

type Control = { readonly name: string; readonly required: boolean };
type Labels = Readonly<{ label: string; type?: "date"; sent?: FieldFeedback }>;
/** A labeled control, with the error of its field. */
const Field = ({ label, sent, ...at }: Labels & Control) => {
  const error = id(`${at.name}-error`);
  return (
    <div class="stack">
      <label for={at.name}>{label}</label>
      <input id={at.name} {...at} {...sent?.attrs(error)} value={sent?.value} />
      {sent?.issue && (
        <p id={idName(error)} role="alert">
          {sent.issue.tag === "invalid"
            ? sent.issue.message
            : `Enter the ${label.toLowerCase()}.`}
        </p>
      )}
    </div>
  );
};
/** A form that HTMX replaces with its errors. A browser sends it without HTMX. */
const FORM = {
  class: "stack",
  method: "post",
  target: "this",
  swap: "outerHTML",
  statusSwap: { "422": "swap:outerHTML" },
} as const;

// Sign in and sign out. `leave` opens the next page, and `headers` sets the
// cookie, for HTMX and for a browser without JavaScript.
const person = formFields({ name: { required: true }, next: {} });
const LONG = "Enter a name of at most 40 characters.";
type Entry = Readonly<
  { session?: string; name?: FieldFeedback; next?: string | null }
>;
const EntryForm = ({ name, next }: Entry) => (
  <form {...FORM} post={SignIn.bind()}>
    <input type="hidden" {...person.attrs.next} value={next ?? ""} />
    <Field label="Name" {...person.attrs.name} sent={name} />
    <button type="submit" data-variant="primary">Sign in</button>
  </form>
);

const SignIn = hsxComponent("/session", {
  methods: ["GET", "POST"],
  async handler(req): Promise<Entry> {
    if (req.method === "GET") {
      return { next: new URL(req.url).searchParams.get("next") };
    }
    const sent = person.review(await req.formData(), {
      keep: ["name", "next"],
      check: {
        name: (name) => /\S/.test(name) && name.length <= 40 ? undefined : LONG,
      },
    });
    if (!sent.ok) {
      const { name, next } = sent.error.fields;
      return { name, next: next?.value };
    }
    const session = crypto.randomUUID();
    // The oldest session ends when the shop has 200 sessions.
    if (sessions.size >= 200) sessions.delete([...sessions.keys()][0]);
    sessions.set(session, sent.value.name);
    return { session, next: sent.value.next };
  },
  leave: ({ session, next }) =>
    session ? localRoute(next) ?? Items.bind() : undefined,
  headers: ({ session }): HeadersInit =>
    session ? { "set-cookie": `sid=${session}; ${COOKIE}` } : {},
  status: ({ name }) => name ? 422 : 200,
  render: (entry) => <EntryForm {...entry} />,
  native: (entry) =>
    Page.render({ title: "Sign in", children: <EntryForm {...entry} /> }, {
      status: entry.name ? 422 : 200,
    }),
});

const SignOut = hsxComponent("/session/end", {
  methods: ["POST"],
  handler: (req) => ({ ended: sessions.delete(sessionOf(req)) }),
  leave: () => SignIn.bind(),
  headers: { "set-cookie": `sid=; Max-Age=0; ${COOKIE}` },
  render: () => <p>Signed out.</p>,
});

// The items. The search and the kind are in the address.
const filters = formFields({ q: {}, kind: { choices: KINDS } });
type Filters = { readonly q?: string; readonly kind?: typeof KINDS[number] };
const ItemList = ({ q = "", kind }: Filters) => {
  const found = items.filter((item) =>
    item.name.toLowerCase().includes(q.trim().toLowerCase()) &&
    (!kind || item.kind === kind)
  );
  return (
    <div id={idName(list)} class="stack">
      <p role="status">{found.length} of {items.length} items</p>
      <ul data-page-rows>
        {found.map((item) => (
          <li>
            <a href={Rent.bind({ item: item.id }).path}>Rent {item.name}</a>
            <span>{money(item.cents)} a day</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

const Search = ({ q, kind }: Filters) => (
  <form
    data-page-search
    role="search"
    action={Items.bind().path}
    get={Items.bind()}
    target={list}
    swap="outerHTML"
    pushUrl
    trigger="submit, input changed delay:200ms, change"
  >
    <label>
      Search
      <input type="search" {...filters.attrs.q} value={q} />
    </label>
    <label>
      Kind
      <select {...filters.attrs.kind}>
        <option value="">All</option>
        {KINDS.map((one) => (
          <option key={one} selected={one === kind}>{one}</option>
        ))}
      </select>
    </label>
    <button type="submit">Search</button>
  </form>
);

const Items = hsxComponent("/", {
  handler(req) {
    const user = userOf(req);
    // The parser refuses an unknown name or kind. The list is then complete.
    const sent = filters.parse(new URL(req.url).searchParams);
    return { user, found: sent.ok ? sent.value : {} };
  },
  render: ({ found }) => <ItemList {...found} />,
  native: ({ user, found }) =>
    Page.render({
      title: "Items",
      user,
      children: (
        <>
          <Search {...found} />
          <ItemList {...found} />
        </>
      ),
    }),
});

// One form for a rental. The check of the last day reads the first day.
const dates = formFields({ from: { required: true }, to: { required: true } });
type Dates = Partial<Record<"from" | "to", FieldFeedback>>;
type Draft = Readonly<
  { user: string; item: Item; done?: Rental; sent?: Dates }
>;

const RentForm = ({ item, sent: { from, to } = {} }: Draft) => (
  <form {...FORM} post={Rent.bind({ item: item.id })}>
    <p>{money(item.cents)} a day</p>
    <Field label="First day" type="date" {...dates.attrs.from} sent={from} />
    <Field label="Last day" type="date" {...dates.attrs.to} sent={to} />
    <button type="submit" data-variant="primary">Rent</button>
  </form>
);

const Rent = hsxComponent("/items/:item/rent", {
  methods: ["GET", "POST"],
  async handler(req, params): Promise<Draft> {
    const user = userOf(req);
    const item = items.find((one) => String(one.id) === params.item);
    if (!item) throw new HsxHttpError(404, "Item not found");
    if (req.method === "GET") return { user, item };
    const sent = dates.review(await req.formData(), {
      keep: ["from", "to"],
      check: {
        from: dayError,
        to: (to, { from }) =>
          dayError(to) ??
            (from && to < from
              ? "The last day is before the first day."
              : undefined),
      },
    });
    if (!sent.ok) return { user, item, sent: sent.error.fields };
    const done = { id: ++lastRental, item, user, ...sent.value };
    rentals = [done, ...rentals].slice(0, 50);
    return { user, item, done };
  },
  // The address names the new rental, so the list can mark it.
  leave: ({ done }) =>
    done && marks.link(Rentals.bind(), { saved: String(done.id) }),
  status: ({ sent }) => sent ? 422 : 200,
  render: (draft) => <RentForm {...draft} />,
  native: (draft) =>
    Page.render({
      title: `Rent ${draft.item.name}`,
      user: draft.user,
      children: <RentForm {...draft} />,
    }, { status: draft.sent ? 422 : 200 }),
});

// The rentals, newest first
const marks = formFields({ saved: {} });
const RentList = ({ mark }: { readonly mark?: string }) => (
  <div class="stack">
    {rentals.some((rental) => String(rental.id) === mark) && (
      <p class="callout" role="status">Rental {mark} is saved.</p>
    )}
    {rentals.length === 0 && <p>No rentals.</p>}
    <ul data-page-rows>
      {rentals.map(({ id: key, item, user, from, to }) => (
        <li>
          <div>
            {key}. {item.name}{" "}
            {String(key) === mark && <strong class="badge">New</strong>}
            <small>{user}, {dayText(from)} to {dayText(to)}</small>
          </div>
          <span>{money(item.cents * days(from, to))}</span>
        </li>
      ))}
    </ul>
  </div>
);

const Rentals = hsxComponent("/rentals", {
  handler(req) {
    const user = userOf(req);
    const sent = marks.parse(new URL(req.url).searchParams);
    return { user, mark: sent.ok ? sent.value.saved : undefined };
  },
  render: ({ mark }) => <RentList mark={mark} />,
  native: ({ user, mark }) =>
    Page.render({ title: "Rentals", user, children: <RentList mark={mark} /> }),
});

export const handler = (req: Request): Response | Promise<Response> =>
  new URL(req.url).pathname === "/favicon.ico"
    ? new Response(null, { status: 204 })
    : serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
      serveComponents([SignIn, SignOut, Items, Rent, Rentals], req) ??
      new Response("Not found", { status: 404 });

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
