import { assertRejects } from "@std/assert";
import { createConversation, createConversationStore } from "./conversation.ts";
import { createGenUIRoutes } from "./components.tsx";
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
