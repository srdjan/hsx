// @light-fp adapter -- example app
/**
 * Board Example
 *
 * A task board for two people. Open it in two windows, as Ana and as Ben.
 * Start to rename a card as Ana, then move or add a card as Ben: the text, the
 * selection, and the focus of Ana stay. Rename the same card as both: the
 * second save gets a 409, and the card shows both texts.
 */
import {
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  fail,
  ok,
  place,
  type Region,
  type Result,
  serveRegion,
  share,
  watch,
} from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data, and its change feed

const PEOPLE = ["Ana", "Ben", "Cy"] as const;
const COLUMNS = ["To do", "Doing", "Done"] as const;
const MAX_CARDS = 12;
const MAX_TITLE = 60;

type Person = typeof PEOPLE[number];
/** `version` counts the saved titles. `by` is the person who saved the last one. */
type Card = {
  readonly key: string;
  readonly title: string;
  readonly column: number;
  readonly version: number;
  readonly by: Person;
};
/**
 * The rename form of a person. `mine` is the text of a save that found a newer
 * version. The card then shows `mine` and the title of that version, `theirs`.
 */
type Draft = Omit<Card, "column" | "title"> & {
  readonly theirs: string;
  readonly mine?: string;
};

const seed = (title: string, column: number, index: number): Card => ({
  key: String(index + 1),
  title,
  column,
  version: 1,
  by: "Cy",
});

let cards: readonly Card[] = [
  seed("Write the release notes", 0, 0),
  seed("Fix the login form", 0, 1),
  seed("Review the price page", 1, 2),
  seed("Test the export", 1, 3),
  seed("Update the logo", 2, 4),
];
let nextKey = cards.length + 1;
let visits = 0;
const drafts = new Map<Person, Draft>();
/** The ID of the control that gets the focus when the used control goes away. */
const next = new Map<Person, string>();
/** The open live connections of each person. */
const viewers = new Map<Person, Set<() => void>>(
  PEOPLE.map((person) => [person, new Set()]),
);

const changed = (): void =>
  viewers.forEach((wakes) => wakes.forEach((wake) => wake()));

const isHere = (person: Person): boolean =>
  (viewers.get(person)?.size ?? 0) > 0;

const personOf = (name: string | null): Person | undefined =>
  PEOPLE.find((person) => person === name);

const knownPerson = (name: string): Person => {
  const person = personOf(name);
  if (!person) throw new HsxHttpError(404, "Person not found");
  return person;
};

// Reject unknown cards before reading the body. After the await, get the current card.
const cardOf = (key: string): Card => {
  const card = cards.find((card) => card.key === key);
  if (!card) throw new HsxHttpError(404, "Card not found");
  return card;
};

const titleOf = async (req: Request): Promise<Result<string, string>> => {
  const title = String((await req.formData()).get("title") ?? "").trim();
  if (title === "") return fail("Enter a title.");
  return title.length > MAX_TITLE
    ? fail(`Use at most ${MAX_TITLE} characters.`)
    : ok(title);
};

// The region. Each person has a different view, so the person is the key.

const boardRoute = route("/:who/board");

const board = share((who: Person): Region<Person, never> => ({
  target: id("board"),
  href: boardRoute.bind({ who }),
  source: watch((wake) => {
    viewers.get(who)?.add(wake);
    changed();
    return () => {
      viewers.get(who)?.delete(wake);
      changed();
    };
  }, () => Promise.resolve(ok(who))),
  view: (person) => <Board who={person} />,
  failed: () => <p role="alert">The board is not available.</p>,
}));

// The changes. The live region shows each result, so the responses are empty.

const AddCard = hsxComponent("/:who/cards", {
  methods: ["POST"],
  async handler(req, { who }) {
    const person = knownPerson(who);
    const title = await titleOf(req);
    const added = title.ok && cards.length >= MAX_CARDS
      ? fail("The board is full.")
      : title;
    if (!added.ok) return { who: person, error: added.error };
    const key = String(nextKey++);
    cards = [
      ...cards,
      { key, title: added.value, column: 0, version: 1, by: person },
    ];
    changed();
    return { who: person };
  },
  render: (props) => <AddForm {...props} />,
});

const CardItem = hsxComponent("/:who/cards/:key", {
  methods: ["PUT"],
  status: 204,
  async handler(req, { who, key }) {
    const person = knownPerson(who);
    cardOf(key);
    const title = await titleOf(req);
    const card = cardOf(key);
    const draft = drafts.get(person);
    if (!title.ok) throw new HsxHttpError(400, title.error);
    if (draft?.key !== key) throw new HsxHttpError(400, "Open the card first");
    if (draft.version !== card.version) {
      const { version, by, title: theirs } = card;
      drafts.set(person, { key, version, by, theirs, mine: title.value });
      next.set(person, `mine-${key}`);
      changed();
      throw new HsxHttpError(409, "The card changed");
    }
    const saved = {
      ...card,
      title: title.value,
      version: card.version + 1,
      by: person,
    };
    cards = cards.map((other) => other === card ? saved : other);
    drafts.delete(person);
    next.set(person, `rename-${key}`);
    changed();
  },
  render: () => null,
});

const CardDraft = hsxComponent("/:who/cards/:key/draft", {
  methods: ["POST", "DELETE"],
  status: 204,
  handler(req, { who, key }) {
    const person = knownPerson(who);
    const { version, by, title: theirs } = cardOf(key);
    if (req.method === "POST") drafts.set(person, { key, version, by, theirs });
    else drafts.delete(person);
    next.set(person, req.method === "POST" ? `title-${key}` : `rename-${key}`);
    changed();
  },
  render: () => null,
});

const MoveCard = hsxComponent("/:who/cards/:key/move", {
  methods: ["POST"],
  status: 204,
  async handler(req, { who, key }) {
    knownPerson(who);
    cardOf(key);
    const by = (await req.formData()).get("by") === "-1" ? -1 : 1;
    const card = cardOf(key);
    const column = card.column + by;
    if (column < 0 || column >= COLUMNS.length) return;
    cards = [...cards.filter((other) => other !== card), { ...card, column }];
    changed();
  },
  render: () => null,
});

// The views

type Viewer = { readonly who: Person };

const AddForm = ({ who, error }: Viewer & { readonly error?: string }) => (
  <form
    id="add"
    class="cluster"
    data-page-add
    post={AddCard.bind({ who })}
    target={id("add")}
    swap="outerHTML"
  >
    <label for="new-title">New card</label>
    <input
      id="new-title"
      name="title"
      required
      maxLength={MAX_TITLE}
      aria-invalid={error ? "true" : undefined}
      aria-describedby={error ? "add-error" : undefined}
    />
    <button id="add-button" type="submit" data-variant="primary">Add</button>
    {error
      ? <p id="add-error" role="alert" data-tone="danger">{error}</p>
      : null}
  </form>
);

const CardView = ({ who, card }: Viewer & { readonly card: Card }) => {
  const { key, title, column } = card;
  const params = { who, key };
  const own = drafts.get(who);
  const draft = own?.key === key ? own : undefined;
  const editors = PEOPLE.filter((person) =>
    person !== who && isHere(person) && drafts.get(person)?.key === key
  );
  const focus = (name: string) => next.get(who) === name;
  const move = (by: -1 | 1, label: string, sign: string) => (
    <button
      type="button"
      data-size="sm"
      post={MoveCard.bind(params)}
      vals={{ by }}
      aria-label={`Move ${title} ${label}`}
      aria-disabled={COLUMNS[column + by] ? undefined : "true"}
    >
      {sign}
    </button>
  );
  return (
    <li id={`card-${key}`} class="card stack" data-page-card>
      {editors.map((person) => (
        <small class="badge" data-tone="info">{person} is editing</small>
      ))}
      {draft?.mine !== undefined
        ? (
          <div class="stack" role="alert">
            <b>{draft.by} changed this card</b>
            <p>
              <small>Yours</small>
              <br />
              {draft.mine}
            </p>
            <p>
              <small>Theirs</small>
              <br />
              {draft.theirs}
            </p>
            <div class="cluster">
              <button
                id={`mine-${key}`}
                type="button"
                put={CardItem.bind(params)}
                vals={{ title: draft.mine }}
                data-variant="primary"
                autoFocus={focus(`mine-${key}`)}
              >
                Keep mine
              </button>
              <button type="button" delete={CardDraft.bind(params)}>
                Take theirs
              </button>
            </div>
          </div>
        )
        : draft
        ? (
          <form class="stack" put={CardItem.bind(params)}>
            <label for={`title-${key}`}>Title</label>
            <input
              id={`title-${key}`}
              name="title"
              value={draft.theirs}
              required
              pattern="\s*\S[\s\S]*"
              title="Enter at least one non-space character."
              maxLength={MAX_TITLE}
              autoFocus={focus(`title-${key}`)}
            />
            <div class="cluster">
              <button type="submit" data-variant="primary">Save</button>
              <button type="button" delete={CardDraft.bind(params)}>
                Cancel
              </button>
            </div>
          </form>
        )
        : (
          <>
            <b>{title}</b>
            <div class="cluster">
              {move(-1, "left", "\u2190")}
              {move(1, "right", "\u2192")}
              <button
                id={`rename-${key}`}
                type="button"
                data-size="sm"
                post={CardDraft.bind(params)}
                aria-label={`Rename ${title}`}
                autoFocus={focus(`rename-${key}`)}
              >
                Rename
              </button>
            </div>
          </>
        )}
    </li>
  );
};

const Board = ({ who }: Viewer) => (
  <div class="stack">
    <p role="status">Here: {PEOPLE.filter(isHere).join(", ")}</p>
    <div class="grid" data-page-columns>
      {COLUMNS.map((name, column) => (
        <section class="stack" aria-labelledby={`column-${column}`}>
          <h2 id={`column-${column}`}>{name}</h2>
          <ul id={`cards-${column}`} role="list" class="stack">
            {cards.filter((card) =>
              card.column === column
            ).map((card) =>
              CardView({ who, card })
            )}
          </ul>
        </section>
      ))}
    </div>
  </div>
);

const STYLES = `
  [data-page-top] {
    justify-content: space-between;
  }
  [data-page-top] [aria-current] {
    color: inherit;
    font-weight: var(--font-weight-bold);
  }
  [data-page-add] label,
  [data-page-add] p {
    flex-basis: 100%;
    margin: 0;
  }
  [data-page-add] input {
    flex: 1;
    inline-size: auto;
  }
  [data-page-columns] {
    --grid-min: 15rem;
    --gap: var(--space-4);
    align-items: start;
  }
  [data-page-columns] h2 {
    font-size: var(--font-size-h5);
  }
  [data-page-card] {
    padding: var(--space-3);
  }
  [data-page-card] [aria-disabled] {
    opacity: 0.4;
  }
  [data-page-card] p {
    margin: 0;
  }
  [data-page-card] small {
    align-self: start;
  }
`;

const Page = hsxPage(({ who }: Viewer) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Board: {who}</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <header class="cluster" data-page-top>
            <h1>Board</h1>
            <nav class="cluster" aria-label="Person">
              {PEOPLE.map((person) => (
                <a
                  href={`/?as=${person}`}
                  aria-current={person === who ? "page" : undefined}
                >
                  {person}
                </a>
              ))}
            </nav>
          </header>
          <AddForm who={who} />
          {place(board(who), <p>Loading...</p>, "morph")}
        </main>
      </div>
    </body>
  </html>
));

const components = [
  AddCard,
  CardItem,
  CardDraft,
  MoveCard,
  {
    ...boardRoute,
    methods: ["GET"] as const,
    handle: async (req: Request) => {
      const who = personOf(
        boardRoute.match(new URL(req.url).pathname)?.who ?? null,
      );
      return who
        ? await serveRegion(req, board(who))
        : new Response("Person not found", { status: 404 });
    },
  },
];

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/") {
    const who = personOf(url.searchParams.get("as"));
    if (who) return Page.render({ who });
    // Each new window gets the next person, so two windows show two people.
    url.searchParams.set("as", PEOPLE[visits++ % PEOPLE.length]);
    return Response.redirect(url, 303);
  }
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
