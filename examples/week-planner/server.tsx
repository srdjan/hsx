// @light-fp adapter -- example app
/**
 * Week Planner Example
 *
 * One room and one week. Open it in two windows. Drag a booking to another day
 * and time, or drag its lower edge to change the length. Select a booking to
 * get buttons that do the same with the keyboard and without JavaScript. Hold
 * a booking in one window, move it in the other window, then drop it: the drop
 * gets "changed first", and a button applies it to the new state.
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
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The week, and its bookings

const SLOT = 30;
const SLOTS = 20;
const OPEN = Temporal.PlainTime.from("08:00");
const CLOSE = OPEN.add({ minutes: SLOT * SLOTS });
const MONDAY = Temporal.PlainDate.from("2027-03-22");

const clock = (time: Temporal.PlainTime): string =>
  time.toString({ smallestUnit: "minute" });
const list = (
  length: number,
  item: (n: number) => string,
): [string, ...string[]] => [
  item(0),
  ...Array.from({ length: length - 1 }, (_, n) => item(n + 1)),
];
const DAYS = list(7, (n) => MONDAY.add({ days: n }).toString());
const TIMES = list(SLOTS, (n) => clock(OPEN.add({ minutes: n * SLOT })));

/** `version` counts the changes. A form with an old version gets a 409. */
type Booking = {
  readonly key: string;
  readonly title: string;
  readonly start: Temporal.PlainDateTime;
  readonly minutes: number;
  readonly version: number;
};

let bookings: readonly Booking[] = ([
  ["Design review", "2027-03-23T10:00", 60],
  ["Call with Tokyo", "2027-03-24T09:00", 90],
  ["Board lunch", "2027-03-24T12:00", 60],
  ["Interviews", "2027-03-26T13:00", 120],
] as const).map(([title, from, minutes], n) => ({
  key: String(n + 1),
  title,
  start: Temporal.PlainDateTime.from(from),
  minutes,
  version: 1,
}));
const feed = changes();

const STEP_NAMES = [
  "earlier",
  "later",
  "previous",
  "next",
  "shorter",
  "longer",
] as const;
type Step = typeof STEP_NAMES[number];
type StepChange = {
  readonly label: string;
  readonly move: { readonly days?: number; readonly minutes?: number };
  readonly grow: number;
};
const STEPS: Readonly<Record<Step, StepChange>> = {
  earlier: { label: "Earlier", move: { minutes: -SLOT }, grow: 0 },
  later: { label: "Later", move: { minutes: SLOT }, grow: 0 },
  previous: { label: "Previous day", move: { days: -1 }, grow: 0 },
  next: { label: "Next day", move: { days: 1 }, grow: 0 },
  shorter: { label: "Shorter", move: { minutes: 0 }, grow: -SLOT },
  longer: { label: "Longer", move: { minutes: 0 }, grow: SLOT },
};

// A drag sends `how`, with the `day` and the `time` of its targets. A button
// sends `step`. `again` comes from the form of a 409.
const move = formFields({
  version: { required: true },
  how: { choices: ["move", "size"] },
  step: { choices: STEP_NAMES },
  day: { choices: DAYS },
  time: { choices: TIMES },
  again: { choices: ["yes"] },
});
type Sent = Extract<ReturnType<typeof move.parse>, { ok: true }>["value"];

const dayName = (date: Temporal.PlainDate): string =>
  date.toLocaleString("en-GB", { weekday: "short" });
const endOf = (b: Booking): Temporal.PlainDateTime =>
  b.start.add({ minutes: b.minutes });
const span = (b: Booking): string =>
  `${dayName(b.start.toPlainDate())} ${clock(b.start.toPlainTime())} to ${
    clock(endOf(b).toPlainTime())
  }`;

/** The booking after the change. A click on a booking changes nothing. */
const changed = (b: Booking, { how, step, day, time }: Sent): Booking => {
  if (how === "move" && day && time) {
    return { ...b, start: Temporal.PlainDate.from(day).toPlainDateTime(time) };
  }
  if (how === "size" && time) {
    const last = b.start.toPlainTime().until(time).total("minutes");
    return { ...b, minutes: last + SLOT };
  }
  return step
    ? {
      ...b,
      start: b.start.add(STEPS[step].move),
      minutes: b.minutes + STEPS[step].grow,
    }
    : b;
};

const before = (a: Temporal.PlainDateTime, b: Temporal.PlainDateTime) =>
  Temporal.PlainDateTime.compare(a, b) < 0;

/** The reason why the room cannot have this booking. */
const refusal = (b: Booking): string | undefined => {
  const day = b.start.toPlainDate();
  const fits = b.minutes >= SLOT && DAYS.includes(day.toString()) &&
    !before(b.start, day.toPlainDateTime(OPEN)) &&
    !before(day.toPlainDateTime(CLOSE), endOf(b));
  if (!fits) return `Keep ${b.title} in this week, from 08:00 to 18:00.`;
  const other = bookings.find((other) =>
    other.key !== b.key && before(other.start, endOf(b)) &&
    before(b.start, endOf(other))
  );
  return other && `${b.title} cannot overlap ${other.title}.`;
};

// The change. The live region shows the week, so the response is a message.

type Outcome =
  | { readonly tag: "done"; readonly text: string; readonly again?: boolean }
  | { readonly tag: "refused"; readonly text: string }
  | { readonly tag: "conflict"; readonly now: Booking; readonly sent: Sent };

const ids = { week: id("week"), notice: id("notice") };
const STATUS = { done: 200, refused: 422, conflict: 409 } as const;
const SHOW_REFUSALS = { "409": "swap:innerHTML", "422": "swap:innerHTML" };

const change = (key: string, sent: Sent): Outcome => {
  const old = bookings.find((b) => b.key === key);
  if (!old) throw new HsxHttpError(404, "Booking not found");
  if (sent.version !== String(old.version)) {
    return { tag: "conflict", now: old, sent };
  }
  const next = changed(old, sent);
  const text = `${next.title}: ${span(next)}.`;
  if (next === old) return { tag: "done", text };
  const reason = refusal(next);
  if (reason) return { tag: "refused", text: reason };
  bookings = bookings.map((b) =>
    b === old ? { ...next, version: old.version + 1 } : b
  );
  feed.notify();
  return { tag: "done", text, again: sent.again === "yes" };
};

/** `used` is the ID of the button that sent the form: the grip, or a step. */
type Answer = Outcome & { readonly used?: string };

const Move = hsxComponent("/bookings/:key", {
  methods: ["POST"],
  async handler(req, { key }): Promise<Answer> {
    const sent = move.parse(await req.formData());
    if (!sent.ok) return { tag: "refused", text: `Check ${sent.error.field}.` };
    const used = `${sent.value.step ?? "grip"}-${key}`;
    return { ...change(key, sent.value), used };
  },
  status: (o) => STATUS[o.tag],
  render: (o) => <Notice {...o} />,
  // Without JavaScript, the page comes again with the buttons of the booking.
  native: (o) => Page.render({ answer: o }, { status: STATUS[o.tag] }),
});

// The views

const Notice = (o: Outcome) =>
  o.tag === "conflict"
    ? (
      <form
        class="cluster"
        post={Move.bind({ key: o.now.key })}
        target={ids.notice}
        statusSwap={SHOW_REFUSALS}
      >
        <p>{o.now.title} changed first. It is now at {span(o.now)}.</p>
        {Object.entries({
          ...o.sent,
          version: String(o.now.version),
          again: "yes",
        }).map(([name, value]) => (
          <input type="hidden" name={name} value={value} />
        ))}
        <button type="submit" variant="primary" autoFocus>
          Apply my change
        </button>
      </form>
    )
    // The button that had the focus goes away, so the message takes the focus.
    : o.tag === "done" && o.again
    ? <p tabIndex={-1} autoFocus>{o.text}</p>
    : <p>{o.text}</p>;

// Each booking stays a child of the same element, so a move to another day
// changes only its style, and the button that a person used keeps the focus.
const BookingView = (
  { b, used }: { readonly b: Booking; readonly used?: string },
) => {
  const { key, title, start } = b;
  const column = DAYS.indexOf(start.toPlainDate().toString()) + 1;
  return (
    <form
      id={`booking-${key}`}
      data-page-booking={column > 5 ? "late" : "early"}
      data-page-open={used?.endsWith(`-${key}`)}
      data-tone="info"
      style={{
        "--column": column,
        "--row": start.toPlainTime().since(OPEN).total("minutes") / SLOT + 2,
        "--rows": b.minutes / SLOT,
      }}
      post={Move.bind({ key })}
      target={ids.notice}
      statusSwap={SHOW_REFUSALS}
    >
      <input type="hidden" {...move.attrs.version} value={String(b.version)} />
      <button
        type="submit"
        id={`grip-${key}`}
        name="how"
        value="move"
        drag
        data-page-grip
      >
        {title}
        <small>{span(b)}</small>
      </button>
      <span data-page-steps>
        {STEP_NAMES.map((step) => (
          <button
            type="submit"
            id={`${step}-${key}`}
            name="step"
            value={step}
            size="sm"
            autoFocus={used === `${step}-${key}`}
          >
            {STEPS[step].label}
          </button>
        ))}
      </span>
      <button
        type="submit"
        name="how"
        value="size"
        drag
        data-page-edge
        tabIndex={-1}
        aria-label={`Change the end of ${title}`}
      />
    </form>
  );
};

const Week = (
  { list, used }: { readonly list: readonly Booking[]; readonly used?: string },
) => (
  <div data-page-week>
    <div data-page-days>
      <div data-page-times aria-hidden="true">
        {TIMES.map((time) => (
          <i drop={{ time }}>{time.endsWith("00") ? time : null}</i>
        ))}
      </div>
      {DAYS.map((day, n) => (
        <div data-page-day drop={{ day }} style={{ "--column": n + 1 }}>
          <h2>{dayName(Temporal.PlainDate.from(day))} {day.slice(-2)}</h2>
        </div>
      ))}
      {list.map((b) => BookingView({ b, used }))}
    </div>
  </div>
);

const weekRoute = route("/week");
const week = share((): Region<readonly Booking[], never> => ({
  target: ids.week,
  href: weekRoute.bind(),
  source: watch(feed.on(), () => Promise.resolve(ok(bookings))),
  view: (list) => <Week list={list} />,
  failed: () => <p role="alert">The week is not available.</p>,
}))();

const STYLES = `
  [data-page-notice] { min-block-size: var(--control-height); }
  [data-page-week] { overflow-x: auto; padding-block-end: 7rem; }
  [data-page-days] { --slot: 1.75rem; --head: 2rem; position: relative; display: grid; min-inline-size: 52rem; padding-inline-start: 3rem; }
  [data-page-days] { grid-template: var(--head) repeat(${SLOTS}, var(--slot)) / repeat(7, minmax(7rem, 1fr)); }
  [data-page-times] { position: absolute; inset: var(--head) 0 0; display: grid; grid-auto-rows: var(--slot); }
  [data-page-times] { color: var(--color-text-secondary); font-size: var(--font-size-body-3); }
  [data-page-times] i, [data-page-day] { border: 0 solid var(--color-border-subtle); font-style: normal; }
  [data-page-times] i { border-block-start-width: 1px; }
  [data-page-day] { grid-area: 1 / var(--column) / -1; border-inline-start-width: 1px; }
  [data-page-day] h2 { font-size: var(--font-size-body-2); }
  [data-page-days] [data-hsx-over] { background: color-mix(in srgb, currentColor 12%, transparent); }
  [data-page-booking] { position: relative; grid-area: var(--row) / var(--column) / span var(--rows); margin: 0; }
  [data-page-booking] { background: var(--tone-bg); border: 1px solid var(--tone-border); border-radius: var(--radius-4); }
  [data-page-booking]:focus-within { z-index: 1; }
  [data-page-booking][data-hsx-dragging] { z-index: 2; opacity: 0.8; }
  [data-page-booking][data-hsx-dragging="move"] { translate: var(--hsx-drag-x) var(--hsx-drag-y); }
  [data-page-booking][data-hsx-dragging="size"] { block-size: calc(100% + var(--hsx-drag-y)); }
  [data-page-grip], [data-page-edge] { all: unset; box-sizing: border-box; }
  [data-page-grip] { display: block; inline-size: 100%; block-size: 100%; overflow: hidden; cursor: grab; }
  [data-page-grip] { padding-inline: var(--space-2); font-size: var(--font-size-body-2); }
  [data-page-grip]:focus-visible { outline: 2px solid var(--color-focus-ring); }
  [data-page-grip] small { display: block; color: inherit; }
  [data-page-edge] { position: absolute; inset: auto 0 0; block-size: 0.5rem; cursor: ns-resize; }
  [data-page-steps] { display: none; position: absolute; inset: 100% auto auto 0; inline-size: 14rem; }
  [data-page-steps] { flex-wrap: wrap; gap: var(--space-1); padding: var(--space-2); background: var(--color-bg-raised); }
  [data-page-steps] { border: 1px solid var(--color-border-subtle); border-radius: var(--radius-4); }
  [data-page-booking="late"] [data-page-steps] { inset-inline: auto 0; }
  [data-page-booking]:is([data-page-open], :focus-within):not([data-hsx-dragging]) [data-page-steps] { display: flex; }
`;

const Page = hsxPage(({ answer }: { readonly answer?: Answer }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Week planner</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Room Atlas, 22 to 28 March 2027</h1>
          <div id="notice" role="status" data-page-notice>
            {answer ? <Notice {...answer} /> : null}
          </div>
          {place(week, <Week list={bookings} used={answer?.used} />, "morph")}
        </main>
      </div>
    </body>
  </html>
));

const components = [Move, {
  ...weekRoute,
  methods: ["GET"] as const,
  handle: (req: Request) => serveRegion(req, week),
}];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render({});
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
