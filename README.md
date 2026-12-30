# HSX is love, HSX is life

What the hack does HSX stand for? anything you want, I prefer: **H**TMX
**S**laps **X**tremely :)

SSR-only JSX/TSX renderer for Deno that hides HTMX-style attributes away during
the rendering process, and compiles them to `hx-*` attributes.

> Disclaimer: this was a quick hack in my free time, held together by vibe
> coding and espresso. I like it a lot, but consider it an early release. I feel
> it is getting better (a lot)

## TL;DR: Like JSX, but for SSR HTML + HTMX.

- **HTMX as HTML** - Write `get`, `post`, `target`, and `swap` as attributes. A
  manual `hx-*` attribute throws.
- **One definition** - `hsxComponent()` holds the route, the handler, and the
  render function, and TypeScript connects them.
- **Typed routes and IDs** - `route("/users/:id")` and `id("list")` replace
  string literals.
- **Guarded pages** - `hsxPage()` checks the structure of a full document.
- **Streaming and live parts** - A page can arrive before its slow parts are
  ready, and `Region` keeps a part current over Server-Sent Events.
- **AI on the same endpoints** - The same component can serve people over HTMX,
  a chat in your application, and MCP clients.

## Installation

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

When a page needs HTMX, HSX adds a script tag with a versioned URL for
`/static/htmx.js`. `serveAssets()` supplies the file from the package.

## Quick Start

Save this as `app.tsx`:

```tsx
import { hsxComponent, hsxPage, id, serveComponents } from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";

const todos = ["Read the user guide"];
const list = id("todo-list");

const TodoList = hsxComponent("/todos", {
  methods: ["GET", "POST"],
  async handler(req) {
    if (req.method === "POST") {
      const form = await req.formData();
      todos.push(String(form.get("text")));
    }
    return { items: [...todos] };
  },
  render: ({ items }) => (
    <ul id="todo-list">{items.map((item) => <li>{item}</li>)}</ul>
  ),
});

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <title>Todos</title>
    </head>
    <body>
      <main>
        <h1>Todos</h1>
        <form post={TodoList.bind()} target={list} swap="outerHTML">
          <label>
            New todo <input name="text" required />
          </label>
          <button type="submit">Add</button>
        </form>
        <TodoList.Component items={todos} />
      </main>
    </body>
  </html>
));

Deno.serve(
  { automaticCompression: true },
  (req) =>
    serveAssets(req) ?? serveComponents([TodoList], req) ?? Page.render(),
);
```

Run it, and open `http://localhost:8000`:

```bash
deno run --allow-net app.tsx
```

The browser receives plain HTML with HTMX attributes:

```html
<form
  hx-post="/todos"
  hx-target="#todo-list"
  hx-swap="outerHTML"
  action="/todos"
  method="post"
>
```

## Semantik in TSX

The standard JSX setup checks Semantik shortcuts. For example,
`<button type="button" variant="danger">Delete</button>` renders as
`<button type="button" data-variant="danger">Delete</button>`. The shortcut adds
no CSS or script. Import `SplitStats` or `ServerTabs` from `@srdjan/hsx` to
build a split list or a set of navigation links with one panel.

Before you upgrade to version 5, check spreads and direct `jsx` calls for
`variant`, `size`, `tone`, and `stats`. On
[supported elements](docs/USER_GUIDE.md#semantik-in-tsx), these names can change
the HTML or cause a render error. To keep literal attributes,
[use plain JSX](docs/USER_GUIDE.md#plain-jsx).

## Packages

| Package               | Use                                                         |
| --------------------- | ----------------------------------------------------------- |
| `@srdjan/hsx`         | Renderer, routes, components, pages, and Server-Sent Events |
| `@srdjan/hsx-styles`  | Optional stylesheet, based on Semantik                      |
| `@srdjan/hsx-widgets` | Widgets with validated props, and the catalog for AI models |
| `@srdjan/hsx-genui`   | A chat in which an AI model selects your widgets            |
| `@srdjan/hsx-agent`   | An AI agent that operates your real components              |
| `@srdjan/hsx-mcp`     | The same components as tools for MCP clients                |
| `@srdjan/hsx-lens`    | A development view of pages, components, and tools          |

## Documentation

- [A First Book of HSX](docs/BOOK.md) - Build a first application, step by step
- [User guide](docs/USER_GUIDE.md) - The reference for all packages
- [Examples](examples/README.md) - Small applications in this repository

## Safety

HSX escapes text and attribute values. It does not escape the content of
`<script>` and `<style>`, so never put user input there. Read
[Security](docs/USER_GUIDE.md#security) before you deploy.

## License

MIT - see [LICENSE](LICENSE)
