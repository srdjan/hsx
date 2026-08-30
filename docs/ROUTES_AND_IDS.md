# Routes and Branded IDs

HSX provides small helper types for keeping URLs and element references typed.

## Routes

`route(path)` derives its parameter contract from the path template. A route is
a template until you call `bind()`. HSX URL attributes accept the resulting
`BoundRoute`, not an unbound template.

```ts
import { route } from "jsr:@srdjan/hsx";

export const routes = {
  todos: {
    list: route("/todos"),
    detail: route("/todos/:id"),
  },
};

routes.todos.list.bind(); // /todos
routes.todos.detail.bind({ id: 42 }); // /todos/42
```

`bind()` requires every declared parameter, rejects extra parameters, accepts
string or number values, and URL-encodes each value. `match(pathname)` returns
decoded string parameters or `null`. Each parameter name must be non-empty, and
each `:param` must occupy one complete slash-delimited path segment. Runtime
binding rejects missing, extra, inherited, and non-string/non-number values.

Bind the route before using it in JSX:

```tsx
<button get={routes.todos.detail.bind({ id: 42 })}>Open</button>;
```

There is no JSX `params` prop. Keeping parameters on `bind()` makes the final
URL one typed value and prevents a route from being separated from its
arguments.

`hsxComponent(path, options)` includes the same `bind()` and `match()` methods:

```tsx
<form post={CreateTodo.bind()}>...</form>
<button delete={DeleteTodo.bind({ id: 42 })}>Delete</button>
```

## Branded IDs

Create element references with `id(name)`:

```ts
import { id } from "jsr:@srdjan/hsx";

export const ids = {
  list: id("todo-list"),
  detail: id("todo-detail"),
};
```

These values are runtime strings such as `"#todo-list"` and branded types at
compile time. HSX attributes such as `target` accept `Id<string> | string`, so
the same identifier can be shared across templates without repeating selector
literals.
