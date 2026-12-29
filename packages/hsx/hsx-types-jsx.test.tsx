import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  emitProps,
  event,
  type EventName,
  id,
  idName,
  route,
} from "./hsx-types.ts";
import { hsxPage } from "./hsx-page.ts";
import { renderHtml } from "./render.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";

Deno.test("button variants need no scripts", () => {
  assertEquals(
    renderHtml(
      <html>
        <body>
          <button type="button" variant="primary" />
          <button type="button" variant="secondary" />
          <button type="button" variant="ghost" />
          <button type="button" variant="danger">Delete</button>
        </body>
      </html>,
    ),
    '<html><body><button type="button" data-variant="primary"></button><button type="button" data-variant="secondary"></button><button type="button" data-variant="ghost"></button><button type="button" data-variant="danger">Delete</button></body></html>',
  );
});

// @ts-expect-error split is not a button variant
void <button type="button" variant="split" />;
// @ts-expect-error links only support control variants
void <a href="/" variant="split" />;
// @ts-expect-error a variant does not allow prefetch on an HTMX link
void <a get="/" variant="ghost" prefetch />;
// @ts-expect-error size on a link is not a shortcut
void <a href="/" size="sm" />;
// @ts-expect-error the kit has no extra-large button size
void <button type="button" size="xl" />;
// @ts-expect-error a text field takes a numeric size
void <input type="text" size="sm" />;
// @ts-expect-error warning is an application tone
void <span tone="warning" />;
// @ts-expect-error only split and timeline are named stats layouts
void <dl stats="grid" />;

Deno.test("control shortcuts preserve native field sizes and link destinations", () => {
  const part = route("/parts/:id").bind({ id: 1 });
  assertEquals(
    renderHtml(
      <>
        <button type="button" />
        <button type="button" size="sm" variant="danger" />
        <button type="button" size="lg" />
        <input size={12} />
        <select size={2} />
        <a get={part} variant="ghost">Part</a>
      </>,
    ),
    '<button type="button"></button><button type="button" data-variant="danger" data-size="sm"></button><button type="button" data-size="lg"></button><input size="12"><select size="2"></select><a data-variant="ghost" hx-get="/parts/1" href="/parts/1">Part</a>',
  );
});

Deno.test("tones expand on the supported hosts and leave raw tones alone", () => {
  assertEquals(
    renderHtml(
      <>
        <p tone="accent" />
        <small tone="info" />
        <span tone="success" />
        <strong tone="danger" />
        <output tone="neutral" />
        <data tone="accent" />
        <div tone="info" />
        <meter tone="success" />
        <td tone="danger" />
        <span data-tone="warning" />
      </>,
    ),
    '<p data-tone="accent"></p><small data-tone="info"></small><span data-tone="success"></span><strong data-tone="danger"></strong><output data-tone="neutral"></output><data data-tone="accent"></data><div data-tone="info"></div><meter data-tone="success"></meter><td data-tone="danger"></td><span data-tone="warning"></span>',
  );
});

Deno.test("stats preserves class tokens and adds the selected layout", () => {
  assertEquals(
    renderHtml(
      <>
        <dl class="stack wide" stats="split" />
        <dl className="first stats last" stats data-variant="brand" />
        <dl {...{ CLASS: "mystats" }} stats />
        <dl class="stack" stats={false} />
      </>,
    ),
    '<dl class="stack wide stats" data-variant="split"></dl><dl class="first stats last" data-variant="brand"></dl><dl class="mystats stats"></dl><dl class="stack"></dl>',
  );
});

Deno.test("timeline preserves custom properties on the list and its row", () => {
  assertEquals(
    renderHtml(
      <dl stats="timeline" style={{ "--span": 10 }}>
        <div style={{ "--start": 2, "--end": 4 }} />
      </dl>,
    ),
    '<dl style="--span:10;" class="stats" data-variant="timeline"><div style="--start:2;--end:4;"></div></dl>',
  );
});

Deno.test("components and SVG keep literal props until HTML resumes", () => {
  const Label = ({ tone }: { tone: string }) => <span>{tone}</span>;
  assertEquals(
    renderHtml(
      <>
        <Label tone="warning" />
        <svg>
          <a variant="ghost" />
          <foreignObject>
            <span tone="success" />
          </foreignObject>
        </svg>
      </>,
    ),
    '<span>warning</span><svg><a variant="ghost"></a><foreignObject><span data-tone="success"></span></foreignObject></svg>',
  );
});

Deno.test("SVG descriptions and titles can contain HTML shortcuts", () => {
  assertEquals(
    renderHtml(
      <svg>
        <desc>
          <span tone="info">Saved</span>
          <svg>
            <a variant="ghost" />
          </svg>
        </desc>
        <title>
          <a variant="danger">Read</a>
        </title>
      </svg>,
    ),
    '<svg><desc><span data-tone="info">Saved</span><svg><a variant="ghost"></a></svg></desc><title><a data-variant="danger">Read</a></title></svg>',
  );
});

Deno.test("MathML text allows HTML shortcuts outside MathML glyphs", () => {
  const link = <a variant="danger">Read</a>;
  assertEquals(
    renderHtml(jsx("math", {
      children: jsx("mtext", {
        children: [link, jsx("mglyph", { children: link })],
      }),
    })),
    '<math><mtext><a data-variant="danger">Read</a><mglyph><a variant="danger">Read</a></mglyph></mtext></math>',
  );
});

Deno.test("MathML annotations use the first HTML encoding attribute", () => {
  const link = <a variant="ghost" />;
  assertEquals(
    renderHtml(jsx("math", {
      children: [
        jsx("annotation-xml", { encoding: "text/html", children: link }),
        jsx("annotation-xml", {
          Encoding: "TEXT/HTML",
          ENCODING: "text/plain",
          children: link,
        }),
      ],
    })),
    '<math><annotation-xml hx-encoding="text/html"><a variant="ghost"></a></annotation-xml><annotation-xml Encoding="TEXT/HTML" ENCODING="text/plain"><a data-variant="ghost"></a></annotation-xml></math>',
  );
});

function assertJsxRouteTypes(): void {
  const detail = route("/items/:id");
  const valid = (
    <button type="button" get={detail.bind({ id: 1 })}>
      Open
    </button>
  );
  // @ts-expect-error route templates must be bound before JSX use
  const unbound = <button type="button" get={detail}>Open</button>;
  // @ts-expect-error disconnected params are no longer part of JSX
  const disconnected = <button type="button" params={{ id: 1 }}>Open</button>;
  void valid;
  void unbound;
  void disconnected;
}

void assertJsxRouteTypes;

function assertPrefetchAnchorTypes(): void {
  const detail = route("/parts/:number");
  void <a href="/parts" prefetch>All parts</a>;
  void <a href="/parts" prefetch="hover">All parts</a>;
  void <a href={detail.bind({ number: 1 })} variant="primary" prefetch="tap" />;
  void <a href="/parts" prefetch={false}>All parts</a>;
  void <a href="/parts" behavior="link" prefetch>All parts</a>;

  // @ts-expect-error prefetch is only for native links without an HTMX get verb
  void <a href="/parts" get="/parts" prefetch>All parts</a>;
  // @ts-expect-error prefetch is only for native links without an HTMX post verb
  void <a href="/logout" post="/logout" prefetch="tap">Sign out</a>;
  // @ts-expect-error prefetch is only for native links without download
  void <a href="/parts.csv" download prefetch>Export</a>;
  // @ts-expect-error prefetch is only for native links without behavior="boost"
  void <a href="/parts" behavior="boost" prefetch>All parts</a>;
  // @ts-expect-error prefetch is only valid on <a>
  void <button type="button" prefetch>All parts</button>;
}

void assertPrefetchAnchorTypes;

function assertClosedAttributeTypes(): void {
  const list = id("list");

  void <div focusgroup="toolbar inline">Tools</div>;
  // @ts-expect-error a focus group starts with its kind
  void <div focusgroup="inline">Tools</div>;

  // Each HTML element accepts the HSX attributes.
  void <dialog swapOob>Saved</dialog>;
  void <label get="/hint" trigger="revealed" target={list}>Name</label>;
  void <h2 id="title" swapOob="innerHTML">Title</h2>;
  void (
    <datalist id="cities">
      <option value="Oslo" />
    </datalist>
  );
  void (
    <svg role="img" aria-labelledby="t d">
      <title id="t">Durations</title>
      <desc id="d">40 requests under 100 ms.</desc>
    </svg>
  );
  // HTML ignores the case of an attribute name.
  void <input inputmode="numeric" readonly autocomplete="off" />;
  void <input inputMode="numeric" readOnly autoComplete="off" />;
  void <div popover="auto" inert spellcheck="false">Menu</div>;
  // A name with a hyphen and a spread object can hold any attribute.
  void <div data-x="1" aria-busy="true" x-show="open" {...{ _: "on click" }} />;
  void <user-card name="Ada" get="/users/1" swap="innerHTML">Ada</user-card>;

  // @ts-expect-error a misspelled HSX attribute
  void <button type="button" get="/items" tagret={list}>Load</button>;
  // @ts-expect-error a misspelled HTML attribute
  void <input plceholder="Name" />;
  // @ts-expect-error false would leave the attribute out, which means "auto"
  void <div draggable={false}>Card</div>;
  // @ts-expect-error a custom element checks the HSX attributes
  void <user-card get="/users/1" swap="inerHTML">Ada</user-card>;
}

void assertClosedAttributeTypes;

function assertTypedBusAndIdHelpers(): void {
  const list = id("todo-list");
  const name: "todo-list" = idName(list);
  void <ul id={name} />;
  // @ts-expect-error plain selector strings are not branded Ids
  idName("#todo-list");

  const changed = event<{ filter: "all" | "active" | "done" }>(
    "filter-changed",
  );
  const widened: EventName<string, { filter: "all" | "active" | "done" }> =
    changed;
  const ping = event("ping");

  void <button type="button" {...emitProps(changed, { filter: "done" })} />;
  void <button type="button" {...emitProps(widened, { filter: "all" })} />;

  // @ts-expect-error unknown payload property
  emitProps(changed, { message: "Saved!" });
  // @ts-expect-error invalid union member
  emitProps(changed, { filter: "invalid" });
  // @ts-expect-error void events do not accept object payloads
  emitProps(ping, {});
}

void assertTypedBusAndIdHelpers;

function assertParameterizedHsxPageTypes(): void {
  interface ShellProps {
    readonly title: string;
    readonly children?: Renderable;
  }

  const Shell = hsxPage<ShellProps>((props) => (
    <html>
      <head>
        <title>{props.title}</title>
      </head>
      <body>{props.children}</body>
    </html>
  ));

  void (
    <Shell.Component title="Admin">
      <main>Ready</main>
    </Shell.Component>
  );
  void Shell.render({ title: "Admin", children: <main>Ready</main> });
  void Shell.render(
    { title: "Admin", children: <main>Ready</main> },
    { status: 200, headers: { "x-frame-options": "DENY" } },
  );
  // @ts-expect-error title is required on ShellProps
  void <Shell.Component />;
  // @ts-expect-error props are required when rendering a parameterized page
  void Shell.render();

  // Backwards compatibility: ReturnType<typeof hsxPage> stays zero-arg renderable
  const zeroArg: ReturnType<typeof hsxPage> = hsxPage(() => (
    <html>
      <head>
        <title>Plain</title>
      </head>
      <body>
        <main>Plain</main>
      </body>
    </html>
  ));
  void zeroArg.render();
  void zeroArg.render({ status: 404 });
}

void assertParameterizedHsxPageTypes;

Deno.test("parameterized hsxPage.Component renders in JSX with typed props", () => {
  interface ShellProps {
    readonly title: string;
    readonly children?: Renderable;
  }

  const Shell = hsxPage<ShellProps>(
    (props) => (
      <html>
        <head>
          <title>{props.title}</title>
        </head>
        <body>{props.children}</body>
      </html>
    ),
    { injectHtmx: false, injectHtmxConfig: false },
  );

  const html = renderHtml(
    <Shell.Component title="Admin">
      <main>Ready</main>
    </Shell.Component>,
  );
  assertEquals(html.startsWith("<!DOCTYPE html><html>"), true);
  assertStringIncludes(html, "<title>Admin</title>");
  assertStringIncludes(html, "<main>Ready</main>");
});

Deno.test("a bound route is the address of each element", () => {
  const item = route("/items/:id").bind({ id: 7 });
  const html = renderHtml(
    <>
      <link rel="next" href={item} />
      <form method="post" action={item}>
        <button type="submit" formAction={item}>Save</button>
      </form>
      <img src={item} alt="" />
      <iframe src={item} title="Item"></iframe>
    </>,
  );
  assertEquals(html.match(/"\/items\/7"/g)?.length, 5);
});
