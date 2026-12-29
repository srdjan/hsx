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
import type { Renderable } from "./jsx-runtime.ts";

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
  void <a href={detail.bind({ number: 1 })} prefetch="tap">Part 1</a>;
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
