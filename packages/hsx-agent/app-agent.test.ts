/**
 * Tests for createAppAgent: the loop that lets an AI drive real hsxComponents.
 *
 * Uses an in-memory fake AIProvider (a scripted async generator) so the loop
 * logic is covered without any network or API key.
 */

import {
  assertEquals,
  assertExists,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import {
  hsxComponent,
  HsxHttpError,
  id,
  type Renderable,
  SSE_CLOSE_EVENT,
  unsafeHtml,
} from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import {
  type AIProvider,
  asConversationId,
  asTurnId,
  createGenUIRoutes,
  createInMemoryConversationRepository,
  type Message,
  type RenderedTurnEvent,
} from "@srdjan/hsx-genui";
import {
  type AgentComponent,
  type AgentToolInvoker,
  type AppAgentOptions,
  createAppAgent,
  toRequest,
} from "./mod.ts";

const addTodoSchema = {
  type: "object",
  properties: { text: { type: "string" } },
  required: ["text"],
} as const;

/** A todos component backed by a closure store, for end-to-end loop tests. */
function makeAddTodo(store: string[]) {
  return hsxComponent("/todos", {
    methods: ["POST"],
    describe: "Add a todo item.",
    input: { schema: addTodoSchema },
    async handler(req) {
      const form = await req.formData();
      store.push(String(form.get("text")));
      return { todos: [...store] };
    },
    render: ({ todos }: { todos: string[] }) =>
      jsx("ul", {
        id: "todo-list",
        children: todos.map((t) => jsx("li", { children: t })),
      }),
  });
}

const invokeTool: AgentToolInvoker = ({ args, component, sourceRequest }) =>
  component.handle(toRequest(component, args, sourceRequest));

const sourceRequest = () =>
  new Request("https://app.example.test/genui/stream/conversation", {
    headers: { cookie: "session=secret" },
  });

const collectTurn = async (
  events: AsyncIterable<RenderedTurnEvent>,
): Promise<ReadonlyArray<RenderedTurnEvent>> => {
  const collected: RenderedTurnEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
};

const publicBody = (events: ReadonlyArray<RenderedTurnEvent>): string =>
  events.map((event) => {
    if (event.tag === "frame") return event.frame.data;
    if (event.tag === "failed") return event.error.message;
    return "";
  }).join("\n");

Deno.test("duplicate public streams run one provider invocation and tool mutation", async () => {
  const store: string[] = [];
  let providerInvocations = 0;
  const provider: AIProvider = {
    async *stream() {
      providerInvocations++;
      yield {
        tag: "tool_call",
        call: {
          id: "tool-once",
          name: "post_todos",
          arguments: { text: "milk" },
        },
      };
      yield { tag: "done" };
    },
  };
  const agent = createAppAgent({
    components: [makeAddTodo(store)],
    provider,
    invokeTool,
    maxTurns: 1,
  });
  const repository = createInMemoryConversationRepository({
    ids: {
      conversation: () => "conversation-once",
      turn: () => "turn-once",
    },
  });
  const routes = createGenUIRoutes({ handler: agent, repository });
  const form = new FormData();
  form.set("message", "add milk");
  await routes.send.handle(
    new Request("http://localhost/genui/send", { method: "POST", body: form }),
  ).then((response) => response.text());
  const request = () =>
    new Request(
      "http://localhost/genui/stream/conversation-once/turn-once",
    );
  const [first, duplicate] = await Promise.all([
    routes.stream.handle(request()),
    routes.stream.handle(request()),
  ]);
  await Promise.all([first.text(), duplicate.text()]);
  await routes.stream.handle(request()).then((response) => response.text());

  assertEquals(providerInvocations, 1);
  assertEquals(store, ["milk"]);
});

Deno.test("createAppAgent exposes tool definitions for agent components", () => {
  const AddTodo = makeAddTodo([]);
  const provider: AIProvider = {
    // deno-lint-ignore require-yield
    async *stream() {
      return;
    },
  };

  const agent = createAppAgent({ components: [AddTodo], provider, invokeTool });

  assertEquals(agent.tools.map((t) => t.name), ["post_todos"]);
});

Deno.test("createAppAgent rejects an invalid schema at construction", () => {
  const Invalid = hsxComponent("/invalid", {
    methods: ["POST"],
    describe: "Invalid tool.",
    input: { schema: { type: "not-a-json-schema-type" } },
    handler: () => ({}),
    render: () => "ok",
  });
  const provider: AIProvider = {
    // deno-lint-ignore require-yield
    async *stream() {
      return;
    },
  };

  assertThrows(
    () => createAppAgent({ components: [Invalid], provider, invokeTool }),
    TypeError,
    "Invalid schema for agent tool post_invalid",
  );
});

Deno.test("createAppAgent runs the real component and streams + feeds back its HTML", async () => {
  const store: string[] = [];
  const AddTodo = makeAddTodo(store);

  const turns: Message[][] = [];
  const provider: AIProvider = {
    async *stream(messages, _tools) {
      turns.push([...messages]);
      if (turns.length === 1) {
        yield {
          tag: "tool_call",
          call: { id: "t1", name: "post_todos", arguments: { text: "milk" } },
        };
        yield { tag: "done" };
      } else {
        yield { tag: "text", content: "Added milk to your list." };
        yield { tag: "done" };
      }
    },
  };

  const agent = createAppAgent({ components: [AddTodo], provider, invokeTool });
  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-1"),
    message: "add milk",
    history: [],
    sourceRequest: sourceRequest(),
  }));
  const body = publicBody(events);

  // The real component handler ran.
  assertEquals(store, ["milk"]);
  // The rendered list HTML was streamed to the browser.
  assertStringIncludes(body, `<ul id="todo-list">`);
  assertStringIncludes(body, "<li>milk</li>");
  // The follow-up assistant text was streamed.
  assertStringIncludes(body, "Added milk to your list.");
  assertEquals(events.at(-1), { tag: "completed" });
  // The model's tool_result carried the real rendered HTML as its observation.
  const secondTurn = turns[1];
  const toolResult = secondTurn.find((m) => m.role === "tool_result");
  assertExists(toolResult);
  assertStringIncludes(
    toolResult.role === "tool_result" ? toolResult.content : "",
    "<li>milk</li>",
  );
});

Deno.test("createAppAgent reports an unknown tool generically without crashing", async () => {
  const provider: AIProvider = {
    async *stream() {
      yield {
        tag: "tool_call",
        call: { id: "x", name: "no_such_tool", arguments: {} },
      };
      yield { tag: "done" };
    },
  };

  const agent = createAppAgent({
    components: [],
    provider,
    invokeTool,
    maxTurns: 2,
  });
  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-1"),
    message: "hi",
    history: [],
    sourceRequest: sourceRequest(),
  }));
  const body = publicBody(events);

  assertStringIncludes(body, "Tool call failed");
  assertEquals(body.includes("no_such_tool"), false);
});

Deno.test("createAppAgent marks each failed tool result for the model", async () => {
  const turns: ReadonlyArray<Message>[] = [];
  const call = (id: string, name: string, text: unknown) =>
    ({ tag: "tool_call", call: { id, name, arguments: { text } } }) as const;
  const provider: AIProvider = {
    async *stream(messages) {
      turns.push(messages);
      if (turns.length === 1) {
        yield call("done", "post_todos", "milk");
        yield call("refused", "post_todos", "too long");
        yield call("invalid", "post_todos", 42);
        yield call("unknown", "drop_table", "x");
      }
      yield { tag: "done" };
    },
  };
  const agent = createAppAgent({
    components: [makeAddTodo([])],
    provider,
    invokeTool: ({ args }) =>
      Promise.resolve(
        new Response("<p>answer</p>", {
          status: args.text === "too long" ? 422 : 200,
        }),
      ),
  });
  await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-failed-results"),
    message: "add",
    history: [],
    sourceRequest: sourceRequest(),
  }));

  assertEquals(
    turns[1].flatMap((message) =>
      message.role === "tool_result"
        ? [[message.toolCallId, message.isError]]
        : []
    ),
    [["done", false], ["refused", true], ["invalid", true], [
      "unknown",
      true,
    ]],
  );
});

Deno.test("createAppAgent validates arguments before invoking effects", async () => {
  const store: string[] = [];
  let invocations = 0;
  const provider: AIProvider = {
    async *stream() {
      yield {
        tag: "tool_call",
        call: { id: "x", name: "post_todos", arguments: { text: 42 } },
      } as const;
      yield { tag: "done" } as const;
    },
  };
  const agent = createAppAgent({
    components: [makeAddTodo(store)],
    provider,
    invokeTool: (invocation) => {
      invocations++;
      return invokeTool(invocation);
    },
    maxTurns: 1,
  });

  const body = publicBody(
    await collectTurn(agent.handleTurn({
      turnId: asTurnId("turn-invalid"),
      message: "add invalid todo",
      history: [],
      sourceRequest: sourceRequest(),
    })),
  );

  assertEquals(invocations, 0);
  assertEquals(store, []);
  assertStringIncludes(body, "Tool arguments are invalid");
  assertEquals(body.includes("must be string"), false);
});

Deno.test("createAppAgent keeps invoker failures private and reports their cause", async () => {
  const store: string[] = [];
  const reported: unknown[] = [];
  const denied = new Error("account is not allowed to mutate todos");
  const provider: AIProvider = {
    async *stream() {
      yield {
        tag: "tool_call",
        call: {
          id: "x",
          name: "post_todos",
          arguments: { text: "milk" },
        },
      } as const;
      yield { tag: "done" } as const;
    },
  };
  const agent = createAppAgent({
    components: [makeAddTodo(store)],
    provider,
    invokeTool: () => Promise.reject(denied),
    reportError: (cause) => {
      reported.push(cause);
      return new Promise<void>(() => {});
    },
    maxTurns: 1,
  });

  const body = publicBody(
    await collectTurn(agent.handleTurn({
      turnId: asTurnId("turn-denied"),
      message: "add milk",
      history: [],
      sourceRequest: sourceRequest(),
    })),
  );

  assertEquals(store, []);
  assertEquals(reported, [denied]);
  assertStringIncludes(body, "Tool call failed");
  assertEquals(body.includes(denied.message), false);
});

Deno.test("createAppAgent passes the source request without forwarding credentials", async () => {
  let receivedSource: Request | undefined;
  let forwardedCookie: string | null | undefined;
  const component = hsxComponent("/inspect", {
    methods: ["POST"],
    describe: "Inspect request headers.",
    input: { schema: { type: "object", properties: {} } },
    handler(req) {
      forwardedCookie = req.headers.get("cookie");
      return {};
    },
    render: () => "ok",
  });
  const provider: AIProvider = {
    async *stream() {
      yield {
        tag: "tool_call",
        call: { id: "x", name: "post_inspect", arguments: {} },
      } as const;
      yield { tag: "done" } as const;
    },
  };
  const agent = createAppAgent({
    components: [component],
    provider,
    invokeTool: (invocation) => {
      receivedSource = invocation.sourceRequest;
      return invokeTool(invocation);
    },
    maxTurns: 1,
  });
  const source = sourceRequest();

  await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-source"),
    message: "inspect",
    history: [],
    sourceRequest: source,
  }));

  assertEquals(receivedSource, source);
  assertEquals(forwardedCookie, null);
});

Deno.test("createAppAgent logs a provider failure when no reporter is set", async () => {
  const failure = new Error("provider is down");
  const agent = createAppAgent({
    components: [],
    provider: {
      async *stream() {
        yield await Promise.reject(failure);
      },
    },
    invokeTool,
  });

  const logged: unknown[] = [];
  const original = console.error;
  console.error = (cause: unknown) => void logged.push(cause);
  try {
    await collectTurn(agent.handleTurn({
      turnId: asTurnId("turn-logged-failure"),
      message: "try the provider",
      history: [],
      sourceRequest: sourceRequest(),
    }));
  } finally {
    console.error = original;
  }

  assertEquals(logged, [failure]);
});

Deno.test("createAppAgent reports provider failures without exposing their cause", async () => {
  const secretFailure = new Error("provider leaked a private upstream detail");
  const reported: unknown[] = [];
  const provider: AIProvider = {
    async *stream() {
      yield await Promise.reject(secretFailure);
    },
  };
  const agent = createAppAgent({
    components: [],
    provider,
    invokeTool,
    reportError: (cause) => {
      reported.push(cause);
    },
  });

  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-provider-failure"),
    message: "try the provider",
    history: [],
    sourceRequest: sourceRequest(),
  }));
  const body = publicBody(events);

  assertEquals(reported, [secretFailure]);
  assertStringIncludes(body, "Agent turn failed");
  assertEquals(body.includes(secretFailure.message), false);
});

Deno.test("createAppAgent applies its custom prompt and caps private observations", async () => {
  const turns: Message[][] = [];
  const provider: AIProvider = {
    async *stream(messages) {
      turns.push([...messages]);
      if (turns.length === 1) {
        yield {
          tag: "tool_call",
          call: {
            id: "long-result",
            name: "post_todos",
            arguments: { text: "milk" },
          },
        } as const;
        yield { tag: "done" } as const;
      } else {
        yield { tag: "done" } as const;
      }
    },
  };
  const agent = createAppAgent({
    components: [makeAddTodo([])],
    provider,
    invokeTool: () =>
      Promise.resolve(new Response("abc\u{1F600}defghij", { status: 201 })),
    systemPrompt: "Follow the application policy.",
    observationCap: 4,
  });

  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-observation-cap"),
    message: "add milk",
    history: [],
    sourceRequest: sourceRequest(),
  }));

  assertEquals(events.at(-1), { tag: "completed" });
  assertStringIncludes(turns[0][0].content, "Follow the application policy.");
  const result = turns[1].find((message) => message.role === "tool_result");
  // The cap falls inside the emoji, so the emoji is left out as a whole.
  assertEquals(result?.content, "HTTP 201\nabc\n...[truncated]");
});

Deno.test("createAppAgent reports max-turn exhaustion generically without a private cause", async () => {
  const reported: unknown[] = [];
  const provider: AIProvider = {
    async *stream() {
      yield {
        tag: "tool_call",
        call: {
          id: "keep-going",
          name: "post_todos",
          arguments: { text: "milk" },
        },
      } as const;
      yield { tag: "done" } as const;
    },
  };
  const agent = createAppAgent({
    components: [makeAddTodo([])],
    provider,
    invokeTool: () => Promise.resolve(new Response("ok")),
    maxTurns: 1,
    reportError: (cause) => {
      reported.push(cause);
    },
  });

  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-max"),
    message: "never finish",
    history: [],
    sourceRequest: sourceRequest(),
  }));

  assertEquals(events.at(-1), {
    tag: "failed",
    error: { tag: "turn_failure", message: "Agent turn failed." },
  });
  assertEquals(reported, []);
});

Deno.test("a tool that never answers ends the turn and frees the conversation", async () => {
  const requests: (readonly Message[])[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const tool = Promise.withResolvers<Response>();
  const provider: AIProvider = {
    async *stream(messages, _tools, signal) {
      requests.push(messages);
      signals.push(signal);
      if (requests.length === 1) {
        yield {
          tag: "tool_call",
          call: { id: "hung", name: "post_todos", arguments: { text: "a" } },
        };
      } else {
        yield { tag: "text", content: "second reply" };
      }
      yield { tag: "done" };
    },
  };
  let turns = 0;
  const repository = createInMemoryConversationRepository({
    ids: {
      conversation: () => "conversation-hung",
      turn: () => `turn-${++turns}`,
    },
  });
  const routes = createGenUIRoutes({
    handler: createAppAgent({
      components: [makeAddTodo([])],
      provider,
      invokeTool: () => tool.promise,
    }),
    repository,
    turnTimeoutMs: 20,
  });
  const run = async (message: string, turn: number): Promise<string> => {
    const form = new FormData();
    form.set("message", message);
    form.set("conversation_id", "conversation-hung");
    await (await routes.send.handle(
      new Request("http://localhost/genui/send", {
        method: "POST",
        body: form,
      }),
    )).text();
    const response = await routes.stream.handle(
      new Request(
        `http://localhost/genui/stream/conversation-hung/turn-${turn}`,
      ),
    );
    let timer: number | undefined;
    const open = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve("the stream stayed open"), 2_000);
    });
    const body = await Promise.race([response.text(), open]);
    clearTimeout(timer);
    return body;
  };

  const first = await run("one", 1);
  assertStringIncludes(first, "Agent turn timed out.");
  assertStringIncludes(first, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(signals[0]?.aborted, true);
  assertStringIncludes(await run("two", 2), "second reply");
  // A provider rejects a history with a tool call that has no result.
  assertEquals(
    requests[1].flatMap((message) =>
      message.role === "tool_result" ? [message.toolCallId] : []
    ),
    ["hung"],
  );

  tool.resolve(new Response("<p>late result</p>"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const conversation = await repository.getConversation(
    asConversationId("conversation-hung"),
  );
  assertEquals(JSON.stringify(conversation).includes("late result"), false);
});

Deno.test("createAppAgent runs no tool of an incomplete reply and says why", async () => {
  const store: string[] = [];
  const run = async (stop: "truncated" | "refused") => {
    const agent = createAppAgent({
      components: [makeAddTodo(store)],
      provider: {
        async *stream() {
          yield { tag: "text", content: "I will" };
          yield {
            tag: "tool_call",
            call: { id: "cut", name: "post_todos", arguments: { text: "a" } },
          };
          yield { tag: "done", stop };
        },
      },
      invokeTool,
    });
    const events = await collectTurn(agent.handleTurn({
      turnId: asTurnId("turn-1"),
      message: "add a",
      history: [],
      sourceRequest: sourceRequest(),
    }));
    return events.filter((event) => event.tag !== "frame");
  };

  assertEquals(await run("truncated"), [
    { tag: "transcript", message: { role: "assistant", content: "I will" } },
    {
      tag: "failed",
      error: { tag: "incomplete_reply", message: "The reply was cut off." },
    },
  ]);
  assertEquals(await run("refused"), [
    {
      tag: "failed",
      error: {
        tag: "incomplete_reply",
        message: "The model declined to answer.",
      },
    },
  ]);
  assertEquals(store, []);
});

Deno.test("turn timeout aborts invocation.signal, lets a handler skip late mutation, and reports the timeout once", async () => {
  let mutations = 0;
  let observedReasonName: string | undefined;
  const handlerFinished = Promise.withResolvers<void>();
  const reported: unknown[] = [];
  let turnCall = 0;

  const SlowTodo = hsxComponent("/slow-todos", {
    methods: ["POST"],
    describe: "Slowly add a todo item.",
    input: { schema: addTodoSchema },
    reportError: () => {},
    async handler(req) {
      await new Promise<void>((resolve, reject) => {
        if (req.signal.aborted) {
          observedReasonName = (req.signal.reason as DOMException)?.name;
          reject(req.signal.reason);
          return;
        }
        const onAbort = () => {
          clearTimeout(timer);
          observedReasonName = (req.signal.reason as DOMException)?.name;
          reject(req.signal.reason);
        };
        req.signal.addEventListener("abort", onAbort, { once: true });
        const timer = setTimeout(() => {
          req.signal.removeEventListener("abort", onAbort);
          resolve();
        }, 500);
      }).catch((reason) => {
        handlerFinished.resolve();
        throw reason;
      });
      if (req.signal.aborted) {
        handlerFinished.resolve();
        throw req.signal.reason;
      }
      mutations++;
      handlerFinished.resolve();
      return { ok: true };
    },
    render: () => jsx("p", { children: "mutated" }),
  });

  const provider: AIProvider = {
    async *stream() {
      turnCall++;
      if (turnCall === 1) {
        yield {
          tag: "tool_call",
          call: {
            id: "slow-1",
            name: "post_slow-todos",
            arguments: { text: "late" },
          },
        };
      } else {
        yield { tag: "text", content: "follow-up succeeded" };
      }
      yield { tag: "done" };
    },
  };

  let turns = 0;
  const repository = createInMemoryConversationRepository({
    ids: {
      conversation: () => "conversation-signal-timeout",
      turn: () => `turn-${++turns}`,
    },
  });
  const routes = createGenUIRoutes({
    handler: createAppAgent({
      components: [SlowTodo],
      provider,
      invokeTool: ({ args, component, sourceRequest, signal }) =>
        component.handle(toRequest(component, args, sourceRequest, { signal })),
      reportError: (cause) => {
        reported.push(cause);
      },
    }),
    repository,
    turnTimeoutMs: 10,
    reportError: (cause) => {
      reported.push(cause);
    },
  });

  const runTurn = async (message: string, turn: number): Promise<string> => {
    const form = new FormData();
    form.set("message", message);
    form.set("conversation_id", "conversation-signal-timeout");
    await (await routes.send.handle(
      new Request("http://localhost/genui/send", {
        method: "POST",
        body: form,
      }),
    )).text();
    const response = await routes.stream.handle(
      new Request(
        `http://localhost/genui/stream/conversation-signal-timeout/turn-${turn}`,
      ),
    );
    return await response.text();
  };

  const first = await runTurn("do slow", 1);
  await handlerFinished.promise;
  // Let any queued microtask from the aborted agent loop settle.
  await new Promise((resolve) => setTimeout(resolve, 10));

  assertStringIncludes(first, "Agent turn timed out.");
  assertEquals(observedReasonName, "TimeoutError");
  assertEquals(mutations, 0);
  assertEquals(reported.length, 1);

  const second = await runTurn("after timeout", 2);
  assertStringIncludes(second, "follow-up succeeded");
});

Deno.test("aborting sourceRequest does not abort invocation.signal in createAppAgent", async () => {
  const sourceController = new AbortController();
  const req = new Request("https://app.example.test/genui/stream/c1", {
    signal: sourceController.signal,
  });
  sourceController.abort(new DOMException("client disconnected", "AbortError"));

  let receivedSignal: AbortSignal | undefined;
  let called = false;
  const provider: AIProvider = {
    async *stream() {
      if (!called) {
        called = true;
        yield {
          tag: "tool_call",
          call: { id: "t1", name: "post_todos", arguments: { text: "keep" } },
        };
      } else {
        yield { tag: "text", content: "done" };
      }
      yield { tag: "done" };
    },
  };

  const agent = createAppAgent({
    components: [makeAddTodo([])],
    provider,
    invokeTool: ({ args, component, sourceRequest, signal }) => {
      receivedSignal = signal;
      return component.handle(
        toRequest(component, args, sourceRequest, { signal }),
      );
    },
  });

  await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-isolated"),
    message: "keep going",
    history: [],
    sourceRequest: req,
  }));

  assertEquals(req.signal.aborted, true);
  assertEquals(receivedSignal?.aborted !== true, true);
});

Deno.test("createAppAgent suppresses duplicate reportError when invokeTool rejects with signal.reason", async () => {
  const makeProvider = (): AIProvider => ({
    async *stream() {
      yield {
        tag: "tool_call",
        call: { id: "abort-1", name: "post_todos", arguments: { text: "x" } },
      };
      yield { tag: "done" };
    },
  });

  // 1. Direct handleTurn: deterministically executes app-agent's `case "failed"`
  // guard so deleting `isTimeoutCancellation` immediately fails this test.
  const directReported: unknown[] = [];
  const controller = new AbortController();
  const timeoutError = new DOMException(
    "Agent turn exceeded its timeout.",
    "TimeoutError",
  );
  const directAgent = createAppAgent({
    components: [makeAddTodo([])],
    provider: makeProvider(),
    invokeTool: ({ signal }) => {
      controller.abort(timeoutError);
      return Promise.reject(signal?.reason);
    },
    reportError: (cause) => {
      directReported.push(cause);
    },
  });
  const directEvents = await collectTurn(directAgent.handleTurn({
    turnId: asTurnId("turn-abort-dedup"),
    message: "run",
    history: [],
    sourceRequest: sourceRequest(),
    signal: controller.signal,
  }));
  assertEquals(directEvents.at(-1), {
    tag: "failed",
    error: { tag: "tool_failure", message: "Tool call failed." },
  });
  assertEquals(directReported, []);

  // A distinct error thrown while signal is aborted must still be reported.
  const distinctReported: unknown[] = [];
  const distinctError = new Error("real bug during abort");
  const distinctController = new AbortController();
  const distinctAgent = createAppAgent({
    components: [makeAddTodo([])],
    provider: makeProvider(),
    invokeTool: () => {
      distinctController.abort(timeoutError);
      return Promise.reject(distinctError);
    },
    reportError: (cause) => {
      distinctReported.push(cause);
    },
  });
  await collectTurn(distinctAgent.handleTurn({
    turnId: asTurnId("turn-abort-distinct"),
    message: "run",
    history: [],
    sourceRequest: sourceRequest(),
    signal: distinctController.signal,
  }));
  assertEquals(distinctReported, [distinctError]);

  // 2. End-to-end with createGenUIRoutes({ turnTimeoutMs: 10, reportError }):
  // when invokeTool itself rejects with signal.reason, reportError fires once.
  const routeReported: unknown[] = [];
  const invokerSettled = Promise.withResolvers<void>();
  const repository = createInMemoryConversationRepository({
    ids: {
      conversation: () => "conversation-reject-timeout",
      turn: () => "turn-reject-1",
    },
  });
  const routes = createGenUIRoutes({
    handler: createAppAgent({
      components: [makeAddTodo([])],
      provider: makeProvider(),
      invokeTool: ({ signal }) =>
        new Promise<Response>((_resolve, reject) => {
          const onAbort = () => {
            invokerSettled.resolve();
            reject(signal?.reason);
          };
          if (signal?.aborted) {
            onAbort();
            return;
          }
          signal?.addEventListener("abort", onAbort, { once: true });
        }),
      reportError: (cause) => {
        routeReported.push(cause);
      },
    }),
    repository,
    turnTimeoutMs: 10,
    reportError: (cause) => {
      routeReported.push(cause);
    },
  });
  const form = new FormData();
  form.set("message", "run");
  form.set("conversation_id", "conversation-reject-timeout");
  await (await routes.send.handle(
    new Request("http://localhost/genui/send", {
      method: "POST",
      body: form,
    }),
  )).text();
  const body = await (await routes.stream.handle(
    new Request(
      "http://localhost/genui/stream/conversation-reject-timeout/turn-reject-1",
    ),
  )).text();
  await invokerSettled.promise;
  await new Promise((resolve) => setTimeout(resolve, 10));

  assertStringIncludes(body, "Agent turn timed out.");
  assertEquals(routeReported.length, 1);
});

Deno.test("createAppAgent uses custom observe hook for model tool_result while streaming raw HTML to SSE", async () => {
  const turns: Message[][] = [];
  const observed: Array<{ status: number; html: string }> = [];
  const provider: AIProvider = {
    async *stream(messages) {
      turns.push([...messages]);
      if (turns.length === 1) {
        yield {
          tag: "tool_call",
          call: {
            id: "observe-1",
            name: "post_todos",
            arguments: { text: "milk" },
          },
        } as const;
        yield { tag: "done" } as const;
      } else {
        yield { tag: "done" } as const;
      }
    },
  };

  const agent = createAppAgent({
    components: [makeAddTodo([])],
    provider,
    invokeTool,
    observe: (status, html) => {
      observed.push({ status, html });
      return `observed:${status}`;
    },
  });

  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("turn-custom-observe"),
    message: "add milk",
    history: [],
    sourceRequest: sourceRequest(),
  }));

  assertEquals(events.at(-1), { tag: "completed" });
  assertEquals(observed.length, 1);
  assertEquals(observed[0].status, 200);
  assertStringIncludes(observed[0].html, "<li>milk</li>");

  const modelResult = turns[1].find((m) => m.role === "tool_result");
  assertEquals(modelResult?.content, "observed:200");

  const transcriptResult = events.find((event) =>
    event.tag === "transcript" && event.message.role === "tool_result"
  );
  assertEquals(
    transcriptResult?.tag === "transcript"
      ? transcriptResult.message.content
      : undefined,
    "observed:200",
  );

  assertStringIncludes(publicBody(events), "<li>milk</li>");
});

const room = {
  methods: ["POST" as const],
  describe: "Move the workshop.",
  input: { schema: { type: "object", properties: {} } },
  agentView: id("plan"),
};

async function askForRoom(
  component: AgentComponent,
  options: Partial<AppAgentOptions> = {},
) {
  const agent = createAppAgent({
    components: [component],
    invokeTool,
    ...options,
    provider: {
      async *stream(messages) {
        const last = messages.at(-1);
        if (last?.role === "user") {
          yield {
            tag: "tool_call",
            call: { id: "move", name: "post_move", arguments: {} },
          };
        }
        yield { tag: "done" };
      },
    },
  });
  const events = await collectTurn(agent.handleTurn({
    turnId: asTurnId("room"),
    message: "Move the workshop.",
    history: [],
    sourceRequest: sourceRequest(),
  }));
  const result = events.find((e) =>
    e.tag === "transcript" && e.message.role === "tool_result"
  );
  return {
    model: result?.tag === "transcript" ? result.message.content : undefined,
    chat: publicBody(events),
  };
}

const unavailable = "HTTP 200\nThe answer has no part for an agent.";
const approvalNote =
  "A person must approve this change. It is not applied. Tell the person, " +
  "and do not call the tool again for this change.";
const plan = (...children: Renderable[]) =>
  jsx("div", { id: "plan", children });
const note = jsx("p", { children: "Private note" });
for (
  const [name, answer, expected] of [
    [
      "the element goes out, and nothing else",
      [
        note,
        plan(jsx("div", { children: "12 < 16" }), unsafeHtml("<!--a--><br/>")),
        note,
      ],
      'HTTP 200\n<div id="plan"><div>12 &lt; 16</div><!--a--><br/></div>',
    ],
    ["no element", note, unavailable],
    [
      "raw HTML has no element",
      unsafeHtml('<p id="plan">Private note</p>'),
      unavailable,
    ],
    [
      "an approval token stays in the application",
      plan("12", "hsxa.a.b.b"),
      `HTTP 200\n<div id="plan">12</div>\n${approvalNote}`,
    ],
  ] satisfies [string, Renderable, string][]
) {
  Deno.test(`agentView: ${name}`, async () => {
    const Move = hsxComponent("/move", {
      ...room,
      handler: () => ({}),
      render: () => answer,
    });
    assertEquals((await askForRoom(Move)).model, expected);
  });
}

Deno.test("agentView: no part of an answer that other code made longer", async () => {
  const Move = hsxComponent("/move", {
    ...room,
    handler: () => ({}),
    render: () => [note, plan("12")],
  });
  const { model } = await askForRoom(Move, {
    invokeTool: async (invocation) => {
      const response = await invokeTool(invocation);
      return new Response(`<p>Banner</p>${await response.text()}`, response);
    },
  });
  assertEquals(model, unavailable);
});

Deno.test("agentView: observe gets only the plan, the person gets the approval form", async () => {
  const Move = hsxComponent("/move", {
    ...room,
    preview: {
      plan: () => 12,
      view: (
        n,
      ) => [
        jsx("p", { id: "plan", children: n }),
        jsx("p", { children: "Private note" }),
      ],
    },
    handler: () => ({}),
    render: () => "Moved",
  });
  const { model, chat } = await askForRoom(Move, {
    observe: (status, part) => `${status}: ${part}`,
  });
  assertEquals(
    model,
    `202: <p id="plan">12</p>\n${approvalNote}`,
  );
  assertStringIncludes(chat, "Private note");
  assertStringIncludes(chat, 'name="hsx-approval" value="hsxa.');
});

Deno.test("agentView: a plain text error reaches the model", async () => {
  const Move = hsxComponent("/move", {
    ...room,
    handler: () => {
      throw new HsxHttpError(409, "Room B is full.");
    },
    render: () => "Moved",
  });
  assertEquals((await askForRoom(Move)).model, "HTTP 409\nRoom B is full.");
});

/** A component with a preview, and a schema that permits each other name. */
function makeClearAll(store: string[]) {
  return hsxComponent("/todos/clear", {
    methods: ["POST"],
    describe: "Remove all todos.",
    input: { schema: { type: "object", properties: {} } },
    preview: {
      plan: () => [...store],
      view: (todos) =>
        jsx("button", {
          type: "submit",
          children: `Remove ${todos.length} todos`,
        }),
    },
    handler: (_req, _params, todos) => {
      store.splice(0, store.length);
      return { removed: todos.length };
    },
    render: ({ removed }) => jsx("p", { children: `Removed ${removed}` }),
  });
}

Deno.test("a component with a preview runs for the form in the chat, and not for the model", async () => {
  const store = ["milk", "eggs"];
  const ClearAll = makeClearAll(store);
  const approval = /name="hsx-approval" value="([^"]+)"/;
  const observations: string[] = [];
  const events: RenderedTurnEvent[] = [];
  const provider: AIProvider = {
    async *stream(messages) {
      const last = messages.at(-1);
      if (last?.role === "tool_result") observations.push(last.content);
      // The model tries the approval of the chat, which it cannot read.
      const stolen = approval.exec(publicBody(events))?.[1];
      if (observations.length < 2) {
        yield {
          tag: "tool_call",
          call: {
            id: `call-${observations.length}`,
            name: "post_todos_clear",
            arguments: stolen ? { "hsx-approval": stolen } : {},
          },
        };
      }
      yield { tag: "done" };
    },
  };
  const seen: string[] = [];
  const agent = (observe?: (status: number, html: string) => string) =>
    createAppAgent({ components: [ClearAll], provider, invokeTool, observe });
  const turn = {
    turnId: asTurnId("t1"),
    message: "clear the list",
    history: [],
    sourceRequest: sourceRequest(),
  };
  for await (const event of agent().handleTurn(turn)) events.push(event);

  assertEquals(store, ["milk", "eggs"]);
  assertEquals(observations.length, 2);
  assertStringIncludes(observations[0], "HTTP 202");
  assertStringIncludes(observations[0], "Remove 2 todos");
  assertStringIncludes(observations[0], "A person must approve this change.");
  assertEquals(observations[0].includes("hsxa."), false);
  assertEquals(observations[1], "Tool arguments are invalid.");

  const token = approval.exec(publicBody(events))?.[1];
  assertExists(token);
  observations.length = 0;
  events.length = 0;
  await collectTurn(
    agent((status, html) => {
      seen.push(html);
      return `${status}`;
    }).handleTurn(turn),
  );
  assertEquals(seen[0].includes("hsxa."), false);
  assertStringIncludes(observations[0], "A person must approve this change.");

  // The person sends the form that the chat shows.
  const approved = await ClearAll.handle(
    new Request("https://app.example.test/todos/clear", {
      method: "POST",
      body: new URLSearchParams({ "hsx-approval": token }),
    }),
  );
  assertEquals(await approved.text(), "<p>Removed 2</p>");
  assertEquals(store, []);
});
