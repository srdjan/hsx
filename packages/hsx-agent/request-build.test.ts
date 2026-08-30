/**
 * Tests for toRequest: turning AI tool-call arguments into a real Request
 * that drives the component's own handle().
 */

import { assertEquals, assertThrows } from "@std/assert";
import { hsxComponent } from "@srdjan/hsx";
import { toRequest } from "./request-build.ts";

Deno.test("toRequest form-encodes body fields for POST and builds the URL", async () => {
  const AddTodo = hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(AddTodo, { text: "milk" }, "http://localhost");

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
    "http://localhost",
  );

  assertEquals(new URL(req.url).pathname, "/todos/42/toggle");
  const form = await req.formData();
  assertEquals(form.get("done"), "true");
  assertEquals(form.get("id"), null); // id was consumed by the path
});

Deno.test("toRequest appends fields as query params for GET (no body)", () => {
  const Search = hsxComponent("/search", {
    methods: ["GET"],
    describe: "Search the catalog.",
    input: { schema: {} },
    handler: () => ({}),
    render: () => "ok",
  });

  const req = toRequest(Search, { q: "hello world" }, "http://localhost");

  assertEquals(req.method, "GET");
  const url = new URL(req.url);
  assertEquals(url.pathname, "/search");
  assertEquals(url.searchParams.get("q"), "hello world");
  assertEquals(req.body, null);
});

Deno.test("toRequest runs the input assert guard and propagates rejection", () => {
  const AddTodo = hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo.",
    input: {
      schema: {},
      assert: () => {
        throw new Error("text required");
      },
    },
    handler: () => ({}),
    render: () => "ok",
  });

  assertThrows(
    () => toRequest(AddTodo, {}, "http://localhost"),
    Error,
    "text required",
  );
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
    "http://localhost",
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

  const req = toRequest(Search, { filter: "tag:urgent" }, "http://localhost");

  assertEquals(req.method, "QUERY");
  const form = await req.formData();
  assertEquals(form.get("filter"), "tag:urgent");
});
