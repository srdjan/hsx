import { assertEquals, assertStringIncludes } from "@std/assert";
import { AddTodo } from "./components.tsx";

async function assertEmptyList(body: FormData | URLSearchParams) {
  const response = await AddTodo.handle(
    new Request("https://example.test/todos", { method: "POST", body }),
  );
  assertEquals(response.status, 200);
  const html = await response.text();
  assertStringIncludes(html, 'id="todo-list"');
  assertStringIncludes(html, 'hx-swap-oob="outerMorph"');
  assertStringIncludes(html, 'data-empty="true"');
}

Deno.test("AddTodo leaves the list empty when text is repeated", () =>
  assertEmptyList(new URLSearchParams("text=first&text=second")));

Deno.test("AddTodo leaves the list empty when text is a file", async () => {
  const body = new FormData();
  body.set("text", new File(["Buy milk"], "todo.txt"));
  await assertEmptyList(body);
});
