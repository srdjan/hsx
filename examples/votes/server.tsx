// @light-fp adapter -- example app
/**
 * Votes Example
 *
 * Two questions with live results. Open a question in two windows: a vote in
 * one window changes the bars in both. All windows with one question share one
 * read and one render.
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
  ok,
  place,
  type Region,
  serveRegion,
  share,
  watch,
} from "@srdjan/hsx/regions";
import { HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";

// The data, and its change feed

type Question = {
  readonly text: string;
  readonly votes: Map<string, number>;
  readonly listeners: Set<() => void>;
};

const question = (text: string, answers: readonly string[]): Question => ({
  text,
  votes: new Map(answers.map((answer) => [answer, 0])),
  listeners: new Set(),
});

const questions = new Map([
  ["drink", question("Tea or coffee?", ["Tea", "Coffee"])],
  ["season", question("Which season?", ["Spring", "Autumn", "Winter"])],
]);

const questionOf = (key: string): Question => {
  const found = questions.get(key);
  if (!found) throw new HsxHttpError(404, "Question not found");
  return found;
};

// The region. Its argument is the key that the windows share.

const resultsRoute = route("/questions/:key/results");

const results = share((
  key: string,
): Region<readonly (readonly [string, number])[], never> => {
  const { votes, listeners } = questionOf(key);
  return {
    target: id("results"),
    href: resultsRoute.bind({ key }),
    source: watch((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }, () => Promise.resolve(ok([...votes]))),
    view: (rows) => {
      const total = rows.reduce((sum, [, count]) => sum + count, 0);
      return (
        <dl class="stack">
          {rows.map(([answer, count]) => (
            <div>
              <dt>{answer}: {count}</dt>
              <dd>
                <meter
                  max={Math.max(total, 1)}
                  value={count}
                  aria-label={answer}
                >
                </meter>
              </dd>
            </div>
          ))}
        </dl>
      );
    },
    failed: () => <p role="alert">The results are not available.</p>,
  };
});

// The live region shows the result, so the response is empty.
const Vote = hsxComponent("/questions/:key/votes", {
  methods: ["POST"],
  status: 204,
  async handler(req, { key }) {
    const { votes, listeners } = questionOf(key);
    const answer = String((await req.formData()).get("answer"));
    const count = votes.get(answer);
    if (count === undefined) throw new HsxHttpError(400, "Unknown answer");
    votes.set(answer, count + 1);
    listeners.forEach((listener) => listener());
  },
  render: () => null,
});

const STYLES = `
  [data-page-panel] {
    padding: var(--space-5);
  }
`;

const Page = hsxPage(({ selected }: { readonly selected: string }) => {
  const { text, votes } = questionOf(selected);
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{text}</title>
        <link rel="stylesheet" href={HSX_STYLES_PATH} />
        <style>{STYLES}</style>
      </head>
      <body>
        <div class="shell">
          <main class="center stack" data-width="narrow">
            <div class="tabs">
              <nav aria-label="Questions">
                {[...questions].map(([key, { text }]) => (
                  <a
                    href={`/?question=${key}`}
                    aria-current={key === selected ? "page" : undefined}
                  >
                    {text}
                  </a>
                ))}
              </nav>
              <section class="stack" aria-label="Question" data-page-panel>
                <h1>{text}</h1>
                <form class="cluster" post={Vote.bind({ key: selected })}>
                  {[...votes.keys()].map((answer) => (
                    <button type="submit" name="answer" value={answer}>
                      {answer}
                    </button>
                  ))}
                </form>
                {place(results(selected), <p>Loading...</p>, true)}
              </section>
            </div>
          </main>
        </div>
      </body>
    </html>
  );
});

const components = [
  Vote,
  {
    ...resultsRoute,
    methods: ["GET"] as const,
    handle: async (req: Request) => {
      const key = resultsRoute.match(new URL(req.url).pathname)?.key ?? "";
      return questions.has(key)
        ? await serveRegion(req, results(key))
        : new Response("Question not found", { status: 404 });
    },
  },
];

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname, searchParams } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    const selected = searchParams.get("question") ?? "";
    return Page.render({
      selected: questions.has(selected) ? selected : "drink",
    });
  }
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
