// @light-fp adapter -- example app
/**
 * Articles with a tag filter and pages. Open the list in two windows. Delete an
 * article in one window, then click its title in the other: the error shows in
 * the page, and Back returns to the list. Without JavaScript, "Favorite" on
 * page 2 of a tag keeps the tag and the page.
 */
import {
  type ErrorPage,
  hsxComponent,
  HsxHttpError,
  hsxPage,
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
const TAGS = ["deno", "htmx", "css", "forms"] as const;
type Tag = typeof TAGS[number];
type Article = Readonly<
  { slug: string; title: string; tag: Tag; text: string; favorites: number }
>;
const articles = new Map<string, Article>(
  Array.from({ length: 24 }, (_, index) => {
    const tag = TAGS[index % TAGS.length];
    const slug = `report-${index + 1}`;
    return [slug, {
      slug,
      tag,
      title: `Report ${index + 1} about ${tag}`,
      text: `The team tested ${tag} for one week. This report has the results.`,
      favorites: index % 3,
    }];
  }),
);
const SIZE = 4;

const find = (slug: string): Article => {
  const article = articles.get(slug);
  if (!article) throw new HsxHttpError(404, "Article not found");
  return article;
};
const total = () =>
  [...articles.values()].reduce((sum, { favorites }) => sum + favorites, 0);

// The tag and the page number are in the address.
type View = Readonly<{ tag?: Tag; page: number }>;
const viewOf = ({ searchParams }: URL): View => {
  const page = Number(searchParams.get("page") ?? 1);
  return {
    tag: TAGS.find((tag) => tag === searchParams.get("tag")),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
};
const listHref = ({ tag, page }: View): string => {
  const query = new URLSearchParams({
    ...(tag ? { tag } : {}),
    ...(page > 1 ? { page: String(page) } : {}),
  }).toString();
  return query ? `/?${query}` : "/";
};

// The page
const STYLES = `
  [data-page-nav] > p { margin: 0; margin-inline-start: auto; }
  [data-page-rows] { padding: 0; list-style: none; }
  [data-page-rows] > li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-2) var(--space-3); padding-block: var(--space-2); border-block-end: 1px solid var(--color-border-subtle); }
  [data-page-rows] form, [data-page-actions] form { margin: 0; }
  [data-page-tags] [aria-current] { font-weight: 700; }
`;

/** The favorites of all articles. Each answer of "Favorite" brings it again. */
const Total = ({ oob = false }: { readonly oob?: boolean }) => (
  <p id="total" role="status" swapOob={oob ? "outerMorph" : undefined}>
    {total()} favorites
  </p>
);

type Shell = Readonly<{ title: string; children: Renderable }>;
const Page = hsxPage(({ title, children }: Shell) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title}</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body boostInherited>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <nav class="cluster" aria-label="Newsroom" data-page-nav>
            <a href="/">Articles</a>
            <Total />
          </nav>
          <h1>{title}</h1>
          {children}
        </main>
      </div>
    </body>
  </html>
));

/** Another window deleted the article: the text of the error shows here. */
const GONE = { "404": "swap:innerHTML" };

/** HTMX changes this form. A browser without JavaScript sends it. */
const FavoriteForm = ({ slug, title, favorites }: Article) => (
  <form
    method="post"
    post={Favorite.bind({ slug })}
    target="this"
    swap="outerMorph"
    statusSwap={GONE}
  >
    <button
      type="submit"
      id={`favorite-${slug}`}
      aria-label={`Favorite ${title}: ${favorites}`}
    >
      Favorite {favorites}
    </button>
  </form>
);

// The list
const List = ({ tag, page }: View) => {
  const found = [...articles.values()].filter((one) => !tag || one.tag === tag);
  const pages = Math.max(1, Math.ceil(found.length / SIZE));
  const at = Math.min(page, pages);
  return (
    <>
      <nav class="cluster" aria-label="Tags" data-page-tags>
        <a href="/" aria-current={tag ? undefined : "true"}>All</a>
        {TAGS.map((one) => (
          <a
            href={listHref({ tag: one, page: 1 })}
            aria-current={one === tag ? "true" : undefined}
          >
            {one}
          </a>
        ))}
      </nav>
      {found.length === 0 && <p>No articles.</p>}
      <ul data-page-rows>
        {found.slice((at - 1) * SIZE, at * SIZE).map((article) => (
          <li>
            <a href={Story.bind({ slug: article.slug }).path}>
              {article.title}
            </a>
            <FavoriteForm {...article} />
          </li>
        ))}
      </ul>
      <nav class="cluster" aria-label="Pages">
        {at > 1 && <a href={listHref({ tag, page: at - 1 })}>Previous</a>}
        <span>Page {at} of {pages}</span>
        {at < pages && <a href={listHref({ tag, page: at + 1 })}>Next</a>}
      </nav>
    </>
  );
};

const Home = hsxComponent("/", {
  handler: (req) => viewOf(new URL(req.url)),
  render: (view) => <List {...view} />,
  native: (view) =>
    Page.render({ title: "Articles", children: <List {...view} /> }),
});

// One article
const Body = (article: Article) => (
  <article class="stack">
    <p>{article.text}</p>
    <div class="cluster" data-page-actions>
      <FavoriteForm {...article} />
      <form
        method="post"
        post={Remove.bind({ slug: article.slug })}
        statusSwap={GONE}
      >
        <button type="submit" data-variant="danger">Delete</button>
      </form>
    </div>
  </article>
);

const Story = hsxComponent("/articles/:slug", {
  handler: (_req, { slug }) => find(slug),
  render: (article) => <Body {...article} />,
  native: (article) =>
    Page.render({ title: article.title, children: <Body {...article} /> }),
});

// The changes. "back" returns a browser form to the page that sent it, so the
// list keeps its tag and its page number.
const Favorite = hsxComponent("/articles/:slug/favorite", {
  methods: ["POST"],
  handler: (_req, { slug }) => {
    const article = find(slug);
    const next = {
      ...article,
      favorites: Math.min(article.favorites + 1, 999),
    };
    articles.set(slug, next);
    return next;
  },
  render: (article) => (
    <>
      <FavoriteForm {...article} />
      <Total oob />
    </>
  ),
  native: "back",
});

const Remove = hsxComponent("/articles/:slug/delete", {
  methods: ["POST"],
  handler: (_req, { slug }) => ({ removed: articles.delete(find(slug).slug) }),
  leave: () => Home.bind(),
  render: () => <p>Deleted.</p>,
});

/** Each error of a component, and an unknown address, in the layout. */
const errorPage: ErrorPage = ({ status, message }) =>
  Page.render({
    title: message,
    children: <a href="/">Show all articles</a>,
  }, { status });

export const handler = (req: Request): Response | Promise<Response> =>
  new URL(req.url).pathname === "/favicon.ico"
    ? new Response(null, { status: 204 })
    : serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
      serveComponents([Home, Story, Favorite, Remove], req, { errorPage }) ??
      errorPage({ status: 404, message: "Page not found" });

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
