// @light-fp adapter -- example app
/**
 * Todos Components
 *
 * Demonstrates hsxComponent pattern with type-safe co-located routes,
 * handlers, and render functions.
 */
import { hsxComponent } from "@srdjan/hsx";
import { id } from "@srdjan/hsx";

// =============================================================================
// Types & Shared State
// =============================================================================

export type Todo = { id: number; text: string; done: boolean };
export type Filter = "all" | "active" | "completed";
export type ViewState = {
  items: Todo[];
  filter: Filter;
  /** The focus goes to the field for a new todo. */
  typing: boolean;
};

export const ids = {
  app: id("todo-app"),
  list: id("todo-list"),
  count: id("todo-count"),
  filters: id("todo-filters"),
  clearCompleted: id("clear-completed"),
};

// In-memory data store
export const todos: Todo[] = [
  { id: 1, text: "Learn HSX JSX renderer", done: true },
  { id: 2, text: "Build something with HTMX", done: false },
  { id: 3, text: "Deploy to production", done: false },
];

let nextId = 4;

// =============================================================================
// Helpers
// =============================================================================

function parseFilter(value: unknown): Filter {
  if (value === "active" || value === "completed") return value;
  return "all";
}

/** Each mutation sends the current filter in its form data. */
async function postedFilter(req: Request): Promise<Filter> {
  return parseFilter((await req.formData()).get("filter"));
}

function view(filter: Filter, typing: boolean): ViewState {
  return { items: [...todos], filter, typing };
}

// =============================================================================
// View Components
// =============================================================================

function TodoItem(props: { todo: Todo; filter: Filter; key?: number }) {
  const { todo, filter } = props;
  const inputId = `todo-${todo.id}`;

  return (
    <li class="cluster" data-page-row>
      <label htmlFor={inputId}>
        <input
          type="checkbox"
          id={inputId}
          checked={todo.done}
          post={TodoToggle.bind({ id: todo.id })}
          vals={{ filter }}
          target={ids.app}
          swap="outerHTML"
          trigger="change"
        />
        {todo.done ? <s>{todo.text}</s> : <span>{todo.text}</span>}
      </label>
      <button
        type="button"
        data-variant="ghost"
        post={TodoDelete.bind({ id: todo.id })}
        vals={{ filter }}
        target={ids.app}
        swap="outerHTML"
        aria-label={`Delete "${todo.text}"`}
      >
        delete
      </button>
    </li>
  );
}

function TodoListView(props: { items: Todo[]; filter: Filter }) {
  const { items, filter } = props;

  const filtered = items.filter((t) => {
    if (filter === "active") return !t.done;
    if (filter === "completed") return t.done;
    return true;
  });

  if (filtered.length === 0) return <p id="todo-list">No todos.</p>;
  return (
    <ul id="todo-list" class="stack" role="list">
      {filtered.map((t) => <TodoItem key={t.id} todo={t} filter={filter} />)}
    </ul>
  );
}

function TodoCount(props: { items: Todo[] }) {
  const active = props.items.filter((t) => !t.done).length;
  const word = active === 1 ? "item" : "items";
  return (
    <span id="todo-count" data-count={String(active)}>
      <strong>{active}</strong> {word} left
    </span>
  );
}

function TodoFilters(props: { current: Filter }) {
  const { current } = props;
  const filters: Filter[] = ["all", "active", "completed"];

  return (
    <nav
      id="todo-filters"
      class="cluster"
      aria-label="Filter todos"
    >
      {filters.map((f) => (
        <button
          type="button"
          id={`filter-${f}`}
          data-variant={f === current ? "primary" : "ghost"}
          get={TodoList.bind()}
          target={ids.app}
          swap="outerHTML"
          vals={{ filter: f }}
          aria-pressed={f === current ? "true" : "false"}
        >
          {f.charAt(0).toUpperCase() + f.slice(1)}
        </button>
      ))}
    </nav>
  );
}

function ClearCompleted(props: { items: Todo[]; filter: Filter }) {
  const hasCompleted = props.items.some((t) => t.done);
  return (
    <button
      type="button"
      id="clear-completed"
      data-variant="ghost"
      post={TodoClear.bind()}
      vals={{ filter: props.filter }}
      target={ids.app}
      swap="outerHTML"
      disabled={!hasCompleted}
    >
      Clear completed
    </button>
  );
}

export function TodoApp(props: ViewState) {
  const { items, filter, typing } = props;
  return (
    <section
      id="todo-app"
      class="card stack"
      aria-label="Todo list"
    >
      <form
        class="cluster"
        data-page-add
        post={TodoList.bind()}
        vals={{ filter }}
        target={ids.app}
        swap="outerHTML"
      >
        <input
          type="text"
          name="text"
          aria-label="New todo"
          placeholder="What needs to be done?"
          required
          autofocus={typing}
        />
        <button type="submit" data-variant="primary">Add</button>
      </form>

      <TodoListView items={items} filter={filter} />

      {items.length > 0 && (
        <footer class="cluster" data-page-row>
          <TodoCount items={items} />
          <TodoFilters current={filter} />
          <ClearCompleted items={items} filter={filter} />
        </footer>
      )}
    </section>
  );
}

// =============================================================================
// HSX Components - Co-located route + handler + render
// =============================================================================

export const TodoList = hsxComponent("/todos", {
  methods: ["GET", "POST"],
  async handler(req) {
    const input = req.method === "POST"
      ? await req.formData()
      : new URL(req.url).searchParams;
    const text = String(input.get("text") ?? "").trim();
    if (req.method === "POST" && text.length > 0) {
      todos.push({ id: nextId++, text, done: false });
    }

    return view(parseFilter(input.get("filter")), req.method === "POST");
  },
  render: TodoApp,
});

export const TodoToggle = hsxComponent("/todos/:id/toggle", {
  methods: ["POST"],
  async handler(req, params) {
    const filter = await postedFilter(req);
    const id = Number(params.id);
    const todo = todos.find((t) => t.id === id);
    if (todo) todo.done = !todo.done;
    // A filtered list can lose this todo, and its checkbox with it.
    return view(filter, filter !== "all");
  },
  render: TodoApp,
});

export const TodoDelete = hsxComponent("/todos/:id/delete", {
  methods: ["POST"],
  async handler(req, params) {
    const filter = await postedFilter(req);
    const id = Number(params.id);
    const idx = todos.findIndex((t) => t.id === id);
    if (idx !== -1) todos.splice(idx, 1);
    return view(filter, true);
  },
  render: TodoApp,
});

export const TodoClear = hsxComponent("/todos/clear-completed", {
  methods: ["POST"],
  async handler(req) {
    const filter = await postedFilter(req);
    const active = todos.filter((t) => !t.done);
    todos.length = 0;
    todos.push(...active);
    return view(filter, true);
  },
  render: TodoApp,
});
