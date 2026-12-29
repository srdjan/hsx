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
import { assetHref, createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { type Example, groups } from "./examples.ts";
import lighthouse from "./lighthouse.css" with { type: "text" };

const SOURCE = "https://github.com/srdjan/hsx/tree/main/examples/";
const START = "todos";
const LIGHTHOUSE = "/static/lighthouse.css";
const LIGHTHOUSE_HREF = await assetHref(LIGHTHOUSE, lighthouse);
const serveAssets = createAssetHandler({
  [HSX_STYLES_PATH]: hsxStyles,
  [LIGHTHOUSE]: lighthouse,
});

const examples = new Map(
  Object.values(groups).flatMap((group) => Object.entries(group)),
);
const exampleRoute = route("/:name");

const STYLES = `
:root {
  --font-family-base: "Helvetica Neue", Arial, sans-serif;
  --drawer-width: 18.125rem;
  --control-height: 2.75rem;
  --control-radius: .5rem;
  --brand: light-dark(#1647b3, #9db9ff);
  --brand-primary-light-1: #e4ecff;
  --color-bg-base: light-dark(#fffcf5, oklch(26.15% .0055 286deg));
  --color-text-primary: light-dark(#112c4e, oklch(96.74% .0013 286.4deg));
  --color-text-inverse: light-dark(#fffdf7, oklch(21% .0039 286.1deg));
  --color-text-muted: light-dark(#5c7188, oklch(74.3% .0085 286.1deg));
  --color-border-subtle: light-dark(#bcc4c7, oklch(42.6% .0098 285.9deg));
  --color-border-strong: light-dark(#9ba6b0, oklch(63.5% .0074 286.2deg));
}
[data-page-mast] {
  position: relative;
  padding-block: 1.25rem calc(33.333vi + .75rem);
  color: #112c4e;
  background: #fff3df;
  border-block-end: 1px solid currentColor;
}
[data-page-mast]::before {
  content: "";
  position: absolute;
  inset: auto 0 0 auto;
  inline-size: 100%;
  aspect-ratio: 3;
  background-size: cover;
  mask-image: linear-gradient(90deg, transparent, black 20%), linear-gradient(transparent, black 1.5%);
  mask-composite: intersect;
}
[data-page-mast] > div, [data-page-gallery] {
  inline-size: min(100% - 2rem, 81rem);
  margin-inline: auto;
}
[data-page-mast] > div {
  position: relative;
  font: 700 clamp(2.25rem, 13vi, 4.5rem)/1 var(--font-family-base);
  letter-spacing: -.066em;
}
[data-page-mast] svg { display: none; }
[data-page-mast] strong { margin-inline-start: -5px; font-weight: inherit; }
[data-page-mast] em {
  padding-inline-start: 6px;
  font: italic calc(1em + .25rem)/1 "Times New Roman", Times, serif;
  letter-spacing: -.047em;
}
[data-page-mast] em::after {
  content: "";
  display: inline-block;
  inline-size: .139em;
  block-size: .139em;
  margin-inline-start: 7px;
  background: #e64d21;
  border-radius: 50%;
}
[data-page-mast] p {
  margin-block-start: .75em;
  color: #263e58;
  font: 400 clamp(.9375rem, 1.303vi, 1.25rem)/1.5 var(--font-family-base);
  letter-spacing: -.01em;
}
[data-page-gallery] {
  grid-template: "main" auto / minmax(0, 1fr);
  min-block-size: 0;
  padding-block: clamp(1rem, min(2.61vi, 4svb), 2.5rem);
}
[data-page-gallery] > main { padding: 0; }
[data-page-list] {
  padding: 1rem;
  background: var(--color-bg-base);
  border: 0;
  counter-reset: example;
  scroll-padding-block: 40dvb;
}
[data-page-list] h2 {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-block-end: 10px;
  padding-block: 7px 13px;
  border-block-end: 1px solid var(--color-border-subtle);
  font: 600 .875rem/1.4 "SFMono-Regular", Menlo, monospace;
  text-transform: uppercase;
  letter-spacing: .065em;
}
[data-page-list] h2 svg { color: #e34c26; }
[data-page-list] ul + h2 { margin-block-start: 29px; }
[data-page-list] li > a {
  counter-increment: example;
  gap: 18px;
  min-block-size: 46px;
  padding-inline: 14px;
  border-radius: 7px;
  font-size: 1.0625rem;
  line-height: 1.5;
  letter-spacing: -.01em;
}
[data-page-list] a::before {
  content: counter(example, decimal-leading-zero) / "";
  color: var(--color-text-muted);
  font: .8125rem/1 Menlo, monospace;
}
[data-page-list] [aria-current] { scroll-initial-target: nearest; }
[data-page-list] [aria-current]::before { color: inherit; }
[data-page-list] a svg { margin-inline-start: auto; }
[data-page-bar] {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-block-end: 1rem;
}
[data-page-bar] h1 {
  flex-basis: 100%;
  margin-inline-end: auto;
  font: 600 clamp(1.625rem, 2.5vi, 2.25rem)/1.25 var(--font-family-base);
  letter-spacing: -.045em;
}
[data-page-bar] :is(a, button) {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  min-block-size: 2.75rem;
  padding: 0 clamp(7px, 10vi - 25px, 12px);
  font: 500 .9375rem/1 var(--font-family-base);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--control-radius);
  color: inherit;
  background: transparent;
}
[data-page-bar] a:not(:last-child) {
  background: var(--color-text-primary);
  color: var(--color-text-inverse);
  border-color: var(--color-text-primary);
}
[data-page-bar] :is(a, button):hover {
  text-decoration: underline;
  text-underline-offset: .2em;
}
[data-page-frames] {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-4);
}
[data-page-frames] iframe {
  inline-size: 100%;
  block-size: max(33rem, 65svb);
  border: 1px solid var(--color-border-subtle);
  border-color: light-dark(#b7c1ca, var(--color-border-subtle));
  border-radius: 14px;
}
@media (min-width: 44rem) {
  :root { --mast-height: min(20.3125vi, 30.5svb, 19.5rem); }
  [data-page-mast] {
    display: grid;
    align-items: center;
    min-block-size: var(--mast-height);
    box-sizing: content-box;
    padding: 0;
  }
  [data-page-mast]::before { inline-size: min(57vi, 85svb, 54.375rem); }
  [data-page-mast] > div, [data-page-gallery] { inline-size: min(90%, 81rem); }
  [data-page-mast] > div { font-size: min(6.12vi, 5.875rem); }
  [data-page-mast] svg {
    display: block;
    width: min(4.2vi, 4rem);
    height: auto;
    color: #e94b20;
    margin-block-end: min(1.05vi, 1rem);
  }
  [data-page-mast] p { margin-block-start: .95em; }
  [data-page-bar] { gap: 12px; margin-block-end: 1.5rem; }
  [data-page-bar] h1 { flex-basis: auto; }
  [data-page-bar] :is(a, button) { padding-inline: 18px; }
}
@media (min-width: 993px) {
  [data-page-gallery] {
    grid-template: "main drawer" auto / minmax(0, 1fr) auto;
    gap: min(4.167vi, 4rem);
    align-items: start;
  }
  [data-page-list] {
    max-block-size: max(24rem, 100svb - var(--mast-height) - 2.5rem);
    padding: 5px 0 0;
  }
  [data-page-frames] { grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); }
  [data-page-frames] iframe { block-size: max(28rem, 100svb - var(--mast-height) - 11.5rem); }
}
`;

const groupIcons: Readonly<Record<string, string>> = {
  "Basics": "M2.5 7 12 2l9.5 5-9.5 5zM2.5 12l9.5 5 9.5-5M2.5 17l9.5 5 9.5-5",
  "Forms and lists":
    "M6 4h12q2 0 2 2v13q0 2-2 2H6q-2 0-2-2V6q0-2 2-2ZM8 9h8M8 13h8M8 17h4",
  "Live": "M2 12h5l3-9 5 18 3-9h4",
  "Widgets, AI, and tools":
    "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
};

const icon = (path: string, size = 21) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d={path} />
  </svg>
);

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
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <link rel="stylesheet" href={LIGHTHOUSE_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <header data-page-mast>
        <div>
          <svg
            aria-hidden="true"
            viewBox="0 0 64 19"
            fill="none"
            stroke="currentColor"
            stroke-width="3.1"
            stroke-linecap="round"
          >
            <path d="M2 5 Q8 -1 14 5 T26 5 T38 5 T50 5 T62 5 M2 13 Q8 7 14 13 T26 13 T38 13 T50 13 T62 13" />
          </svg>
          <strong>HSX</strong> <em>Examples</em>
          <p>Server-rendered JSX for Deno, with HTMX built in.</p>
        </div>
      </header>
      <div class="shell" data-page-gallery>
        <main>
          <header data-page-bar>
            <h1>{example.title}</h1>
            <button type="button" popoverTarget="examples" data-hide="md-up">
              Examples
            </button>
            {example.handler
              ? <a href={url}>Open {icon("M5 19 19 5M6 5h13v13", 17)}</a>
              : null}
            <a href={`${SOURCE}${name}`}>
              {icon("M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18", 19)} Source
            </a>
          </header>
          <div data-page-frames>
            {example.handler ? <Frames example={example} url={url} /> : (
              <p>
                Set <code>ANTHROPIC_API_KEY</code>, and start the gallery again.
              </p>
            )}
          </div>
        </main>
        <nav id="examples" aria-label="Examples" popover data-page-list>
          {Object.entries(groups).map(([group, entries]) => (
            <>
              <h2>{icon(groupIcons[group])}{group}</h2>
              <ul role="list">
                {Object.entries(entries).map(([key, { title }]) => (
                  <li>
                    <a
                      href={exampleRoute.bind({ name: key }).path}
                      aria-current={key === name ? "page" : undefined}
                    >
                      {title}
                      {key === name ? icon("M4 12h16m-6-6 6 6-6 6", 19) : null}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          ))}
        </nav>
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
  return serveAssets(req) ??
    showExample(exampleRoute.match(url.pathname)?.name ?? "", url);
};

// The examples can change data without a login, so only this computer has
// access.
Deno.serve({ hostname: "127.0.0.1", automaticCompression: true }, handler);
