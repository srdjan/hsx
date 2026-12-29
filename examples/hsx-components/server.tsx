// @light-fp adapter -- example app
/**
 * HSX Component Example
 *
 * Demonstrates the hsxComponent pattern where route, handler, and
 * component are co-located in a single definition with type-safe
 * enforcement between handler output and component props.
 */
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { id } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// =============================================================================
// Types & Data
// =============================================================================

type Todo = { id: number; text: string; done: boolean };

const todos: Todo[] = [
  { id: 1, text: "Learn HSX Components", done: true },
  { id: 2, text: "Build something awesome", done: false },
  { id: 3, text: "Ship to production", done: false },
];

let nextId = 4;

const ids = {
  list: id("todo-list"),
};

// =============================================================================
// HSX Components - Each co-locates route + handler + render
// =============================================================================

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
    return { todos: [...todos], removed: false };
  },

  render({ todos, removed }) {
    const remaining = todos.filter((t) => !t.done).length;
    return (
      <div id="todo-list" class="stack">
        <ul class="stack" role="list">
          {todos.map((t) => (
            <li class="cluster" data-page-row>
              <label>
                <input
                  type="checkbox"
                  id={`todo-${t.id}`}
                  checked={t.done}
                  post={TodoToggle.bind({ id: t.id })}
                  target={ids.list}
                  swap="outerHTML"
                />
                {t.done ? <s>{t.text}</s> : <span>{t.text}</span>}
              </label>
              <button
                type="button"
                id={`delete-${t.id}`}
                data-variant="ghost"
                delete={TodoDelete.bind({ id: t.id })}
                target={ids.list}
                swap="outerHTML"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
        <p tabIndex={-1} autoFocus={removed}>
          {remaining} item{remaining !== 1 ? "s" : ""} left
        </p>
      </div>
    );
  },
});

const TodoToggle = hsxComponent("/todos/:id/toggle", {
  methods: ["POST"],
  handler(_req, params) {
    const todo = todos.find((t) => t.id === Number(params.id));
    if (todo) todo.done = !todo.done;
    return { todos: [...todos], removed: false };
  },
  render: TodoList.Component,
});

const TodoDelete = hsxComponent("/todos/:id", {
  methods: ["DELETE"],
  handler(_req, params) {
    const idx = todos.findIndex((t) => t.id === Number(params.id));
    if (idx !== -1) todos.splice(idx, 1);
    return { todos: [...todos], removed: true };
  },
  render: TodoList.Component,
});

// =============================================================================
// Page Layout
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>HSX Components Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>
        {`
        [data-page-add] input {
          flex: 1;
          inline-size: auto;
          min-inline-size: 0;
        }
        [data-page-row] {
          justify-content: space-between;
        }
        li[data-page-row] {
          flex-wrap: nowrap;
        }
      `}
      </style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>HSX Components Demo</h1>
          <div class="card stack">
            <form
              class="cluster"
              data-page-add
              post={TodoList.bind()}
              target={ids.list}
              swap="outerHTML"
            >
              <input
                type="text"
                name="text"
                aria-label="New todo"
                placeholder="What needs to be done?"
                required
              />
              <button type="submit" data-variant="primary">Add</button>
            </form>
            <TodoList.Component todos={todos} removed={false} />
          </div>
        </main>
      </div>
    </body>
  </html>
));

// =============================================================================
// Server - Route matching using HSX Components
// =============================================================================

const components = [TodoList, TodoToggle, TodoDelete];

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
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
