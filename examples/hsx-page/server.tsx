// @light-fp adapter -- example app
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { id } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// ---------------------------------------------------------------------------
// Data (in-memory for demo)
// ---------------------------------------------------------------------------

type Todo = { id: number; text: string; done: boolean };

const todos: Todo[] = [
  { id: 1, text: "Ship hsxPage", done: false },
  { id: 2, text: "Enforce semantic layouts", done: true },
];

let nextId = 3;

const ids = {
  list: id("todo-list"),
};

// ---------------------------------------------------------------------------
// HSX Components (used inside the page)
// ---------------------------------------------------------------------------

const TodoList = hsxComponent("/todos", {
  methods: ["GET", "POST"],

  async handler(req) {
    if (req.method === "POST") {
      const form = await req.formData();
      const text = String(form.get("text") ?? "").trim();
      if (text) {
        todos.push({ id: nextId++, text, done: false });
      }
    }
    return { todos: [...todos] };
  },

  render({ todos }) {
    return (
      <ul id="todo-list" class="stack" role="list">
        {todos.map((t) => (
          <li>
            <label>
              <input type="checkbox" checked={t.done} />
              {t.text}
            </label>
          </li>
        ))}
      </ul>
    );
  },
});

// ---------------------------------------------------------------------------
// Page (enforced by hsxPage)
// ---------------------------------------------------------------------------

const Page = hsxPage(() => (
  <html lang="en" data-theme="dark">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>hsxPage Demo</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>hsxPage</h1>
          <p>Semantic layout + CSS in &lt;style&gt; + HSX components.</p>
          <section class="card stack" aria-labelledby="todos-title">
            <h2 id="todos-title">Todos</h2>
            <form
              class="stack"
              post={TodoList.bind()}
              target={ids.list}
              swap="outerHTML"
            >
              <input
                type="text"
                name="text"
                aria-label="New task"
                placeholder="Add a task"
                required
              />
              <button type="submit" data-variant="primary">Add</button>
            </form>
            <TodoList.Component todos={todos} />
          </section>
          <small>hsxPage enforces semantic structure and clean styling.</small>
        </main>
      </div>
    </body>
  </html>
));

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }

  if (pathname === "/") {
    return Page.render();
  }

  return serveAssets(req) ??
    serveComponents([TodoList], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
