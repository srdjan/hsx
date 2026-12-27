import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  createCatalog,
  fail,
  type GenUIWidget,
  ok,
  type WidgetCatalog,
} from "@srdjan/hsx-widgets";
import { jsx } from "hsx/jsx-runtime";
import type { AIProvider, Message } from "./provider.ts";
import {
  assistantPlaceholderId,
  assistantTextId,
  createGenUIHandler,
  type RenderedTurnEvent,
} from "./handler.ts";
import { asTurnId } from "./conversation.ts";

Deno.test("each text frame appends its delta to the text target and preserves tool output", async () => {
  let providerTurn = 0;
  const provider: AIProvider = {
    async *stream() {
      providerTurn++;
      if (providerTurn === 1) {
        yield {
          tag: "tool_call",
          call: {
            id: "tool-1",
            name: "missing",
            arguments: { original: true },
          },
        };
        yield { tag: "done" };
        return;
      }
      yield { tag: "text", content: "Do" };
      yield { tag: "text", content: "ne" };
      yield { tag: "done" };
    },
  };
  const turnId = asTurnId("turn-1");
  const handler = createGenUIHandler({
    catalog: createCatalog([]),
    provider,
    maxTurns: 2,
  });
  const events: RenderedTurnEvent[] = [];
  for await (
    const event of handler.handleTurn({
      turnId,
      message: "run it",
      history: [],
      sourceRequest: new Request("http://localhost/stream"),
    })
  ) events.push(event);

  const frames = events.filter((event) => event.tag === "frame");
  assertEquals(frames.length, 3);
  if (
    frames[0].tag === "frame" && frames[1].tag === "frame" &&
    frames[2].tag === "frame"
  ) {
    assertStringIncludes(
      frames[0].frame.data,
      `beforeend:#${assistantPlaceholderId(turnId)}`,
    );
    assertStringIncludes(
      frames[1].frame.data,
      `hx-swap-oob="beforeend:#${assistantTextId(turnId)}"`,
    );
    assertStringIncludes(frames[1].frame.data, ">Do<");
    assertStringIncludes(frames[2].frame.data, ">ne<");
    assertEquals(
      frames[2].frame.data.includes(`id="${assistantPlaceholderId(turnId)}"`),
      false,
    );
  }
});

const collectTurn = async (
  handler: ReturnType<typeof createGenUIHandler>,
): Promise<ReadonlyArray<RenderedTurnEvent>> => {
  const events: RenderedTurnEvent[] = [];
  for await (
    const event of handler.handleTurn({
      turnId: asTurnId("turn-covered"),
      message: "render",
      history: [],
      sourceRequest: new Request("http://localhost/stream"),
    })
  ) events.push(event);
  return events;
};

const labelWidget: GenUIWidget<{ readonly label: string }> = {
  tag: "hsx-label",
  description: "Render a label.",
  schema: { type: "object", properties: { label: { type: "string" } } },
  styles: "",
  props: {
    validate(value) {
      const label = (value as { readonly label?: unknown })?.label;
      return typeof label === "string"
        ? ok({ label })
        : fail({ tag: "validation_error", message: "Label is required." });
    },
  },
  render: ({ label }) => jsx("strong", { children: label }),
};

Deno.test("GenUI handler renders valid widgets and returns public validation feedback", async () => {
  const seenMessages: ReadonlyArray<Message>[] = [];
  const provider: AIProvider = {
    async *stream(messages, tools) {
      seenMessages.push(messages);
      assertEquals(tools.map((tool) => tool.name), ["hsx-label"]);
      if (seenMessages.length === 1) {
        yield {
          tag: "tool_call",
          call: { id: "valid", name: "hsx-label", arguments: { label: "Hi" } },
        } as const;
        yield {
          tag: "tool_call",
          call: { id: "invalid", name: "hsx-label", arguments: {} },
        } as const;
      }
      yield { tag: "done" } as const;
    },
  };
  const handler = createGenUIHandler({
    catalog: createCatalog([labelWidget]),
    provider,
    systemPrompt: "Custom policy.",
    includeGuidelines: false,
  });

  const events = await collectTurn(handler);
  const html = events.flatMap((event) =>
    event.tag === "frame" ? [event.frame.data] : []
  ).join("\n");

  assertStringIncludes(seenMessages[0][0].content, "Custom policy.");
  assertStringIncludes(html, "<strong>Hi</strong>");
  assertStringIncludes(html, "Label is required.");
  assertEquals(
    seenMessages[1].flatMap((message) =>
      message.role === "tool_result" ? [message.isError] : []
    ),
    [false, true],
  );
  assertEquals(events.at(-1), { tag: "completed" });
});

Deno.test("GenUI handler contains executor and reporter failures", async () => {
  const privateFailure = new Error("catalog internals");
  const reported: unknown[] = [];
  const catalog: WidgetCatalog = {
    widgets: new Map(),
    guidelines: () => "",
    toTools:
      () => [{ name: "explode", description: "Explode.", parameters: {} }],
    render: () => {
      throw privateFailure;
    },
  };
  const provider: AIProvider = {
    async *stream() {
      yield {
        tag: "tool_call",
        call: { id: "explode", name: "explode", arguments: {} },
      } as const;
      yield { tag: "done" } as const;
    },
  };
  const handler = createGenUIHandler({
    catalog,
    provider,
    reportError(cause) {
      reported.push(cause);
      return new Promise<void>(() => {});
    },
  });

  const events = await collectTurn(handler);

  assertEquals(reported, [privateFailure]);
  assertEquals(events.at(-1), {
    tag: "failed",
    error: { tag: "tool_failure", message: "Tool call failed." },
  });
});

Deno.test("GenUI handler logs a provider failure when no reporter is set", async () => {
  const failure = new Error("provider is down");
  const handler = createGenUIHandler({
    catalog: createCatalog([]),
    provider: {
      async *stream() {
        yield await Promise.reject(failure);
      },
    },
  });

  const logged: unknown[] = [];
  const original = console.error;
  console.error = (cause: unknown) => void logged.push(cause);
  try {
    await collectTurn(handler);
  } finally {
    console.error = original;
  }

  assertEquals(logged, [failure]);
});

Deno.test("GenUI handler reports provider failures and classifies max-turn exhaustion", async () => {
  const providerFailure = new Error("private provider detail");
  const reported: unknown[] = [];
  const failing = createGenUIHandler({
    catalog: createCatalog([]),
    provider: {
      async *stream() {
        yield await Promise.reject(providerFailure);
      },
    },
    reportError(cause) {
      reported.push(cause);
    },
  });

  assertEquals((await collectTurn(failing)).at(-1), {
    tag: "failed",
    error: { tag: "turn_failure", message: "Agent turn failed." },
  });
  assertEquals(reported, [providerFailure]);

  const maxed = createGenUIHandler({
    catalog: createCatalog([]),
    provider: {
      async *stream() {
        yield {
          tag: "tool_call",
          call: { id: "unknown", name: "unknown", arguments: {} },
        } as const;
        yield { tag: "done" } as const;
      },
    },
    maxTurns: 1,
  });
  assertEquals((await collectTurn(maxed)).at(-1), {
    tag: "failed",
    error: { tag: "turn_failure", message: "Agent turn failed." },
  });
});

Deno.test("GenUI system prompt gives the catalog guidelines and no markup rules", async () => {
  let prompt = "";
  const provider: AIProvider = {
    async *stream(messages) {
      prompt = String(messages[0].content);
      yield { tag: "done" } as const;
    },
  };
  await collectTurn(createGenUIHandler({
    catalog: createCatalog([], { designSystem: "Write labels in lower case." }),
    provider,
  }));

  assertStringIncludes(prompt, "Write labels in lower case.");
  assertEquals(prompt.includes("<style>"), false);
});
