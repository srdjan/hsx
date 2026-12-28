// @light-fp adapter -- example app
/**
 * Example Gallery
 *
 * One page with a frame for each example. Several examples use the same paths,
 * so each one has its own host on this server: <name>.localhost.
 *
 * Run: deno task examples
 */
import { render, route } from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import { HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";
import { type Example, groups } from "./examples.ts";

const SOURCE = "https://github.com/srdjan/hsx/tree/main/examples/";
const START = "todos";

const examples = new Map(
  Object.values(groups).flatMap((group) => Object.entries(group)),
);
const exampleRoute = route("/:name");

const STYLES = `
/* Keeps the chosen example in view, near the middle of the list. */
[data-page-list] {
  scroll-padding-block: 40dvb;
}
[data-page-list] h2 {
  margin: 0;
  padding: var(--space-3) var(--space-3) var(--space-1);
  color: var(--color-text-muted);
  font-size: var(--font-size-body-3);
  line-height: var(--line-height-body-3);
}
[data-page-list] [aria-current] {
  scroll-initial-target: nearest;
}
[data-page-bar] h1 {
  margin: 0;
  margin-inline-end: auto;
  font-size: var(--font-size-h5);
  line-height: var(--line-height-h5);
}
[data-page-frames] {
  display: grid;
  grid-auto-rows: minmax(24rem, 1fr);
  gap: var(--space-4);
  max-inline-size: none;
}
@media (min-width: 993px) {
  [data-page-frames] {
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
  }
}
[data-page-frames] iframe {
  inline-size: 100%;
  block-size: 100%;
  border: var(--border-width) solid var(--color-border-subtle);
  border-radius: var(--surface-radius);
}
`;

const Frames = (
  { example, url }: { readonly example: Example; readonly url: string },
) => (
  <>
    {Array.from({ length: example.windows ?? 1 }, (_, index) => (
      <iframe
        src={url}
        title={index === 0
          ? example.title
          : `${example.title}, window ${index + 1}`}
      />
    ))}
  </>
);

const Gallery = (
  { name, example, url }: {
    readonly name: string;
    readonly example: Example;
    readonly url: string;
  },
) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{example.title} | HSX examples</title>
      <link rel="stylesheet" href={HSX_STYLES_PATH} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <aside id="examples" popover data-page-list>
          <nav aria-label="Examples">
            {Object.entries(groups).map(([group, entries]) => (
              <>
                <h2>{group}</h2>
                <ul role="list">
                  {Object.entries(entries).map(([key, { title }]) => (
                    <li>
                      <a
                        href={exampleRoute.bind({ name: key }).path}
                        aria-current={key === name ? "page" : undefined}
                      >
                        {title}
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            ))}
          </nav>
        </aside>
        <header data-page-bar>
          <button type="button" popoverTarget="examples" data-hide="md-up">
            Examples
          </button>
          <h1>{example.title}</h1>
          {example.handler ? <a href={url}>Open</a> : null}
          <a href={`${SOURCE}${name}`}>Source</a>
        </header>
        <main class="center" data-page-frames>
          {example.handler ? <Frames example={example} url={url} /> : (
            <p>
              Set <code>ANTHROPIC_API_KEY</code>, and start the gallery again.
            </p>
          )}
        </main>
      </div>
    </body>
  </html>
);

const showExample = (name: string, url: URL): Response => {
  const example = examples.get(name);
  if (!example) return new Response("Not found", { status: 404 });
  const frame = `http://${name}.localhost:${url.port}/`;
  return render(<Gallery name={name} example={example} url={frame} />, {
    doctype: true,
  });
};

const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  if (url.hostname.endsWith(".localhost")) {
    const name = url.hostname.slice(0, -".localhost".length);
    return examples.get(name)?.handler?.(req) ??
      new Response("Not found", { status: 404 });
  }
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/") return showExample(START, url);
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    showExample(exampleRoute.match(url.pathname)?.name ?? "", url);
};

// The examples can change data without a login, so only this computer has
// access.
Deno.serve({ hostname: "127.0.0.1", automaticCompression: true }, handler);
