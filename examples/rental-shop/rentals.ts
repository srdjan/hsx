// @light-fp adapter -- example app
/** The days of a rental, and the rentals that the shop keeps in memory. */
import { type Item, ITEMS } from "./items.tsx";

type Day = Temporal.PlainDate;
/** The first and the last day are both included. */
export type Trip = { readonly from: Day; readonly to: Day };

const MOST_DAYS = 30;
export const today = () => Temporal.Now.plainDateISO();
export const before = (one: Day, other: Day) =>
  Temporal.PlainDate.compare(one, other) < 0;
export const daysOf = ({ from, to }: Trip) => from.until(to).days + 1;

export const dayOf = (text = ""): Day | undefined => {
  try {
    return /^\d{4}-/.test(text) ? Temporal.PlainDate.from(text) : undefined;
  } catch {
    return undefined;
  }
};

export const tripOf = (
  days: { readonly from: string; readonly to: string },
): Trip => ({
  from: Temporal.PlainDate.from(days.from),
  to: Temporal.PlainDate.from(days.to),
});
export const textOf = ({ from, to }: Trip) => ({
  from: from.toString(),
  to: to.toString(),
});

/** The rules for both forms. The rule of the last day reads the first day. */
export const CHECK = {
  from: (from: string) => {
    const first = dayOf(from);
    if (!first) return "Enter a day.";
    if (before(first, today())) return "Select today or a later day.";
  },
  to: (to: string, days: { readonly from?: string }) => {
    const first = dayOf(days.from);
    const last = dayOf(to);
    if (!last) return "Enter a day.";
    if (!first) return;
    if (before(last, first)) return "The last day is before the first day.";
    if (daysOf({ from: first, to: last }) > MOST_DAYS) {
      return `Select at most ${MOST_DAYS} days.`;
    }
  },
};

export type Rental = Trip & {
  readonly id: number;
  readonly item: Item;
  readonly user: string;
};

let lastRental = 0;
const rental = (item: Item, user: string, trip: Trip): Rental => ({
  id: ++lastRental,
  item,
  user,
  ...trip,
});

/** The newest first. Another person already has some of the items. */
let rentals: readonly Rental[] = [
  { item: 4, first: 0, last: 4 },
  { item: 8, first: 2, last: 4 },
  { item: 12, first: 1, last: 1 },
  { item: 2, first: 6, last: 8 },
  { item: 3, first: 5, last: 7 },
].map(({ item, first, last }) =>
  rental(ITEMS[item - 1], "Ana", {
    from: today().add({ days: first }),
    to: today().add({ days: last }),
  })
);

export const rentalsOf = (user: string) =>
  rentals.filter((rental) => rental.user === user);

/** The shop keeps the 50 newest rentals. */
export const rent = (item: Item, user: string, trip: Trip): Rental => {
  const done = rental(item, user, trip);
  rentals = [done, ...rentals].slice(0, 50);
  return done;
};

export const isFree = (item: Item, { from, to }: Trip) =>
  !rentals.some((other) =>
    other.item === item && !before(to, other.from) && !before(other.to, from)
  );

/** The same days, or the next available days for a rental of this length. */
export const available = (item: Item, trip: Trip): Trip =>
  isFree(item, trip) ? trip : available(item, {
    from: trip.from.add({ days: 1 }),
    to: trip.to.add({ days: 1 }),
  });
