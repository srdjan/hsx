import {
  assertEquals,
  assertInstanceOf,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { runAgentLoop } from "../agent-loop.ts";
import type { Message, StreamEvent } from "../provider.ts";
import {
  ClaudeProtocolError,
  claudeProvider,
  ClaudeProviderError,
} from "./claude.ts";

const encode = (value: string): Uint8Array => new TextEncoder().encode(value);

const responseFromChunks = (
  chunks: ReadonlyArray<Uint8Array>,
): Response =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
    { status: 200 },
  );

const collect = async (
  chunks: ReadonlyArray<Uint8Array>,
): Promise<ReadonlyArray<StreamEvent>> => {
  const provider = claudeProvider({
    getEnv: () => "test-key",
    fetch: () => Promise.resolve(responseFromChunks(chunks)),
  });
  const events: StreamEvent[] = [];
  for await (const event of provider.stream([], [], undefined)) {
    events.push(event);
  }
  return events;
};

const frame = (value: Record<string, unknown>, newline = "\n"): string =>
  `data: ${JSON.stringify(value)}${newline}${newline}`;

const fixture = (newline = "\n"): string =>
  [
    `data: {"type":${newline}data: "message_start","message":{}}${newline}${newline}`,
    frame({
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    }, newline),
    frame({
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "Héj 🌍" },
    }, newline),
    frame({ type: "content_block_stop", index: 0 }, newline),
    frame({
      type: "content_block_start",
      index: 1,
      content_block: { type: "tool_use", id: "a", name: "first", input: {} },
    }, newline),
    frame({
      type: "content_block_start",
      index: 2,
      content_block: { type: "tool_use", id: "b", name: "second", input: {} },
    }, newline),
    frame({
      type: "content_block_delta",
      index: 2,
      delta: { type: "input_json_delta", partial_json: '{"n":2}' },
    }, newline),
    frame({
      type: "content_block_delta",
      index: 1,
      delta: { type: "input_json_delta", partial_json: '{"n":1}' },
    }, newline),
    frame({ type: "content_block_stop", index: 2 }, newline),
    frame({ type: "content_block_stop", index: 1 }, newline),
    `data: {"type":"message_stop"}`,
  ].join("");

const expected: ReadonlyArray<StreamEvent> = [
  { tag: "text", content: "Héj 🌍" },
  {
    tag: "tool_call",
    call: { id: "b", name: "second", arguments: { n: 2 } },
  },
  {
    tag: "tool_call",
    call: { id: "a", name: "first", arguments: { n: 1 } },
  },
  { tag: "done" },
];

Deno.test("claudeProvider survives every two-part byte partition and split UTF-8", async () => {
  const bytes = encode(fixture());
  for (let split = 0; split <= bytes.length; split++) {
    assertEquals(
      await collect([bytes.slice(0, split), bytes.slice(split)]),
      expected,
      `partition ${split}`,
    );
  }
  assertEquals(
    await collect([...bytes].map((byte) => Uint8Array.of(byte))),
    expected,
  );
});

Deno.test("claudeProvider accepts LF, CRLF, and CR SSE lines with EOF flush", async () => {
  for (const newline of ["\n", "\r\n", "\r"]) {
    assertEquals(await collect([encode(fixture(newline))]), expected);
  }
});

Deno.test("claudeProvider cancels and unlocks a body after message_stop", async () => {
  let cancellations = 0;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encode([
        frame({ type: "message_start", message: {} }),
        frame({ type: "message_stop" }),
      ].join("")));
    },
    cancel() {
      cancellations++;
    },
  });
  const provider = claudeProvider({
    apiKey: "key",
    fetch: () => Promise.resolve(new Response(body)),
  });

  for await (const event of provider.stream([], [], undefined)) {
    if (event.tag === "done") break;
  }

  assertEquals(cancellations, 1);
  assertEquals(body.locked, false);
});

const assertProtocolFailure = async (
  source: string,
  code: ClaudeProtocolError["code"],
): Promise<void> => {
  try {
    await collect([encode(source)]);
    throw new Error("Expected a protocol failure.");
  } catch (error) {
    assertInstanceOf(error, ClaudeProtocolError);
    assertEquals(error.code, code);
  }
};

Deno.test("claudeProvider rejects malformed events and illegal transitions", async () => {
  await assertProtocolFailure("data: {\n\n", "malformed_sse");
  await assertProtocolFailure(
    frame({
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "bad" },
    }),
    "invalid_transition",
  );
});

Deno.test("Claude codec rejects malformed fields and every illegal lifecycle transition", async () => {
  const started = frame({ type: "message_start", message: {} });
  const textStart = frame({
    type: "content_block_start",
    index: 0,
    content_block: { type: "text", text: "" },
  });
  const toolStart = frame({
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "call", name: "save", input: {} },
  });
  const cases: ReadonlyArray<readonly [string, ClaudeProtocolError["code"]]> = [
    ["data: []\n\n", "invalid_event"],
    [frame({ type: 1 }), "invalid_event"],
    [frame({ type: "message_start", message: [] }), "invalid_event"],
    [
      started + frame({ type: "message_start", message: {} }),
      "invalid_transition",
    ],
    [
      frame({ type: "content_block_start", index: 0, content_block: {} }),
      "invalid_transition",
    ],
    [
      started +
      frame({ type: "content_block_start", index: -1, content_block: {} }),
      "invalid_event",
    ],
    [
      started +
      frame({
        type: "content_block_start",
        index: 1.5,
        content_block: { type: "text", text: "" },
      }),
      "invalid_event",
    ],
    [started + textStart + textStart, "invalid_transition"],
    [
      frame({ type: "content_block_delta", index: 0, delta: {} }),
      "invalid_transition",
    ],
    [
      started + frame({ type: "content_block_delta", index: 0, delta: {} }),
      "invalid_transition",
    ],
    [
      started + textStart + frame({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: "{}" },
      }),
      "invalid_transition",
    ],
    [
      started + toolStart + frame({
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "a" },
      }),
      "invalid_transition",
    ],
    [
      started + textStart + frame({
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: "a" },
      }),
      "invalid_transition",
    ],
    [
      started + textStart + frame({
        type: "content_block_delta",
        index: 0,
        delta: { type: "signature_delta", signature: "a" },
      }),
      "invalid_transition",
    ],
    [frame({ type: "content_block_stop", index: 0 }), "invalid_transition"],
    [
      started + frame({ type: "content_block_stop", index: 0 }),
      "invalid_transition",
    ],
    [frame({ type: "message_delta", delta: {} }), "invalid_transition"],
    [frame({ type: "message_stop" }), "invalid_transition"],
    [
      started + textStart + frame({ type: "message_stop" }),
      "invalid_transition",
    ],
    [started + frame({ type: "error", error: {} }), "invalid_event"],
    [
      started + frame({ type: "message_stop" }) + frame({ type: "ping" }),
      "invalid_transition",
    ],
    [
      started + toolStart + frame({
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: "[]" },
      }) + frame({ type: "content_block_stop", index: 0 }) +
      frame({ type: "message_stop" }),
      "invalid_tool_arguments",
    ],
  ];

  for (const [source, code] of cases) {
    await assertProtocolFailure(source, code);
  }
});

Deno.test("Claude codec accepts comments, metadata, pings, and initial tool input", async () => {
  const source = [
    ": keepalive\n",
    "event: message\n",
    "\n",
    frame({ type: "message_start", message: {} }),
    frame({ type: "ping" }),
    frame({
      type: "content_block_start",
      index: 0,
      content_block: {
        type: "tool_use",
        id: "initial",
        name: "save",
        input: { preserved: true },
      },
    }),
    frame({ type: "content_block_stop", index: 0 }),
    frame({ type: "message_delta", delta: {} }),
    frame({ type: "message_stop" }),
  ].join("");

  assertEquals(await collect([encode(source)]), [
    {
      tag: "tool_call",
      call: {
        id: "initial",
        name: "save",
        arguments: { preserved: true },
      },
    },
    { tag: "done" },
  ]);
});

Deno.test("Claude codec carries a trailing CR into the next chunk", async () => {
  // Without the carry, the split CRLF counts as an empty line, which ends the
  // event in the middle of its JSON.
  const events = await collect([
    encode('data: {"type":"message_start",\r'),
    encode('\ndata: "message":{}}\r\n\r\n'),
    encode(frame({ type: "message_stop" })),
  ]);
  assertEquals(events, [{ tag: "done" }]);
});

Deno.test("claudeProvider rejects malformed tool arguments and truncated EOF", async () => {
  const invalidTool = [
    frame({ type: "message_start", message: {} }),
    frame({
      type: "content_block_start",
      index: 0,
      content_block: { type: "tool_use", id: "a", name: "tool", input: {} },
    }),
    frame({
      type: "content_block_delta",
      index: 0,
      delta: { type: "input_json_delta", partial_json: "{" },
    }),
    frame({ type: "content_block_stop", index: 0 }),
    frame({ type: "message_stop" }),
  ].join("");
  await assertProtocolFailure(invalidTool, "invalid_tool_arguments");
  await assertProtocolFailure(
    frame({ type: "message_start", message: {} }),
    "truncated_stream",
  );
});

Deno.test("claudeProvider injects capabilities and preserves transcript arguments", async () => {
  let request: Request | undefined;
  const provider = claudeProvider({
    getEnv(name) {
      assertEquals(name, "ANTHROPIC_API_KEY");
      return "capability-key";
    },
    fetch(input, init) {
      request = new Request(input, init);
      return Promise.resolve(responseFromChunks([encode(fixture())]));
    },
  });
  const messages: ReadonlyArray<Message> = [{
    role: "assistant",
    content: "using tool",
    toolCalls: [{ id: "original", name: "save", arguments: { value: 42 } }],
  }];
  for await (
    const _event of provider.stream(messages, [], undefined)
  ) { /* consume */ }

  assertEquals(request?.headers.get("x-api-key"), "capability-key");
  const body = JSON.parse(await request!.text());
  assertEquals(body.messages[0].content[1].input, { value: 42 });
});

Deno.test("claudeProvider converts every transcript role and tool definition", async () => {
  let body: Record<string, unknown> | undefined;
  const provider = claudeProvider({
    apiKey: "key",
    model: "chosen-model",
    maxTokens: 123,
    baseUrl: "https://claude.example.test",
    fetch(input, init) {
      assertEquals(input, "https://claude.example.test/v1/messages");
      body = JSON.parse(String(init?.body));
      return Promise.resolve(responseFromChunks([encode(fixture())]));
    },
  });
  const messages: ReadonlyArray<Message> = [
    { role: "system", content: "System policy" },
    { role: "user", content: "Please save" },
    { role: "assistant", content: "Plain answer" },
    {
      role: "assistant",
      content: "Calling save",
      toolCalls: [{ id: "call-1", name: "save", arguments: { n: 1 } }],
    },
    { role: "tool_result", toolCallId: "call-1", content: "saved" },
  ];
  const tools = [{
    name: "save",
    description: "Save a value.",
    parameters: { type: "object" },
  }];

  for await (
    const _event of provider.stream(messages, tools, undefined)
  ) { /* consume */ }

  assertEquals(body, {
    model: "chosen-model",
    max_tokens: 123,
    messages: [
      { role: "user", content: "Please save" },
      { role: "assistant", content: "Plain answer" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Calling save" },
          { type: "tool_use", id: "call-1", name: "save", input: { n: 1 } },
        ],
      },
      {
        role: "user",
        content: [{
          type: "tool_result",
          tool_use_id: "call-1",
          content: "saved",
        }],
      },
    ],
    stream: true,
    system: "System policy",
    tools: [{
      name: "save",
      description: "Save a value.",
      input_schema: { type: "object" },
    }],
  });
});

Deno.test("claudeProvider sends the results of parallel calls in one message", async () => {
  let messages: unknown[] = [];
  const provider = claudeProvider({
    getEnv: () => "test-key",
    fetch: (_input, init) => {
      messages = JSON.parse(String(init?.body)).messages;
      return Promise.resolve(responseFromChunks([encode(fixture())]));
    },
  });
  const call = (id: string) => ({ id, name: "save", arguments: {} });
  const history: ReadonlyArray<Message> = [
    { role: "assistant", content: "", toolCalls: [call("a"), call("b")] },
    { role: "tool_result", toolCallId: "a", content: "saved" },
    { role: "tool_result", toolCallId: "b", content: "full", isError: true },
    { role: "assistant", content: "", toolCalls: [call("c")] },
    { role: "tool_result", toolCallId: "c", content: "saved" },
  ];
  for await (
    const _event of provider.stream(history, [], undefined)
  ) { /* consume */ }

  assertEquals(messages.length, 4);
  assertEquals(messages[1], {
    role: "user",
    content: [
      { type: "tool_result", tool_use_id: "a", content: "saved" },
      {
        type: "tool_result",
        tool_use_id: "b",
        content: "full",
        is_error: true,
      },
    ],
  });
  assertEquals(messages[3], {
    role: "user",
    content: [{ type: "tool_result", tool_use_id: "c", content: "saved" }],
  });
});

Deno.test("claudeProvider rejects missing credentials and a missing response body", async () => {
  assertThrows(
    () => claudeProvider({ getEnv: () => undefined }),
    ClaudeProviderError,
    "Anthropic API key is required",
  );

  const provider = claudeProvider({
    apiKey: "key",
    fetch: () => Promise.resolve(new Response(null, { status: 200 })),
  });
  try {
    for await (
      const _event of provider.stream([], [], undefined)
    ) { /* consume */ }
    throw new Error("Expected missing body failure.");
  } catch (error) {
    assertInstanceOf(error, ClaudeProviderError);
    assertEquals(error.code, "missing_body");
  }
});

Deno.test("claudeProvider failures never include response bodies or credentials", async () => {
  const secret = "super-secret-credential";
  const provider = claudeProvider({
    apiKey: secret,
    fetch: () =>
      Promise.resolve(new Response(`body ${secret}`, { status: 401 })),
  });
  try {
    for await (
      const _event of provider.stream([], [], undefined)
    ) { /* consume */ }
    throw new Error("Expected provider failure.");
  } catch (error) {
    assertInstanceOf(error, ClaudeProviderError);
    assertEquals(error.code, "http_failure");
    assertStringIncludes(error.message, "401");
    assertEquals(error.message.includes(secret), false);
    assertEquals(error.message.includes("body"), false);
  }

  const transportProvider = claudeProvider({
    apiKey: secret,
    fetch: () => Promise.reject(new Error(`transport ${secret}`)),
  });
  try {
    for await (const _event of transportProvider.stream([], [], undefined)) {
      /* consume */
    }
    throw new Error("Expected transport failure.");
  } catch (error) {
    assertInstanceOf(error, ClaudeProviderError);
    assertEquals(error.code, "transport_failure");
    assertEquals(error.message.includes(secret), false);
    assertEquals(error.cause, undefined);
  }
});

Deno.test("claudeProvider aborts its request when the signal aborts", async () => {
  const controller = new AbortController();
  // Like fetch, this request ends only when its signal aborts.
  const provider = claudeProvider({
    getEnv: () => "test-key",
    fetch: (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason),
        );
      }),
  });
  const outcome = (async () => {
    for await (
      const _event of provider.stream([], [], controller.signal)
    ) { /* consume */ }
    return "completed";
  })().catch(() => "rejected");
  let timer: number | undefined;
  const open = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve("the request stayed open"), 2_000);
  });

  controller.abort();

  assertEquals(await Promise.race([outcome, open]), "rejected");
  clearTimeout(timer);
});

// Answers each request with the next status, and the last status from then on.
const answering = (
  statuses: ReadonlyArray<number>,
  headers?: Record<string, string>,
) => {
  const state = { requests: 0 };
  const provider = claudeProvider({
    getEnv: () => "test-key",
    fetch: () => {
      const status = statuses[state.requests++] ?? statuses.at(-1);
      return Promise.resolve(
        status === 200
          ? responseFromChunks([encode(fixture())])
          : new Response("busy", { status, headers }),
      );
    },
  });
  const run = async (signal?: AbortSignal): Promise<string> => {
    try {
      const events: StreamEvent[] = [];
      for await (const event of provider.stream([], [], signal)) {
        events.push(event);
      }
      assertEquals(events, expected);
      return "completed";
    } catch (error) {
      assertInstanceOf(error, ClaudeProviderError);
      return `${error.code} ${error.status}`;
    }
  };
  return { state, run };
};

Deno.test("claudeProvider tries a busy API again, at most two times", async () => {
  const now = { "retry-after": "0" };
  const recovers = answering([429, 529, 200], now);
  assertEquals(await recovers.run(), "completed");
  assertEquals(recovers.state.requests, 3);

  const stays = answering([529], now);
  assertEquals(await stays.run(), "http_failure 529");
  assertEquals(stays.state.requests, 3);
});

Deno.test("claudeProvider fails at once for a long wait or another error", async () => {
  const long = answering([429], { "retry-after": "31" });
  assertEquals(await long.run(), "http_failure 429");
  assertEquals(long.state.requests, 1);

  const broken = answering([500], { "retry-after": "0" });
  assertEquals(await broken.run(), "http_failure 500");
  assertEquals(broken.state.requests, 1);
});

Deno.test("claudeProvider waits without a retry-after header, until the signal aborts", async () => {
  const controller = new AbortController();
  const busy = answering([429, 200]);
  let settled = false;
  const outcome = busy.run(controller.signal).finally(() => settled = true);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assertEquals(settled, false);

  controller.abort();
  assertEquals(await outcome, "transport_failure undefined");
  assertEquals(busy.state.requests, 1);
});

Deno.test("claudeProvider ignores event, block, and delta types that it does not know", async () => {
  const delta = (index: number, value: Record<string, unknown>) =>
    frame({ type: "content_block_delta", index, delta: value });
  const source = [
    frame({ type: "new_event_before_start" }),
    frame({ type: "message_start", message: {} }),
    frame({
      type: "content_block_start",
      index: 0,
      content_block: { type: "new_block" },
    }),
    delta(0, { type: "new_delta" }),
    delta(0, { type: "text_delta", text: "hidden" }),
    frame({ type: "content_block_stop", index: 0 }),
    frame({
      type: "content_block_start",
      index: 1,
      content_block: { type: "text", text: "" },
    }),
    delta(1, { type: "new_delta" }),
    delta(1, { type: "text_delta", text: "shown" }),
    frame({ type: "content_block_stop", index: 1 }),
    frame({ type: "new_event" }),
    frame({ type: "message_stop" }),
  ].join("");

  assertEquals(await collect([encode(source)]), [
    { tag: "text", content: "shown" },
    { tag: "done" },
  ]);
});

Deno.test("claudeProvider names the error type of an error event", async () => {
  const source = frame({ type: "message_start", message: {} }) + frame({
    type: "error",
    error: { type: "overloaded_error", message: "vendor detail" },
  });
  try {
    await collect([encode(source)]);
    throw new Error("Expected a protocol failure.");
  } catch (error) {
    assertInstanceOf(error, ClaudeProtocolError);
    assertEquals(error.code, "api_error");
    assertEquals(error.errorType, "overloaded_error");
    assertStringIncludes(error.message, "overloaded_error");
    assertEquals(error.message.includes("vendor detail"), false);
  }
});

Deno.test("claudeProvider reads an empty tool JSON as the input of the block", async () => {
  const source = [
    frame({ type: "message_start", message: {} }),
    frame({
      type: "content_block_start",
      index: 0,
      content_block: {
        type: "tool_use",
        id: "call",
        name: "clear",
        input: {},
      },
    }),
    frame({
      type: "content_block_delta",
      index: 0,
      delta: { type: "input_json_delta", partial_json: "" },
    }),
    frame({ type: "content_block_stop", index: 0 }),
    frame({ type: "message_stop" }),
  ].join("");

  assertEquals(await collect([encode(source)]), [
    { tag: "tool_call", call: { id: "call", name: "clear", arguments: {} } },
    { tag: "done" },
  ]);
});

Deno.test("claudeProvider returns thinking blocks unchanged with the tool result", async () => {
  const start = (index: number, block: Record<string, unknown>) =>
    frame({ type: "content_block_start", index, content_block: block });
  const delta = (index: number, value: Record<string, unknown>) =>
    frame({ type: "content_block_delta", index, delta: value });
  const stop = (index: number) => frame({ type: "content_block_stop", index });
  const reply = (...blocks: string[]) =>
    encode([
      frame({ type: "message_start", message: {} }),
      ...blocks,
      frame({ type: "message_stop" }),
    ].join(""));
  const replies = [
    reply(
      start(0, { type: "thinking", thinking: "", signature: "" }),
      delta(0, { type: "thinking_delta", thinking: "Clear " }),
      delta(0, { type: "thinking_delta", thinking: "" }),
      delta(0, { type: "thinking_delta", thinking: "them." }),
      delta(0, { type: "signature_delta", signature: "signed" }),
      stop(0),
      start(1, { type: "redacted_thinking", data: "sealed" }),
      delta(1, { type: "new_delta" }),
      stop(1),
      start(2, { type: "text", text: "" }),
      stop(2),
      start(3, { type: "text", text: "" }),
      delta(3, { type: "text_delta", text: "Clearing." }),
      stop(3),
      start(4, { type: "tool_use", id: "call", name: "clear", input: {} }),
      delta(4, { type: "input_json_delta", partial_json: '{"all":true}' }),
      stop(4),
    ),
    reply(),
  ];
  const requests: { messages: unknown[] }[] = [];
  const provider = claudeProvider({
    getEnv: () => "test-key",
    fetch: (_input, init) => {
      requests.push(JSON.parse(String(init?.body)));
      return Promise.resolve(
        responseFromChunks([replies[requests.length - 1]]),
      );
    },
  });

  for await (
    const _event of runAgentLoop({
      provider,
      messages: [{ role: "user", content: "clear" }],
      tools: [],
      executeTool: () => ({ output: "", observation: "cleared" }),
      maxTurns: 2,
    })
  ) { /* consume */ }

  assertEquals(requests[1].messages.slice(1), [{
    role: "assistant",
    content: [
      { type: "thinking", thinking: "Clear them.", signature: "signed" },
      { type: "redacted_thinking", data: "sealed" },
      { type: "text", text: "Clearing." },
      { type: "tool_use", id: "call", name: "clear", input: { all: true } },
    ],
  }, {
    role: "user",
    content: [{
      type: "tool_result",
      tool_use_id: "call",
      content: "cleared",
    }],
  }]);
});

Deno.test("claudeProvider builds the content of a reply from another provider", async () => {
  let messages: unknown;
  const provider = claudeProvider({
    getEnv: () => "test-key",
    fetch: (_input, init) => {
      messages = JSON.parse(String(init?.body)).messages;
      return Promise.resolve(responseFromChunks([encode([
        frame({ type: "message_start", message: {} }),
        frame({ type: "message_stop" }),
      ].join(""))]));
    },
  });

  for await (
    const _event of provider.stream(
      [{
        role: "assistant",
        content: "Hello.",
        native: { provider: "other", content: [{ type: "private" }] },
      }],
      [],
      undefined,
    )
  ) { /* consume */ }

  assertEquals(messages, [{ role: "assistant", content: "Hello." }]);
});

Deno.test("claudeProvider tells whether a reply is complete, truncated, or refused", async () => {
  const stopOf = async (delta: Record<string, unknown>) =>
    (await collect([encode([
      frame({ type: "message_start", message: {} }),
      frame({ type: "message_delta", delta }),
      frame({ type: "message_stop" }),
    ].join(""))])).at(-1);

  for (
    const delta of [
      {},
      { stop_reason: null },
      { stop_reason: "end_turn" },
      { stop_reason: "stop_sequence" },
      { stop_reason: "tool_use" },
    ]
  ) {
    assertEquals(await stopOf(delta), { tag: "done" });
  }
  assertEquals(await stopOf({ stop_reason: "refusal" }), {
    tag: "done",
    stop: "refused",
  });
  for (
    const reason of ["max_tokens", "model_context_window_exceeded", "new_one"]
  ) {
    assertEquals(await stopOf({ stop_reason: reason }), {
      tag: "done",
      stop: "truncated",
    });
  }
});

Deno.test("claudeProvider reports a reply that is cut inside a tool call", async () => {
  const events = await collect([encode([
    frame({ type: "message_start", message: {} }),
    frame({
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "I will save it." },
    }),
    frame({ type: "content_block_stop", index: 0 }),
    frame({
      type: "content_block_start",
      index: 1,
      content_block: { type: "tool_use", id: "a", name: "save", input: {} },
    }),
    frame({
      type: "content_block_delta",
      index: 1,
      delta: { type: "input_json_delta", partial_json: '{"text":"Buy' },
    }),
    frame({ type: "content_block_stop", index: 1 }),
    frame({ type: "message_delta", delta: { stop_reason: "max_tokens" } }),
    frame({ type: "message_stop" }),
  ].join(""))]);

  assertEquals(events, [
    { tag: "text", content: "I will save it." },
    { tag: "done", stop: "truncated" },
  ]);
});
