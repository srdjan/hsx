// @light-fp adapter -- example app
/**
 * Boosted Pages Example
 *
 * Three full pages with one typed layout. HTMX changes the page without a full
 * load, so the shopping list keeps its text. Without scripts, each link and
 * address still works.
 */
import { hsxPage, type Renderable, route } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

type Recipe = { readonly name: string; readonly steps: readonly string[] };

const recipes = new Map<string, Recipe>([
  ["flatbread", {
    name: "Flatbread",
    steps: ["Mix flour, water, and salt.", "Rest it.", "Fry it in a dry pan."],
  }],
  ["lentil-soup", {
    name: "Lentil soup",
    steps: ["Fry an onion.", "Add lentils and stock.", "Cook for 25 minutes."],
  }],
]);

const recipeRoute = route("/recipes/:slug");

const STYLES = `
  [data-page-panel] {
    padding: var(--space-5);
  }
`;

const Layout = hsxPage((
  { title, path, children }: {
    readonly title: string;
    readonly path: string;
    readonly children: Renderable;
  },
) => (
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
          <div class="tabs">
            <nav aria-label="Recipes">
              {[
                { href: "/", label: "All" },
                ...[...recipes].map(([slug, { name }]) => ({
                  href: recipeRoute.bind({ slug }).path,
                  label: name,
                })),
              ].map(({ href, label }) => (
                <a
                  href={href}
                  aria-current={href === path ? "page" : undefined}
                >
                  {label}
                </a>
              ))}
            </nav>
            <section class="stack" aria-label={title} data-page-panel>
              <h1>{title}</h1>
              {children}
            </section>
          </div>
          <div>
            <label for="shopping">Shopping list</label>
            <textarea id="shopping" rows={3} preserve></textarea>
          </div>
        </main>
      </div>
    </body>
  </html>
));

const showRecipe = (path: string, slug: string): Response => {
  const recipe = recipes.get(slug);
  return recipe
    ? Layout.render({
      title: recipe.name,
      path,
      children: (
        <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      ),
    })
    : Layout.render({
      title: "Recipe not found",
      path,
      children: <p>Choose a recipe from the list.</p>,
    }, { status: 404 });
};

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") {
    return Layout.render({
      title: "Recipes",
      path: pathname,
      children: <p>{recipes.size} recipes</p>,
    });
  }
  const params = recipeRoute.match(pathname);
  if (params) return showRecipe(pathname, params.slug);
  return serveAssets(req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
