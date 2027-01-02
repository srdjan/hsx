# HSX User Guide

The reference for HSX and its packages. For a first application, read
[A First Book of HSX](BOOK.md).

## Contents

1. [How HSX works](#how-hsx-works)
2. [Setup](#setup)
3. [Attributes](#attributes)
4. [Routes and IDs](#routes-and-ids)
5. [Components](#components)
6. [Pages](#pages)
7. [Rendering](#rendering)
8. [Regions](#regions)
9. [Client bus](#client-bus)
10. [Styles](#styles)
11. [Widgets](#widgets)
12. [Generative UI](#generative-ui)
13. [Agent-operable apps](#agent-operable-apps)
14. [MCP server](#mcp-server)
15. [HSX Lens](#hsx-lens)
16. [Security](#security)
17. [Troubleshooting](#troubleshooting)

## How HSX works

HSX renders JSX to HTML on the server. You write HTMX behavior as normal
attributes, such as `get`, `post`, and `target`. During rendering, HSX:

1. Changes each bound route to a URL.
2. Changes HSX attributes to `hx-*` and `data-hsx-*` attributes.
3. Adds a native `action` and `method` to a `<form>` with `get` or `post`, so
   the form also works without JavaScript.
4. Escapes text and attribute values.
5. Adds the browser scripts that the page needs, before `</body>`.

The browser receives HTML, `hx-*` attributes, and the HTMX script. A page that
uses events or Server-Sent Events also gets the small HSX client bus. Each
render is independent: HSX keeps no state between requests.

Choose one style for a project, and do not mix them:

- **`hsxComponent()`** (recommended) keeps the route, the handler, and the
  render function together.
- **`route()` with `render()`** gives you full control of routing.

## Setup

### Install

```bash
deno add jsr:@srdjan/hsx
```

Set the JSX runtime in `deno.json`:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@srdjan/hsx"
  }
}
```

The runtime supplies the HTML types. It also checks
[Semantik shortcuts](#semantik-in-tsx). Before you upgrade to version 5, check
whether your application needs [plain JSX](#plain-jsx) for literal attributes.

Smaller entry points exist for tree-shaking and clean layering:
`@srdjan/hsx/routes` has pure, renderer-free `route()`, `id()`, and `idName()`
with zero SSR imports; `@srdjan/hsx/core` adds rendering (`render()`,
`renderHtml()`, `renderSSE()`, `unsafeHtml()`); `@srdjan/hsx/components` has
`hsxComponent` and `hsxPage`; `@srdjan/hsx/regions` has [regions](#regions); and
`@srdjan/hsx/assets` serves the files for the browser.

### Serve the browser files

HSX adds script tags, and `serveAssets()` supplies the files:

| File                  | Added when a page uses                         |
| --------------------- | ---------------------------------------------- |
| `/static/htmx.js`     | Any HSX attribute that becomes `hx-*`          |
| `/static/hsx-bus.js`  | `emit`, `on`, `act`, `sseConnect`, or `once()` |
| `/static/hsx-drag.js` | `drag` or `drop`                               |

```tsx
import { serveAssets } from "@srdjan/hsx/assets";

Deno.serve(
  { automaticCompression: true },
  (req) => serveAssets(req) ?? Page.render(),
);
```

The files are part of the package, so they need no download and no read
permission. `serveAssets()` returns `null` for each other request. HSX adds
`?v=<hash>` to each script address. If the query matches the current file
exactly, public caches and browsers can reuse it for one year without a request.
For a missing version, an old version, or extra parameters, the server sends the
current file with `no-cache` and an ETag for revalidation.

The package contains these scripts compressed with Brotli at the best quality. A
browser that accepts Brotli gets them at the current address. The HTMX file then
has 12.5 KB in place of 39 KB.

Deno does not compress another response, such as a page or a stylesheet, unless
you set `automaticCompression`. A Server-Sent Events stream stays uncompressed.
Read [Security](#security) before you compress a page that contains a secret.

To serve your own stylesheets and scripts in the same way, pass their text by
path:

```ts
serveAssets(req, { "/static/app.css": appCss });
```

For a fixed public file, pass the same path and text to `assetHref()` and
`createAssetHandler()`. Use the versioned address in the page. For the
[style kit](#styles), use `HSX_STYLES_HREF` in the link and `HSX_STYLES_PATH` as
the server key.

```tsx
import { render } from "@srdjan/hsx";
import { assetHref, createAssetHandler } from "@srdjan/hsx/assets";

const path = "/static/app.css";
const css = "body { color: navy; }";
const href = await assetHref(path, css);
const assets = createAssetHandler({ [path]: css });

Deno.serve(
  { automaticCompression: true },
  (req) =>
    assets(req) ?? render(
      <html lang="en">
        <head>
          <title>Example</title>
          <link rel="stylesheet" href={href} />
        </head>
        <body>Welcome</body>
      </html>,
      { doctype: true },
    ),
);
```

`createAssetHandler(extra?: AssetFiles)` returns a handler that shallow-copies
and freezes `extra` (so later mutations have no effect), isolates extra-file
ETag caching per handler, and returns `null` synchronously when a request does
not match an asset.

The package has the minified HTMX 4.0.2. To use another path or version, turn
off the automatic script with `injectHtmx: false`, and add your own tag.

### See each edit at once

During development, load `@srdjan/hsx/dev` before your server:

```bash
deno run --watch --preload=jsr:@srdjan/hsx/dev --allow-net server.tsx
```

When you save a file, the open page gets the new HTML and changes in place. The
texts in the fields, the focus, the scroll position, and an open `<dialog>` or
`<details>` stay. A page without HTMX loads again.

A panel shows a fault of the server with its file and line. It also shows that
the server does not run, for example after a syntax error, until you repair the
file.

The panel also says why an answer did not change the page: the page ignored a
4xx answer because no `statusSwap` permits it, or the page has no element for an
out-of-band part. After a swap, it names an ID that two elements have.

Your application does not import the module, so it cannot run in production by
accident. It acts only on `localhost`, `*.localhost`, `127.0.0.1`, and `[::1]`.

## Attributes

```tsx
<button
  type="button"
  get={routes.todos.list.bind()}
  target={ids.list}
  swap="outerHTML"
  vals={{ status: "open" }}
>
  Show open
</button>;
```

The browser sees:

```html
<button
  type="button"
  hx-get="/todos"
  hx-target="#todo-list"
  hx-swap="outerHTML"
  hx-vals='{"status":"open"}'
>
  Show open
</button>
```

HSX attributes work on every element except `<base>`. TypeScript checks the
names and the values, so `tagret={ids.list}` is an error. For progressive
enhancement without JavaScript, `<form post={url}>` / `<form get={url}>` fill in
`action` and `method`, and `<a get={url}>` fills in `href` whenever `href` is
omitted (an explicit `href` is always preserved). A submit button with `get` or
`post` inside a form fills in `formaction` and `formmethod`. Such a button does
not use the `target`, `swap`, and `statusSwap` of its form. Repeat them on the
button. HTML has no `PUT`, `PATCH`, `DELETE`, or `QUERY` form, so without
JavaScript these controls send nothing. To give them a native request, set
`action` or `formaction` yourself.

### Attribute types

The types contain the attributes of the HTML standard, in lowercase and in
camelCase: `readonly` and `readOnly` are the same. These rules apply to other
names:

- A name with a hyphen, such as `data-id`, `aria-busy`, or `x-show`, is always
  permitted.
- For a name without a hyphen that is not in the standard, use a spread object:
  `<div {...{ _: "on click toggle .open" }}>`. A spread still activates
  [Semantik shortcuts](#semantik-in-tsx) on the listed elements.
- SVG elements and custom elements permit each name, and check the HSX
  attributes.

An attribute with the values `"true"` and `"false"`, such as `draggable` or
`spellcheck`, does not accept a boolean. HSX leaves out an attribute that is
`false`, and that has a different meaning.

A custom element such as `<user-card>` needs no declaration. To check its own
attributes, declare them:

```ts
import "@srdjan/hsx/jsx-runtime";

declare module "@srdjan/hsx/jsx-runtime" {
  namespace JSX {
    interface IntrinsicElements {
      "user-card": { name: string; children?: unknown };
    }
  }
}
```

Each JSX runtime has its own `IntrinsicElements`. For plain JSX, use
`@srdjan/hsx/plain/jsx-runtime` in both the import and the declaration. If you
use both runtimes, augment both modules.

### Attribute table

| HSX Attribute       | HTMX Attribute           | Notes                                                                                    |
| ------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `get`               | `hx-get`                 | URL string or bound route                                                                |
| `post`              | `hx-post`                | URL string or bound route                                                                |
| `put`               | `hx-put`                 | URL string or bound route                                                                |
| `patch`             | `hx-patch`               | URL string or bound route                                                                |
| `delete`            | `hx-delete`              | URL string or bound route                                                                |
| `query`             | `hx-query`               | URL string or bound route; the HTMX 4.0.0 read verb, which carries a body                |
| `target`            | `hx-target`              | CSS selector or Id; `_blank`, `_self`, `_parent`, and `_top` stay a native `target`      |
| `swap`              | `hx-swap`                | Swap strategy                                                                            |
| `trigger`           | `hx-trigger`             | Event specification                                                                      |
| `vals`              | `hx-vals`                | JSON-encoded object                                                                      |
| `headers`           | `hx-headers`             | JSON-encoded object                                                                      |
| `indicator`         | `hx-indicator`           | CSS selector or Id; elements that get `htmx-request` during the request                  |
| `disableElt`        | `hx-disable`             | CSS selector or Id to disable during the request (HTMX 4; replaces v2 `hx-disabled-elt`) |
| `sync`              | `hx-sync`                | Request synchronization spec, e.g. `this:abort`                                          |
| `confirm`           | `hx-confirm`             | Confirmation prompt before the request                                                   |
| `select`            | `hx-select`              | CSS selector for the part of the response to swap                                        |
| `pushUrl`           | `hx-push-url`            | `true`, an explicit URL, or `false`                                                      |
| `swapOob`           | `hx-swap-oob`            | `true` or a swap spec; on returned fragment elements for out-of-band swaps               |
| `selectOob`         | `hx-select-oob`          | CSS selector for parts of the response to swap out of band                               |
| `replaceUrl`        | `hx-replace-url`         | `true` or an explicit URL; replaces the current history entry; `false` omits it          |
| `include`           | `hx-include`             | Extra element(s) whose values join the request                                           |
| `encoding`          | `hx-encoding`            | Request body encoding, e.g. `multipart/form-data`                                        |
| `preserve`          | `hx-preserve`            | Keep this element untouched across swaps                                                 |
| `validate`          | `hx-validate`            | Run native form validation before the request                                            |
| `config`            | `hx-config`              | Per-element request config in HCON or JSON                                               |
| `statusSwap`        | `hx-status:CODE`         | Object keyed by `404`, `40x`, or `4xx`; one attribute per key                            |
| `morphSkip`         | `hx-morph-skip`          | Leave this element untouched when morphing                                               |
| `morphSkipChildren` | `hx-morph-skip-children` | Leave this element's children untouched when morphing                                    |
| `ignore`            | `hx-ignore`              | Stop HTMX processing this element and its subtree                                        |
| `historyElt`        | `hx-history-elt`         | Mark the element HTMX replaces on history restore                                        |
| `behavior="boost"`  | `hx-boost="true"`        | Anchor boost mode                                                                        |
| `behavior="link"`   | `hx-boost="false"`       | Normal link inside a container with `boostInherited`                                     |

`true` on `pushUrl`, `replaceUrl`, and `swapOob` is emitted as the literal
string `"true"`, not as a bare attribute, because HTMX treats a valueless
`hx-push-url` as falsy. HTMX adds a history entry for each boosted link.
`pushUrl={false}` on the link stops it, and `pushUrlInherited={false}` on a
container stops it for all links inside.

With boosted links, the newest click wins. When a person opens another page,
sends a boosted form, or presses Back, the browser drops a page that still
loads. It does not drop a change or a fragment.

When the connection breaks before the new page is complete, the browser asks for
the page itself. Without a connection, it shows its own error page, as for a
normal link. A change is never sent again in this way: see
[`once()`](#apply-a-form-one-time-also-when-it-comes-again).

Use `swapOob="outerMorph"` for an element that can also send requests, such as a
list with buttons. `swapOob={true}` replaces the element, and HTMX then ignores
the answer of a second request that this element sent before.

**Swap values:**

- `innerHTML` - Replace inner HTML (default)
- `outerHTML` - Replace entire element
- `beforebegin` - Insert before element
- `afterbegin` - Insert as first child
- `beforeend` - Insert as last child
- `afterend` - Insert after element
- `none` - No swap, just trigger events
- `innerMorph`, `outerMorph` - Morph the content or the element in place
- `outerSync` - Update the attributes of the element and replace its content
- `textContent` - Replace the text only
- `delete` - Remove the target

Add `show:top` to scroll to the start of the target, for example
`swap="outerHTML show:top"` on a page link below a long list. HTMX returns the
focus to the element with the same `id` after a swap, so give each button of the
new content an `id`. Without it, a person with a keyboard loses the place. If
the button is gone after the swap, put `autoFocus` on an element of the answer,
for example `<p tabIndex={-1} autoFocus>`. In development, `@srdjan/hsx/dev`
names each element that a swap removed with the focus.

A button that `disableElt` disables gets the focus back after the answer, unless
the person moved to another control.

After a boosted link, Back, or Forward, a screen reader hears the title of the
new page, so give each page its own `<title>`. To make it read an element
instead, put `autoFocus` on this element, for example
`<h1 tabIndex={-1} autoFocus>`.

**Common trigger values:**

- `click` - On mouse click (default for buttons)
- `change` - On input value change
- `submit` - On form submission
- `load` - On page load
- `revealed` - When element enters viewport
- `every Ns` - Polling interval (e.g., `every 5s`)

A trigger also accepts HTMX modifiers, such as `keyup changed delay:300ms`. HTMX
runs a filter in brackets, such as `keyup[key=='Enter']`, with `new Function`. A
Content Security Policy without `'unsafe-eval'` stops it.

### Manual `hx-*` attributes

A manual `hx-*` or `data-hx-*` attribute throws during rendering. This keeps
routes typed, and lets HSX see that a page needs HTMX.

Attributes with no HSX alias, because HTMX 4 no longer reads them:

- `hx-ext`. Extensions register by being included; there is nothing to declare.
- `hx-vars`, `hx-params`, `hx-disinherit`, `hx-inherit`, `hx-request`,
  `hx-history`, `hx-prompt`.

Two attributes HTMX 4 does read have no alias by choice:

- `hx-action` and `hx-method` collide with the native `action` and `method`
  attributes HSX already writes on a `<form>`. A typed `Route` covers the static
  case.
- `hx-on:` is inline JavaScript. The client bus (`emit`/`on`/`act`) is HSX's
  no-eval answer to the same problem.

### Loading indicators

HTMX 4 applies the `htmx-request` class to the triggering element by default,
and to the element(s) named by `indicator` when it is set. Point `indicator` at
a separate element (a spinner, a sibling, a region) to drive that element's
loading state instead of, or in addition to, the trigger:

```tsx
<button get={routes.search.bind()} indicator={ids.spinner}>Search</button>
<span id="spinner" class="htmx-indicator">Loading...</span>
```

### Inheritance

HTMX 4 defaults `implicitInheritance` to `false`. A value on a parent no longer
reaches its descendants unless the attribute carries the `:inherited` modifier.
Append `Inherited` to the alias to emit it:

```tsx
<div targetInherited={ids.list} headersInherited={{ "X-Tenant-Id": "t-1" }}>
  <button get={routes.load.bind()}>Load</button>
  <button delete={routes.clear.bind()}>Clear</button>
</div>;
```

renders as:

```html
<div hx-target:inherited="#todo-list"
  hx-headers:inherited='{"X-Tenant-Id":"t-1"}'>
```

Inherited variants exist for the attributes HTMX resolves through the
inheritance chain: `target`, `include`, `swap`, `trigger`, `vals`, `confirm`,
`headers`, `indicator`, `disableElt`, `sync`, `select`, `selectOob`, `pushUrl`,
`replaceUrl`, `config`, `encoding`, and `validate`. `boostInherited` covers
boost, which on a non-anchor is always meant for descendants. Attributes HTMX
reads per element - `swapOob`, `preserve`, `morphSkip`, `morphSkipChildren`,
`ignore`, `historyElt` - have no inherited variant.

### Response status

HTMX 4 swaps every response status except 204 and 304, so a bare
`Internal Server Error` body would land in the target. `hsxPage` therefore adds
a default config to `<head>`:

```html
<meta
  name="htmx-config"
  content='{"noSwap":[204,304,"4xx","5xx"],"prefix":""}'
>
```

The empty `prefix` stops HTMX from reading `data-hx-*` attributes, which an HTML
sanitizer usually keeps.

Pass `injectHtmxConfig: false` to `hsxPage` to take HTMX 4's own behaviour
instead, or mount `<HtmxConfig/>` yourself to change it - the page's own tag
wins, and `hsxPage` adds nothing when one is present. Pages built with plain
`render` add it by hand. For a single element, `statusSwap` overrides one code:

```tsx
<button get={routes.save.bind()} statusSwap={{ "422": "target:#form-errors" }}>
  Save
</button>;
```

HTMX tests `noSwap` before `hx-status:` at each of its three patterns - the
exact code, the tens class, then the hundreds class. A class in `noSwap`
therefore also disables the matching `statusSwap` key, so under the default
config the `4xx` and `5xx` keys never fire. Key on the exact code (`422`) or the
tens class (`42x`), or shorten `noSwap`.

`<HtmxConfig />` accepts these props:

| Prop             | Default                    | Effect                                                                          |
| ---------------- | -------------------------- | ------------------------------------------------------------------------------- |
| `noSwap`         | `[204, 304, "4xx", "5xx"]` | The statuses that do not change the page                                        |
| `transitions`    | `false`                    | Use the View Transitions API for each swap                                      |
| `history`        | `true`                     | `"reload"` loads the page again on Back. `false` adds no address to the history |
| `defaultSwap`    | `"innerHTML"`              | The swap of an element without `swap`                                           |
| `defaultTimeout` | `60000`                    | The time limit of a request in milliseconds                                     |
| `logAll`         | `false`                    | Log each HTMX event in the browser console                                      |
| `extensions`     | all                        | The names of the HTMX extensions that can load, with commas between them        |

### Prefetch a link

`prefetch` on a link loads the page before the click. With `true` or `"hover"`,
it loads after the pointer rests on the link for 200 ms. With `"tap"`, it loads
when a press starts. The browser then shows the page from memory.

```tsx
import { hsxPage, route } from "@srdjan/hsx";

const part = route("/parts/:number");
const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Parts</title>
    </head>
    <body>
      <a href={part.bind({ number: 1 })} prefetch="tap">Part 1</a>
      <a href="/" prefetch>All parts</a>
    </body>
  </html>
));
Page.render();
```

HSX adds one short script with fixed rules.
[`pagePolicy()`](#content-security-policy) permits it. If you set your own
`script-src`, include `PREFETCH_SCRIPT_HASH` from `@srdjan/hsx`. Firefox and
Safari ignore the rules, and the link works as before.

The browser keeps the page for at most 5 minutes. After a change that this
person sends, it loads the page again. A change of another person can stay
invisible until then, so do not use `prefetch` where each second counts. A GET
must not change data, so never use it on a link that signs out. To mark a text
as read, let the open page send a form:
`<div post={read} trigger="load" swap="none">`. A boosted link does not use the
loaded page: give it `behavior="link"`.

### Drag a button to send its form

`drag` makes a submit button a handle. `drop` gives an element form values. A
drag of the handle onto elements with `drop` sends the form of the handle, with
the values of each element at one point: across, the position of the pointer,
and down, the top edge of the handle. The values of an element above replace
those of an element below, and they replace form controls with the same names.
The handler reads them as it reads each other field, and it must validate them.

```tsx
import { renderHtml } from "@srdjan/hsx";

console.log(renderHtml(
  <main>
    <form method="post" action="/cards/7/move">
      <input type="hidden" name="version" value="4" />
      <button type="submit" name="how" value="move" drag>
        Write the notes
      </button>
    </form>
    <ul drop={{ column: "done" }}>
      <li drop={{ before: "3" }}>Fix the form</li>
    </ul>
  </main>,
));
// A drop on the list item sends version=4, how=move, column=done, before=3.
```

HTMX or the browser sends the form, as after a click, so `post`, `target`, and
`statusSwap` of the form apply. A click and the keyboard send the form without
the values of a target, so give the form buttons that do the same change. Escape
stops a drag, and a drop on no element with `drop` sends nothing.

The form goes out with the values that it had when the drag started. A live
update can change the form during the drag: a hidden `version` field then still
has the old value, and the handler can refuse the drop with a `409`. When the
connection fails, nothing moves. Put `once()` in the form, and the browser sends
the drop again.

During a drag, style the page with these marks:

| Mark                              | Where                                          |
| --------------------------------- | ---------------------------------------------- |
| `data-hsx-dragging="<value>"`     | The form. The value is that of the handle      |
| `data-hsx-over`                   | Each element with `drop` under the handle      |
| `--hsx-drag-x` and `--hsx-drag-y` | The document element: the distance of the drag |

For example,
`form[data-hsx-dragging] { translate: var(--hsx-drag-x)
var(--hsx-drag-y); }`
moves the form with the pointer. The script gives each handle
`touch-action: none`, so a touch drags the handle and does not scroll the page.
`drag` is a type error on an element that is not a submit button, and it does
nothing on a button without a form. The page does not scroll by itself during a
drag. A fragment gets no script, so a page that gets its first handle in a later
response must have an element with `drop` at the start. See
`examples/week-planner/`.

## Routes and IDs

### Routes

`route()` reads the parameters from the path. A route is a template until you
call `bind()`, and URL attributes accept only the `BoundRoute` that it returns:

```tsx
import { route } from "@srdjan/hsx";

const routes = {
  todos: {
    list: route("/todos"),
    detail: route("/todos/:id"),
  },
};

routes.todos.detail.match("/todos/42"); // { id: "42" }

<button get={routes.todos.detail.bind({ id: 42 })}>Open</button>;
// <button hx-get="/todos/42">Open</button>
```

`bind()` needs every parameter and rejects extra ones. It accepts strings and
numbers, and URL-encodes each value. It rejects a value that is empty, `.`, or
`..`. `match(pathname)` returns decoded string parameters or `null`. Each
`:param` must fill one complete path segment. A fixed segment can contain
characters outside ASCII, such as `/café`. `bind()` returns them in encoded
form, which is the form of a `Request` pathname.

### IDs

`id()` creates a typed element reference, and `idName()` returns its bare HTML
`id` attribute value:

```tsx
import { id, idName } from "@srdjan/hsx";

const ids = { list: id("todo-list") }; // Id<"todo-list">, value "#todo-list"

<ul id={idName(ids.list)}>...</ul>;
<button get="/todos" target={ids.list}>Refresh</button>;
```

`idName()` preserves the literal string type (`"todo-list"`) and avoids
repeating raw ID strings between elements and targets. The attributes
`commandfor`, `popovertarget`, `for`, `form`, and `list` accept the typed
reference too: HSX writes the bare ID. `target` also accepts a plain selector
string. Keep routes and IDs in their own files when several modules use them.

## Components

`hsxComponent()` holds a route, a request handler, and a render function. The
return type of the handler must match the props of the render function.

```tsx
import { hsxComponent } from "@srdjan/hsx";

export const TodoList = hsxComponent("/todos", {
  methods: ["GET", "POST"], // the default is ["GET"], which also answers HEAD

  async handler(req) {
    if (req.method === "POST") {
      const form = await req.formData();
      await addTodo(String(form.get("text")));
    }
    return { todos: await getTodos() };
  },

  render: ({ todos }) => (
    <ul id="todo-list">{todos.map((t) => <li key={t.id}>{t.text}</li>)}</ul>
  ),
});
```

A component has four uses:

- `TodoList.bind()` is the URL for an attribute:
  `<form post={TodoList.bind()}>`.
- `TodoList.match(pathname)` returns the path parameters or `null`.
- `TodoList.handle(req)` runs the handler and returns a `Response`.
- `<TodoList.Component todos={todos} />` renders the view with your props. It
  does not call the handler.

The handler receives the path parameters as its second argument. The options
`status` and `headers` apply to `render`. `status` is a number, or a function of
the handler result. If TypeScript infers the handler parameters, put `handler`
before `status`:

```tsx
const Save = hsxComponent("/article", {
  methods: ["POST"],
  handler: (req) => saveArticle(req),
  status: (props) => props.saved ? 200 : 409,
  render: ({ saved }) => <p>{saved ? "Saved" : "Resolve the conflict"}</p>,
});
```

An unexpected error in `handler`, `status`, `etag`, `render`, or `native` gives
a generic `500` response, and HSX logs the cause with `console.error`. To send
the cause to your own log, set the option `reportError`. For an intended
failure, throw `HsxHttpError`, which HSX does not log:

```ts
import { HsxHttpError } from "@srdjan/hsx";

throw new HsxHttpError(404, "Todo not found");
```

The option `headers` of `HsxHttpError` adds response headers. A status or a
header name that no response can have makes the constructor throw, and the
component answers with the generic `500` response. An error from a component
also keeps the address of the page when the element has `pushUrl`.

A component that declares `describe` and `input` is also an AI tool. See
[Agent-operable apps](#agent-operable-apps).

A component answers 403 when a browser sends a `POST`, `PUT`, `PATCH`, or
`DELETE` request from another origin, so another site cannot act for your user.
To accept a site, list its origin:
`allowedOrigins: ["https://admin.example.com"]`. A request without the headers
`Sec-Fetch-Site` and `Origin` does not come from a browser, and it passes.

### Answer a browser navigation

Add `native` to serve a page or a redirect when a visitor opens a link or
submits a form without JavaScript. The origin check still comes first. The
handler runs once, and HSX passes its result to `native` instead of `render`.

```ts
import { hsxComponent, route } from "@srdjan/hsx";

const Job = route("/jobs/:id");
const Open = hsxComponent("/open/:id", {
  handler: (_req, { id }) => ({ id }),
  render: ({ id }) => `Job ${id}`,
  native: ({ id }) => Job.bind({ id }),
});
const response = await Open.handle(
  new Request("https://example.org/open/7", {
    headers: { "Sec-Fetch-Mode": "navigate" },
  }),
);
console.log(response.status, response.headers.get("Location")); // 303 /jobs/7
```

Return a local bound route, including a `fields.link()` result, for a 303
redirect. Or return a `Response` such as `Page.render(props, { status: 422 })`
with its own status and headers. HSX merges the component's `Vary` into the
native response.

HTMX gets `render`, except when it asks for a full page. It does that when it
replaces the whole body (a boosted link, or the Back button after `pushUrl`) and
when the control has `select`. An agent and an MCP client get `render`.

A component with the status `204` and no `native` also works in a browser. When
the browser itself sends the form, HSX answers `303` with the address of the
page that sent it. This also occurs with JavaScript, when a person clicks before
the scripts have loaded: the click counts, and the page loads again. Without a
`Referer` header from the same host, the answer stays `204`.

A form that changes one part of a page can return the browser to that page. With
`native: "back"`, a form that the browser itself sends gets a `303` to the page
that sent it. A list then keeps its filter and its page number:

```tsx
import { hsxComponent } from "@srdjan/hsx";

const Favorite = hsxComponent("/articles/:slug/favorite", {
  methods: ["POST"],
  handler: (_req, { slug }) => ({ slug }),
  render: ({ slug }) => <p>{slug} is a favorite.</p>,
  native: "back",
});
const response = await Favorite.handle(
  new Request("https://example.org/articles/a1/favorite", {
    method: "POST",
    headers: {
      "Sec-Fetch-Mode": "navigate",
      "Referer": "https://example.org/?tag=deno&page=2",
    },
  }),
);
console.log(response.status, response.headers.get("Location"));
// 303 https://example.org/?tag=deno&page=2
```

HTMX gets `render`. A `GET`, a request without a `Referer` header from the same
host, and a `status` of 400 or more also get `render`, so the person sees the
error, but without the layout of the page. For a complete page with the error,
use a `native` function that returns `Page.render(props, { status: 422 })`.

The header `Sec-Fetch-Mode` identifies a navigation. A browser omits it on plain
HTTP outside localhost. Then the request must accept `text/html` and have no
`HX-Request`. `Vary` names all these headers, so a cache keeps the page and the
fragment apart.

### Go to another page

Add `leave` to open another page after a change, such as a sign-in or a saved
form. It gets the handler result. Return a local bound route, or `undefined` to
answer with `render` or `native`.

```ts
import { hsxComponent, HsxHttpError, route } from "@srdjan/hsx";

const SignIn = route("/session");
const Rentals = route("/rentals");
const Rent = hsxComponent("/rent", {
  methods: ["POST"],
  handler: (req) => {
    if (!req.headers.has("cookie")) {
      throw new HsxHttpError(401, "Sign in first.", { leave: SignIn.bind() });
    }
    return { saved: true, id: "7" };
  },
  leave: ({ saved }) => saved ? Rentals.bind() : undefined,
  headers: ({ id }) => ({ "Set-Cookie": `last=${id}; Path=/; HttpOnly` }),
  render: () => "Enter the days.",
});
const send = (headers: HeadersInit) =>
  Rent.handle(
    new Request("https://example.org/rent", { method: "POST", headers }),
  );

const htmx = await send({ cookie: "sid=1", "HX-Request": "true" });
console.log(htmx.status, htmx.headers.get("HX-Redirect")); // 204 /rentals
const browser = await send({ cookie: "sid=1", "Sec-Fetch-Mode": "navigate" });
console.log(browser.status, browser.headers.get("Location")); // 303 /rentals
const guest = await send({ "HX-Request": "true" });
console.log(guest.status, guest.headers.get("HX-Redirect")); // 401 /session
```

HTMX gets a 204 with `HX-Redirect`, and the browser loads the page. A form that
the browser sends itself gets a 303. An agent and an MCP client follow no
address: they get `render`.

`headers` can be a function of the handler result. The answer of `leave` has
these headers, so a sign-in sets its cookie with and without JavaScript. To show
a message on the next page, put a value in the address, for example with
`fields.link()`.

A function that all handlers call can refuse a person with the `leave` option of
`HsxHttpError`. HTMX gets the status of the error with `HX-Redirect`, a browser
navigation gets a 303, and another client gets the status and the text. The
address of `leave` must be a path on this origin.

**Return after a sign-in.** `pageOf(req)` gives the page that the person sees or
opens: the address of a visit, or the page that sent a fragment, a form, or a
live region. Give it to the sign-in page. `localRoute(text)` makes a route from
the text that comes back, and gives `undefined` for an address of another site.

```ts
import {
  formFields,
  HsxHttpError,
  localRoute,
  pageOf,
  route,
} from "@srdjan/hsx";

const SignIn = route("/session");
const signInLink = formFields({ next: {} });
const refuse = (req: Request): never => {
  throw new HsxHttpError(401, "Sign in first.", {
    leave: signInLink.link(SignIn.bind(), { next: pageOf(req).path }),
  });
};
// The sign-in form keeps `next` in a hidden field. After the sign-in:
const leave = (next: string | undefined) =>
  localRoute(next) ?? route("/").bind();
```

**Runnable example:** `deno task example:rental-shop`.

### Answer 304 without rendering

Add `etag` to skip rendering when the browser already holds the current HTML. It
runs after `handler`, for a `GET` or `HEAD` request with the status `200`. Give
a string or a number, or `undefined` for a response without a tag. When the
browser sends the same tag, HSX answers `304` with no body, and calls neither
`render` nor `native`.

```tsx
import { hsxComponent } from "@srdjan/hsx";

const Roster = hsxComponent("/roster/:user", {
  handler: (_req, { user }) => ({ user, revision: 4 }),
  etag: ({ user, revision }) => `${user}:${revision}`,
  render: ({ user, revision }) => <p>{user} (r{revision})</p>,
});

const first = await Roster.handle(
  new Request("https://example.org/roster/ana"),
);
const second = await Roster.handle(
  new Request("https://example.org/roster/ana", {
    headers: { "If-None-Match": first.headers.get("ETag") ?? "" },
  }),
);
console.log(first.status, second.status); // 200 304
```

The value must change when the HTML changes. If the HTML depends on the person,
put the ID of the person in the value. HSX sends only a hash of the value.

A fragment and a `native` page never share a tag, because the browser can send
the tag of a cached fragment when it asks for the page. A `native` redirect gets
no tag. A tag of an earlier process never matches, because new view code can
give other HTML for the same value. After a restart, the first answer is a
`200`.

A response with a tag gets `Cache-Control: private, no-cache` when it has no
`Cache-Control`: the browser keeps the HTML, and asks each time if it is
current.

### Ask a person to approve a change

Add `preview` when a person must see a change before it occurs. `plan` reads the
data and computes the change. `view` shows the plan, with a submit button.
`handler` gets the approved plan as its third argument, with the type that
`plan` returns.

```tsx
import { hsxComponent } from "@srdjan/hsx";

const stock = new Map([["tea", 4], ["rice", 0], ["salt", 0]]);

const RemoveEmpty = hsxComponent("/items/remove-empty", {
  methods: ["POST"],
  preview: {
    plan: () =>
      [...stock].filter(([, count]) => count === 0).map(([name]) => name),
    view: (names) => (
      <>
        <p>Remove {names.join(", ")}?</p>
        <button type="submit" autoFocus>Remove</button>
      </>
    ),
  },
  handler: (_req, _params, names) => ({
    removed: names.filter((name) =>
      stock.get(name) === 0 && stock.delete(name)
    ),
  }),
  render: ({ removed }) => (
    <p role="status" tabIndex={-1} autoFocus>Removed: {removed.join(", ")}</p>
  ),
});

// A browser sends the form of the answer. This function does the same.
const send = async (form?: Response) =>
  RemoveEmpty.handle(
    new Request("https://example.org/items/remove-empty", {
      method: "POST",
      body: new URLSearchParams(
        /name="(hsx-approval)" value="([^"]+)"/.exec(await form?.text() ?? "")
          ?.slice(1, 3).join("="),
      ),
    }),
  );

const asked = await send(); // 202: the form. Nothing is removed.
stock.set("tea", 0); // Another person changes the data.
const refused = await send(asked); // 409: the form with the new preview.
const done = await send(refused); // 200: the handler removes three items.
console.log(asked.status, refused.status, done.status, stock.size); // 202 409 200 0
```

A request without an approval writes nothing. The answer has the status `202`
and a form: the fields of the request, the view, and a hidden approval. When the
form comes back, HSX makes the plan again and renders it. If the HTML is the
same, `handler` runs with that plan. If not, the answer has the status `409` and
the new preview, with the note from `changed`, and the focus goes to the form.
The form replaces itself with each answer.

The promise is that the change that runs is the change that the person saw.
Three rules keep it:

- Write nothing in `plan`. Apply only the plan in `handler`, and read no other
  data there.
- Other requests can run between `plan` and `handler`. Put the old values in the
  plan. In `handler`, compare them and write in one step or one transaction.
- Show the old values in `view`, and no time or random value. A preview that
  differs at each render gets a `409` each time, and HSX reports the cause to
  `reportError`.

An approval is good for ten minutes, for one path with its query and one set of
fields. After that, the answer is a new `202`. HSX keeps no state, so the same
approval runs `handler` again while the preview gives the same HTML. A view with
the old values prevents this, because an applied change gives other HTML.

The component accepts only `POST`, with URL-encoded fields of at most 64 KiB. A
file upload gets the status `415`. Give no control in `view` a `name`. The
approval proves that a browser got the preview. It does not identify the person,
so check the access in `plan`.

| Option    | Use                                                                       |
| --------- | ------------------------------------------------------------------------- |
| `changed` | The note above a preview that replaces an approved one                    |
| `page`    | The response for a form that the browser sends itself, without scripts    |
| `key`     | One HMAC SHA-256 key (`sign`, `verify`) for all servers of an application |

Without `page`, a browser without scripts gets the preview without the layout.
Give it the page:
`page: (form) => Page.render({ title: "Check", children: form })`.

An agent cannot approve. `createAppAgent` and `createMcpHandler` remove each
approval from the text for the model, add a note that a person must approve, and
refuse an argument with the name `hsx-approval`. In a chat from
`createGenUIRoutes`, the person approves the form in the answer. With an MCP
client, the person opens the site to approve the change. If you write your own
text for a model, call `removeApprovals(html)` first.

**Runnable example:** `deno task example:price-desk`.

### Share form fields with a handler and an agent

Use `formFields()` to declare each field once. Spread its attributes onto the
native control. In the handler, call `parse()` before you change any data. The
same declaration supplies the JSON Schema for an agent tool.

```tsx
import { formFields, hsxComponent, id, renderHtml } from "@srdjan/hsx";

const priorities = ["Normal", "Urgent"] as const;
const fields = formFields({
  title: { required: true, description: "The task title." },
  priority: { choices: priorities },
});

const Preview = hsxComponent("/preview", {
  methods: ["POST"],
  describe: "Preview a task without saving it.",
  input: fields,
  handler: async (req) => fields.parse(await req.formData()),
  status: (result) => result.ok ? 200 : 422,
  render: (result) =>
    result.ok
      ? <p>{result.value.priority ?? priorities[0]} - {result.value.title}</p>
      : <p role="alert">Check the {result.error.field} field.</p>,
});

const form = (
  <form
    post={Preview.bind()}
    target={id("preview")}
    statusSwap={{ "422": "swap:innerHTML" }}
  >
    <label for="title">Title (required)</label>
    <input id="title" {...fields.attrs.title} />
    <label for="priority">Priority</label>
    <select id="priority" {...fields.attrs.priority}>
      {priorities.map((p) => <option value={p}>{p}</option>)}
    </select>
    <button type="submit">Preview</button>
    <div id="preview" aria-live="polite" />
  </form>
);
console.log(renderHtml(form));
```

`parse()` accepts `FormData` or `URLSearchParams`. On success,
`result.value.title` is a string. If the request omits `priority`, the result
omits it too. Otherwise the value must match `"Normal"` or `"Urgent"` exactly.
TypeScript infers this union from `priorities`.

On failure, `result.error.field` names the first invalid field. The `tag` is
`missing` or `empty` for an absent or empty required field, `choice` for a value
outside the list, `unknown` for an undeclared name, `duplicate` for a repeated
name, or `file` for an upload. For a form that also has a file, take the file
out first: `const file = form.get("file"); form.delete("file");`. Optional text
fields accept an empty string. The parser preserves whitespace. If your
application needs trimmed text, trim it in the handler.

Only a component with both `describe` and `input` declares a tool. Your
application must still authorize each call. See
[Agent-operable apps](#agent-operable-apps) and the
[Todos Copilot example](../examples/todos-copilot/).

### Return a form with field errors

Use `review()` to show all field errors in one response. On success, you get the
same typed values as with `parse()`. On failure, `keep` lets you restore
selected values.

```tsx
import {
  type FieldFeedback,
  formFields,
  hsxComponent,
  id,
  idName,
  type Renderable,
  renderHtml,
} from "@srdjan/hsx";

const fields = formFields({ name: { required: true } });
const message = id("name-error");
const Preview = hsxComponent("/preview", {
  methods: ["POST"],
  handler: async (req) =>
    fields.review(await req.formData(), {
      keep: ["name"],
      check: {
        name: (value) => value.trim() ? undefined : "Enter your name.",
      },
    }),
  status: (result) => result.ok ? 200 : 422,
  render: (result) =>
    result.ok
      ? <p>{result.value.name}</p>
      : editor(result.error.fields.name, result.error.unexpected),
});

function editor(name?: FieldFeedback, unexpected = false): Renderable {
  const issue = name?.issue;
  return (
    <form
      post={Preview.bind()}
      target="this"
      swap="outerHTML"
      statusSwap={{ "422": "swap:outerHTML" }}
    >
      {unexpected && <p role="alert">The form has an unexpected field.</p>}
      <label for="name">Display name (required)</label>
      <input
        id="name"
        {...fields.attrs.name}
        {...name?.attrs(message)}
        value={name?.value}
      />
      {issue && (
        <p id={idName(message)}>
          {issue.tag === "invalid" ? issue.message : "Enter one name."}
        </p>
      )}
      <button type="submit">Preview</button>
    </form>
  );
}
console.log(renderHtml(editor()));
```

By default, `hsxPage` suppresses swaps for `4xx` responses. The exact `422` rule
lets HTMX replace the form. Give each message a unique ID. `attrs(message)`
marks an invalid control with `aria-invalid` and links it to the message with
`aria-describedby`. It adds `autofocus` to the first invalid field in
declaration order. Declare the fields in the order they appear.

A synchronous `check` runs only for a single value that passes the field rules.
Return an error message to reject it or `undefined` to accept it. These checks
do not change the agent schema.

For a rule over two fields, read the second argument. It has each value that
passes the field rules, so a missing field has no entry:

```ts
import { formFields } from "@srdjan/hsx";

const stay = formFields({ from: { required: true }, to: { required: true } });
const sent = stay.review(new URLSearchParams("from=2027-01-05&to=2027-01-04"), {
  check: {
    to: (to, { from }) =>
      from && to < from ? "The last day is before the first day." : undefined,
  },
});
console.log(sent.ok ? "" : sent.error.fields.to.issue); // the message, at `to`
```

A check of a row gets the values of that row.

By default, the feedback keeps no values. `keep` preserves the original text,
even when a custom check rejects it. It skips missing fields, repeated names,
files and invalid choices. Unknown names set `unexpected` without exposing their
contents. Keep passwords out of `keep` and error messages. See the
[registration example](../examples/form-validation/).

### Add and remove rows

An invoice has lines, and a person adds and removes them. Declare the columns of
a line in `rows`, and the largest number of lines in `max`.

```tsx
import { formFields, id } from "@srdjan/hsx";

const invoice = formFields({
  customer: { required: true },
  lines: { rows: { text: { required: true }, quantity: {} }, max: 20 },
});

const Line = ({ row }: { readonly row: string }) => {
  const line = invoice.attrs.lines(row);
  return <input {...line.quantity} aria-label="Quantity" />; // lines.k3.quantity
};

const read = (form: FormData) => {
  const sent = invoice.review(form, {
    keep: ["customer", "lines"],
    check: {
      lines: { quantity: (q) => /^\d+$/.test(q) ? undefined : "Use digits." },
    },
  });
  if (sent.ok) {
    return sent.value.lines.map(({ key, quantity }) => [key, quantity]);
  }
  return sent.error.fields.lines.map((
    { key, fields },
  ) => [key, fields.quantity.value, fields.quantity.attrs(id(`${key}-error`))]);
};
```

Give each row a key of 1 to 64 letters, digits, `-`, or `_`, for example
`crypto.randomUUID()`. A row keeps its key when the person removes another row,
so each text and each error stays in its row. The rows have the order of the
form, and a form without rows gives `[]`. Only the first invalid control of the
whole form gets the focus.

Make "Add a line" and "Remove" normal submit buttons with a `name`, a `value`,
and `formNoValidate`. The server then answers with one more or one less row,
also without JavaScript. Put the main button first in the form, because Enter
uses the first submit button.

An agent sends `lines` as a list of objects, and `toRequest()` makes the same
form fields from it. `link()` takes only the flat fields.

**Runnable example:** `deno task example:invoice-desk`.

### Build a filtered link

Use `fields.link()` to format typed values from your application. In the GET
handler, use `fields.parse()` to validate the query that the browser sends.

```tsx
import { formFields, hsxComponent, id, renderHtml } from "@srdjan/hsx";

const fields = formFields({
  q: { required: true },
  state: { choices: ["open", "closed"] },
});
const Issues = hsxComponent("/teams/:team/issues", {
  methods: ["GET"],
  handler: (req, { team }) => ({
    team,
    filters: fields.parse(new URL(req.url).searchParams),
  }),
  status: ({ filters }) => filters.ok ? 200 : 400,
  render: ({ team, filters }) =>
    filters.ok
      ? <p>{team} / {filters.value.state ?? "all"} / {filters.value.q}</p>
      : <p role="alert">Check the {filters.error.field} filter.</p>,
});

const link = fields.link(Issues.bind({ team: "tools" }), {
  q: "C++ guide",
  state: "open",
});
const page = (
  <section>
    <a
      get={link}
      target={id("results")}
      statusSwap={{ "400": "swap:innerHTML" }}
    >
      Open issues for the C++ guide
    </a>
    <div id="results" aria-live="polite" />
  </section>
);
console.log(renderHtml(page));
```

`link.query` is `q=C%2B%2B+guide&state=open`. HSX uses `link.path` for both
`hx-get` and the native `href`, so the link also works without HTMX. The link
keeps the route template for HSX Lens. You still register only `Issues`.

`link()` replaces the entire query and preserves the fragment. It writes the
fields in declaration order, skips absent or `undefined` values, and keeps an
empty string as `name=`.

A filter form can have a select with `<option value="">All</option>`. For an
optional field with `choices`, an empty value is the same as no value.

### Apply a form one time, also when it comes again

A person sends a payment, and the answer does not arrive. Did the money go out?
With `once()`, the browser can send the same form again, and the server applies
it one time.

```tsx
import { hsxComponent, id, once } from "@srdjan/hsx";

type Receipt = { readonly id: number; readonly amount: string };

const receipts: Receipt[] = [];
const payments = once<Receipt>();

const Pay = hsxComponent("/payments", {
  methods: ["POST"],
  async handler(req) {
    const form = await req.formData();
    const amount = String(form.get("amount"));
    return await payments.run(form, { user: "ana", amount }, () => {
      const receipt = { id: receipts.length + 1, amount };
      receipts.push(receipt);
      return receipt;
    });
  },
  status: (paid) => paid.ok ? 200 : 409,
  render: (paid) =>
    paid.ok
      ? <p>Receipt {paid.value.id}: {paid.value.amount}</p>
      : <p role="alert">Your earlier payment went out. Check the list.</p>,
});

const PayForm = () => (
  <form
    post={Pay.bind()}
    target={id("receipt")}
    statusSwap={{ "409": "swap:innerHTML" }}
  >
    <input {...payments.field()} />
    <label for="amount">Amount</label>
    <input id="amount" name="amount" required />
    <button type="submit">Pay</button>
    <div id="receipt" role="status" />
  </form>
);
```

`field()` gives a hidden input with a random key. `run(form, payload, effect)`
runs `effect` for the first form with this key. The same form again gets the
same result, also while the first one still runs. If the key comes again with
another `payload`, the result is `fail({ tag: "conflict" })`: the earlier form
had its effect, so show the person what occurred. Put the ID of the person into
`payload`, so that nobody gets the result of another person.

An effect that throws leaves no result, and can run again. A form without a key,
for example from an agent, always runs. `formFields()` ignores the key. The
results stay for ten minutes in the memory of one server process, and at most
10,000 of them. With several processes, use a unique key in your database.

**In the browser**, the client bus sends such a form again when no answer
arrives, or after 408, 429, 502, 503, or 504. It waits 1, 2, 4, up to 30
seconds, or as long as `Retry-After` says, and tries at once when the network
returns. During the wait, the form has `data-hsx-save="lost"` and
`aria-busy="true"`, and keeps its content.

- The event `saveLost` starts the wait, and `saveBack` ends it. Use them with
  `on` and `act` to tell the person. `$detail.target` is the ID of the form.
- If the person changes the form during the wait, the bus sends the old form no
  more. The key stays, so the server can tell if the first form had its effect.
- After an answer below 500, the form gets a new key. Thus a second equal
  payment on purpose is a new payment.
- A 500 is a fault in the code. The bus does not send the form again, and the
  key stays.

Without JavaScript, the same key stops a second payment from a second click.

**Runnable example:** `deno task example:payout-desk`.

### Serve the components

`serveComponents()` sends a request to the component that matches its path and
method:

```tsx
import { serveComponents } from "@srdjan/hsx";

const components = [TodoList, TodoToggle, TodoDelete];

Deno.serve((req) =>
  serveComponents(components, req) ??
    new Response("Not found", { status: 404 })
);
```

It returns `null` when no path matches. If the path matches but the method does
not, it answers `405` with the permitted methods. If two components match the
same path and method, the first one in the list answers.

A component answers an `HsxHttpError`, a defect, and a `405` with a short text.
Add `errorPage` to show that text in the layout of the application. Call the
same function for an unknown address:

```tsx
import { type ErrorPage, hsxPage, serveComponents } from "@srdjan/hsx";

const Page = hsxPage(({ title }: { readonly title: string }) => (
  <html lang="en">
    <head>
      <title>{title}</title>
    </head>
    <body>
      <h1>{title}</h1>
      <a href="/">Home</a>
    </body>
  </html>
));
const errorPage: ErrorPage = ({ status, message }) =>
  Page.render({ title: message }, { status });

Deno.serve((req) =>
  serveComponents(components, req, { errorPage }) ??
    errorPage({ status: 404, message: "Page not found" })
);
```

A browser navigation gets the page, for each method, with the status and the
headers of the error. The message of a defect is "Internal Server Error". A
boosted link gets `HX-Redirect` to the same address, and the browser then loads
the page. This takes two requests, because HTMX does not swap an error. Each
other HTMX request, an agent, and `fetch` get the text. An error that `render`
or `native` shows as HTML stays as it is. If `errorPage` fails, the client gets
the text, and HSX logs the cause with `console.error`.

**Runnable example:** `deno task example:newsroom`.

### Wrapper components

A normal function component can pass HSX attributes to its element:

```tsx
import type { HsxSwap, Urlish } from "@srdjan/hsx";

function Card(props: {
  children: unknown;
  get?: Urlish;
  trigger?: string;
  swap?: HsxSwap;
}) {
  return (
    <div
      class="card"
      get={props.get}
      trigger={props.trigger}
      swap={props.swap}
    >
      {props.children}
    </div>
  );
}

<Card get={routes.stats.bind()} trigger="load" swap="innerHTML">
  Loading...
</Card>;
```

**Runnable examples:** `deno task example:hsx-components` and
`deno task example:todos` show the `hsxComponent()` pattern end to end. For the
manual `route()` style, see `deno task example:low-level-api`.

## Pages

`hsxPage()` wraps a render function that returns a **full HTML document** and
validates it for semantic cleanliness:

- Root must be `<html>` containing `<head>` followed by `<body>`
- Semantic tags (`header`, `main`, `section`, `article`, `footer`, headings,
  lists, etc.) may have `class`, but **not** inline `style`. A `style` that sets
  only custom properties is permitted: `<dl style={{ "--span": 10 }}>`
- `<style>` tags must live inside `<head>` (put your CSS there). `<Loading/>`
  keeps its own style in `<body>`
- Composition is limited to semantic HTML, standard document tags (also
  `<noscript>`), SVG graphics (including `<title>` and `<desc>`), custom
  elements (a hyphen in the name), and HSX components
- The rules do not apply in the shadow root of a custom element, which is a
  `<template>` directly in that element

The rendered page starts with `<!DOCTYPE html>`. A plain `render()` does not add
it.

```tsx
import { hsxComponent, hsxPage } from "@srdjan/hsx";

const Stats = hsxComponent("/stats", {
  handler: () => ({ total: 42 }),
  render: ({ total }) => <p>Total: {total}</p>,
});

export const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Guarded Layout</title>
      <style>{"body { font-family: system-ui; }"}</style>
    </head>
    <body>
      <header>
        <h1>Dashboard</h1>
      </header>
      <main>
        <section>
          <div class="card">
            <Stats.Component total={42} />
          </div>
        </section>
      </main>
    </body>
  </html>
));

Deno.serve(() => Page.render());
```

Violations throw descriptive errors (e.g., "Semantic element <section> cannot
have inline style, except custom properties ...").

`<Page.Component />` inside `render()` or `renderHtml()` applies the same checks
and script rules as `Page.render()`. `hsxPage` also accepts typed props for
reusable layouts, and `Page.render()` forwards optional HTTP `status` and
`headers`:

```tsx
const Layout = hsxPage(
  (props: { readonly title: string; readonly children?: Renderable }) => (
    <html lang="en">
      <head>
        <title>{props.title}</title>
      </head>
      <body>{props.children}</body>
    </html>
  ),
  { injectHtmx: false, injectHtmxConfig: false },
);

Layout.render(
  { title: "Admin", children: <main>Dashboard</main> },
  { status: 200, headers: { "cache-control": "no-store" } },
);
```

`hsxPage` accepts `policy`, `injectHtmx`, `injectBus`, `injectHtmxConfig`, and
`validateOnce` as options. With `validateOnce: true`, the checks stop after the
first successful render (leave it `false` when parameterized pages need dynamic
children validated on every request).

**Runnable examples:** `deno task example:hsx-page` and `deno task example:ats`
demonstrate `hsxPage()` with semantic layout validation.

### Content Security Policy

By default, `hsxPage` adds no policy. Set `policy` once to send the
`Content-Security-Policy` header with each `Page.render()` and `Page.stream()`
response. This includes an `errorPage` that returns `Page.render()`. If the
caller also sets this header, the browser enforces both policies.
`<Page.Component />` alone cannot set response headers.

```tsx
import { hsxPage, pagePolicy } from "@srdjan/hsx";

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Photos</title>
    </head>
    <body>
      <h1>Photos</h1>
    </body>
  </html>
), {
  policy: pagePolicy({ "img-src": ["'self'", "https://images.example.com"] }),
});

Deno.serve(() => Page.render());
```

`pagePolicy()` starts with `default-src 'none'` and `base-uri 'none'`. It
permits scripts, styles, images, fonts, connections, form submissions, and
parent frames from the same origin. It also permits the two fixed HSX scripts by
hash, inline styles, and `data:` images. It blocks frames, audio, video,
workers, and your own inline scripts.

Use only trusted configuration. Each list replaces the full list for that
directive. The example above removes `data:` from `img-src`. To permit a video,
set `"media-src": ["'self'"]`. To receive browser reports, set
`"report-uri": ["/reports"]` and handle POST requests at that path.

The policy does not clean HTML. Sanitize user input before you pass it to
`unsafeHtml()`. Put `ignore` on the container to stop HTMX from processing its
contents. The policy alone permits same-origin HTMX requests. Run
`deno task example:message-wall` to try both controls.

## Rendering

### `render(node, options?)`

Returns an HTTP `Response`:

```tsx
render(<Page />, {
  status: 200, // HTTP status code
  headers: { "x-custom": "value" }, // additional response headers
  doctype: true, // prepend <!DOCTYPE html> once (default false)
  maxDepth: 100, // maximum nesting depth
  maxNodes: 50000, // maximum number of nodes
  injectHtmx: undefined, // true or false forces the choice
  injectBus: undefined, // the same control for the client bus
});
```

### `renderHtml(node, options?)`

Returns an HTML string. It accepts all rendering options of `render()`
(`doctype`, `maxDepth`, `maxNodes`, `injectHtmx`, `injectBus`, `onElement`,
`onText`). Use it for a fragment or to check the output in a test. `onElement`
receives the tag, props and ancestors of each element. `onText(text, ancestors)`
receives text before escaping. For top-level text, `ancestors` is empty. Raw
script and style content and `unsafeHtml()` bypass `onText`.

`Fragment`, or `<>...</>`, groups elements without a wrapper element.

`unsafeHtml(html)` wraps pre-sanitized HTML (such as DOMPurify-cleaned Markdown)
in a branded `VNode` so the renderer emits it verbatim while still escaping all
sibling text and attributes. Plain JSON objects cannot forge it, non-string
values throw a `TypeError`, and `<script>` / `<style>` ignore it.

By default `render()` and `renderHtml()` do not add a doctype (pass
`doctype: true` to prepend one without doubling `hsxPage` output), and they do
not add the [response status](#response-status) config. `hsxPage` adds both. The
example `examples/low-level-api/` uses these functions directly.

### `renderSSE(source, options?)`

Sends an async iterable of JSX as Server-Sent Events:

```tsx
import { renderSSE } from "@srdjan/hsx";

async function* steps() {
  yield <p>Loading...</p>;
  yield <Chart data={await fetchData()} />;
}

Deno.serve(() => renderSSE(steps()));
```

If the source waits for events, pass a function. Its `signal` aborts when the
client leaves. Give the signal to each wait, or the source stays active after
the client has gone:

```tsx
renderSSE(async function* (signal) {
  while (true) {
    yield <Price value={await nextPrice({ signal })} />;
  }
});
```

If the iterable throws, the browser receives a generic error, and HSX logs the
cause with `console.error`. The option `reportError` replaces that log.

For a stream that you write yourself, `encodeSSEFrame()` encodes one frame from
`event`, `data`, and optional `id` and `retry` values. It rejects invalid event
names, IDs, and retry values.

To close a long stream after a time, set `maxAgeMs`. The stream then ends
without its final close frame, so an element with `sseResume` connects again.

**Runnable example:** `deno task example:build-log`.

## Regions

A region is one part of a page that you write once. The page shows it with
`place()`, and its route answers with `serveRegion()`: HTML for HTMX, or
Server-Sent Events for a live region.

```tsx
import { id, Loading, route } from "@srdjan/hsx";
import {
  fail,
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";

type StockError = { readonly tag: "discontinued" };

const stockRoute = route("/stock");

const stock: Region<number, StockError> = {
  target: id("stock"),
  href: stockRoute.bind(),
  source: watch(
    (wake) => shop.onChange(wake),
    async () =>
      shop.sellsItem() ? ok(await shop.count()) : fail({ tag: "discontinued" }),
  ),
  view: (count) => <output>{count} available</output>,
  failed: (error) => {
    switch (error.tag) {
      case "discontinued":
        return <p>We do not sell this item now.</p>;
      case "unavailable":
        return <p role="alert">The stock is not available.</p>;
    }
  },
};
```

Put the region in a page. The page shows the fallback until the region arrives.
With `true`, the region then stays current:

```tsx
place(stock, <Loading />, true);
```

With `"morph"`, each state changes the present nodes, and does not replace them.
Use it when the region contains a field or a control that a person uses while
the region changes. See [a panel that morphs](#a-panel-that-morphs).

```tsx
place(board, <Loading />, "morph");
```

Answer its route. A region can be in the list for `serveComponents()`:

```tsx
serveComponents([
  Order,
  { ...stockRoute, methods: ["GET"], handle: (req) => serveRegion(req, stock) },
], req);
```

**The source.** `watch(subscribe, read)` makes a source from a change feed.
`subscribe` calls its argument after each change, and returns the function that
stops this. `read` returns the complete current state. When changes arrive
faster than a client reads them, the client gets only the newest state. For an
ordered log, such as chat messages, use `renderSSE()`.

**Many changes.** Fifty votes in two seconds cause fifty reads, renders, and
updates. With a third argument, `watch()` reads less often:

```ts
source: watch(votes.on(), readVotes, { minIntervalMs: 250 }),
```

The first change after a quiet time still comes at once. During many changes,
one read starts in each interval, and it gets the newest state. The last change
always arrives, at most one interval later.

**Deno KV.** `kv.watch()` sends the current state first, so with `watch()` each
connection reads the data twice. Write the source as a loop:

```tsx
source: async function* (signal) {
  const changes = kv.watch([["scores-changed"]])
    .pipeThrough(new TransformStream(), { signal });
  for await (const _ of changes) yield ok(await readScores());
},
```

`kv.watch()` accepts exact keys, not a prefix. Write one key, such as
`["scores-changed"]`, in the same atomic operation as the data.

**Many viewers.** Each open window reads the data again after each change. When
the same HTML is correct for all viewers, `share()` gives them one read and one
render:

```tsx
const scores = share((game: string): Region<Score[], never> => ({
  target: id("scores"),
  href: scoresRoute.bind({ game }),
  source: watch(onScore, async () => ok(await readScores(game))),
  view: (rows) => <Scores rows={rows} />,
  failed: () => <p role="alert">There are no scores now.</p>,
}));

place(scores("chess"), <Loading />, true);
serveRegion(req, scores("chess"));
```

The arguments are the key, and all live viewers with one key get the same HTML.
Put each fact that decides who can see the region in the key, such as a tenant
or a role, and check the access before `serveRegion()`. Call `share()` once,
when the server starts. The source stops when the last viewer leaves.

A page and an HTMX fragment still read the data themselves, so a user sees their
own change at once. Each server process has its own read.

**Long work.** A source stops when its last viewer leaves. Work that must
continue then, such as an import, goes into `work()`:

```tsx
const rows: number[] = [];

const imports = work(async function* () {
  while (rows.length < 5000) {
    // Write one batch.
    await new Promise((resolve) => setTimeout(resolve, 100));
    rows.push(...Array.from({ length: 50 }, (_, n) => rows.length + n));
    yield rows.length;
  }
});

const progress: Region<WorkState<number>, never> = {
  target: id("progress"),
  href: progressRoute.bind(),
  source: imports.source(),
  view: ({ status, value = rows.length }) => (
    <p>{status}: {value} of 5,000 rows</p>
  ),
  failed: () => <p role="alert">The import is not available.</p>,
};

// In the handlers of two POST requests:
imports.start(); // false: a run is active
imports.stop(); // false: no run is active

place(progress, <Loading />, true);
serveRegion(req, progress);
```

The arguments of `start`, `stop`, and `source` are the key, as in `share()`. A
key has at most one run: `start` returns `false` while a run is active. `run`
gives a value after each step, and each viewer gets the newest value with the
status. A viewer who arrives later gets the present state first. The source does
not end, so each open window also shows the next run.

`stop` aborts the signal, and the run gets no step after its present one. The
status is `stopping` until the run has ended, and then `stopped`. Thus a stopped
run writes nothing more, and a new `start` is safe. A run that throws gets the
status `failed` and keeps its last value. The cause goes to the `reportError`
option.

The work is in the memory of one process, and it ends with the process. For work
that must survive a restart, `run` reads its position from the data, as the
example does, or it follows a queue. `work()` keeps the newest 100 ended runs,
and each ended run that a person watches. After that, the status of the key is
`idle`, so keep the result in your data. Check the access before `start`,
`stop`, and `serveRegion()`.

**Several regions on one stream.** Give each region the same `href` and a
different target. Check access to every region before you serve the list.

```ts
import { id, renderHtml, route } from "@srdjan/hsx";
import { ok, place, type Region, serveRegion } from "@srdjan/hsx/regions";

const href = route("/live").bind();
const data = Object.entries({ job: "Posters", copies: "80 copies" });
const panels = data.map(([name, value]): Region<string, never> => ({
  target: id(name),
  href,
  async *source() {
    yield ok(value);
  },
  view: String,
  failed: () => "Unavailable",
}));

const page = renderHtml(panels.map((panel) => place(panel, "", true)));
const live = (req: Request) => serveRegion(req, panels);
```

A list uses each target as the event name, for example `#job`. A single region
uses `message`. For a slow reader, the server keeps only the latest pending
state per target.

**Failures.** Return `fail()` for a failure that you expect. If the source or a
component of the view throws, `failed` gets the tag `unavailable`. The cause
goes to `reportError` or to `console.error`. In a list, only that region shows
its `failed` view. If that view also throws, the whole response fails.

**Access.** Check the access before you call `serveRegion()`. A live connection
closes after 5 minutes, and the browser connects again some seconds later, so
your route checks the access again. To change the time, set `maxAgeMs`.
`Infinity` sets no limit. To end the connection at once, for example when a
person signs out, pass a signal: `serveRegion(req, stock, { until })`. The
browser then connects again without a wait, your route refuses the person, and
the text goes away. In a list of `serveComponents()`, the route can call the
same guard as a handler: an `HsxHttpError` becomes the answer.

**Recovery.** When the client bus starts recovery, it makes one HTML request per
`href`. If the status is 200, each region in a list takes the contents of the
`div` with its target ID. A single region takes the full fragment.

| Answer                            | The region                                                               |
| --------------------------------- | ------------------------------------------------------------------------ |
| 200                               | Shows its state and is live again                                        |
| Network failure, 408, 429, or 5xx | Keeps the last state, gets `data-hsx-live="lost"` and `aria-busy="true"` |
| Each other answer, or a redirect  | Gets `data-hsx-live="ended"`, and sends no more requests                 |

A lost region tries again after 1, 2, 4, up to 30 seconds, each with a random
part. A `Retry-After` header in seconds sets the wait, up to 30 seconds. The
browser event `online` causes a try at once. The planned end after `maxAgeMs` is
not a loss.

An ended region shows the HTML fragment of the answer, so your route decides
what the person sees. The bus does not follow a redirect, and it does not show a
full document. In these cases, and for an answer that is not HTML, the region
shows a fixed message in place of the last state, because the access can be at
its end. Thus answer 401 with a fragment. To make the region live again, replace
it with a new `place()` and `swap="outerHTML"`.

```tsx
import { liveBack, liveLost, render } from "@srdjan/hsx";

const handle = (req: Request) =>
  signedIn(req)
    ? serveRegion(req, stock)
    : render(<a href="/sign-in">Sign in again</a>, { status: 401 });

<p id="link" role="status" on={liveLost} act="set-text Connecting again"></p>;
<template on={liveBack} act="set-text Live again on #link"></template>;
```

The events `liveLost` and `liveBack` carry the ID of the region as `target`. An
ended region sends no event, so its answer must clear such a message, for
example with `swapOob`. For a style, use the attribute:
`[data-hsx-live="lost"] { opacity: 0.5; }`. Recovery is only for a region from
`place()`. A stream from `sseConnect` alone never gets a second request, because
that request can repeat an effect.

**Connections.** On each visible page, live regions from `place()` with the same
`href` share one connection. When a region joins, the bus opens the stream again
to get the current state of each region. When the last region leaves or changes
its `href`, the bus closes the stream. Each raw `sseConnect` keeps its own
connection. With HTTP/1.1, a browser can limit a site to six connections. For
many separate streams, use HTTP/2.

**Hidden pages.** A live region has a stream only while a person can see the
page. The bus closes the stream when the tab goes to the background, or when the
page goes into the back/forward cache of the browser. This causes no event and
no change of `data-hsx-live`. When the page is visible again, the bus opens a
new stream with the present state of each region. The table above applies to
that stream, so a refusal removes the last state. A region in an outage sends no
request while the page is hidden. A page that starts hidden, such as a link in a
background tab, opens its stream when it becomes visible.

Thus a plain link is a good navigation for a page with live regions: a visitor
can open many pages, and Back shows the earlier page as it was, with the present
state.

A hidden page is not a viewer. If your source counts its subscriptions, for
example to show who is present, the count goes down when a tab goes to the
background. A stream that must continue in a hidden page, such as a notification
sound, needs `sseConnect` without `place()`: the bus does not close that stream.

**Runnable examples:** `deno task example:live-region`,
`deno task example:votes` for `share()`, `deno task example:final-eight` for
`minIntervalMs`, `deno task example:status-wall` for recovery,
`deno task example:parts-catalog` for hidden pages,
`deno task example:print-room` for several regions on one stream, and
`deno task example:import-desk` for `work()`.

### Refresh related views after a write

Create one change feed when the application starts. Use `tea` and `total` as the
sources of two regions. Call `sell` from the handler that serves both the form
and the agent. Here, `shop.sell` returns `true` only after it commits a sale.

```ts
import { changes, ok, watch } from "@srdjan/hsx/regions";

const stockChanges = changes<[store: string, item: string]>();
const tea = watch(
  stockChanges.on("north", "tea"),
  async () => ok(await shop.count("north", "tea")),
);
const total = watch(
  stockChanges.on("north"),
  async () => ok(await shop.total("north")),
);

async function sell(store: string, item: string) {
  const sold = await shop.sell(store, item);
  if (sold) stockChanges.notify(store, item);
  return sold;
}
```

Pass the full key to `notify()`. A sale of tea at the north store refreshes both
views. A sale of coffee there refreshes only the total. A sale at another store
refreshes neither. Use `stockChanges.on()` for a total across all stores.

HSX cannot infer a write from the HTTP status. Send no notice if the handler
rejects the request or leaves the data unchanged. A notice tells each matching
source to read again. The `share()` key still determines who gets the same HTML.

Only subscribers to this instance receive notices. If several processes write
the data, use the database change feed instead.

### Keep the newest live state

A refresh can read 10 items before a sale. If the live update shows 9 first, the
late refresh can put 10 back. Give each stock change a higher revision, even
when the count goes down. Store it with the count so it survives a restart.

For the stock example, let `shop.readStock()` return the count and revision
together in `ok()`, or the existing `fail()`. Use `inventory` in both
`serveRegion(req, inventory)` and the page.

```tsx
type Stock = { count: number; revision: number };
const inventory: Region<Stock, StockError> = {
  ...stock,
  source: watch((wake) => shop.onChange(wake), () => shop.readStock()),
  revision: (state) => state.revision,
  view: (state) => <output>{state.count} available</output>,
};

const panel = (
  <section>
    {place(inventory, <Loading />, true)}
    <button get={inventory.href} target={inventory.target} swap="innerHTML">
      Refresh stock
    </button>
  </section>
);
```

Use a nonnegative safe integer. HSX does not infer it from a timestamp or an SSE
event ID. Send the complete view with the HSX comments intact.

While the live region stays mounted (`true` or `"morph"`), the HSX client bus
ignores lower revisions from either source. Failures still appear. The same
revision can restore the view after a failure.

For direct HTTP responses with a revision, HSX skips the swap delay and view
transition for `innerHTML` and `innerMorph`. It also skips both for `outerMorph`
when the response keeps the same live host ID, even if the feed URL changes.
Other swaps keep their normal timing.

### Switch a live feed without losing focus

Keep the region's target ID and change its `href`. Put `swap="outerMorph"` on
the filter. Give the input the same ID in the fallback and in each live view so
HTMX can keep its focus, text and selection.

In the stock example, let `shop.stockSource(store)` watch one store and return
the same type of source as `inventory.source`.

```tsx
import type { Renderable } from "@srdjan/hsx";

const storeView = (store: string, content: Renderable) => (
  <section>
    <label>
      Store
      <input
        id="store-filter"
        name="store"
        value={store}
        get={route("/choose-store").bind()}
        trigger="input"
        sync="this:replace"
        target={inventory.target}
        swap="outerMorph"
      />
    </label>
    {content}
  </section>
);

const stockFor = (store: string): Region<Stock, StockError> => ({
  ...inventory,
  href: route("/stock/:store").bind({ store }),
  source: shop.stockSource(store),
  view: ({ count }) => storeView(store, <output>{count}</output>),
  failed: (error) => storeView(store, inventory.failed(error)),
});

const storePanel = (store: string) =>
  place(stockFor(store), storeView(store, <Loading />), "morph");
```

Put `storePanel(store)` on the page. When `/choose-store` receives a valid
`store` query value, return `renderStream(storePanel(store))` from
`@srdjan/hsx/regions`. This sends the panel with its first state, even if the
store did not change. At `/stock/:store`, call
`serveRegion(req, stockFor(store))`.

When the URL changes, HSX closes the old feed and starts a new revision
sequence. It ignores events from the old feed. If a direct `innerHTML` or
`innerMorph` refresh for the old feed arrives after the switch, HSX skips that
update. HTMX can still apply a delayed swap or view transition it already queued
for an unversioned response.

To restart the revision sequence at the same URL, replace the whole region with
`swap="outerHTML"`.

### Stream a page

`Page.stream()` sends the page at once, and each slow part when it is ready. The
page needs no second request. Put a slow part in the page with `defer()`:

```tsx
import { hsxPage } from "@srdjan/hsx";
import { defer } from "@srdjan/hsx/regions";

const ProductPage = hsxPage(({ product }: { product: Product }) => (
  <html lang="en">
    <head>
      <title>{product.name}</title>
    </head>
    <body>
      <h1>{product.name}</h1>
      {defer((signal) => readReviews(product, signal), {
        fallback: <p aria-busy="true">Loading the reviews</p>,
        view: (reviews) => <Reviews reviews={reviews} />,
        failed: () => <p role="alert">The reviews are not available.</p>,
      })}
    </body>
  </html>
));

Deno.serve(() => ProductPage.stream({ product }));
```

The load returns a `Result`, as a region does. If it throws, or takes more than
10 seconds, `failed` gets the tag `unavailable`. To change the time, set
`timeoutMs`. When the visitor leaves, the signal aborts, so give it to each
request that the load makes.

Data that is ready in 20 ms goes into the page with no fallback. A visitor can
use the page and each part before the other parts arrive.

**Regions.** `place()` also works in a streamed page. The first state then
arrives with the page. With `Page.render()`, the browser requests it, and a
person without JavaScript sees only the fallback. To show the first state in
each case, give it as the fallback.

**Status and headers.** They are final when the page starts. Check the access,
and set the cookies, before you call `Page.stream()`.

**Rules.** A late part obeys the rules of `hsxPage`. If its view breaks a rule,
the page shows `failed`, and the cause goes to `reportError`.

**Position.** A late part cannot be in a fallback, `<head>`, `<svg>`, `<math>`,
`<template>`, `<textarea>`, or `<noscript>`.

**Scripts.** The browser runs a script with `type="module"` or `defer` only
after the last part arrives, and the event `DOMContentLoaded` also comes then.
Safari does the same with `async`. To run a script earlier, put a normal
`<script src="...">` at the end of `<body>`, and do not wait for that event.
HTMX and the client bus start at once.

**Content Security Policy.** [`pagePolicy()`](#content-security-policy) permits
the inline stream script. If you set your own `script-src`, import
`STREAM_SCRIPT_HASH` from `@srdjan/hsx/regions` and include its value in single
quotes. Without the script, Firefox and Safari keep the fallback.

**Proxies.** Deno sends each part at once, also with compression. A proxy can
hold the page until it ends. For nginx, set the header `x-accel-buffering: no`.

For a page without `hsxPage`, use `renderStream(<html>...</html>, options)`. If
the HTML has no `<body>`, the function waits for each part and returns complete
HTML. Use this for an answer to HTMX, or to test a view that contains `defer()`.

**Runnable example:** `deno task example:page-stream`.

## Client bus

The client bus is a small script without `eval`. It receives Server-Sent Events,
and it connects elements through browser events.

### Server-Sent Events

HTMX 4 removed SSE from core; it now ships as the `hx-sse.js` extension. HSX
does not vendor that extension. `sseConnect` and `sseSwap` compile to
`data-hsx-sse-*` and are driven by the HSX client bus (`/static/hsx-bus.js`),
which opens the `EventSource` and inserts each frame at the position named by
the element's `swap`:

```tsx
<div sseConnect="/stream/42" sseSwap="message" swap="beforeend"></div>;
```

HSX rejects `outerHTML`, `outerMorph`, `outerSync` and `delete` on the
`sseConnect` element. This restriction applies to incoming frames. A separate
HTTP control can [switch the feed](#switch-a-live-feed-without-losing-focus)
with `outerMorph`.

Frames may carry `swapOob` elements. HTMX runs its own out-of-band pipeline only
on responses it fetched, so the bus applies them: an out-of-band element is
taken out of the frame and applied to the wider page before the rest is swapped
into the panel. If its selector is not valid, only that element is not applied.

A frame can contain a widget with a Declarative Shadow DOM. Scripts in a frame
do not run. With `swap="textContent"`, the panel shows the text of the frame,
without the tags.

#### A panel that morphs

With `swap="innerMorph"`, the bus gives each frame to the morph of HTMX. The
morph changes the present nodes until they match the frame. A node that stays
keeps its focus, its selection, and its scroll position. Give an `id` to each
element that can move, such as a card in a list: the morph then moves the node.

```tsx
<div sseConnect="/board" swap="innerMorph"></div>;
```

A field with the focus keeps the text that the person typed. A field without the
focus keeps its text while each frame has the same `value` for it. A new `value`
replaces the text. To keep a field in each case, give it `morphSkip`.

A hidden field without the focus also gets the new value. A `version` in a
hidden field thus becomes the version of the other person, and the old text goes
out without a conflict. Give such a form `morphSkip`, or keep the version on the
server, as `examples/board` does.

When a frame adds an element with `autoFocus` and no element has the focus, the
new element gets it.

For a widget with a shadow root, the bus replaces the host so that the content
and styles update together. Controls inside the widget can lose focus and
unsaved input. To keep an editable field across updates, put it outside the
widget and give it a stable `id`. To keep the entire widget unchanged, give its
host or a wrapper a stable `id` and `morphSkip`.

On a page without HTMX, `innerMorph` replaces the nodes, as `innerHTML` does.
The same occurs when the `extensions` setting of HTMX does not include
`hsx-bus`.

The bus closes the connection when the element leaves the page or loses
`sseConnect`. If the URL changes, the bus connects to the new URL. An element
that only moves keeps its connection.

Producers must announce the end of the stream. `renderSSE` sends a final
`hsx-sse-close` frame automatically; a hand-rolled producer must send one too,
because a browser `EventSource` reconnects whenever the server closes the
stream. When the SSE element arrives by a later swap rather than in the first
render, force the runtime in with `hsxPage(..., { injectBus: true })`.
`Page.render()` and a page mounted as `<Page.Component />` both carry the same
`PageRenderable` policies, including script injection and structural validation.

### Client events

Elements can react to each other without a request to the server:

| HSX Attribute | Output             | Notes                                                                        |
| ------------- | ------------------ | ---------------------------------------------------------------------------- |
| `emit`        | `data-hsx-emit`    | Event to publish. The default trigger is click, submit, or change by element |
| `emitDetail`  | `data-hsx-detail`  | JSON payload. A form control adds its current `value`                        |
| `busTrigger`  | `data-hsx-trigger` | Another DOM event that publishes, such as `dblclick`. The event must bubble  |
| `on`          | `data-hsx-on`      | Event to listen for                                                          |
| `act`         | `data-hsx-act`     | Action to run; separate several actions with `;`                             |

```tsx
import { emitProps, event } from "@srdjan/hsx";

const todoChanged = event<{ id: number }>("todo:changed");

<button {...emitProps(todoChanged, { id: 7 })}>Update</button>;
<output on={todoChanged} act="set-text $detail.id"></output>;
```

`emitProps()` ties the `emitDetail` object to the payload type declared in
`event<T>()` at compile time, while emitting the same `data-hsx-emit` and
`data-hsx-detail` attributes as separate `emit` / `emitDetail` props. For events
without a payload (or form controls that publish their own `value`), pass
`emit={...}` directly.

An `hsxComponent` can name the events that its HTML publishes and listens for:
`emits: [todoChanged]` and `consumes: [todoChanged]`. These options connect
nothing. They add `.events` to the component, and `traceHsxEvent()` of the
[Lens](#static-contract-analysis) reads it.

| Action                                                | Effect                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `toggle-class`, `add-class`, `remove-class` `<class>` | Change one class                                                                         |
| `set-attr <name>=<value>`, `remove-attr <name>`       | Change one attribute                                                                     |
| `set-text <text>`                                     | Set the text content                                                                     |
| `show`, `hide`                                        | Remove or add the `hidden` attribute and the `hsx-hidden` class                          |
| `open`                                                | Open a `<dialog>` as a modal dialog, or an element with `popover`                        |
| `remove`                                              | Remove the element                                                                       |
| `clone-template #<id> into <selector>`                | Copy a `<template>` to the end of the selected element; add `as prepend` to put it first |

An action runs on the element that has `on`. End the action with `on <selector>`
to change other elements. `$detail.<key>` reads one payload value in `set-text`
and `set-attr`. In a cloned `<template>`, an element with
`data-hsx-slot="<key>"` gets the payload value of that key as its text. A cloned
element with `data-hsx-ttl="<ms>"` is removed after that time.

If your stylesheet sets `display` on an element that you hide, also add this
rule: `[hidden] { display: none !important; }`. The HTMX triggers `load`,
`revealed`, and `every 5s` are not DOM events, so they do nothing in
`busTrigger`.

The server can publish an event too. The `HX-Trigger` response header holds the
event name and its payload. HTMX publishes the event after it swaps the response
into the page:

```tsx
const toolLent = event<{ message: string }>("tool:lent");

const Loans = hsxComponent("/loans", {
  methods: ["POST"],
  headers: {
    "HX-Trigger": JSON.stringify({
      [toolLent]: { message: "The tool is on loan." },
    }),
  },
  handler: lendTool,
  render: LoanList,
});

<div popover="manual" role="status" on={toolLent} act="open">
  <p on={toolLent} act="set-text $detail.message"></p>
</div>;
```

`headers` can also be a function of the handler result. Do not put text that a
person typed into a header, because a header cannot hold every character.

The bus publishes on `<body>`, so an HTMX element can react with
`trigger="todo:changed from:body"`. `<HsxBus root="#app" debug />` in `<head>`
changes the root element and logs each event.

**Runnable examples:** `deno task example:event-bus` and
`deno task example:tool-library`.

### Upload a file with a limit, progress, and Stop

```tsx
import {
  hsxComponent,
  limitBody,
  uploadProgress,
  uploadStop,
} from "@srdjan/hsx";

const MAX_BYTES = 8 * 1024 * 1024;

const Files = hsxComponent("/files", {
  methods: ["POST"],
  async handler(req) {
    const form = await limitBody(req, MAX_BYTES).formData();
    return { count: form.getAll("files").length };
  },
  render: ({ count }) => <p>{count} stored</p>,
});

const UploadForm = () => (
  <form post={Files.bind()} enctype="multipart/form-data">
    <label for="files">Files</label>
    <input
      id="files"
      type="file"
      name="files"
      multiple
      sizeLimit={{ maxBytes: MAX_BYTES, message: "Select at most 8 MB." }}
    />
    <button type="submit">Upload</button>
    <progress
      max={100}
      value={0}
      aria-label="Upload"
      on={uploadProgress}
      act="set-attr value=$detail.percent"
    />
    <button type="button" emit={uploadStop}>Stop</button>
  </form>
);
```

- `sizeLimit` adds the sizes of the selected files. Above `maxBytes`, the
  browser shows `message` on the input, and the form sends nothing. The body is
  a little larger than its files, and a request can come without the browser.
  Thus `limitBody` on the server uses the same number.
- The event `uploadProgress` has `percent`, from 0 to 100, and `target`, the ID
  of the form. `percent` is the part of the body that left the browser. Show it
  in a `<progress>` element. Do not write it into an element with
  `role="status"`, because a screen reader then reads each value.
- The bus sends a request with a file through `XMLHttpRequest` only when an
  element on the page listens for `uploadProgress`. Each other request uses
  `fetch`. The answer, the time limit, `sync`, and `once()` work as before.
- `uploadStop` stops each request with a file that has no answer. The form keeps
  its files, and its button works again. The body that the server reads fails,
  so store a file only after `formData()` returns.

Without JavaScript, the browser sends the form itself, and only the server
applies the limit.

**Runnable example:** `deno task example:file-upload`.

## Styles

### Semantik in TSX

Use the [standard setup](#install) for completion and type checks. Use the same
HSX package for JSX and rendering. No extra compiler is necessary.

```tsx
import { renderHtml } from "@srdjan/hsx";

console.log(
  renderHtml(<button type="button" variant="danger" size="sm">Delete</button>),
);
console.log(renderHtml(<span tone="success">Saved</span>));
console.log(renderHtml(<dl class="stack" stats="split" />));
console.log(renderHtml(<input size={12} />));
```

The server emits this HTML.

```html
<button type="button" data-variant="danger" data-size="sm">Delete</button>
<span data-tone="success">Saved</span>
<dl class="stack stats" data-variant="split"></dl>
<input size="12">
```

| Shortcut  | HTML elements                                                          | Values                                           | Output                                       |
| --------- | ---------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| `variant` | `button`, `a`                                                          | `primary`, `secondary`, `ghost`, `danger`        | `data-variant`                               |
| `size`    | `button`                                                               | `sm`, `lg`                                       | `data-size`                                  |
| `tone`    | `p`, `small`, `span`, `strong`, `output`, `data`, `div`, `meter`, `td` | `accent`, `info`, `success`, `danger`, `neutral` | `data-tone`                                  |
| `stats`   | `dl`                                                                   | `true` or bare `stats`                           | Add the class `stats`                        |
| `stats`   | `dl`                                                                   | `split`, `timeline`                              | Add the class `stats` and set `data-variant` |

HSX ignores `undefined` shortcuts and `stats={false}`. With `stats`, supply at
most one of `class` and `className`. HSX keeps the class order and appends
`stats` only if absent. Bare `stats` permits a separate `data-variant`. You
supply the list children. The [page rules](#pages) still permit only CSS custom
properties in an inline style on a semantic element.

TSX rejects `<button type="button" variant="split" />`. If a dynamic value
bypasses the check, rendering reports `<button> invalid variant "split"`. With
`<button type="button" variant="danger" data-variant="danger" />`, rendering
reports `<button> variant conflicts with data-variant`. A defined output
attribute conflicts even when the values match. The order of spreads and the
case of the HTML attribute name do not matter.

For other styles, use raw HTML attributes such as `data-variant="brand"` in
either runtime. Supply your own CSS for application values. Numeric `size` on
`input` and `select` stays native. Shortcuts do not apply to component props,
custom elements, SVG content or raw HTML.

### Plain JSX

**Before you upgrade to version 5**, check spreads, direct `jsx` calls and
custom type declarations for the names in the table. This is a breaking change.
For example, the standard runtime now turns a literal `variant="danger"` from a
spread into `data-variant="danger"`.

To keep literal attributes throughout a project, set
`compilerOptions.jsxImportSource` to `"@srdjan/hsx/plain"`. Keep the package
mapping for `@srdjan/hsx`. For direct calls, import `jsx` from
`@srdjan/hsx/plain/jsx-runtime`.

To use plain JSX only in `plain.tsx`, keep the standard setup. With `tsc` 7, put
`/** @jsxImportSource @srdjan/hsx/plain */` at the top of the file. In Deno
2.9.10, that pragma alone can select the plain runtime while the type checker
still uses the standard types. For Deno, omit the pragma. Add this top-level
field to `deno.json`.

```json
{
  "scopes": {
    "./plain.tsx": {
      "@srdjan/hsx/jsx-runtime": "./plain-runtime.ts"
    }
  }
}
```

Save this as `plain-runtime.ts` next to `deno.json`.

```ts
export * from "@srdjan/hsx/plain/jsx-runtime";
```

Save this as `plain.tsx`. Plain JSX rejects a direct `variant` prop on a button.
The spread preserves the literal attribute.

```tsx
import { renderHtml } from "@srdjan/hsx";

const legacy = { variant: "danger" };
console.log(renderHtml(<button type="button" {...legacy}>Delete</button>));
```

The output is `<button type="button" variant="danger">Delete</button>`. Each
element keeps the rules of the runtime that created it. A plain wrapper around a
standard button still gives `data-variant`. A standard wrapper around a plain
button keeps `variant`. Routes, HTMX, escaping and page checks work in both
modes.

### Split counts and server tabs

You can import both helpers in either mode.

```tsx
import { renderHtml, route, ServerTabs, SplitStats } from "@srdjan/hsx";

const results = () => (
  <SplitStats
    parts={[
      { label: "Tea", value: 7, tone: "accent" },
      { label: "Coffee", value: 3, tone: "success" },
    ]}
  />
);

console.log(renderHtml(
  <ServerTabs
    label="Poll"
    current="results"
    panel={{ class: "stack" }}
    items={[
      {
        key: "results",
        label: "Results",
        url: route("/results").bind(),
        render: results,
      },
      {
        key: "about",
        label: "About",
        url: "/about",
        render: () => "Drink poll",
      },
    ]}
  />,
));
```

`SplitStats` renders a split `dl` in input order. For Tea, the same count sets
`--share:7` on the row and supplies `<data value="7">7</data>`. Use one unit for
all parts. Give each part a distinct tone and a non-negative safe integer. Zero
stays zero. An empty list renders nothing.

`ServerTabs` renders a named `nav` with ordinary links and one `section`. Use
distinct keys. In your route, select a valid `current` key. Only that link gets
`aria-current="page"`. Only its synchronous `render` function runs. Use `panel`
for section attributes. The helper owns its children. See
[votes](../examples/votes/server.tsx) for native navigation and live counts.

For HTMX, import `id` from `@srdjan/hsx` and add `replace={id("tabs")}`. Each
URL supplies both `href` and `get`. HTMX replaces the entire `#tabs` wrapper
with `outerHTML`. For focus after a swap, keep a stable link `id` or let HSX
derive one such as `tabs-results`. The wrapper and link IDs must be distinct,
nonempty and free of whitespace. Your routes decide what a native visit returns.
The [tabs and modal example](../examples/tabs-modal/server.tsx) returns
fragments for the tab URLs.

### Serve the stylesheet

Shortcuts alone add no stylesheet, request or script. Explicit HTMX interactions
follow the usual script rules.

`@srdjan/hsx-styles` is an optional stylesheet: the
[Semantik](https://github.com/srdjan/semantik) kit with its dark theme.

```tsx
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// Create once at startup, then call per request. The path is /static/hsx.css.
const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });
serveAssets(req);

// In the page <head>
<link rel="stylesheet" href={HSX_STYLES_HREF} />;
```

The package needs no read permission, because its CSS is part of the module
graph.

Elements have a style without a class. The kit also adds names. These are some
of them:

- Page: `<div class="shell"><main class="center">`, with `data-width="narrow"`
  for a narrow column
- Layout: the classes `stack`, `cluster`, and `grid`. Each one reads `--gap`
- Components: the classes `card`, `callout`, `badge`, `avatar`, `stats`,
  `steps`, `tabs`, and `choices`
- Buttons: `data-variant="primary|secondary|ghost|danger"` and
  `data-size="sm|lg"`
- Status: `data-tone="accent|info|success|danger|neutral"`
- Numbers: a table cell that holds only a `<data>` element lines up at the end.
  On `<dl class="stats">`, `data-variant="split"` shows the parts of a total,
  and `data-variant="timeline"` shows intervals

The
[vocabulary reference](https://github.com/srdjan/semantik/blob/v0.15.0/docs/reference.md)
shows all parts and their markup.

**First visit on a slow connection:** a browser shows nothing before it has the
stylesheet. Put the styles into the first page of a visit, and let the browser
load the file later for the next page:

```tsx
import { HSX_STYLES_HREF, hsxStyles } from "@srdjan/hsx-styles";

const isFirstPage = (req: Request): boolean =>
  req.headers.get("sec-fetch-site") !== "same-origin";

/** Use it in the <head>. */
const Styles = ({ first }: { readonly first: boolean }) =>
  first
    ? (
      <>
        <style>{hsxStyles}</style>
        <link rel="prefetch" as="style" href={HSX_STYLES_HREF} />
      </>
    )
    : <link rel="stylesheet" href={HSX_STYLES_HREF} />;
```

For the example `newsroom` in Chrome, with a round trip of 400 ms and 400
kbit/s, the first paint came after 712 ms in place of 1,312 ms. With 150 ms and
1.6 Mbit/s, it came after 260 ms in place of 476 ms. The page has 11 KB more, so
HTMX starts 50 to 240 ms later, and a person who returns from another site waits
longer: 684 ms in place of 468 ms. Thus use it for public pages. Send
`vary: sec-fetch-site` with such a page.

**Dark mode:** the page follows the device. To set the theme, use
`data-theme="dark"` or `data-theme="light"` on `<html>`. The same attribute on
another element shows only that part of the page in the theme.

**Customization:** set the kit tokens in your page. Your CSS wins, because the
kit is in cascade layers:

```tsx
<style>
  {`
  :root {
    --brand: #0f766e;
    --control-radius: 8px;
    --color-bg-base: light-dark(#fffcf5, #1c1917);
  }
  [data-tone="warning"] { --tone: #b45309; }
`}
</style>;
```

The kit makes the fills, links, tints, and focus ring of both themes from
`--brand`, with readable text. `--tone` makes a new tone in the same way. For a
dark brand, give a lighter second value: `light-dark(#1e1b4b, #a5b4fc)`.

A different color token with one value has that value in both themes, so use
`light-dark()`. This also applies to a token in `@layer alloy.tokens`: before
version 2.2, the dark theme replaced it.

**Migration from version 1:** version 2 replaces the Auras kit, so a page needs
new markup and new token names.

| Version 1                               | Version 2                                       |
| --------------------------------------- | ----------------------------------------------- |
| `data-layout="container"`               | `class="center"`                                |
| `data-layout="stack"`, `"col"`          | `class="stack"`                                 |
| `data-layout="row"`, `"cluster"`        | `class="cluster"`                               |
| `data-layout="grid"`, `data-grid-min`   | `class="grid"`, `--grid-min`                    |
| `data-gap="4"`                          | `--gap: var(--space-4)` in `style`              |
| `data-align`, `data-justify`            | Page CSS                                        |
| `data-surface="card"`, `"notice"`       | `class="card"`, `"callout"`                     |
| `data-variant="solid"`, `"soft"`        | `data-variant="primary"`, `"secondary"`         |
| `data-status="error"`, `"warning"`      | `data-tone="danger"`, `"info"`                  |
| `data-nav="inline"`                     | `class="cluster"`                               |
| `data-visually-hidden`                  | `class="visually-hidden"`                       |
| `data-contrast`, `data-motion`          | No equivalent. Motion follows the device        |
| `--primary`                             | `--brand` to set it                             |
| `--bg`, `--surface`, `--surface-raised` | `--color-bg-base`, `-raised`, `-sunken`         |
| `--text`, `--border-strong`             | `--color-text-primary`, `--color-border-strong` |
| `--radius-md`, `--text-sm`              | `--radius-8`, `--font-size-body-2`              |

The names `--primary`, `--text-muted`, `--border`, and `--color-error` stay
readable, because the other HSX packages use them.

**Runnable examples:** `deno task example:hsx-page` and
`deno task example:todos` serve `hsxStyles` at `HSX_STYLES_PATH` (use
`createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles })` to cache its ETag across
requests).

## Widgets

A widget from `@srdjan/hsx-widgets` is a unit of UI with validated props, its
own styles, and a pure render function. You can serve it as an HSX route, or
give it to an AI model through a [catalog](#generative-ui).

```bash
deno add jsr:@srdjan/hsx-widgets
```

### Define a widget

```tsx
import type { Widget } from "@srdjan/hsx-widgets";
import { fail, ok } from "@srdjan/hsx-widgets";

type GreetingProps = {
  readonly name: string;
  readonly message: string;
};

export const greetingWidget: Widget<GreetingProps> = {
  tag: "hsx-greeting",

  props: {
    validate(raw) {
      if (typeof raw !== "object" || raw === null) {
        return fail({ tag: "validation_error", message: "Expected object" });
      }
      const obj = raw as Record<string, unknown>;
      if (typeof obj.name !== "string" || obj.name.length === 0) {
        return fail({
          tag: "validation_error",
          message: "Name is required",
          field: "name",
        });
      }
      if (typeof obj.message !== "string") {
        return fail({
          tag: "validation_error",
          message: "Message must be a string",
          field: "message",
        });
      }
      return ok({ name: obj.name, message: obj.message });
    },
  },

  styles:
    `.hsx-greeting { font-family: system-ui, sans-serif; padding: 1rem; }`,

  render(props) {
    return (
      <div class="hsx-greeting">
        <h2>{props.name}</h2>
        <p>{props.message}</p>
      </div>
    );
  },

  load: async (params) => {
    const name = params.name;
    if (!name) {
      return fail({ tag: "load_error", message: "Missing name parameter" });
    }
    return ok({ name, message: `Hello, ${name}!` });
  },

  // Optional: Declarative Shadow DOM
  shadow: "open", // "open" | "closed" | "none" (default: none)
};
```

### Serve it as a route

```tsx
import { widgetToHsxComponent } from "@srdjan/hsx-widgets/ssr";

const GreetingRoute = widgetToHsxComponent(greetingWidget, {
  path: "/widgets/greeting/:name",
});

if (GreetingRoute.match(url.pathname)) return GreetingRoute.handle(req);
```

If the widget has `load()`, the route calls it with the path parameters.
Otherwise it validates the path and query parameters. A `validation_error`
returns a `400` response (throwing `HsxHttpError` with the error as `cause`,
reported only when `reportError` is passed). A `load_error` or a render failure
returns a generic `500` response while preserving `load_error` as `Error.cause`
for private logging via `reportError` or the default `console.error`.

Pass `reportError?: HsxErrorReporter` in `WidgetToHsxOptions` to forward those
private causes to your own logger instead of relying on `console.error` (for
`500`s) or skipping reporting (for `400`s).

### Hoist the styles

By default, each widget carries its own `<style>`. To put the styles in `<head>`
once, use `hoistStyles` and `WidgetStyles`:

```tsx
import { widgetToHsxComponent } from "@srdjan/hsx-widgets/ssr";
import { WidgetStyles } from "@srdjan/hsx-widgets/styles";

const GreetingRoute = widgetToHsxComponent(greetingWidget, {
  path: "/widgets/greeting/:name",
  hoistStyles: true,
});

const page = (
  <html>
    <head>
      <title>Widget Page</title>
      <WidgetStyles widgets={[greetingWidget]} />
    </head>
    <body>{/* content */}</body>
  </html>
);
```

`collectWidgetStyles(widgets)` returns the same CSS as a string. When mixing
light-DOM and shadow-DOM widgets in the same page, use
`collectLightDomStyles(widgets)` (which accepts `readonly LightDomStyleable[]`)
so CSS for `shadow: "open"` and `shadow: "closed"` widgets stays inside their
declarative shadow roots instead of being duplicated in `<head>`.

**Runnable example:** `deno task example:hsx-widget`.

### Shadow DOM

Set `shadow: "open"` or `shadow: "closed"` to isolate the styles in a
Declarative Shadow DOM. The wrapper is then the custom element tag, and the
content is in a `<template>` that the browser changes to a shadow root:

```html
<hsx-example data-widget="hsx-example">
  <template shadowrootmode="open">
    <style>
    .example {
      color: blue;
    }
    </style>
    <div class="example">Hello</div>
  </template>
</hsx-example>
```

The styles always stay in the shadow root, so `hoistStyles` has no effect here.
Without `shadow`, the wrapper is `<div data-widget="hsx-example">`.

## Generative UI

With `@srdjan/hsx-genui`, an AI model selects widgets from your catalog. The
server renders each one and streams it to the browser. The model can use only
the widgets that you register: there is no tool for raw HTML.

```bash
deno add jsr:@srdjan/hsx-genui jsr:@srdjan/hsx-widgets
```

### Catalog

Extend a widget with AI metadata to make it selectable. `GenUIWidget<P>` adds a
`description`, a JSON Schema for the props, optional few-shot `examples`, and a
`category`:

```tsx
import { createCatalog, type GenUIWidget } from "@srdjan/hsx-widgets";

const weatherWidget: GenUIWidget<WeatherProps> = {
  ...baseWidget, // a regular Widget<WeatherProps>
  description: "Show current weather for a city.",
  schema: {
    type: "object",
    properties: { city: { type: "string" }, temp: { type: "string" } },
    required: ["city", "temp"],
  },
  category: "display",
};

const catalog = createCatalog([weatherWidget]);
```

The catalog derives one AI tool definition per widget (`catalog.toTools()`) and
renders tool calls back to HTML (`catalog.render(tag, props)`), running the
widget's own `validate()` on the model-supplied props. It does not call the
widget's `load()`, so the schema must name every prop that `render` needs.

### Handler

`createGenUIHandler()` exposes `handleTurn()`, which receives `turnId`,
`message`, `history`, and `sourceRequest`. It sends the history and the tool
definitions to the provider, renders tool calls through the catalog, and emits a
typed stream of frames, transcript entries, and one terminal event.

```tsx
import { createGenUIHandler } from "@srdjan/hsx-genui";
import { claudeProvider } from "@srdjan/hsx-genui/claude";

const handler = createGenUIHandler({
  catalog,
  provider: claudeProvider({ model: "claude-sonnet-4-6" }),
});
```

| Option              | Default         | Description                                        |
| ------------------- | --------------- | -------------------------------------------------- |
| `catalog`           | required        | The widget catalog                                 |
| `provider`          | required        | An `AIProvider` (see below)                        |
| `systemPrompt`      | none            | Extra system prompt, prepended                     |
| `includeGuidelines` | `true`          | Append `catalog.guidelines()` to the system prompt |
| `maxTurns`          | `10`            | Maximum tool-calling turns per message             |
| `reportError`       | `console.error` | Private sink for raw failures                      |

### Providers

`AIProvider` is a one-method port: `stream(messages, tools, signal)` returns an
async iterable of `text`, `tool_call`, and `done` events. Stop the request when
`signal` aborts. The built-in `claudeProvider()` implements it with raw `fetch`
against the Anthropic API, no SDK. It reads `ANTHROPIC_API_KEY` from the
environment unless you pass `apiKey`; `model` defaults to `claude-sonnet-4-6`
and `maxTokens` to `4096`. To send the requests to another address, such as a
proxy, set `baseUrl`. Implement the same interface to plug in another model.

When the API is busy (HTTP 429 or 529), `claudeProvider()` sends the request
again, at most two times. It waits as long as the `retry-after` header says, or
1 and then 2 seconds without the header. A wait of more than 30 seconds, or
another error status, fails the turn at once.

`claudeProvider()` skips stream events and content blocks that it does not know.
An `error` event from the API throws `ClaudeProtocolError` with the code
`api_error` and the API error type in `errorType`. The turn then fails.

For a reply with thinking, `claudeProvider()` puts the content of the reply in
`native` on the assistant message, and sends it back unchanged. A custom
repository must store each message with all its fields. Thinking counts toward
`maxTokens`, so set a higher value for a model that thinks by default.

The `done` event can report `stop: "truncated"` or `stop: "refused"`. The loop
then runs no tool call of that reply, and the turn fails. The chat shows "The
reply was cut off." or "The model declined to answer." A cut reply keeps its
text in the history.

### Chat routes

`createGenUIRoutes()` wires the chat interface: HTMX posts the message, and the
HSX client bus holds the SSE connection that streams the reply back. Serve both
[browser files](#serve-the-browser-files).

```tsx
import {
  createGenUIRoutes,
  createInMemoryConversationRepository,
} from "@srdjan/hsx-genui";

const repository = createInMemoryConversationRepository();
const { page, send, stream } = createGenUIRoutes({
  handler,
  repository,
  basePath: "/genui",
});

// In your server:
if (page.match(url.pathname)) return page.handle(req);
if (send.match(url.pathname)) return send.handle(req);
if (stream.match(url.pathname)) return stream.handle(req);
```

`page` (GET `/genui`) renders the chat as a fragment without scripts. Load it
into a full page that forces the bus in:

```tsx
const App = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Assistant</title>
    </head>
    <body>
      <div get="/genui" trigger="load"></div>
    </body>
  </html>
), { injectBus: true });
```

`send` (POST `/genui/send`) creates or resumes a branded conversation, adds one
pending turn, and queues it for execution. This does not depend on the browser
opening `stream` (GET `/genui/stream/:conversationId/:turnId`). Atomic claims
run `handleTurn()` once. Concurrent and later readers subscribe to the same
stored frames instead of repeating provider or tool effects. If a claim fails,
the POST-owned worker tries again, with at most three attempts in total.
`claimRetry` can inject its wait capability or set `maxAttempts` (1 to 10).
Exhaustion atomically records safe error and close frames while failing the
pending turn, so it cannot block later turns.

**Stop.** The answer of `send` has a Stop button for its turn. The button posts
the field `stop_turn` to `send`, so it needs no other route. No step starts
after the stop, also when the turn still waits for an earlier one. A tool that
already runs gets an aborted `signal`, and it can still have its effect. The
model reads that the user stopped the turn, and the next message works. When a
reader only closes the page, the turn continues.

Only the process that runs the turn can stop it. Another process with the same
repository answers HTTP 409.

**Runnable example:** `deno task example:bulk-archive`.

`send` checks the origin before it calls `owner`. It returns HTTP 403 for an
origin that it does not allow. A request from the page's own origin passes on a
loopback host such as `localhost`, or on any host when `owner` is set. List
every other origin in `allowedOrigins`. A public chat without `owner` must thus
list its own origin, for example `https://chat.example.com`.

`send` accepts a request body of at most 1 MiB, and returns HTTP 413 for a
larger one. Set `maxBodyBytes` to change the limit. For your own routes,
`limitBody()` from `@srdjan/hsx/components` returns a request that applies the
same limit.

One turn can run for at most 10 minutes. Then the signal of the turn aborts, the
chat shows "Agent turn timed out.", and the next message runs. Set
`turnTimeoutMs` to change the limit, from 1 to 2147483647. A tool that does not
answer can still finish after the limit, so make tools safe to repeat.

Set `owner` in an application with a login. It names the user of a request:

```ts
const routes = createGenUIRoutes({
  handler,
  repository,
  owner: (request) => sessionUserId(request),
});
```

A conversation then stays with the user who started it. `send` and `stream`
return HTTP 401 when `owner` returns `undefined`. If `owner` or the repository
fails, they return a generic HTTP 500 and send the cause to `reportError`. For a
conversation of another user, `send` starts a new conversation and `stream`
returns HTTP 404. A custom repository must store the `owner` argument of
`createConversation` and return it as `Conversation.owner`. Without the `owner`
option, the conversation ID alone gives access.

The repository can delete an old conversation: the in-memory adapter keeps one
for 30 minutes after its last change. The next message then starts a new
conversation without the earlier messages. The chat shows "The earlier
conversation has ended. This is a new one." above that message, in an element
with the class `genui-notice`.

Each frame of reply text appends only the new text to the element with the class
`genui-text` of that turn. Style the reply through this class.

The repository port is async so applications can provide durable storage.
Implement the `ConversationRepository` type: `createConversation`,
`getConversation`, `createTurn`, `getTurn`, `claimTurn`, `appendTranscript`,
`appendFrame`, `completeTurn`, `failTurn`, and `subscribe`. `claimTurn` must be
atomic, because only one worker may run a turn. The in-memory adapter returns
immutable snapshots, keeps the full ordered transcript, and supports bounded SSE
replay using `Last-Event-ID`. Its defaults retain up to 1 MiB of frames per turn
for 30 minutes and buffer 64 live frames per subscriber; `replayMaxBytes`,
`replayTtlMs`, and `subscriberQueueSize` are configurable. `replayMaxBytes` has
a 1 KiB minimum so terminal failure and close frames can still be retained.

When retention has evicted a frame newer than the supplied cursor, the stream
returns HTTP 409 and `X-HSX-Oldest-Event-ID` instead of returning an incomplete
suffix. Malformed cursors and cursors newer than the turn's latest stored frame
return HTTP 400. In a custom repository, `subscribe` must throw `ReplayGapError`
for an evicted frame and `FutureReplayCursorError` for a cursor that is too new.
Both come from `@srdjan/hsx-genui`. An individual frame larger than
`replayMaxBytes` fails the turn. If a resumable EventSource closes instead of
entering its retry state, the bus marks the stream as failed and shows a generic
refresh-to-recover message.

**Runnable example:** `deno task example:generative-ui`, which needs no API key.

### Design guidelines

The model fills in widget props. It does not write HTML or CSS. Put the rules
that it can follow, such as tone and letter case, in `designSystem`:

```ts
const catalog = createCatalog(widgets, {
  designSystem:
    "Write labels in sentence case. Keep each label under 40 characters.",
});
```

The handler adds `catalog.guidelines()` to the system prompt: your
`designSystem` text, each widget with its parameters, and three rules for tool
calls.

For a model that writes markup, `createDesignGuidelines()` and `formatForAI()`
make a text with rules for colors, typography, spacing, and HTML.

## Agent-operable apps

Where GenUI renders inert display widgets, `@srdjan/hsx-agent` lets an AI drive
your application's real endpoints. A component that declares both `describe` and
`input` carries a `.agent` descriptor; `createAppAgent()` turns those
descriptors into AI tools, and each tool call runs the component's own
`handle()` - the same code path a human's HTMX request takes.

### Installation

```bash
deno add jsr:@srdjan/hsx-agent jsr:@srdjan/hsx-genui
```

The agent reuses the `AIProvider` port and chat routes from `hsx-genui`.

### Declare a component as a tool

In [Todos Copilot](../examples/todos-copilot/), the input uses
`addTodoFields.attrs.text`. The handler checks the same fields before calling
`addTodo`, which trims the text and skips an empty result.

```tsx
import { formFields, hsxComponent } from "@srdjan/hsx";

const addTodoFields = formFields({
  text: { required: true, description: "The todo text to add." },
});

const AddTodo = hsxComponent("/todos", {
  methods: ["POST"],
  agentName: "add_todo",
  describe: "Add a new todo item to the list.",
  input: addTodoFields,
  async handler(req) {
    const fields = addTodoFields.parse(await req.formData());
    if (fields.ok) addTodo(fields.value.text);
    return {};
  },
  render: () => <TodoListView />,
});
```

The schema must be a JSON Schema object (`"type": "object"`). One shared Ajv
2020-12 registry compiles it when the agent or MCP handler is created. A schema
without `$schema` uses JSON Schema 2020-12. Invalid schemas fail construction;
invalid arguments return a generic tool error before application effects.
`format` and `example` inform the model, but the registry does not check them:
check an email address or a date in the handler. Components without both fields
stay invisible to agents.

`toRequest()` sends the arguments as form fields. An array becomes one field for
each item, so read it with `form.getAll("tags")`. An object becomes one JSON
string.

Tool names derive from the method and path (`POST /todos` becomes `post_todos`).
Set `agentName` to override. For components that declare both opt-in fields, HSX
validates the name when `.agent` is read, including during tool registration.

### Run the agent

```tsx
import { createAppAgent, toRequest } from "@srdjan/hsx-agent";
import type { AgentToolInvoker } from "@srdjan/hsx-agent";
import { claudeProvider } from "@srdjan/hsx-genui/claude";

const invokeTool: AgentToolInvoker = (
  { args, component, sourceRequest, signal },
) => component.handle(toRequest(component, args, sourceRequest, { signal }));

const agent = createAppAgent({
  components: [AddTodo, ToggleTodo, ClearDone],
  provider: claudeProvider(),
  invokeTool,
});
```

`invokeTool` is required. It is the application-owned authorization and
execution boundary and receives an `AgentToolInvocation`: validated `args`, the
selected `component`, the originating `sourceRequest`, and an optional
`signal?: AbortSignal`. The adapter above constructs the component request
without copying credentials, cookies, or `sourceRequest.signal`. A production
application can reject the call based on its own session, tenant, or capability
rules before invoking the component.

`toRequest(component, args, sourceRequest, options?: ToRequestOptions)` forwards
`options.signal` to the synthesized `Request` when provided. Never derive a
GenUI turn signal from `sourceRequest.signal`: the initiating HTTP request is
for the turn setup, and forwarding its signal would prematurely abort in-flight
tool calls when the request closes or changes lifecycle.

Other options on `AppAgentOptions` are `systemPrompt`, `maxTurns` (default
`10`), `observationCap` (default `4096`),
`observe?: (status: number, html: string) => string` (to customize how tool
results are formatted for the model), and a private `reportError` sink (default
`console.error`). Raw failures do not enter the model-visible or HTTP-visible
error text.

`AppAgent` is structurally a `GenUIHandler`, so it drops into
`createGenUIRoutes()` unchanged. The `todos-copilot` example serves the agent
through the same chat routes and renders the list with `swapOob`, so the
canonical `#todo-list` updates whether the change came from the human form or
the agent.

For custom integrations, `createAgentRegistry(components)` provides the same
tool discovery and JSON Schema validation, while
`toRequest(component, args, sourceRequest, options?)` builds the component
request.

**Runnable example:** `deno task example:todos-copilot`.

### Give the model one part of an answer

By default, a model reads the complete HTML of an answer: also a private note
and the hidden fields of a form. Set `agentView` to the ID of one element, and
the model gets only that element, in `createAppAgent` and in `createMcpHandler`.
The hook `observe` gets the same part. A person in a chat of your application
still sees the complete answer.

The element must be a JSX element with an end tag. If the answer has no such
element, the model gets only the status. The same occurs when your code changes
the length of the HTML after the component. The text of an `HsxHttpError` goes
to the model, because you write it for the caller.

## MCP server

`@srdjan/hsx-mcp` serves the same agent-callable components to clients outside
your app. `createMcpHandler()` mounts a Model Context Protocol endpoint into
your existing `Deno.serve`, so MCP clients such as Claude Code or Claude Desktop
discover the components as tools and drive them remotely. No chat UI, no API key
on the server: the connecting client brings its own model.

### Installation

```bash
deno add jsr:@srdjan/hsx-mcp jsr:@srdjan/hsx-agent
```

The entry point `@srdjan/hsx-agent/registry` has `toRequest` and the tool types.
It does not run the chat code of `@srdjan/hsx-agent`.

### Mount the endpoint

```tsx
import { createMcpHandler } from "@srdjan/hsx-mcp";
import { toRequest } from "@srdjan/hsx-agent/registry";
import type { AgentToolInvoker } from "@srdjan/hsx-agent/registry";

const invokeTool: AgentToolInvoker = (
  { args, component, sourceRequest, signal },
) => component.handle(toRequest(component, args, sourceRequest, { signal }));

const mcp = createMcpHandler({
  components: todoComponents,
  invokeTool,
  serverName: "todos",
});

Deno.serve((req) => {
  const mcpResponse = mcp.handle(req);
  if (mcpResponse) return mcpResponse;

  // Your app routes...
  return new Response("Not found", { status: 404 });
});
```

`handle()` returns `null` for requests outside `basePath` (default `/mcp`), the
same mount contract as HSX Lens. For each `tools/call`, the MCP handler forwards
`signal: sourceRequest.signal` on `AgentToolInvocation` so disconnecting clients
can cancel work via `toRequest(..., { signal })`. Connect from Claude Code:

```bash
claude mcp add --transport http todos http://localhost:8000/mcp
```

Set `instructions` to tell the model how to use the server. `serverName` and
`serverVersion` name the server for the client. The defaults are `hsx-mcp` and
the version of the package.

By default, tool results carry `HTTP <status>` and the rendered HTML, capped at
`observationCap` characters. Set
`observe?: (status: number, html: string) => string` to customize that formatted
`tools/call` text result.

If a tool call fails, the client receives a generic error, and the server logs
the cause with `console.error`. The option `reportError` replaces that log.

### Show a view in an MCP client

A client with MCP Apps, for example Claude, can show the element of
[`agentView`](#give-the-model-one-part-of-an-answer) in the chat. You write no
second view. Give your CSS with `viewStyles`. Other clients get the text, as
before.

The chat has no session of your site, so buttons and forms do not work there.
Use a link: the client opens it on your site, where the person can approve the
change. `<details>` works.

This example calls the tool in the same process. Only the seat count goes to the
client.

```tsx
import { hsxComponent, id, idName } from "@srdjan/hsx";
import { toRequest } from "@srdjan/hsx-agent/registry";
import { createMcpHandler } from "@srdjan/hsx-mcp";
import { hsxStyles } from "@srdjan/hsx-styles";

const seats = id("seats");
const Room = hsxComponent("/room", {
  methods: ["GET"],
  describe: "Show the seat count.",
  input: { schema: { type: "object", additionalProperties: false } },
  agentView: seats,
  handler: () => 12,
  render: (count) => (
    <section>
      <p id={idName(seats)}>{count} of 16 seats</p>
      <p>Keep the front row free.</p>
    </section>
  ),
});
const request = new Request("http://localhost/mcp", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_room", arguments: {} },
  }),
});
const mcp = createMcpHandler({
  components: [Room],
  viewStyles: hsxStyles,
  invokeTool: ({ args, component, sourceRequest, signal }) =>
    component.handle(toRequest(component, args, sourceRequest, { signal })),
});
console.log(await (await mcp.handle(request))?.json());
```

**Runnable example:** `deno task example:room-change`.

### Tool annotations

`McpHandlerOptions.toolAnnotations` attaches optional MCP behavior hints
(`McpToolAnnotations`) to each entry returned by `tools/list`. It is off by
default (zero annotations are emitted across all HTTP methods):

```tsx
const mcp = createMcpHandler({
  components: todoComponents,
  invokeTool,
  toolAnnotations: ({ name, method, path }) =>
    method === "GET" ? { readOnlyHint: true, idempotentHint: true } : undefined,
});
```

The callback receives `McpToolAnnotationContext` (`{ name, method, path }`).

> **Security:** MCP clients (such as Claude Code) may auto-retry or parallelize
> tools marked `idempotentHint` or `readOnlyHint`. Only set hints that your
> handler genuinely upholds for every valid input.

**Runnable examples:** `deno task example:mcp-todos` (standalone MCP server) and
`deno task example:todos-copilot` (shared app agent + `/mcp` endpoint).

### Authorization

MCP tools mutate real application state. The endpoint ships with two opt-in
guards; use one before exposing it beyond localhost:

```tsx
// Require Authorization: Bearer <token> (constant-time compare):
const mcpToken = Deno.env.get("MCP_TOKEN");
if (!mcpToken) throw new Error("MCP_TOKEN is required");

const mcp = createMcpHandler({
  components: todoComponents,
  invokeTool,
  bearerToken: mcpToken,
});

// Or a custom check, sync or async:
const mcp = createMcpHandler({
  components: todoComponents,
  invokeTool,
  authorize: (req) => checkSession(req),
});
```

`bearerToken` and `authorize` are mutually exclusive. Browser requests with a
cross-origin `Origin` header are rejected unless listed in `allowedOrigins`;
requests without an `Origin` header (MCP CLIs) pass. Without `bearerToken` or
`authorize`, a same-origin browser request passes only on a loopback host such
as `localhost`. For any other host, list the origin in `allowedOrigins`.

The endpoint accepts a request body of at most 1 MiB. A larger body gets HTTP
413 with a JSON-RPC error, and no tool runs. Set `maxBodyBytes` to change the
limit.

### Manifest resource

Pass a lens manifest to expose the app's hypermedia contract as an MCP resource:

```tsx
import { createHsxManifest } from "@srdjan/hsx-lens";

const mcp = createMcpHandler({
  components: todoComponents,
  invokeTool,
  manifest: createHsxManifest({
    appName: "Todos",
    pages: [{ name: "Home", path: "/", render: () => <Page.Component /> }],
    components: todoComponents,
  }),
});
```

Clients then read `hsx://manifest` (JSON) to see pages, components,
interactions, targets, and tools before calling anything.

### Protocol

One endpoint accepts POST requests and answers with JSON. It has no sessions and
no SDK dependency. GET returns `405`, because the server never sends the first
message.

It answers the revision `2026-07-28` and the older revisions `2025-11-25`,
`2025-06-18`, and `2025-03-26` at the same time. A client of the newest revision
sends no handshake. It can keep the lists and resources for 60 seconds, so it
sees a new tool after one minute at most. A client of an older revision starts
with `initialize`.

No tool runs in these cases, and the answer is a `400`: a version that the
server does not know (`-32022`, with the known versions), or a header that
differs from the body (`-32020`).

## HSX Lens

`@srdjan/hsx-lens` gives you a local development view of the hypermedia contract
your pages and components already declare. It renders page samples, records HSX
attributes before they are normalized to `hx-*`, mirrors component/widget/agent
metadata, and serves a workbench plus JSON manifest.

Install it separately:

```bash
deno add jsr:@srdjan/hsx-lens
```

Mount it explicitly in development:

```tsx
import { createHsxLens } from "@srdjan/hsx-lens";

const lens = createHsxLens({
  appName: "Todos",
  pages: [{ name: "Home", path: "/", render: () => <Page.Component /> }],
  components: todoComponents,
});

Deno.serve((req) => {
  const lensResponse = lens.handle(req);
  if (lensResponse) return lensResponse;

  // Your app routes...
  return new Response("Not found", { status: 404 });
});
```

Open `/__hsx` for the HTML workbench or `/__hsx/manifest.json` for the manifest.
Each interaction has fields for the common attributes. `attrs` holds each other
HSX attribute, such as `emit` or `targetInherited`.

The manifest lists these warnings:

| Warning                     | Cause                                              |
| --------------------------- | -------------------------------------------------- |
| `page_render_error`         | A page sample throws                               |
| `missing_target`            | No element has the ID in `target` or `indicator`   |
| `unresolved_route`          | No component in `components` handles a bound route |
| `duplicate_component_route` | Two components have the same method and path       |
| `duplicate_agent_tool`      | Two components have the same agent tool name       |

Lens does not call component handlers; pass one page sample for each state you
want inspected.

### Static contract analysis

Opt-in helpers check live component contracts without executing handlers or
changing `HsxManifest` v1. Pass `diagnostics: true` in `HsxLensOptions` to run
the static route, binding, and schema checks inside the workbench:

```tsx
import {
  createHsxManifest,
  findAgentSchemaMismatches,
  findShadowedBindings,
  findShadowedRoutes,
  findSuppressedStatusSwaps,
  traceHsxEvent,
} from "@srdjan/hsx-lens";

const manifest = createHsxManifest({
  appName: "Shop",
  pages: [{ name: "Home", path: "/", render: () => <Page.Component /> }],
  components,
});

// Pass components in the same order passed to serveComponents().
const shadowedRoutes = findShadowedRoutes(components);
const shadowed = findShadowedBindings(manifest, components);

// Verify every route :param is required and scalar in each agent tool schema.
const schemaIssues = findAgentSchemaMismatches(components);

// Check statusSwap keys masked by noSwap (defaults to DEFAULT_NO_SWAP).
const suppressedSwaps = findSuppressedStatusSwaps(manifest);

// Trace a client-bus event across emitters, listeners, and HTMX triggers.
const trace = traceHsxEvent("todo:changed", manifest, components);
```

- `findShadowedRoutes()` statically detects routes shadowed (`kind: "full"`) or
  partially overlapped (`kind: "partial"`) by earlier components sharing an HTTP
  method in registration order (percent-encoding static non-ASCII segments so
  raw Unicode paths and their encoded equivalents match).
- `findShadowedBindings()` flags bound interactions whose concrete URL is
  intercepted by an earlier component with an overlapping HTTP method (such as
  `/items/:id` registered ahead of `/items/new`).
- `findAgentSchemaMismatches()` flags agent-callable components whose JSON
  Schema omits a path `:param` from `required` or declares a non-scalar type
  outside `string`, `number`, or `integer`.
- `findSuppressedStatusSwaps()` finds `statusSwap` entries whose exact key is
  listed in `noSwap` (defaulting to `DEFAULT_NO_SWAP`), since HTMX tests
  `noSwap` before `hx-status:*` at each pattern level.
- `traceHsxEvent()` traces a client-bus event across manifest interactions
  (`emitters`, `listeners`, `htmxTriggers`, `unanalysedTriggers`) and optional
  component `.events` descriptors (`declaredEmitters`, `declaredConsumers`).

**Runnable example:** `deno task example:lens`.

### Test a rendered form with and without JavaScript

`formRequests()` builds two requests from the HTML. It sends neither. Here the
native `action` still points to the wrong show. Both requests send `seats=2`.

```tsx
import { renderHtml } from "@srdjan/hsx";
import { formRequests } from "@srdjan/hsx-lens/testing";

const html = renderHtml(
  <form post="/book/19" method="post" action="/book/15">
    <input id="count" name="seats" />
    <button type="submit">Book</button>
  </form>,
);
const url = new URL("https://example.test/");
const pair = formRequests(url, html, "form", { count: "2" });
if (pair.ok) {
  console.log(pair.value.htmx.url, pair.value.native.url);
} else {
  console.error(pair.error.tag, pair.error.detail);
}
```

Pass a CSS selector for one form or one submit button as the third argument. The
helper uses deno-dom. For simple controls, prefer `button:not([disabled])`
because `:enabled` and `:disabled` can give incorrect results. If CSS finds no
match for an `id()` value, the helper tries the literal ID. For zero or multiple
matches, the `submitter` error gives the count.

If you select a form, the helper uses its first enabled submit button. If the
form has no submit button, the helper submits it without one. If all submit
buttons are disabled, the helper returns `submitter`. If you select an image
button, the helper returns `unsupported` because it has no click coordinates.

Use control IDs as keys in the optional fourth argument. Use booleans for
checkboxes and radio buttons. Use strings for other values. If a control is
invalid, the `control` error identifies its ID.

Use URL-encoded GET or POST forms on the same origin. Files, `hx-include` and
inherited `hx-vals` give an `unsupported` error. The helper ignores `required`
and `maxlength`. It does not run HTMX, perform swaps or apply CSS. Use Chrome to
test focus and swaps.

Run `deno task example:box-office` to see how each request changes the seats in
a separate copy of the app.

### Compare a form with an agent tool

Two requests can return HTTP 200 even if only one saves the edit. Use
`compareHsxActions()` to check both against the expected change. Lens reads the
samples. It does not run the handlers.

Pass the form request and the request that your tool builds with `toRequest()`
after validation and authorization. In this test, `start("Draft")` creates a
fresh test app with item 12 titled `Draft`. Give the app a clone so Lens can
still read the original request.

```ts
import { route } from "@srdjan/hsx";
import { compareHsxActions } from "@srdjan/hsx-lens";

async function checkEdit(
  start: (title: string) => {
    handle(request: Request): Promise<Response>;
    title(): string;
  },
  form: Request,
  tool: Request,
) {
  const run = async (request: Request) => {
    const app = start("Draft");
    const { status } = await app.handle(request.clone());
    return { request, status, effects: { title: app.title() } };
  };
  return compareHsxActions({
    expect: {
      method: "POST",
      route: route("/items/:id").bind({ id: "12" }),
      status: 200,
      effects: { title: "Final" },
    },
    form: await run(form),
    tool: await run(tool),
  });
}
```

If both runs leave `Draft` in storage, `matches` is false and `issues` reports
the `title` effect for both sides. Specify at least one effect. Use strings,
numbers, booleans or `null`.

Use `fields` to investigate. For example, `form_only` for body field `id` with
`pathParameter: true` means only the form sends a body field named after the
route parameter. Check whether the handler expects it there. Field differences
alone do not change `matches`. Lens reports names without values.

Use URL-encoded or multipart forms with text fields. Lens reports
`unreadable_body` for a consumed body, a file or an unsupported format.

### Check the next click after a swap

Call `traceHsxSwap()` with a page sample, the ID of a control and a response
fragment. Lens reads the control's `target` and `swap`. It checks one
replacement without running a handler.

```tsx
import { id, route } from "@srdjan/hsx";
import { traceHsxSwap } from "@srdjan/hsx-lens";

const page = {
  name: "Order",
  path: "/order",
  render: () => (
    <main>
      <button
        id="save"
        post={route("/save").bind()}
        target={id("panel")}
        swap="outerHTML"
      >
        Save
      </button>
      <section id="panel">
        <output id="total">1</output>
      </section>
      <aside id="summary" />
      <button id="refresh" get={route("/total").bind()} target={id("total")}>
        Refresh total
      </button>
    </main>
  ),
};

const result = traceHsxSwap({
  page,
  source: id("save"),
  response: <section id="panel">Saved</section>,
});
console.log(result.ok ? result.value.warnings : result.error);
```

Save removes `#total`. Lens reports `missing_target` for the `target` of
`#refresh`. To keep Refresh total working, include
`<output id="total">2</output>` in the replacement section.

Set `swap` to `innerHTML` or `outerHTML` on the control. For a trace without
`status`, use a simple ID selector such as `#total` for each direct `target` or
`indicator`. Lens checks all inserted controls for missing IDs. For controls
that remain on the page, it reports only references that the swap breaks. It
also reports new duplicate IDs. Lens skips controls inside `<template>` and
ignored actions.

### Check all updates in one response

Use `traceHsxResponse()` when a response also updates other parts of the page.
In the Order example above, Save can move the total to the summary.

```tsx
import { traceHsxResponse } from "@srdjan/hsx-lens";

const saved = traceHsxResponse({
  page,
  source: id("save"),
  response: (
    <>
      <section id="panel">Saved</section>
      <aside id="summary" swapOob="innerHTML">
        <output id="total">2</output>
      </aside>
    </>
  ),
});
console.log(saved.ok ? saved.value : saved.error);
```

The `writes` list shows the main replacement of `#panel` first. The out-of-band
update then replaces only the contents of `#summary`. With `swapOob={true}`, it
would replace the whole element. Lens checks the final page. Refresh total still
finds `#total`, so `warnings` is empty.

Use separate targets with unique IDs. HTMX finds each destination before it
applies the first update. If the main update creates `#summary`, it is too late
for this response. Lens reports `missing_oob_target`. The trace does not support
overlapping targets, arbitrary CSS selectors or `hx-*` tags such as
`<hx-partial>`.

The default `status` is 200. If the main update does not run, `mainSkipped`
gives the reason. For example, `swap="none"` gives `"swap"` and a 4xx response
with the default policy gives `"noSwap"`. In both cases, out-of-band updates can
still appear in `writes`.

HTMX handles the first HTML `<title>` separately. By default, if an out-of-band
target matches and the main content is empty or only whitespace, HTMX skips the
main update. Lens reports `"empty"`. To clear the contents of the target, use
`swap="innerHTML swapEmpty:true"`. To skip an empty main update even without a
matching out-of-band target, use `swapEmpty:false`.

### Trace a response by HTTP status

If the control has `statusSwap` rules, pass the response `status`. With a
status, Lens can also resolve `target="this"` on the control. This standalone
example checks two outcomes of the same Copy Desk form.

```tsx
import { id, route } from "@srdjan/hsx";
import { traceHsxSwap } from "@srdjan/hsx-lens";

const page = {
  name: "Copy Desk",
  path: "/",
  render: () => (
    <form
      id="editor"
      post={route("/save").bind()}
      target="this"
      swap="outerHTML"
      statusSwap={{
        409: "swap:outerHTML",
        422: "target:#feedback swap:innerHTML",
      }}
    >
      <p id="feedback" role="status" />
      <button type="submit">Save</button>
    </form>
  ),
};
const edit = { page, source: id("editor") };
console.log(
  traceHsxSwap({ ...edit, status: 422, response: "Enter a headline." }),
);
console.log(traceHsxSwap({
  ...edit,
  status: 409,
  response: <form id="editor">Choose a draft.</form>,
}));
```

Rule `"422"` updates `#feedback` with `innerHTML`. Rule `"409"` keeps
`target="this"` and replaces `#editor` with `outerHTML`. Both traces return
`warnings: []`. If no rule matches, `rule` is `null`.

HTMX 4.0.2 checks `422`, then `42x`, then `4xx`. At each level, `noSwap` wins a
tie. Lens uses the `hsxPage` default of `[204, 304, "4xx", "5xx"]`. If your page
uses a different list, pass it as `noSwap`. For example, `noSwap: [422]` gives
`swap: "none"` and `reason: "noSwap"` for the first trace.

Use plain string values in `statusSwap`. Lens rejects maps with enumerable
getters because a getter can change another rule during rendering.

If `ok` is false, Lens could not check the swap. Use a browser to verify
inherited settings, response headers, complex selectors, swap modifiers,
`select`, `preserve`, overlapping targets, raw HTML and browser repairs to the
markup.

## Security

- **Escaping.** HSX escapes text and attribute values, and it rejects inline
  `on*` attributes.
- **Trusted HTML.** `unsafeHtml(html)` bypasses escaping intentionally. Only
  pass output from a real HTML sanitizer (e.g., DOMPurify) or trusted static
  markup—never raw user input.
- **Raw elements.** HSX does not HTML-escape the content of `<script>` and
  `<style>`, but it escapes `</script` (and `<!--` as `\u003c!--`) inside
  `<script>` and `</style` inside `<style>` to prevent closing-tag breakout
  (including in JSON-LD). Still, never place untrusted executable code there.
  Inside `<svg>` and `<math>`, both elements get the normal text escapes.
- **Other sites.** `hsxComponent` refuses a change that a browser sends from
  another origin. A handler that you write without `hsxComponent` must do this
  check itself.
- **Sanitized HTML.** The default config of `hsxPage` turns off `data-hx-*`
  attributes. For a page without `hsxPage`, mount `<HtmxConfig />`, or remove
  these attributes in your sanitizer. HTMX always reads `hx-*`.
- **Style objects.** HSX leaves out a declaration that can load a file, such as
  `url()` or `image-set()`, and one with a backslash. Put these in a stylesheet.
  HSX does not check a `style` string.
- **URLs.** A browser runs an address that starts with `javascript:` as code.
  HSX puts `unsafe:` before it in `href`, `src`, `action`, and each request
  attribute, so a click does nothing. HTMX also runs a `confirm` text that
  starts with `js:`, and HSX makes it plain text. Your application owns each
  other check of an address, and the content of `srcdoc`.
- **Back after a sign-out.** A browser can show the last page without a request,
  from its cache or from its memory. Where persons share a computer, prevent
  both. Send the page with `cache-control: no-store`, which keeps it out of the
  cache. In Chrome 159, this header does not prevent a page from the memory, so
  also load that page again in your own script:
  `addEventListener("pageshow", (e) => e.persisted && location.reload())`. See
  `examples/rental-shop`.
- **Route parameters.** `match()` returns strings from the URL. Validate them in
  the handler.
- **Compression.** The size of a compressed page can expose a secret, such as a
  CSRF token, if the page also repeats user input (the BREACH attack). Send such
  a page with `cache-control: no-transform`, which turns compression off.
- **Large trees.** HSX has no default limits. If user data controls the size of
  a page, set `maxDepth` and `maxNodes`.
- **MCP and AI tools.** They change real application state. Put your
  authorization in `invokeTool`, and never expose `/mcp` without `authorize` or
  `bearerToken`.
- **Lens.** Mount it only in development.

## Troubleshooting

**"Manual hx-\* props are disallowed"** - Use the HSX name: `get`, not `hx-get`.

**"Maximum render depth exceeded" or "Maximum node count exceeded"** - A
component probably renders itself without an end, or a list is too large. If the
page is correct, increase the limit.

**Nothing happens on a click** - Check that your server returns
`/static/htmx.js` with status 200. For events and streams, check
`/static/hsx-bus.js` too. Mount `<HtmxConfig logAll />` in `<head>` to log each
HTMX event.

**A response replaces the button** - No element matches the `target`. HTMX then
uses the element that sent the request, and logs a warning in the browser
console. HSX Lens reports a `target` that is not in a page sample as
`missing_target`.

**A form gets "Origin is not allowed"** - The request comes from another origin.
See [Components](#components) for `allowedOrigins`.

**A stream shows nothing** - If the element with `sseConnect` arrives after the
first render, set `injectBus: true` on the page.

**A part of a streamed page keeps its fallback** - Look for a policy error in
the browser console. See [Stream a page](#stream-a-page) for the hash. If all
parts arrive together at the end, a proxy holds the response.

**Deno prints "request.signal aborts on successful responses"** - HSX stops the
load of a region when the visitor leaves, so it reads this signal. The message
does not show a fault.

**An error response does not appear** - `hsxPage` stops HTMX from showing `4xx`
and `5xx` responses. See [Response status](#response-status).

**"Property '...' does not exist on type 'GlobalAttrs'"** - The name is
misspelled, or it is not in the HTML standard. See
[Attribute types](#attribute-types).

**"Property '"user-card"' ... is not assignable to ... index type"** - Delete
your `Record<string, unknown>` declaration of a custom element. HSX has one now.

**"Property 'get' does not exist on type..."** - Set `jsx` and `jsxImportSource`
in `deno.json`. See [Install](#install).
