# Rental shop: three design directions

Status: built. The owner accepted both recommendations on 2026-12-30.

## Problem

The example `rental-shop` starts with a name field, then shows a plain list, and
then a form with two dates. A person sees no available days and no total before
the rental is saved. The server accepts two rentals of one item for the same
days.

## What the research shows

- People had to select many dates to find an available one, and lost patience.
  They also want the price in the list ([Baymard, tours][tours]).
- A calendar must mark the days that are not available. People read the final
  cost with care and distrust late fees ([Baymard, accommodations][stays]).
- A calendar is good for a date range in the near future. A person must also be
  able to type the date ([NN/g, date input][dates]).
- Airbnb and Hygglo have the dates in the first search bar. Grover shows each
  product on a plain colored tile. Cal.com uses almost no color. This is an
  observation of their first screens on 2026-12-30, not a test result.

## Directions

**A. Dates first.** One bar has the two dates and the kind. The tiles show the
total for these dates. An item that is taken shows its next available days, and
a click selects them. It uses the date fields of the browser.

**B. All days in view.** Each item is a row, and each day is a cell. A person
selects the first and last day in the row. It compares days best. It has up to
168 day buttons (12 items, 14 days), so it needs its own keyboard control.

**C. One item at a time.** A large drawing, a month calendar, and the total. It
has the strongest look. A person must open each item to compare days.

Recommendation, accepted: A. It answers the question of the person with the
fewest steps, works best at 375 pixels, and needs no calendar of our own.

## Decisions

1. The direction: A.
2. The sign-in: at the rental, with a return to the same item and dates. The
   tests for the sign-in of a second window use the rental and not the filter.

One change from the draft: a click on a taken item opens the offer for its next
available days. The draft changed the days of the full list, and the person then
had to find the item again.

In each direction, the server refuses a rental for days that are taken, and the
answer gives the next available days.

[tours]: https://baymard.com/research-articles/tours-and-experiences-launch
[stays]: https://baymard.com/blog/new-research-travel-accommodations
[dates]: https://www.nngroup.com/articles/date-input/
