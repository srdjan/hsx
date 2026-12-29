import { assertEquals, assertExists } from "@std/assert";
import type { AIProvider, Message, ToolCall } from "./provider.ts";
import {
  type AgentLoopEvent,
  runAgentLoop,
  type ToolExecution,
} from "./agent-loop.ts";

const collect = async <Output>(
  events: AsyncIterable<AgentLoopEvent<Output>>,
): Promise<ReadonlyArray<AgentLoopEvent<Output>>> => {
  const collected: AgentLoopEvent<Output>[] = [];
  for await (const event of events) collected.push(event);
  return collected;
};

const initial: ReadonlyArray<Message> = [
  { role: "system", content: "system" },
  { role: "user", content: "add milk" },
];

Deno.test("runAgentLoop preserves complete transcript messages and tool arguments", async () => {
  const providerMessages: Message[][] = [];
  const provider: AIProvider = {
    async *stream(messages) {
      providerMessages.push([...messages]);
      if (providerMessages.length === 1) {
        yield { tag: "text", content: "I will " };
        yield {
          tag: "tool_call",
          call: { id: "call-1", name: "add", arguments: { text: "milk" } },
        };
        yield { tag: "done" };
        return;
      }
      yield { tag: "text", content: "Done." };
      yield { tag: "done" };
    },
  };

  const events = await collect(runAgentLoop({
    provider,
    messages: initial,
    tools: [],
    maxTurns: 3,
    executeTool: (call): ToolExecution<string> => ({
      output: `<p>${call.name}</p>`,
      observation: "added milk",
    }),
  }));

  assertEquals(events.map((event) => event.tag), [
    "text",
    "transcript",
    "transcript",
    "tool_output",
    "text",
    "transcript",
    "completed",
  ]);
  assertEquals(providerMessages[1].slice(-2), [
    {
      role: "assistant",
      content: "I will ",
      toolCalls: [{
        id: "call-1",
        name: "add",
        arguments: { text: "milk" },
      }],
    },
    {
      role: "tool_result",
      toolCallId: "call-1",
      content: "added milk",
      isError: false,
    },
  ]);
  const completed = events.find((event) => event.tag === "completed");
  assertExists(completed);
  if (completed.tag === "completed") {
    assertEquals(completed.messages.at(-1), {
      role: "assistant",
      content: "Done.",
    });
  }
});

Deno.test("runAgentLoop rejects duplicate tool call ids before any effect", async () => {
  let executions = 0;
  const call: ToolCall = { id: "same", name: "add", arguments: {} };
  const provider: AIProvider = {
    async *stream() {
      yield { tag: "tool_call", call };
      yield { tag: "tool_call", call };
      yield { tag: "done" };
    },
  };

  const events = await collect(runAgentLoop({
    provider,
    messages: initial,
    tools: [],
    maxTurns: 1,
    executeTool: () => {
      executions++;
      return { output: "ok", observation: "ok" };
    },
  }));

  assertEquals(executions, 0);
  assertEquals(events.at(-1), {
    tag: "failed",
    error: { tag: "duplicate_tool_call", callId: "same" },
  });
});

Deno.test("runAgentLoop starts no tool after an abort that the provider ignores", async () => {
  const controller = new AbortController();
  const ran: string[] = [];
  const events = await collect(runAgentLoop({
    provider: {
      async *stream() {
        controller.abort();
        yield {
          tag: "tool_call",
          call: { id: "call-1", name: "add", arguments: {} },
        };
        yield { tag: "done" };
      },
    },
    messages: initial,
    tools: [],
    maxTurns: 3,
    signal: controller.signal,
    executeTool: (call): ToolExecution<string> => {
      ran.push(call.name);
      return { output: "", observation: "" };
    },
  }));

  assertEquals(ran, []);
  assertEquals(events, []);
});

Deno.test("runAgentLoop returns typed provider, executor, and max-turn failures", async () => {
  const providerCause = new Error("provider secret");
  const provider: AIProvider = {
    async *stream() {
      yield await Promise.reject(providerCause);
    },
  };
  const providerEvents = await collect(runAgentLoop({
    provider,
    messages: initial,
    tools: [],
    maxTurns: 1,
    executeTool: () => ({ output: "", observation: "" }),
  }));
  assertEquals(providerEvents, [{
    tag: "failed",
    error: { tag: "provider_failure", cause: providerCause },
  }]);

  const executorCause = new Error("executor secret");
  const call: ToolCall = { id: "call", name: "tool", arguments: { n: 1 } };
  const skippedCall: ToolCall = {
    id: "skipped",
    name: "other",
    arguments: {},
  };
  const toolProvider: AIProvider = {
    async *stream() {
      yield { tag: "tool_call", call };
      yield { tag: "tool_call", call: skippedCall };
      yield { tag: "done" };
    },
  };
  const executorEvents = await collect(runAgentLoop({
    provider: toolProvider,
    messages: initial,
    tools: [],
    maxTurns: 1,
    executeTool: () => Promise.reject(executorCause),
  }));
  assertEquals(executorEvents, [
    {
      tag: "transcript",
      message: {
        role: "assistant",
        content: "",
        toolCalls: [call, skippedCall],
      },
    },
    {
      tag: "transcript",
      message: {
        role: "tool_result",
        toolCallId: "call",
        content: "Tool call failed.",
        isError: true,
      },
    },
    {
      tag: "transcript",
      message: {
        role: "tool_result",
        toolCallId: "skipped",
        content: "Tool call failed.",
        isError: true,
      },
    },
    {
      tag: "failed",
      error: { tag: "executor_failure", call, cause: executorCause },
    },
  ]);

  const maxEvents = await collect(runAgentLoop({
    provider: toolProvider,
    messages: initial,
    tools: [],
    maxTurns: 1,
    executeTool: () => ({ output: "ok", observation: "ok" }),
  }));
  assertEquals(maxEvents.at(-1), {
    tag: "failed",
    error: { tag: "max_turns", maxTurns: 1 },
  });
});

Deno.test("runAgentLoop rejects a provider stream without done", async () => {
  const provider: AIProvider = {
    async *stream() {
      yield { tag: "text", content: "partial" };
    },
  };

  const events = await collect(runAgentLoop({
    provider,
    messages: initial,
    tools: [],
    maxTurns: 1,
    executeTool: () => ({ output: "", observation: "" }),
  }));

  const failure = events.at(-1);
  assertEquals(failure?.tag, "failed");
  if (failure?.tag === "failed") {
    assertEquals(failure.error.tag, "provider_failure");
  }
});
