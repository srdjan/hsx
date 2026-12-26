# HTMX Integration

HSX integrates with HTMX entirely on the **server side**.

## Author-time (JSX)

You write HTML-ish JSX using HSX attributes:

- `get`, `post`, `put`, `patch`, `delete`, `query` - HTTP verbs
- `target`, `swap`, `trigger` - HTMX control
- `vals`, `headers` - Additional data
- `behavior="boost"` on `<a>` - Enable boost mode
- `<name>Inherited` - Pass a value down to descendants (HTMX 4 needs this)
- `sseConnect`, `sseSwap` - Server-Sent Events, driven by the HSX client bus

### Example

```tsx
<button
  type="button"
  get={routes.todos.list.bind()}
  target={ids.list}
  swap="outerHTML"
  vals={{ status: "open" }}
  headers={{ "X-Tenant-Id": "tenant-123" }}
>
  Show open
</button>;
```

## Normalization (SSR)

During rendering, HSX:

1. **Resolves bound routes** - `route(path).bind(...)` values become URLs
2. **Maps attributes** - HSX attributes become HTMX attributes
3. **Removes HSX attributes** - Only `hx-*` and `data-hsx-*` appear in output
4. **Adds a form fallback** - A `<form>` with `get` or `post` also gets a native
   `action` and `method`, so it works without JavaScript

### Attribute Mapping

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
| `pushUrl`           | `hx-push-url`            | `true` or an explicit URL; `false` omits the attribute                                   |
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
| `historyElt`        | `hx-history-elt`         | Mark the element HTMX snapshots for history                                              |
| `behavior="boost"`  | `hx-boost="true"`        | Anchor boost mode                                                                        |

### Loading indicators in HTMX 4

HTMX 4 applies the `htmx-request` class to the triggering element by default,
and to the element(s) named by `indicator` when it is set. Point `indicator` at
a separate element (a spinner, a sibling, a region) to drive that element's
loading state instead of, or in addition to, the trigger:

```tsx
<button get={routes.search.bind()} indicator={ids.spinner}>Search</button>
<span id="spinner" class="htmx-indicator">Loading...</span>
```

`true` on `pushUrl`, `replaceUrl`, and `swapOob` is emitted as the literal
string `"true"`, not as a bare attribute, because HTMX treats a valueless
`hx-push-url` as falsy. `false` omits the attribute. It therefore does not stop
the history entry that HTMX adds for a boosted link.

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

### Response status handling

HTMX 4 swaps every response status except 204 and 304, so a bare
`Internal Server Error` body would land in the target. `hsxPage` therefore adds
a default config to `<head>`:

```html
<meta name="htmx-config" content='{"noSwap":[204,304,"4xx","5xx"]}'>
```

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

### Server-Sent Events

HTMX 4 removed SSE from core; it now ships as the `hx-sse.js` extension. HSX
does not vendor that extension. `sseConnect` and `sseSwap` compile to
`data-hsx-sse-*` and are driven by the HSX client bus (`/static/hsx-bus.js`),
which opens the `EventSource` and inserts each frame at the position named by
the element's `swap`:

```tsx
<div sseConnect="/stream/42" sseSwap="message" swap="beforeend"></div>;
```

The swap must be additive. `outerHTML`, `outerMorph`, `outerSync`, and `delete`
all detach the element the stream is bound to, so the connection would close
after the first frame; HSX rejects that combination at render time rather than
truncating the stream silently.

Frames may carry `swapOob` elements. HTMX runs its own out-of-band pipeline only
on responses it fetched, so the bus applies them: an out-of-band element is
taken out of the frame and applied to the wider page before the rest is swapped
into the panel.

Producers must announce the end of the stream. `renderSSE` sends a final
`hsx-sse-close` frame automatically; a hand-rolled producer must send one too,
because a browser `EventSource` reconnects whenever the server closes the
stream. Serve the bus at `/static/hsx-bus.js` alongside HTMX. When the SSE
element arrives by a later swap rather than in the first render, force the
runtime in with `hsxPage(..., { injectBus: true })`. `Page.render()` and a page
mounted as `<Page.Component />` both carry the same `PageRenderable` policies,
including script injection and structural validation.

### Client events

The same bus connects elements through named browser events, without a request
to the server. HSX injects `/static/hsx-bus.js` when a page uses one of these
attributes:

| HSX Attribute | Output             | Notes                                                                        |
| ------------- | ------------------ | ---------------------------------------------------------------------------- |
| `emit`        | `data-hsx-emit`    | Event to publish. The default trigger is click, submit, or change by element |
| `emitDetail`  | `data-hsx-detail`  | JSON payload. A form control adds its current `value`                        |
| `busTrigger`  | `data-hsx-trigger` | Another DOM event that publishes, such as `dblclick`                         |
| `on`          | `data-hsx-on`      | Event to listen for                                                          |
| `act`         | `data-hsx-act`     | Action to run; separate several actions with `;`                             |

```tsx
import { event } from "jsr:@srdjan/hsx";

const todoChanged = event<{ id: number }>("todo:changed");

<button emit={todoChanged} emitDetail={{ id: 7 }}>Update</button>;
<output on={todoChanged} act="set-text $detail.id"></output>;
```

| Action                                                | Effect                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `toggle-class`, `add-class`, `remove-class` `<class>` | Change one class                                                                         |
| `set-attr <name>=<value>`, `remove-attr <name>`       | Change one attribute                                                                     |
| `set-text <text>`                                     | Set the text content                                                                     |
| `show`, `hide`                                        | Remove or add the `hsx-hidden` class; `show` also removes `hidden`                       |
| `remove`                                              | Remove the element                                                                       |
| `clone-template #<id> into <selector>`                | Copy a `<template>` to the end of the selected element; add `as prepend` to put it first |

An action runs on the element that has `on`. End the action with `on <selector>`
to change other elements. `$detail.<key>` reads one payload value in `set-text`
and `set-attr`. A cloned element with `data-hsx-ttl="<ms>"` is removed after
that time.

`hide` only adds a class, so your stylesheet needs this rule:
`.hsx-hidden { display: none; }`.

The bus publishes on `<body>`, so an HTMX element can react with
`trigger="todo:changed from:body"`. `<HsxBus root="#app" debug />` in `<head>`
changes the root element and logs each event.

### Output HTML

The browser sees:

```html
<button
  type="button"
  hx-get="/todos"
  hx-target="#todo-list"
  hx-swap="outerHTML"
  hx-vals='{"status":"open"}'
  hx-headers='{"X-Tenant-Id":"tenant-123"}'
>
  Show open
</button>
```

## Supported Elements

HSX attributes work on every element except `<base>`. `behavior="boost"` works
only on `<a>`.

## Script Injection (SSR)

If any HSX/HTMX usage is detected in the tree, HSX injects:

```html
<script src="/static/htmx.js"></script>
```

just before `</body>`.

### Detection Logic

The injection happens when:

- Any HSX attribute (`get`, `post`, `target`, etc.) is used
- The `injectHtmx` option is explicitly `true`

The injection is skipped when:

- No HSX attributes are used AND `injectHtmx` is not `true`
- The `injectHtmx` option is explicitly `false`

### Serving HTMX

You provide the HTMX bundle at `/static/htmx.js`:

```ts
if (url.pathname === "/static/htmx.js") {
  const js = await Deno.readTextFile("./vendor/htmx/htmx.js");
  return new Response(js, {
    headers: { "content-type": "text/javascript; charset=utf-8" },
  });
}
```

The vendored HTMX file is at `vendor/htmx/htmx.js` in this repository, and the
client bus is at `packages/hsx/runtime/hsx-bus.js`. The
[README](../README.md#serving-htmx) shows how to download both files into a
project that installs HSX from JSR.

## Manual hx-* Prevention

HSX throws an error if you try to use `hx-*` attributes directly:

```tsx
// This throws an error:
<button hx-get="/data">Load</button>
// Error: "Manual hx-* props are disallowed; use HSX aliases (get/post/target/...)
// instead. Found hx-get on <button>."

// Use HSX attributes instead:
<button get="/data">Load</button>
```

This ensures all HTMX attributes go through HSX normalization, enabling:

- Consistent route resolution
- Type checking
- Automatic HTMX detection

## Removed in HTMX 4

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

## HTMX Version

HSX includes vendored HTMX 4.0.0. The file is located at:

```
vendor/htmx/htmx.js
```

You can replace this with a different HTMX version if needed, or use
`injectHtmx: false` and include your own script tag.
