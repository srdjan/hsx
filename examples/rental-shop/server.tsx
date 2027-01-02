// @light-fp adapter -- example app
/**
 * Rental Shop Example
 *
 * Select the days: each item shows its total, or its next available days. Open
 * an item to rent it: the sign-in returns to the same item and days. Then open a
 * second window, sign out in one window, and rent an item in the other.
 */
import {
  type BoundRoute,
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
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { type Item, ITEMS, KINDS, Picture, SHOP_STYLES } from "./items.tsx";
import {
  available,
  CHECK,
  daysOf,
  isFree,
  rent,
  type Rental,
  rentalsOf,
  textOf,
  today,
  type Trip,
  tripOf,
} from "./rentals.ts";

// The text.

const count = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const SHORT = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const LONG = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const rangeText = ({ from, to }: Trip, format = SHORT) =>
  format.formatRange(from, to);

// The session. A frame of another site, such as the gallery, sends only a
// cookie with SameSite=None and Partitioned. HSX refuses a change from another
// origin, so this cookie does not let another site send a form.

const COOKIE = "Path=/; HttpOnly; SameSite=None; Secure; Partitioned";
const sessions = new Map<string, string>();
const sessionOf = (req: Request) =>
  /(?:^|; )sid=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1] ?? "";
const userOf = (req: Request) => sessions.get(sessionOf(req));

const signInLink = formFields({ next: {} });
const signInTo = (next: string) => signInLink.link(SignIn.bind(), { next });

/** Without a session, the person signs in, and then sees the page `next`. */
const signedIn = (req: Request, next: BoundRoute): string => {
  const user = userOf(req);
  if (user !== undefined) return user;
  throw new HsxHttpError(401, "Sign in first.", { leave: signInTo(next.path) });
};

// After a sign-out, Back must ask the server again. `no-store` keeps a page out
// of the cache of the browser, and the script loads a page from its memory again.

const headers = { "Cache-Control": "no-store" };
const SCRIPT_PATH = "/reload.js";
const SCRIPT =
  `addEventListener("pageshow", (e) => e.persisted && location.reload());`;

// The page.

const home = route("/");
const shop = id("shop");

type ScreenProps = {
  readonly user?: string;
  /** The page after a sign-in. */
  readonly path?: string;
  readonly children: Renderable;
};
const Screen = ({ user, path, children }: ScreenProps) => (
  <div id={idName(shop)} data-page-shop>
    <header class="cluster" data-page-top>
      <a href={home.bind()}>Rental shop</a>
      <a href={Rentals.bind()}>Rentals</a>
      {user && (
        <form class="cluster" method="post" post={SignOut.bind()}>
          <span>{user}</span>
          <button type="submit" variant="ghost">Sign out</button>
        </form>
      )}
      {!user && path && <a href={signInTo(path)}>Sign in</a>}
    </header>
    <main class="stack">{children}</main>
  </div>
);

const Page = hsxPage((
  { title, ...screen }: ScreenProps & { readonly title: string },
) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{SHOP_STYLES}</style>
      <script src={SCRIPT_PATH} />
    </head>
    <body>
      <Screen {...screen} />
    </body>
  </html>
));

type FieldProps = {
  readonly label: string;
  readonly name: string;
  readonly required: boolean;
  readonly type?: "date";
  readonly min?: string;
  readonly sent?: FieldFeedback;
};
/** A labeled control, with the error of its field. */
const Field = ({ label, sent, ...control }: FieldProps) => {
  const error = id(`${control.name}-error`);
  return (
    <div>
      <label for={control.name}>{label}</label>
      <input
        id={control.name}
        {...control}
        {...sent?.attrs(error)}
        value={sent?.value}
      />
      {sent?.issue && (
        <p id={idName(error)} role="alert" tone="danger">
          {sent.issue.tag === "invalid"
            ? sent.issue.message
            : `Enter the ${label.toLowerCase()}.`}
        </p>
      )}
    </div>
  );
};

// Sign in and sign out. `leave` opens the next page, and `headers` sets the
// cookie, for HTMX and for a browser without JavaScript.

const person = formFields({ name: { required: true }, next: {} });
const LONG_NAME = "Enter a name of at most 40 characters.";
type Entry = {
  readonly session?: string;
  readonly name?: FieldFeedback;
  readonly next?: string | null;
};
const EntryForm = ({ name, next }: Entry) => (
  <form
    class="stack"
    method="post"
    post={SignIn.bind()}
    target="this"
    swap="outerHTML"
    statusSwap={{ "422": "swap:outerHTML" }}
  >
    <h1>Sign in</h1>
    <input type="hidden" {...person.attrs.next} value={next ?? ""} />
    <Field label="Name" {...person.attrs.name} sent={name} />
    <button type="submit" variant="primary">Sign in</button>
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
        name: (name) =>
          /\S/.test(name) && name.length <= 40 ? undefined : LONG_NAME,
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
    session ? localRoute(next) ?? home.bind() : undefined,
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
  leave: () => home.bind(),
  headers: { "set-cookie": `sid=; Max-Age=0; ${COOKIE}` },
  render: () => <p>Signed out.</p>,
});

// An offer: one item for some days. A dialog of the shop has one, and the page
// after a sign-in.

const days = formFields({ from: { required: true }, to: { required: true } });
type Deal = {
  readonly item: Item;
  readonly trip: Trip;
  readonly user?: string;
  /** The days that another person has. `trip` is then the next one. */
  readonly refused?: Trip;
};
const offerRoute = route("/items/:item/rent");
const offerPath = ({ item, trip }: Deal) =>
  days.link(offerRoute.bind({ item: item.id }), textOf(trip));

const Offer = (deal: Deal) => {
  const { item, trip, user, refused } = deal;
  const { from, to } = textOf(trip);
  return (
    <form
      data-page-offer
      method="post"
      post={offerRoute.bind({ item: item.id })}
      target="this"
      swap="outerHTML"
      statusSwap={{ "409": "swap:outerHTML" }}
    >
      <Picture item={item} />
      <h1 id={`offer-${item.id}`}>{item.name}</h1>
      {refused && (
        <p role="alert" tone="danger" tabindex={-1} autoFocus>
          {rangeText(refused)} is not available.
        </p>
      )}
      <dl>
        <dt>{rangeText(trip, LONG)}</dt>
        <dd>{count(daysOf(trip))}</dd>
        <dt>A day</dt>
        <dd>{money(item.cents)}</dd>
        <dt>Total</dt>
        <dd>{money(item.cents * daysOf(trip))}</dd>
      </dl>
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      {user
        ? <button type="submit" variant="primary">Rent</button>
        : (
          <a variant="primary" href={signInTo(offerPath(deal).path)}>
            Sign in to rent
          </a>
        )}
    </form>
  );
};

const Rent = hsxComponent("/items/:item/rent", {
  methods: ["GET", "POST"],
  async handler(req, params): Promise<Deal & { readonly done?: Rental }> {
    const item = ITEMS.find((one) => String(one.id) === params.item);
    if (!item) throw new HsxHttpError(404, "Item not found");
    const asked = req.method === "GET";
    const sent = days.review(
      asked ? new URL(req.url).searchParams : await req.formData(),
      { check: CHECK },
    );
    // For example a page from yesterday. The shop has new days.
    if (!sent.ok) {
      throw new HsxHttpError(400, "Select the days again.", {
        leave: home.bind(),
      });
    }
    const trip = tripOf(sent.value);
    if (!isFree(item, trip)) {
      const next = available(item, trip);
      return { item, trip: next, refused: trip, user: userOf(req) };
    }
    if (asked) return { item, trip, user: userOf(req) };
    const user = signedIn(req, offerPath({ item, trip }));
    return { item, trip, user, done: rent(item, user, trip) };
  },
  // The address names the new rental, so the list can mark it.
  leave: ({ done }) =>
    done && marks.link(Rentals.bind(), { saved: String(done.id) }),
  status: ({ refused }) => refused ? 409 : 200,
  render: (deal) => <Offer {...deal} />,
  native: (deal) =>
    Page.render({
      title: deal.item.name,
      user: deal.user,
      path: offerPath(deal).path,
      children: <Offer {...deal} />,
    }, { status: deal.refused ? 409 : 200, headers }),
});

// The shop. The days and the kind are in the address.

const filters = formFields({
  from: { required: true },
  to: { required: true },
  kind: { choices: KINDS },
});

/** A first visit gets three days from tomorrow. */
const readFilters = (query: URLSearchParams) => {
  const from = today().add({ days: 1 });
  const first = textOf({ from, to: from.add({ days: 2 }) });
  const values = {
    from: query.get("from") ?? first.from,
    to: query.get("to") ?? first.to,
    kind: KINDS.find((kind) => kind === query.get("kind")),
  };
  const link = filters.link(home.bind(), values);
  const sent = filters.review(new URLSearchParams(link.query), {
    keep: ["from", "to"],
    check: CHECK,
  });
  return { values, sent, path: link.path };
};

/** A new first day also moves the last day: the rental keeps its length. */
const filtersOf = (req: Request) => {
  const query = new URL(req.url).searchParams;
  const page = readFilters(new URL(pageOf(req).path, req.url).searchParams);
  const [from, to] = [query.get("from") ?? "", query.get("to")];
  const isNew = from !== page.values.from && to === page.values.to;
  if (page.sent.ok && isNew && !CHECK.from(from)) {
    const length = daysOf(tripOf(page.sent.value));
    const last = Temporal.PlainDate.from(from).add({ days: length - 1 });
    query.set("to", last.toString());
  }
  return readFilters(query);
};

type Shelf = ReturnType<typeof readFilters> & { readonly user?: string };

const Filters = ({ values, sent }: Shelf) => {
  /** No error takes the focus: the person can still type in the field. */
  const shown = (name: "from" | "to"): FieldFeedback => {
    if (sent.ok) return { value: values[name], attrs: () => ({}) };
    const { attrs, ...field } = sent.error.fields[name];
    return {
      ...field,
      attrs: (error) => ({ ...attrs(error), autoFocus: undefined }),
    };
  };
  return (
    <form
      data-page-bar
      noValidate
      action={home.bind()}
      get={home.bind()}
      target={shop}
      swap="outerMorph"
      sync="this:replace"
      trigger="submit, change delay:300ms"
    >
      <Field
        label="First day"
        type="date"
        min={today().toString()}
        {...filters.attrs.from}
        sent={shown("from")}
      />
      <Field
        label="Last day"
        type="date"
        min={values.from}
        {...filters.attrs.to}
        sent={shown("to")}
      />
      <fieldset class="choices">
        <legend class="visually-hidden">Kind</legend>
        {[undefined, ...KINDS].map((kind) => (
          <label>
            <input
              type="radio"
              {...filters.attrs.kind}
              value={kind ?? ""}
              checked={kind === values.kind}
            />
            {kind ? `${kind}s` : "All"}
          </label>
        ))}
      </fieldset>
      <noscript>
        <button type="submit">Show</button>
      </noscript>
    </form>
  );
};

const Tile = (
  { item, trip, user }: {
    readonly item: Item;
    readonly trip: Trip;
    readonly user?: string;
  },
) => {
  const free = isFree(item, trip);
  const next = available(item, trip);
  const dialog = id(`rent-${item.id}`);
  return (
    <li key={item.id}>
      <button
        type="button"
        data-page-tile
        aria-haspopup="dialog"
        aria-controls={idName(dialog)}
        commandfor={dialog}
        command="show-modal"
      >
        <Picture item={item} taken={!free} />
        <b>{item.name}</b>
        {free
          ? (
            <small>
              <b>{money(item.cents * daysOf(trip))}</b> {money(item.cents)}{" "}
              a day
            </small>
          )
          : (
            <small>
              Available <b>{rangeText(next)}</b>
            </small>
          )}
      </button>
      <dialog
        id={idName(dialog)}
        closedby="any"
        aria-labelledby={`offer-${item.id}`}
      >
        <Offer item={item} trip={next} user={user} />
        <button
          type="button"
          aria-label="Close"
          data-page-close
          commandfor={dialog}
          command="close"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </dialog>
    </li>
  );
};

const ShopView = (shelf: Shelf) => {
  const { values: { kind }, sent, user } = shelf;
  const trip = sent.ok ? tripOf(sent.value) : undefined;
  const items = ITEMS.filter((item) => !kind || item.kind === kind);
  const free = trip ? items.filter((item) => isFree(item, trip)) : [];
  const taken = items.filter((item) => !free.includes(item));
  return (
    <>
      <Filters {...shelf} />
      {/* A status role would leave the heading without a name. */}
      <h1>
        <span aria-live="polite">
          {trip
            ? `${free.length || "None"} available for ${count(daysOf(trip))}`
            : "Select the days"}
        </span>
      </h1>
      {trip && (
        <ul role="list" data-page-tiles>
          {[...free, ...taken].map((item) => (
            <Tile item={item} trip={trip} user={user} />
          ))}
        </ul>
      )}
    </>
  );
};

const Items = hsxComponent("/", {
  handler: (req): Shelf => ({ ...filtersOf(req), user: userOf(req) }),
  // The address keeps the last correct days.
  headers: ({ sent, path }) => ({ "HX-Push-Url": sent.ok ? path : "false" }),
  render: (shelf) => (
    <Screen user={shelf.user} path={shelf.path}>
      <ShopView {...shelf} />
    </Screen>
  ),
  native: (shelf) =>
    Page.render({
      title: "Rental shop",
      user: shelf.user,
      path: shelf.path,
      children: <ShopView {...shelf} />,
    }, { headers }),
});

// The rentals of the person.

const marks = formFields({ saved: {} });
type Booking = { readonly user: string; readonly saved: string | null };
const RentalsView = ({ user, saved }: Booking) => {
  const own = rentalsOf(user);
  return (
    <>
      <h1>Rentals</h1>
      {own.length === 0 && <p>No rentals.</p>}
      <ul role="list" data-page-rentals>
        {own.map((rental) => (
          <li key={rental.id}>
            <Picture item={rental.item} />
            <div>
              <b>{rental.item.name}</b>{" "}
              {String(rental.id) === saved && (
                <strong class="badge" tone="success">New</strong>
              )}
              <small>{rangeText(rental, LONG)}</small>
            </div>
            <b>{money(rental.item.cents * daysOf(rental))}</b>
          </li>
        ))}
      </ul>
    </>
  );
};

const Rentals = hsxComponent("/rentals", {
  handler: (req): Booking => ({
    user: signedIn(req, pageOf(req)),
    saved: new URL(req.url).searchParams.get("saved"),
  }),
  render: (booking) => <RentalsView {...booking} />,
  native: (booking) =>
    Page.render({
      title: "Rentals",
      user: booking.user,
      children: <RentalsView {...booking} />,
    }, { headers }),
});

const serveAssets = createAssetHandler({
  [HSX_STYLES_PATH]: hsxStyles,
  [SCRIPT_PATH]: SCRIPT,
});

export const handler = (req: Request): Response | Promise<Response> =>
  new URL(req.url).pathname === "/favicon.ico"
    ? new Response(null, { status: 204 })
    : serveAssets(req) ??
      serveComponents([SignIn, SignOut, Items, Rent, Rentals], req) ??
      new Response("Not found", { status: 404 });

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
