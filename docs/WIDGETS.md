# HSX Widgets Guide

This guide documents the current widget workflow in this repository.

HSX Widgets lets you define a `Widget<P>` once and serve it as an HSX route.

## Files To Start With

- `packages/hsx-widgets/examples/greeting-widget.tsx` - minimal widget
  definition
- `packages/hsx-widgets/examples/status-widget.tsx` - query-driven status widget
  example
- `examples/hsx-widget/server.tsx` - runnable example server
- `packages/hsx-widgets/ssr-adapter.ts` - `widgetToHsxComponent()` bridge

## 1. Define A Widget

A widget is a typed record with validation, styles, pure rendering, and optional
loading.

```tsx
import type { Widget } from "jsr:@srdjan/hsx-widgets";
import { fail, ok } from "jsr:@srdjan/hsx-widgets";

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

## 2. Serve It Through HSX (SSR)

Use `widgetToHsxComponent()` to convert the widget into an HSX route.

```tsx
import { widgetToHsxComponent } from "jsr:@srdjan/hsx-widgets/ssr";

const GreetingRoute = widgetToHsxComponent(greetingWidget, {
  path: "/widgets/greeting/:name",
});

if (GreetingRoute.match(url.pathname)) {
  return GreetingRoute.handle(req);
}
```

The SSR adapter returns `400` when widget props fail validation and generic
`500` responses for loader or render failures.

Try it with:

```bash
deno task example:hsx-widget
# then open /widgets/greeting/World and /widgets/status/Build%20Healthy?tone=ok
```

## 3. Optional Style Hoisting For `hsxPage`

If you need styles in `<head>` (instead of inline in each widget wrapper), use
`hoistStyles` and `WidgetStyles`.

```tsx
import { widgetToHsxComponent } from "jsr:@srdjan/hsx-widgets/ssr";
import { WidgetStyles } from "jsr:@srdjan/hsx-widgets/styles";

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

## 4. Declarative Shadow DOM (SSR)

Widgets can render inside a Declarative Shadow DOM by setting the `shadow`
field. This is useful for style isolation: the widget's CSS cannot leak into the
host page.

**Enable it** by setting `shadow: "open"` or `shadow: "closed"` on your widget
definition:

```ts
const myWidget: Widget<MyProps> = {
  tag: "hsx-example",
  shadow: "open", // or "closed"
  // ...
};
```

**What SSR produces:** the adapter wraps content in a
`<template shadowrootmode="...">` inside the custom element tag. The browser
upgrades this to a real shadow root on parse.

**Key behaviors:**

- The wrapper element is the custom element tag (e.g., `<hsx-example>`) instead
  of `<div>`.
- Styles always go inside the shadow root. The `hoistStyles` option is ignored
  for shadow DOM widgets - scoped styles belong in the shadow root.
- When `shadow` is omitted or set to `"none"`, behavior is unchanged (light DOM
  `<div>` wrapper).

**Light DOM output** (default):

```html
<div data-widget="hsx-example">
  <style>
  .example {
    color: blue;
  }
  </style>
  <div class="example">Hello</div>
</div>
```

**Shadow DOM output** (`shadow: "open"`):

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

## Quick Start Checklist

1. Define widgets (`packages/hsx-widgets/examples/greeting-widget.tsx` and
   `packages/hsx-widgets/examples/status-widget.tsx` as references).
2. Run demo server: `deno task example:hsx-widget`.
3. Test the routes: `/widgets/greeting/World` and
   `/widgets/status/Build%20Healthy?tone=ok`.
