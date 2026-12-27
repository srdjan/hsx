/**
 * Tests for toRequest: turning AI tool-call arguments into a real Request
 * that drives the component's own handle().
 */

import { assertEquals, assertThrows } from "@std/assert";
import { hsxComponent } from "@srdjan/hsx";
import { toRequest } from "./request-build.ts";

const sourceRequest = () =>
  new Request("https://app.example.test/agent/stream", {
    headers: {
      authorization: "Bearer secret",
      cookie: "session=secret",
    },
  });

Deno.test("toRequest form-encodes body fields for POST and builds the URL", async () => {
  const AddTodo = hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(AddTodo, { text: "milk" }, sourceRequest());

  assertEquals(req.method, "POST");
  assertEquals(new URL(req.url).pathname, "/todos");
  const form = await req.formData();
  assertEquals(form.get("text"), "milk");
});

Deno.test("toRequest places path params in the URL and other fields in the body", async () => {
  const ToggleTodo = hsxComponent("/todos/:id/toggle", {
    methods: ["POST"],
    describe: "Toggle a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    ToggleTodo,
    { id: "42", done: true },
    sourceRequest(),
  );

  assertEquals(new URL(req.url).pathname, "/todos/42/toggle");
  const form = await req.formData();
  assertEquals(form.get("done"), "true");
  assertEquals(form.get("id"), null); // id was consumed by the path
});

Deno.test("toRequest uses the route grammar for non-identifier parameter names", async () => {
  const UpdateUser = hsxComponent("/users/:user-id/:123", {
    methods: ["POST"],
    describe: "Update a user.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    UpdateUser,
    { "user-id": "ada", "123": 7, enabled: true },
    sourceRequest(),
  );

  assertEquals(new URL(req.url).pathname, "/users/ada/7");
  const form = await req.formData();
  assertEquals(form.get("enabled"), "true");
  assertEquals(form.get("user-id"), null);
  assertEquals(form.get("123"), null);
});

Deno.test("toRequest appends fields as query params for GET (no body)", () => {
  const Search = hsxComponent("/search", {
    methods: ["GET"],
    describe: "Search the catalog.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Search, { q: "hello world" }, sourceRequest());

  assertEquals(req.method, "GET");
  const url = new URL(req.url);
  assertEquals(url.pathname, "/search");
  assertEquals(url.searchParams.get("q"), "hello world");
  assertEquals(req.body, null);
});

Deno.test("toRequest uses the source origin without forwarding credentials", () => {
  const Inspect = hsxComponent("/inspect", {
    methods: ["POST"],
    describe: "Inspect a request.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Inspect, {}, sourceRequest());

  assertEquals(new URL(req.url).origin, "https://app.example.test");
  assertEquals(req.headers.get("authorization"), null);
  assertEquals(req.headers.get("cookie"), null);
});

// HTMX sends DELETE with query params, not a body (`usesQueryParams =
// /GET|DELETE/`). The agent must match, or a DELETE handler that reads
// url.searchParams sees nothing when the agent calls it.
Deno.test("toRequest appends fields as query params for DELETE (no body)", () => {
  const RemoveTodo = hsxComponent("/todos/:id", {
    methods: ["DELETE"],
    describe: "Remove a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    RemoveTodo,
    { id: "42", reason: "done with it" },
    sourceRequest(),
  );

  assertEquals(req.method, "DELETE");
  const url = new URL(req.url);
  assertEquals(url.pathname, "/todos/42");
  assertEquals(url.searchParams.get("reason"), "done with it");
  assertEquals(url.searchParams.get("id"), null); // consumed by the path
  assertEquals(req.body, null);
});

// QUERY is a read, but HTMX excludes it from the query-param verbs, so it
// carries a body like a mutation does.
Deno.test("toRequest form-encodes body fields for QUERY", async () => {
  const Search = hsxComponent("/search", {
    methods: ["QUERY"],
    describe: "Search with a structured filter.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Search, { filter: "tag:urgent" }, sourceRequest());

  assertEquals(req.method, "QUERY");
  const form = await req.formData();
  assertEquals(form.get("filter"), "tag:urgent");
});

Deno.test("toRequest JSON-encodes structured body fields", async () => {
  const SaveFilter = hsxComponent("/filters", {
    methods: ["POST"],
    describe: "Save a structured filter.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(
    SaveFilter,
    { filter: { tags: ["urgent", "today"] } },
    sourceRequest(),
  );

  assertEquals(
    (await req.formData()).get("filter"),
    JSON.stringify({ tags: ["urgent", "today"] }),
  );
});

Deno.test("toRequest sends an array as one field per item, as a form does", async () => {
  const options = {
    describe: "Tag todos.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  };
  const args = { tags: ["urgent", 2], none: [] };

  const post = toRequest(
    hsxComponent("/tags", { ...options, methods: ["POST"] }),
    args,
    sourceRequest(),
  );
  const form = await post.formData();
  assertEquals(form.getAll("tags"), ["urgent", "2"]);
  assertEquals(form.has("none"), false);

  const get = toRequest(
    hsxComponent("/tags", { ...options, methods: ["GET"] }),
    args,
    sourceRequest(),
  );
  assertEquals(new URL(get.url).search, "?tags=urgent&tags=2");
});

Deno.test("toRequest rejects non-scalar path parameters", () => {
  const ShowTodo = hsxComponent("/todos/:id", {
    methods: ["GET"],
    describe: "Show a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  assertThrows(
    () => toRequest(ShowTodo, { id: true }, sourceRequest()),
    TypeError,
    'Path parameter "id" must be a string or number',
  );
});
