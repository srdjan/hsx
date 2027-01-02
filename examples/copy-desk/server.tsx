// @light-fp adapter -- example app
/**
 * Open two windows. Change the headline in one and the byline in the other.
 * Save both drafts. Then edit the same field in both windows and save again.
 */
import {
  hsxComponent,
  hsxPage,
  id,
  limitBody,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { HsxHttpError } from "@srdjan/hsx/components";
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

const fields = ["headline", "summary", "byline"] as const;
const labels = { headline: "Headline", summary: "Summary", byline: "Byline" };
const limits = { headline: 120, summary: 600, byline: 80 };
const inputs = [
  "base",
  "seen",
  ...fields,
  ...fields.map((key) => `choice-${key}`),
];
type Field = typeof fields[number];
type Copy = Readonly<Record<Field, string>>;
type Article = Copy & { readonly revision: number };
type Editor = {
  readonly base: number;
  readonly draft: Copy;
  readonly message?: string;
  readonly review?: {
    readonly original: Article | undefined;
    readonly published: Article;
    readonly conflicts: readonly Field[];
  };
};

let published: Article = {
  revision: 1,
  headline: "Night trains return on Friday",
  summary: "The last train leaves Central Station at midnight.",
  byline: "Sam Lee",
};
let history: readonly Article[] = [published];
const listeners = new Set<() => void>();

const publish = (copy: Copy): void => {
  published = { ...copy, revision: published.revision + 1 };
  history = [...history, published].slice(-8);
  listeners.forEach((wake) => wake());
};

const preview = (article: Article) => (
  <article class="stack" data-page-story>
    <header>Published · Revision {article.revision}</header>
    <h2>{article.headline}</h2>
    <p>{article.summary}</p>
    <footer>By {article.byline}</footer>
  </article>
);

const liveRoute = route("/published");
const live = share((): Region<Article, never> => ({
  target: id("published"),
  href: liveRoute.bind(),
  source: watch((wake) => {
    listeners.add(wake);
    return () => listeners.delete(wake);
  }, () => Promise.resolve(ok(published))),
  view: preview,
  failed: () => <p role="alert">The published text is unavailable.</p>,
}));

const current = (): Editor => ({ base: published.revision, draft: published });

// Read the latest revision only after the request body arrives. No other
// request can publish between the comparison and the write.
const save = (form: FormData | null): Result<Editor, Editor> => {
  if (
    !form ||
    [...form.keys()].some((key) =>
      !inputs.includes(key) || form.getAll(key).length !== 1
    )
  ) return fail({ ...current(), message: "Send one value for each field." });
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.replace(/\r\n?/g, "\n") : "";
  };
  const draft = {
    headline: text("headline"),
    summary: text("summary"),
    byline: text("byline"),
  };
  const base = Number(text("base"));
  const validBase = Number.isSafeInteger(base) &&
    text("base") === String(base) &&
    base >= 1 && base <= published.revision;
  const seen = form.has("seen") ? Number(text("seen")) : undefined;
  const choice = (key: Field) => text(`choice-${key}`);
  const original = history.find((item) => item.revision === base);
  const conflicts = fields.filter((key) =>
    choice(key) || (draft[key] !== published[key] &&
      draft[key] !== original?.[key] && published[key] !== original?.[key])
  );
  const review = { original, published, conflicts };
  const refuse = (message: string) =>
    fail({
      ...(validBase ? { base, draft } : current()),
      review: validBase && seen !== undefined ? review : undefined,
      message,
    });
  const invalid = fields.find((key) =>
    !draft[key].trim() || draft[key].length > limits[key] ||
    (key !== "summary" && draft[key].includes("\n"))
  );
  if (invalid) {
    return refuse(`Enter a ${invalid} of 1 to ${limits[invalid]} characters.`);
  }

  if (
    !validBase ||
    (seen !== undefined &&
      (!Number.isSafeInteger(seen) || text("seen") !== String(seen) ||
        seen < base ||
        seen > published.revision)) ||
    fields.some((key) =>
      form.has(`choice-${key}`) &&
      (seen === undefined ||
        !["original", "published", "draft"].includes(choice(key)))
    )
  ) return refuse("Check the revision and your choices.");

  const stale = seen !== undefined && seen !== published.revision;
  // If the base is gone, compare every difference with the current article.
  // Keep the draft and require a choice before the next save.
  if (!original || stale || conflicts.some((key) => !choice(key))) {
    return ok({
      base: original ? base : published.revision,
      draft,
      review,
      message: !original
        ? "Your revision expired. Review the published text. Your draft is intact."
        : stale
        ? "The article changed again. Review the latest text."
        : "Choose a version for each conflict.",
    });
  }

  const resolve = (key: Field) => {
    switch (choice(key)) {
      case "original":
        return original[key];
      case "published":
        return published[key];
      case "draft":
        return draft[key];
      default:
        return draft[key] === original[key] ? published[key] : draft[key];
    }
  };
  const copy = {
    headline: resolve("headline"),
    summary: resolve("summary"),
    byline: resolve("byline"),
  };
  const saved = fields.filter((key) => copy[key] !== published[key]);
  const merged = fields.filter((key) =>
    copy[key] === published[key] && original[key] !== published[key]
  );
  if (saved.length) publish(copy);
  const message = [
    saved.length ? `Saved ${saved.join(", ")}.` : "",
    merged.length ? `Merged ${merged.join(", ")}.` : "",
  ].filter(Boolean).join(" ") || "No changes.";
  return ok({ ...current(), message });
};

const choices = (key: Field, review: NonNullable<Editor["review"]>) => {
  const { original, published, conflicts } = review;
  const option = (value: string, label: string, text?: string) => (
    <label>
      <input
        type="radio"
        name={`choice-${key}`}
        value={value}
        required
        autoFocus={key === conflicts[0] &&
          value === (original ? "original" : "published")}
      />
      <span>
        <b>{label}</b> {text}
      </span>
    </label>
  );
  return (
    <fieldset data-page-choices>
      <legend>{labels[key]}</legend>
      {original && option("original", "Original", original[key])}
      {option("published", "Published", published[key])}
      {option("draft", "Use draft")}
    </fieldset>
  );
};

const editor = ({ base, draft, message, review }: Editor) => (
  <form
    class="card stack"
    post={Save.bind()}
    target="this"
    swap="outerHTML"
    statusSwap={{
      "409": "swap:outerHTML",
      "422": "target:#feedback swap:innerHTML",
    }}
  >
    <header>
      <h2 data-page-title>Draft</h2>
      <span class="badge">Revision {base}</span>
    </header>
    <input type="hidden" name="base" value={base} />
    {review && (
      <input type="hidden" name="seen" value={review.published.revision} />
    )}
    <p
      id="feedback"
      role={review ? "alert" : "status"}
      tone={review ? "danger" : undefined}
      data-page-feedback
    >
      {message}
    </p>
    {fields.map((key) => {
      const conflict = review?.conflicts.includes(key);
      const attrs = {
        id: key,
        name: key,
        maxLength: limits[key],
        required: true,
      };
      return (
        <div>
          {review && conflict && choices(key, review)}
          <label for={key}>{conflict ? `Draft ${key}` : labels[key]}</label>
          {key === "summary"
            ? (
              <textarea {...attrs} rows={3}>
                {draft[key].startsWith("\n") ? "\n" : ""}
                {draft[key]}
              </textarea>
            )
            : (
              <input
                {...attrs}
                value={draft[key]}
                autoFocus={key === "headline" && !!message &&
                  !review?.conflicts.length}
              />
            )}
        </div>
      );
    })}
    <button type="submit" variant="primary">Save</button>
  </form>
);

const saveStatus = (result: Result<Editor, Editor>) =>
  !result.ok ? 422 : result.value.review ? 409 : 200;

const Save = hsxComponent("/save", {
  methods: ["POST"],
  handler: async (req) => {
    const form = await limitBody(req, 16_384).formData().catch((
      error: unknown,
    ) => error instanceof HsxHttpError ? Promise.reject(error) : null);
    return save(form);
  },
  status: saveStatus,
  render: (result) =>
    result.ok
      ? editor(result.value)
      : <span tone="danger">{result.error.message}</span>,
  native: (result) =>
    Page.render(result.ok ? result.value : result.error, {
      status: saveStatus(result),
      headers: { "Cache-Control": "no-store" },
    }),
});

const STYLES = `
  [data-page-desk] { --gap: var(--space-6); align-items: start; overflow-wrap: anywhere; }
  [data-page-story] { border-block-start: 3px double; padding-block: var(--space-4); }
  [data-page-story] header { color: var(--color-text-secondary); font-weight: var(--font-weight-semibold); }
  [data-page-story] h2 { font-family: var(--font-family-serif); line-height: 1.1; }
  [data-page-story] p, [data-page-choices] span { white-space: pre-wrap; }
  [data-page-story] footer { border-block-start: 1px solid var(--color-border-subtle); padding-block-start: var(--space-3); }
  [data-page-title] { font-size: var(--font-size-h5); line-height: var(--line-height-h5); }
  [data-page-feedback]:empty { display: none; }
  [data-page-choices] { margin-block-end: var(--space-2); }
  [data-page-choices] legend { font-weight: var(--font-weight-bold); }
  [data-page-choices] label { min-block-size: var(--control-height-lg); gap: var(--space-2); }
`;

const Page = hsxPage((state: Editor) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Copy desk</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Copy desk</h1>
          <div class="grid" data-page-desk>
            {editor(state)}
            <div aria-live="polite">
              {place(live(), preview(published), true)}
            </div>
          </div>
        </main>
      </div>
    </body>
  </html>
));

const components = [
  Save,
  {
    ...liveRoute,
    methods: ["GET"] as const,
    handle: (req: Request) => serveRegion(req, live()),
  },
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render(current());
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
