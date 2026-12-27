import { assertEquals, assertThrows } from "@std/assert";
import { type Id, id, idName, renderHtml, route } from "./mod.ts";
import { jsx } from "./jsx-runtime.ts";

Deno.test("route binds encoded parameters and decodes matched parameters", () => {
  const item = route("/orgs/:org/teams/:team/items/:item/deep/:leaf");
  const bound = item.bind({
    org: "north/east",
    team: 42,
    item: "a b",
    leaf: "✓",
  });

  assertEquals(
    bound.path,
    "/orgs/north%2Feast/teams/42/items/a%20b/deep/%E2%9C%93",
  );
  assertEquals(item.match(bound.path), {
    org: "north/east",
    team: "42",
    item: "a b",
    leaf: "✓",
  });
  assertEquals(item.match("/orgs/x/teams/y/items/z/deep/%E0%A4%A"), null);
  assertEquals(
    renderHtml(jsx("a", { href: bound, children: "item" })),
    `<a href="${bound.path}">item</a>`,
  );
});

Deno.test("parameterless routes bind without arguments", () => {
  const home = route("/");
  assertEquals(home.bind().path, "/");
  assertEquals(home.match("/"), {});
});

Deno.test("route rejects partial-segment parameters", () => {
  assertThrows(
    () => route("/files/prefix-:id"),
    TypeError,
    'Route parameters must occupy a complete path segment: "prefix-:id"',
  );
});

Deno.test("route grammar accepts non-identifier names and rejects empty names", () => {
  const item = route("/items/:123/:user-id");
  const bound = item.bind({ "123": 7, "user-id": "ada" });

  assertEquals(bound.path, "/items/7/ada");
  assertEquals(item.match(bound.path), { "123": "7", "user-id": "ada" });
  assertThrows(
    () => route("/items/:"),
    TypeError,
    "Route parameter names must not be empty",
  );
});

Deno.test("route binding requires own parameter properties", () => {
  const item = route("/items/:id");
  const inherited = Object.create({ id: "prototype-value" }) as { id: string };

  assertThrows(() => item.bind(inherited), TypeError, "missing: id");
});

Deno.test("unbound route templates cannot enter rendered URL attributes", () => {
  const item = route("/items/:id");

  assertThrows(
    () =>
      renderHtml(
        jsx("button", { get: item as unknown as string, children: "Open" }),
      ),
    TypeError,
    "Route templates must be bound",
  );
  assertThrows(
    () =>
      renderHtml(
        jsx("a", { href: item as unknown as string, children: "Open" }),
      ),
    TypeError,
    "Route templates must be bound",
  );
});

function assertRouteTypes(): void {
  const detail = route("/items/:id");
  detail.bind({ id: 1 });
  // @ts-expect-error missing route parameter
  detail.bind({});
  // @ts-expect-error extra route parameter
  detail.bind({ id: 1, extra: "no" });
  // @ts-expect-error parameter values are strings or numbers
  detail.bind({ id: true });
  // @ts-expect-error parameterized routes require a params object
  detail.bind();

  const homeRoute = route("/home");
  homeRoute.bind();
  // @ts-expect-error parameterless routes reject parameters
  homeRoute.bind({ id: 1 });

  const flexible = route("/items/:123/:user-id");
  flexible.bind({ "123": 1, "user-id": "ada" });
}

void assertRouteTypes;

Deno.test("bind() rejects a value that cannot fill a path segment", () => {
  const detail = route("/users/:id/edit");

  for (const value of ["", ".", ".."]) {
    assertThrows(
      () => detail.bind({ id: value }),
      TypeError,
      'Route parameter "id" of "/users/:id/edit"',
    );
  }
  assertEquals(detail.bind({ id: "..." }).path, "/users/.../edit");
});

Deno.test("a static segment outside ASCII matches the pathname of a Request", () => {
  const dish = route("/café/:id");
  const { pathname } = new URL(new Request("http://localhost/café/1").url);

  assertEquals(dish.match(pathname), { id: "1" });
  assertEquals(dish.match("/café/1"), { id: "1" });
  assertEquals(dish.bind({ id: 1 }).path, "/caf%C3%A9/1");
  assertEquals(dish.path, "/café/:id");
  assertEquals(route("/caf%C3%A9").bind().path, "/caf%C3%A9");
});

Deno.test("idName strips the leading selector hash and preserves the literal type", () => {
  const list = id("todo-list");
  const raw: "todo-list" = idName(list);

  assertEquals(raw, "todo-list");
  assertEquals(
    renderHtml(jsx("ul", { id: raw })),
    '<ul id="todo-list"></ul>',
  );
  assertEquals(
    renderHtml(jsx("button", { get: "/todos", target: list, children: "Go" })),
    '<button hx-get="/todos" hx-target="#todo-list">Go</button>',
  );
  assertThrows(
    () => idName("todo-list" as unknown as Id<"todo-list">),
    TypeError,
    'Invalid branded Id: "todo-list"',
  );
});

function assertIdNameTypes(): void {
  const list = id("todo-list");
  const name: "todo-list" = idName(list);
  // @ts-expect-error plain strings are not branded Id values
  idName("#todo-list");
  void name;
}

void assertIdNameTypes;
