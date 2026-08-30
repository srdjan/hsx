import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { createConversation, createConversationStore } from "./conversation.ts";
import { createGenUIRoutes } from "./components.tsx";
import { createGenUIHandler } from "./handler.ts";
import type { AIProvider } from "./provider.ts";
import { createCatalog } from "@srdjan/hsx-widgets";
import { SSE_CLOSE_EVENT } from "@srdjan/hsx";
import type { GenUIHandler } from "./handler.ts";

Deno.test("stream route turns synchronous handler failures into promise rejections", async () => {
  const conversation = createConversation("conversation", [
    { role: "user", content: "hello" },
  ]);
  const store = createConversationStore();
  store.set(conversation.id, conversation);

  const handler: GenUIHandler = {
    tools: [],
    handleMessage() {
      throw new Error("synchronous provider failure");
    },
  };
  const { stream } = createGenUIRoutes({ handler, store });

  await assertRejects(
    () =>
      stream.handle(
        new Request("http://localhost/genui/stream/conversation"),
      ),
    Error,
    "synchronous provider failure",
  );
});

// HTMX 4 removed hx-ext and dropped SSE from core, so the streaming panel is
// driven by the HSX client bus rather than an HTMX extension.
Deno.test("send route renders a bus-driven SSE panel", async () => {
  const store = createConversationStore();
  const handler: GenUIHandler = {
    tools: [],
    handleMessage() {
      return new Response("", {
        headers: { "content-type": "text/event-stream" },
      });
    },
  };
  const { send } = createGenUIRoutes({ handler, store });

  const body = new FormData();
  body.set("message", "hello");
  const html = await send.handle(
    new Request("http://localhost/genui/send", { method: "POST", body }),
  ).then((r) => r.text());

  assertStringIncludes(html, 'data-hsx-sse-connect="/genui/stream/');
  assertStringIncludes(html, 'data-hsx-sse-swap="message"');
  assertStringIncludes(html, 'hx-swap="beforeend"');
  assertEquals(html.includes("hx-ext"), false);
  // The bare HTMX-2 extension attributes must be gone, not merely prefixed.
  assertEquals(/(^|\s)sse-connect=/.test(html), false);
});

// The GenUI handler must close its stream the same way renderSSE does.
Deno.test("genui handler ends its stream with the close frame", async () => {
  const provider: AIProvider = {
    // deno-lint-ignore require-await
    async *stream() {
      yield { tag: "text", content: "hello" } as const;
      yield { tag: "done" } as const;
    },
  };
  const handler = createGenUIHandler({
    provider,
    catalog: createCatalog([]),
  });

  const body = await handler.handleMessage("hi", []).text();
  assertStringIncludes(body, `event: ${SSE_CLOSE_EVENT}`);
});
