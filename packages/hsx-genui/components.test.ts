import {
  assertEquals,
  assertExists,
  assertRejects,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { SSE_CLOSE_EVENT } from "@srdjan/hsx";
import { createCatalog } from "@srdjan/hsx-widgets";
import {
  asConversationId,
  asTurnId,
  type ConversationRepository,
  createGenUIHandler,
  createInMemoryConversationRepository,
} from "./mod.ts";
import {
  createGenUIRoutes,
  type GenUIChatOptions,
  GenUIConversationField,
} from "./components.tsx";
import type { GenUIHandler } from "./handler.ts";
import type { AIProvider, Message } from "./provider.ts";
import { renderHtml } from "@srdjan/hsx/core";

const createRepository = () => {
  let conversation = 0;
  let turn = 0;
  return createInMemoryConversationRepository({
    clock: () => 1_000,
    ids: {
      conversation: () => `conversation-${++conversation}`,
      turn: () => `turn-${++turn}`,
    },
  });
};

const completeHandler = (): GenUIHandler => ({
  tools: [],
  async *handleTurn() {
    yield { tag: "completed" };
  },
});

const send = async (
  route: ReturnType<typeof createGenUIRoutes>["send"],
  message: string,
  conversationId?: string,
): Promise<{ readonly response: Response; readonly html: string }> => {
  const body = new FormData();
  body.set("message", message);
  if (conversationId) body.set("conversation_id", conversationId);
  const response = await route.handle(
    new Request("http://localhost/genui/send", { method: "POST", body }),
  );
  return { response, html: await response.text() };
};

const streamIds = (
  html: string,
): { conversationId: string; turnId: string } => {
  const match = html.match(/\/genui\/stream\/([^/"']+)\/([^/"']+)/);
  assertExists(match);
  return { conversationId: match[1], turnId: match[2] };
};

const streamRequest = (
  conversationId: string,
  turnId: string,
  lastEventId?: string,
): Request =>
  new Request(
    `http://localhost/genui/stream/${conversationId}/${turnId}`,
    { headers: lastEventId ? { "last-event-id": lastEventId } : undefined },
  );

const stop = (
  routes: ReturnType<typeof createGenUIRoutes>,
  { conversationId, turnId }: ReturnType<typeof streamIds>,
  headers?: Record<string, string>,
) =>
  routes.send.handle(
    new Request("http://localhost/genui/send", {
      method: "POST",
      body: new URLSearchParams({ stop_turn: `${conversationId}/${turnId}` }),
      headers,
    }),
  );

const assertStopReplaced = (html: string, body: string) => {
  const control = html.match(
    /id="([^"]+)"[^>]*>\s*<button ([^>]*)>Stop<\/button>/,
  );
  assertExists(control);
  // The button uses the route that each chat application already has.
  assertStringIncludes(control[2], 'hx-post="/genui/send"');
  const { conversationId, turnId } = streamIds(html);
  assertStringIncludes(control[2], `${conversationId}/${turnId}`);
  assertStringIncludes(html, "data-hsx-sse-resume");
  assertStringIncludes(body, `id="${control[1]}"`);
  assertStringIncludes(body, 'hx-swap-oob="innerMorph"');
  assertStringIncludes(body, 'tabindex="-1"');
  assertStringIncludes(body, "autofocus");
};

Deno.test("send rejects empty input with 400", async () => {
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
  });
  const result = await send(routes.send, "   ");
  assertEquals(result.response.status, 400);

  const upload = new FormData();
  upload.set("message", new File(["hello"], "message.txt"));
  const response = await routes.send.handle(
    new Request("http://localhost/genui/send", {
      method: "POST",
      body: upload,
    }),
  );
  assertEquals(response.status, 400);
  assertStringIncludes(await response.text(), "Message is required.");
});

// A send runs tools with the visitor's request, so another site must not be able
// to submit one for them.
Deno.test("send accepts only same-origin and allow-listed browser requests", async () => {
  let turns = 0;
  const partner = "https://partner.example";
  const routes = createGenUIRoutes({
    handler: {
      tools: [],
      async *handleTurn() {
        turns++;
        yield { tag: "completed" };
      },
    },
    repository: createRepository(),
    allowedOrigins: [partner],
  });
  const status = async (headers: Record<string, string>): Promise<number> => {
    const body = new FormData();
    body.set("message", "hello");
    const response = await routes.send.handle(
      new Request("http://localhost/genui/send", {
        method: "POST",
        body,
        headers,
      }),
    );
    await response.text();
    return response.status;
  };
  const evil = "https://evil.example";

  assertEquals(
    await status({ origin: evil, "sec-fetch-site": "cross-site" }),
    403,
  );
  assertEquals(await status({ "sec-fetch-site": "same-site" }), 403);
  assertEquals(await status({ origin: evil }), 403);
  assertEquals(await status({ origin: "null" }), 403);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(turns, 0);

  assertEquals(await status({}), 200);
  assertEquals(await status({ origin: "http://localhost" }), 200);
  // A TLS proxy changes the scheme and the port that the application sees.
  for (const origin of ["https://localhost", "https://localhost:8443"]) {
    assertEquals(
      await status({ origin, "sec-fetch-site": "same-origin" }),
      200,
    );
  }
  assertEquals(
    await status({ origin: partner, "sec-fetch-site": "cross-site" }),
    200,
  );
});

// A rebound DNS name reaches a local server with a Host and an Origin that agree,
// so an equal origin is proof only for a host that DNS cannot change.
Deno.test("send accepts an equal origin only on loopback, with an owner, or from the list", async () => {
  let turns = 0;
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      turns++;
      yield { tag: "completed" };
    },
  };
  const status = async (
    origin: string,
    headers: Record<string, string>,
    options: Partial<GenUIChatOptions> = {},
  ): Promise<number> => {
    const body = new FormData();
    body.set("message", "hello");
    const response = await createGenUIRoutes({
      handler,
      repository: createRepository(),
      ...options,
    }).send.handle(
      new Request(`${origin}/genui/send`, { method: "POST", body, headers }),
    );
    await response.text();
    return response.status;
  };
  const rebound = "http://rebound.example:8000";

  assertEquals(await status(rebound, { origin: rebound }), 403);
  assertEquals(
    await status(rebound, { origin: rebound, "sec-fetch-site": "same-origin" }),
    403,
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(turns, 0);

  assertEquals(
    await status("http://127.0.0.1:8000", { origin: "http://127.0.0.1:8000" }),
    200,
  );
  assertEquals(
    await status("http://[::1]:8000", { origin: "http://[::1]:8000" }),
    200,
  );
  assertEquals(
    await status("http://app.localhost", { origin: "http://app.localhost" }),
    200,
  );
  assertEquals(
    await status(rebound, { origin: rebound }, { allowedOrigins: [rebound] }),
    200,
  );
  assertEquals(
    await status(rebound, { origin: rebound }, { owner: () => "ada" }),
    200,
  );
  assertEquals(await status(rebound, {}), 200);
});

Deno.test("two sends retain one conversation and render one placeholder per turn", async () => {
  const repository = createRepository();
  const routes = createGenUIRoutes({ handler: completeHandler(), repository });
  const first = await send(routes.send, "one");
  const firstIds = streamIds(first.html);
  const second = await send(routes.send, "two", firstIds.conversationId);
  const secondIds = streamIds(second.html);

  assertEquals(secondIds.conversationId, firstIds.conversationId);
  assertEquals(first.html.match(/genui-assistant-placeholder/g)?.length, 1);
  assertEquals(second.html.match(/genui-assistant-placeholder/g)?.length, 1);
  assertStringIncludes(first.html, 'name="conversation_id"');
  assertStringIncludes(first.html, 'hx-swap-oob="outerHTML"');
  const conversation = await repository.getConversation(
    asConversationId(firstIds.conversationId),
  );
  assertEquals(conversation?.messages, [
    { role: "user", content: "one" },
    { role: "user", content: "two" },
  ]);
  assertEquals(conversation?.turns.length, 2);
});

Deno.test("send tells the user when the earlier conversation has ended", async () => {
  const notice = "The earlier conversation has ended. This is a new one.";
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
  });

  const first = await send(routes.send, "one");
  const second = await send(
    routes.send,
    "two",
    streamIds(first.html).conversationId,
  );
  const expired = await send(routes.send, "three", "conversation-expired");

  assertEquals(first.html.includes(notice), false);
  assertEquals(second.html.includes(notice), false);
  assertStringIncludes(expired.html, notice);
});

Deno.test("queued turns execute even when no earlier stream is requested", async () => {
  const calls: string[] = [];
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn({ message }) {
      calls.push(message);
      yield {
        tag: "transcript",
        message: { role: "assistant", content: `answer-${message}` },
      };
      yield { tag: "completed" };
    },
  };
  const repository = createRepository();
  const routes = createGenUIRoutes({ handler, repository });
  const first = streamIds((await send(routes.send, "one")).html);
  const second = streamIds(
    (await send(routes.send, "two", first.conversationId)).html,
  );

  const secondBody = await routes.stream.handle(
    streamRequest(second.conversationId, second.turnId),
  ).then((response) => response.text());

  assertEquals(calls, ["one", "two"]);
  assertStringIncludes(secondBody, SSE_CLOSE_EVENT);
  assertEquals(
    (await repository.getConversation(asConversationId(first.conversationId)))
      ?.turns.map((turn) => turn.state.tag),
    ["completed", "completed"],
  );
});

Deno.test("only the send request supplies turn execution context", async () => {
  let releaseClaim: (() => void) | undefined;
  const claimGate = new Promise<void>((resolve) => releaseClaim = resolve);
  const inner = createRepository();
  const repository: ConversationRepository = {
    ...inner,
    async claimTurn(conversationId, turnId) {
      await claimGate;
      return await inner.claimTurn(conversationId, turnId);
    },
  };
  let sourceMethod = "";
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn({ sourceRequest }) {
      sourceMethod = sourceRequest.method;
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({ handler, repository });
  const ids = streamIds((await send(routes.send, "run")).html);
  const streamed = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );

  releaseClaim?.();
  await streamed.text();

  assertEquals(sourceMethod, "POST");
});

Deno.test("a transient claim failure retries without stranding the turn", async () => {
  const claimFailure = new Error("temporary claim outage");
  const reported: unknown[] = [];
  let claimAttempts = 0;
  let handlerCalls = 0;
  const inner = createRepository();
  const repository: ConversationRepository = {
    ...inner,
    claimTurn(conversationId, turnId) {
      claimAttempts++;
      if (claimAttempts === 1) return Promise.reject(claimFailure);
      return inner.claimTurn(conversationId, turnId);
    },
  };
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      handlerCalls++;
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({
    handler,
    repository,
    claimRetry: { wait: () => Promise.resolve() },
    reportError(cause) {
      reported.push(cause);
    },
  });
  const ids = streamIds((await send(routes.send, "run")).html);

  const body = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  assertEquals(claimAttempts, 2);
  assertEquals(handlerCalls, 1);
  assertEquals(reported, [claimFailure]);
  assertStringIncludes(body, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(
    (await inner.getTurn(
      asConversationId(ids.conversationId),
      asTurnId(ids.turnId),
    ))?.turn.state.tag,
    "completed",
  );
});

Deno.test("an ambiguous successful claim recovers without duplicate execution", async () => {
  const responseFailure = new Error("claim response lost");
  let claimAttempts = 0;
  let handlerCalls = 0;
  const inner = createRepository();
  const repository: ConversationRepository = {
    ...inner,
    async claimTurn(conversationId, turnId) {
      claimAttempts++;
      const claim = await inner.claimTurn(conversationId, turnId);
      if (claimAttempts === 1) throw responseFailure;
      return claim;
    },
  };
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      handlerCalls++;
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({
    handler,
    repository,
    claimRetry: { wait: () => Promise.resolve() },
  });
  const ids = streamIds((await send(routes.send, "run")).html);

  await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  assertEquals(claimAttempts, 2);
  assertEquals(handlerCalls, 1);
});

Deno.test("exhausted claim retries fail the pending turn and close readers", async () => {
  const claimFailure = new Error("repository unavailable");
  let claimAttempts = 0;
  let handlerCalls = 0;
  const inner = createRepository();
  const repository: ConversationRepository = {
    ...inner,
    claimTurn() {
      claimAttempts++;
      return Promise.reject(claimFailure);
    },
  };
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      handlerCalls++;
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({
    handler,
    repository,
    claimRetry: { maxAttempts: 2, wait: () => Promise.resolve() },
  });
  const ids = streamIds((await send(routes.send, "run")).html);

  const body = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  assertEquals(claimAttempts, 2);
  assertEquals(handlerCalls, 0);
  assertStringIncludes(body, "Agent turn failed.");
  assertStringIncludes(body, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(
    (await inner.getTurn(
      asConversationId(ids.conversationId),
      asTurnId(ids.turnId),
    ))?.turn.state.tag,
    "failed",
  );
});

Deno.test("claim retry limits are validated at route construction", () => {
  for (const maxAttempts of [0, 11, 1.5]) {
    assertThrows(
      () =>
        createGenUIRoutes({
          handler: completeHandler(),
          repository: createRepository(),
          claimRetry: { maxAttempts },
        }),
      TypeError,
      "between 1 and 10",
    );
  }
});

Deno.test("duplicate concurrent and sequential streams execute one provider turn and mutation", async () => {
  let providerTurns = 0;
  let mutations = 0;
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      providerTurns++;
      mutations++;
      yield {
        tag: "transcript",
        message: {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "tool-1", name: "mutate", arguments: { n: 1 } }],
        },
      };
      yield {
        tag: "transcript",
        message: { role: "tool_result", toolCallId: "tool-1", content: "ok" },
      };
      yield { tag: "frame", frame: { event: "message", data: "done" } };
      yield { tag: "completed" };
    },
  };
  const repository = createRepository();
  const routes = createGenUIRoutes({ handler, repository });
  const sent = await send(routes.send, "mutate");
  const ids = streamIds(sent.html);
  const [first, duplicate] = await Promise.all([
    routes.stream.handle(streamRequest(ids.conversationId, ids.turnId)),
    routes.stream.handle(streamRequest(ids.conversationId, ids.turnId)),
  ]);
  const [firstBody, duplicateBody] = await Promise.all([
    first.text(),
    duplicate.text(),
  ]);
  const replay = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  assertEquals(providerTurns, 1);
  assertEquals(mutations, 1);
  assertStringIncludes(firstBody, "done");
  assertStringIncludes(firstBody, `id: ${ids.turnId}:1`);
  assertStringIncludes(firstBody, `id: ${ids.turnId}:2`);
  assertStringIncludes(duplicateBody, "done");
  assertStringIncludes(replay, `event: ${SSE_CLOSE_EVENT}`);
  const lookup = await repository.getTurn(
    asConversationId(ids.conversationId),
    asTurnId(ids.turnId),
  );
  assertEquals(lookup?.conversation.messages, [
    { role: "user", content: "mutate" },
    {
      role: "assistant",
      content: "",
      toolCalls: [{ id: "tool-1", name: "mutate", arguments: { n: 1 } }],
    },
    { role: "tool_result", toolCallId: "tool-1", content: "ok" },
  ]);
});

Deno.test("overlapping streams execute in conversation order with complete history", async () => {
  let releaseFirst: (() => void) | undefined;
  const firstGate = new Promise<void>((resolve) => releaseFirst = resolve);
  const histories: Array<{ message: string; history: unknown }> = [];
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn({ message, history }) {
      histories.push({ message, history });
      if (message === "one") await firstGate;
      yield {
        tag: "transcript",
        message: { role: "assistant", content: `answer-${message}` },
      };
      yield { tag: "completed" };
    },
  };
  const repository = createRepository();
  const routes = createGenUIRoutes({ handler, repository });
  const first = streamIds((await send(routes.send, "one")).html);
  const second = streamIds(
    (await send(routes.send, "two", first.conversationId)).html,
  );

  const firstResponse = await routes.stream.handle(
    streamRequest(first.conversationId, first.turnId),
  );
  const secondResponse = routes.stream.handle(
    streamRequest(second.conversationId, second.turnId),
  );
  releaseFirst?.();
  await Promise.all([
    firstResponse.text(),
    secondResponse.then((response) => response.text()),
  ]);

  assertEquals(histories, [
    { message: "one", history: [] },
    {
      message: "two",
      history: [
        { role: "user", content: "one" },
        { role: "assistant", content: "answer-one" },
      ],
    },
  ]);
  assertEquals(
    (await repository.getConversation(asConversationId(first.conversationId)))
      ?.messages,
    [
      { role: "user", content: "one" },
      { role: "assistant", content: "answer-one" },
      { role: "user", content: "two" },
      { role: "assistant", content: "answer-two" },
    ],
  );
});

Deno.test("the routes accept a basePath that is the root or ends with a slash", async () => {
  for (
    const [basePath, prefix] of [
      ["/genui", "/genui"],
      ["/genui/", "/genui"],
      ["/", ""],
    ]
  ) {
    const { page, send, stream } = createGenUIRoutes({
      handler: completeHandler(),
      repository: createRepository(),
      basePath,
    });
    const pagePath = prefix || "/";
    assertExists(page.match(pagePath), basePath);
    const html = await page.handle(new Request(`http://localhost${pagePath}`))
      .then((response) => response.text());
    assertStringIncludes(html, `hx-post="${prefix}/send"`);

    const body = new FormData();
    body.set("message", "hello");
    const sent = await send.handle(
      new Request(`http://localhost${prefix}/send`, { method: "POST", body }),
    ).then((response) => response.text());
    const streamPath = `${prefix}/stream/conversation-1/turn-1`;
    assertStringIncludes(sent, `"${streamPath}"`);
    const streamed = await stream.handle(
      new Request(`http://localhost${streamPath}`),
    );
    assertEquals(streamed.status, 200);
    await streamed.text();
  }
});

Deno.test("a repository failure on the stream route answers a generic 500", async () => {
  const outage = new Error("private database address");
  for (const method of ["getTurn", "subscribe"] as const) {
    const reported: unknown[] = [];
    const routes = createGenUIRoutes({
      handler: completeHandler(),
      repository: {
        ...createRepository(),
        [method]: () => Promise.reject(outage),
      },
      reportError: (cause) => {
        reported.push(cause);
      },
    });
    const ids = streamIds((await send(routes.send, "run")).html);
    const response = await routes.stream.handle(
      streamRequest(ids.conversationId, ids.turnId),
    );
    assertEquals(response.status, 500, method);
    assertEquals(await response.text(), "Internal Server Error");
    assertEquals(reported, [outage]);
  }
});

Deno.test("a subscription failure cannot strand a claimed turn", async () => {
  let calls = 0;
  let rejectSubscription = true;
  const inner = createRepository();
  const repository: ConversationRepository = {
    ...inner,
    subscribe(conversationId, turnId, afterSequence) {
      if (rejectSubscription) {
        rejectSubscription = false;
        return Promise.reject(new Error("temporary subscribe outage"));
      }
      return inner.subscribe(conversationId, turnId, afterSequence);
    },
  };
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      calls++;
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({
    handler,
    repository,
    reportError: () => {},
  });
  const ids = streamIds((await send(routes.send, "run")).html);

  const failed = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );
  assertEquals(failed.status, 500);
  const replay = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  assertEquals(calls, 1);
  assertStringIncludes(replay, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(
    (await inner.getTurn(
      asConversationId(ids.conversationId),
      asTurnId(ids.turnId),
    ))?.turn.state.tag,
    "completed",
  );
});

Deno.test("failing subscriptions are finalized and expose only a generic error", async () => {
  const secret = new Error("private subscription backend detail");
  const reported: unknown[] = [];
  let returns = 0;
  const inner = createRepository();
  const repository: ConversationRepository = {
    ...inner,
    subscribe: () =>
      Promise.resolve({
        [Symbol.asyncIterator]() {
          return {
            next: () => Promise.reject(secret),
            return: () => {
              returns++;
              return new Promise<IteratorResult<never>>(() => {});
            },
          };
        },
      }),
  };
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository,
    reportError(cause) {
      reported.push(cause);
    },
  });
  const ids = streamIds((await send(routes.send, "run")).html);
  const response = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );

  await assertRejects(() => response.text(), Error, "SSE subscription failed");
  assertEquals(returns, 1);
  assertEquals(reported, [secret]);
});

Deno.test("stream returns 409 when the requested replay cursor was evicted", async () => {
  let conversation = 0;
  let turn = 0;
  const repository = createInMemoryConversationRepository({
    clock: () => 1_000,
    ids: {
      conversation: () => `conversation-${++conversation}`,
      turn: () => `turn-${++turn}`,
    },
    replayMaxBytes: 1024,
  });
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      yield {
        tag: "frame",
        frame: { event: "message", data: "a".repeat(700) },
      };
      yield {
        tag: "frame",
        frame: { event: "message", data: "b".repeat(700) },
      };
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({ handler, repository });
  const ids = streamIds((await send(routes.send, "run")).html);
  for (let attempt = 0; attempt < 20; attempt++) {
    const state = (await repository.getTurn(
      asConversationId(ids.conversationId),
      asTurnId(ids.turnId),
    ))?.turn.state.tag;
    if (state === "completed" || state === "failed") break;
    await Promise.resolve();
  }

  const response = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );

  assertEquals(response.status, 409);
  assertStringIncludes(
    response.headers.get("x-hsx-oldest-event-id") ?? "",
    `${ids.turnId}:`,
  );
});

Deno.test("oversized UI output cannot leave a dangling tool call transcript", async () => {
  let conversation = 0;
  let turn = 0;
  const repository = createInMemoryConversationRepository({
    clock: () => 1_000,
    ids: {
      conversation: () => `conversation-${++conversation}`,
      turn: () => `turn-${++turn}`,
    },
    replayMaxBytes: 1024,
  });
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      yield {
        tag: "transcript",
        message: {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "call", name: "mutate", arguments: {} }],
        },
      };
      yield {
        tag: "transcript",
        message: { role: "tool_result", toolCallId: "call", content: "ok" },
      };
      yield {
        tag: "frame",
        frame: { event: "message", data: "x".repeat(2_000) },
      };
      yield { tag: "completed" };
    },
  };
  const routes = createGenUIRoutes({ handler, repository });
  const ids = streamIds((await send(routes.send, "mutate")).html);

  await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  const lookup = await repository.getTurn(
    asConversationId(ids.conversationId),
    asTurnId(ids.turnId),
  );
  assertEquals(lookup?.turn.state.tag, "failed");
  assertEquals(lookup?.conversation.messages, [
    { role: "user", content: "mutate" },
    {
      role: "assistant",
      content: "",
      toolCalls: [{ id: "call", name: "mutate", arguments: {} }],
    },
    { role: "tool_result", toolCallId: "call", content: "ok" },
  ]);
});

Deno.test("handler failures persist a safe error and close frame before failing", async () => {
  const secret = new Error("private provider credential");
  const reported: unknown[] = [];
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      yield await Promise.reject(secret);
    },
  };
  const repository = createRepository();
  const routes = createGenUIRoutes({
    handler,
    repository,
    reportError(cause) {
      reported.push(cause);
      return new Promise<void>(() => {});
    },
  });
  const sent = await send(routes.send, "fail");
  const ids = streamIds(sent.html);
  const body = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  ).then((response) => response.text());

  assertStringIncludes(body, "Agent turn failed.");
  assertStopReplaced(sent.html, body);
  assertStringIncludes(body, "event: message");
  assertStringIncludes(body, `id: ${ids.turnId}:1`);
  assertStringIncludes(body, `id: ${ids.turnId}:2`);
  assertStringIncludes(body, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(body.includes(secret.message), false);
  assertEquals(reported, [secret]);
  const lookup = await repository.getTurn(
    asConversationId(ids.conversationId),
    asTurnId(ids.turnId),
  );
  assertEquals(lookup?.turn.state.tag, "failed");
  assertEquals(lookup?.turn.frames.map((frame) => frame.event), [
    "message",
    SSE_CLOSE_EVENT,
  ]);
});

Deno.test("reader cancellation does not cancel work and reconnect resumes after Last-Event-ID", async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => release = resolve);
  const handler: GenUIHandler = {
    tools: [],
    async *handleTurn() {
      yield { tag: "frame", frame: { event: "message", data: "first" } };
      await gate;
      yield { tag: "frame", frame: { event: "message", data: "second" } };
      yield { tag: "completed" };
    },
  };
  const repository = createRepository();
  const routes = createGenUIRoutes({ handler, repository });
  const sent = await send(routes.send, "continue");
  const ids = streamIds(sent.html);
  const response = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );
  const reader = response.body!.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assertStringIncludes(first, "first");
  await reader.cancel();
  release?.();

  const resumed = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId, `${ids.turnId}:1`),
  ).then((value) => value.text());
  assertEquals(resumed.includes("first"), false);
  assertStringIncludes(resumed, "second");
  assertStringIncludes(resumed, `event: ${SSE_CLOSE_EVENT}`);
  const lookup = await repository.getTurn(
    asConversationId(ids.conversationId),
    asTurnId(ids.turnId),
  );
  assertEquals(lookup?.turn.state.tag, "completed");
});

Deno.test("stream validates branded params and Last-Event-ID", async () => {
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
  });
  assertEquals(
    (await routes.stream.handle(
      new Request("http://localhost/genui/stream/bad%20id/turn"),
    )).status,
    400,
  );
  const sent = await send(routes.send, "hello");
  const ids = streamIds(sent.html);
  const { turnId } = ids;
  for (
    const cursor of [
      "other:1",
      `${turnId}:999`,
      `${turnId}:x`,
      `${turnId}:1.5`,
      `${turnId}:-1`,
    ]
  ) {
    const response = await routes.stream.handle(
      streamRequest(ids.conversationId, turnId, cursor),
    );
    assertEquals(response.status, 400, cursor);
  }
});

Deno.test("stream answers 404 for another path and 405 for another method", async () => {
  const { stream } = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
  });
  const status = async (path: string, method: string): Promise<number> =>
    (await stream.handle(new Request(`http://localhost${path}`, { method })))
      .status;

  assertEquals(await status("/genui/stream/conversation-1", "GET"), 404);
  assertEquals(
    await status("/genui/stream/conversation-1/turn-1", "POST"),
    405,
  );
});

Deno.test("hidden conversation field is reusable by custom forms", () => {
  const html = renderHtml(
    GenUIConversationField({ conversationId: asConversationId("custom-id") }),
  );
  assertStringIncludes(html, 'name="conversation_id"');
  assertStringIncludes(html, 'value="custom-id"');
  assertEquals(html.includes("hx-swap-oob"), false);
});

// The body arrives as a stream with a false Content-Length, so only the bytes
// that are read can bound it.
Deno.test("send answers 400 for a body that is not form data", async () => {
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
  });
  const status = async (contentType: string, body: string): Promise<number> => {
    const response = await routes.send.handle(
      new Request("http://localhost/genui/send", {
        method: "POST",
        headers: { "content-type": contentType },
        body,
      }),
    );
    await response.text();
    return response.status;
  };

  assertEquals(await status("application/json", '{"message":"hello"}'), 400);
  assertEquals(await status("multipart/form-data; boundary=x", "cut"), 400);
});

Deno.test("send answers 413 above the body limit and starts no turn", async () => {
  let turns = 0;
  const routes = createGenUIRoutes({
    handler: {
      tools: [],
      async *handleTurn() {
        turns++;
        yield { tag: "completed" };
      },
    },
    repository: createRepository(),
  });
  const limit = 1_048_576;
  const status = async (bytes: number): Promise<number> => {
    const response = await routes.send.handle(
      new Request("http://localhost/genui/send", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "content-length": "10",
        },
        body: new Blob([`message=${"x".repeat(bytes - 8)}`]).stream(),
      }),
    );
    await response.text();
    return response.status;
  };

  assertEquals(await status(limit + 1), 413);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(turns, 0);
  assertEquals(await status(limit), 200);
});

Deno.test("createGenUIRoutes rejects an invalid maxBodyBytes", () => {
  for (const maxBodyBytes of [0, -1, 1.5, Number.NaN]) {
    assertThrows(
      () =>
        createGenUIRoutes({
          handler: completeHandler(),
          repository: createRepository(),
          maxBodyBytes,
        }),
      TypeError,
      "maxBodyBytes",
    );
  }
});

// A limit on the read makes a turn that never ends fail instead of hang.
const streamBody = async (
  routes: ReturnType<typeof createGenUIRoutes>,
  ids: { readonly conversationId: string; readonly turnId: string },
): Promise<string> => {
  const response = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );
  let timer: number | undefined;
  const open = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve("the stream stayed open"), 2_000);
  });
  const body = await Promise.race([response.text(), open]);
  clearTimeout(timer);
  return body;
};

Deno.test("Stop checks origin before owner and accepts an ended turn", async () => {
  let user: string | undefined = "alice";
  const routes = createGenUIRoutes({
    repository: createRepository(),
    handler: completeHandler(),
    owner: () => user,
    allowedOrigins: ["https://partner.example"],
  });
  const { html } = await send(routes.send, "hello");
  const ids = streamIds(html);
  const body = await streamBody(routes, ids);
  const stopAs = async (name: string | undefined, origin?: string) => {
    user = name;
    const headers = origin ? { origin } : undefined;
    return (await stop(routes, ids, headers)).status;
  };
  assertEquals(await stopAs(undefined, "https://other.example"), 403);
  assertEquals(await stopAs(undefined), 401);
  assertEquals(await stopAs("bob"), 404);
  assertEquals(await stopAs("alice", "https://partner.example"), 204);
  for (const turnId of ["unknown", "", "a/b"]) {
    const missing = await stop(routes, { ...ids, turnId });
    assertEquals(missing.status, 404);
  }
  assertStopReplaced(html, body);
});

Deno.test("Stop releases a stalled tool, closes open calls and replays the result", async () => {
  const running = Promise.withResolvers<AbortSignal | undefined>();
  const release = Promise.withResolvers<void>();
  const reported: unknown[] = [];
  let previous: readonly Message[] = [];
  const routes = createGenUIRoutes({
    repository: createRepository(),
    reportError: (cause) => {
      reported.push(cause);
    },
    handler: {
      tools: [],
      async *handleTurn({ message, signal, history }) {
        previous = history;
        if (message === "archive") {
          yield {
            tag: "transcript",
            message: {
              role: "assistant",
              content: "",
              toolCalls: [
                { id: "a", name: "archive", arguments: {} },
                { id: "b", name: "archive", arguments: {} },
              ],
            },
          };
          yield { tag: "frame", frame: { event: "message", data: "Ready" } };
          running.resolve(signal);
          await release.promise;
        }
        yield { tag: "frame", frame: { event: "message", data: "Done" } };
        yield { tag: "completed" };
      },
    },
  });
  const { html } = await send(routes.send, "archive");
  const ids = streamIds(html);
  const signal = await running.promise;
  try {
    assertEquals((await stop(routes, ids)).status, 204);
    assertEquals(signal?.aborted, true);
    const body = await streamBody(routes, ids);
    assertStopReplaced(html, body);
    assertEquals(body.match(/Stopped\./g), ["Stopped."]);
    assertStringIncludes(body, `event: ${SSE_CLOSE_EVENT}`);
    assertEquals((await stop(routes, ids)).status, 204);
    const next = await send(routes.send, "continue", ids.conversationId);
    const reply = await streamBody(routes, streamIds(next.html));
    assertStringIncludes(reply, "Done");
    assertEquals(previous, [
      { role: "user", content: "archive" },
      {
        role: "assistant",
        content: "",
        toolCalls: [
          { id: "a", name: "archive", arguments: {} },
          { id: "b", name: "archive", arguments: {} },
        ],
      },
      {
        role: "tool_result",
        toolCallId: "a",
        content: "Stopped. The action may have taken effect.",
        isError: true,
      },
      {
        role: "tool_result",
        toolCallId: "b",
        content: "Stopped. The action may have taken effect.",
        isError: true,
      },
      { role: "assistant", content: "The user stopped this turn." },
    ]);
    const resumed = await routes.stream.handle(
      streamRequest(ids.conversationId, ids.turnId, "turn-1:1"),
    );
    const replay = await resumed.text();
    assertEquals(replay.includes("Ready"), false);
    assertStringIncludes(replay, "Stopped.");
    assertStringIncludes(replay, `event: ${SSE_CLOSE_EVENT}`);
    assertStopReplaced(html, replay);
    assertEquals(reported, []);
  } finally {
    release.resolve();
  }
});

Deno.test("Stop reaches a queued turn and a provider only on the server that runs them", async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const submitted = new Set<string>();
  const reported: unknown[] = [];
  const reportError = (cause: unknown) => {
    reported.push(cause);
  };
  const provider: AIProvider = {
    async *stream(messages, _tools, signal) {
      const prompt = messages.at(-1)?.content;
      if (prompt !== undefined) submitted.add(prompt);
      if (prompt === "one") {
        signal?.addEventListener("abort", () => release.reject(signal.reason));
        started.resolve();
        await release.promise;
      }
      yield { tag: "text", content: "ran" };
      yield { tag: "done" };
    },
  };
  const repository = createRepository();
  const handler = createGenUIHandler({
    catalog: createCatalog([]),
    provider,
    reportError,
  });
  const routes = createGenUIRoutes({ repository, handler, reportError });
  const remote = createGenUIRoutes({ repository, handler });
  const first = streamIds((await send(routes.send, "one")).html);
  await started.promise;
  const second = streamIds(
    (await send(routes.send, "two", first.conversationId)).html,
  );
  const other = await stop(remote, first);
  const queued = await stop(routes, second);
  const active = await stop(routes, first);
  release.resolve();
  assertEquals(other.status, 409);
  assertEquals(await other.text(), "This server is not running this turn.");
  assertEquals(queued.status, 204);
  assertEquals(active.status, 204);
  assertStringIncludes(await streamBody(routes, first), "Stopped.");
  assertStringIncludes(await streamBody(routes, second), "Stopped.");
  assertEquals(submitted, new Set(["one"]));
  const conversation = await repository.getConversation(
    asConversationId(first.conversationId),
  );
  assertEquals(conversation?.messages, [
    { role: "user", content: "one" },
    { role: "assistant", content: "The user stopped this turn." },
    { role: "user", content: "two" },
    { role: "assistant", content: "The user stopped this turn." },
  ]);
  assertEquals(reported, []);
});

Deno.test("a turn past turnTimeoutMs ends and frees the conversation", async () => {
  const late = Promise.withResolvers<void>();
  const signals: (AbortSignal | undefined)[] = [];
  const provider: AIProvider = {
    async *stream(_messages, _tools, signal) {
      signals.push(signal);
      if (signals.length === 1) {
        await late.promise;
        yield { tag: "text", content: "late reply" };
      } else {
        yield { tag: "text", content: "second reply" };
      }
      yield { tag: "done" };
    },
  };
  const repository = createRepository();
  const reported: unknown[] = [];
  const routes = createGenUIRoutes({
    handler: createGenUIHandler({ catalog: createCatalog([]), provider }),
    repository,
    turnTimeoutMs: 20,
    reportError: (cause) => {
      reported.push(cause);
    },
  });

  const { html } = await send(routes.send, "one");
  const ids = streamIds(html);
  const first = await streamBody(routes, ids);
  assertStringIncludes(first, "Agent turn timed out.");
  assertStopReplaced(html, first);
  assertStringIncludes(first, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(signals[0]?.aborted, true);
  assertEquals(reported.length, 1);

  const next = await send(routes.send, "two", ids.conversationId);
  const second = await streamBody(routes, streamIds(next.html));
  assertStringIncludes(second, "second reply");

  late.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const conversation = await repository.getConversation(
    asConversationId(ids.conversationId),
  );
  assertEquals(
    conversation?.messages.map((message) => message.content),
    ["one", "two", "second reply"],
  );
  assertEquals(await streamBody(routes, ids), first);
});

Deno.test("a turn past turnTimeoutMs does not resume its handler", async () => {
  const aborted = Promise.withResolvers<void>();
  let resumed = false;
  const inner = createRepository();
  const routes = createGenUIRoutes({
    handler: {
      tools: [],
      async *handleTurn({ signal }) {
        signal?.addEventListener("abort", () => aborted.resolve());
        yield { tag: "frame", frame: { event: "message", data: "first" } };
        resumed = true;
        yield { tag: "completed" };
      },
    },
    // The turn passes its limit while the repository stores the first frame.
    repository: {
      ...inner,
      async appendFrame(...args) {
        await aborted.promise;
        return inner.appendFrame(...args);
      },
    },
    turnTimeoutMs: 1,
    reportError: () => {},
  });

  const ids = streamIds((await send(routes.send, "one")).html);
  assertStringIncludes(await streamBody(routes, ids), "Agent turn timed out.");
  assertEquals(resumed, false);
});

Deno.test("a handler that ends without a result fails the turn", async () => {
  const routes = createGenUIRoutes({
    handler: {
      tools: [],
      async *handleTurn() {
        yield { tag: "frame", frame: { event: "message", data: "first" } };
      },
    },
    repository: createRepository(),
  });

  const ids = streamIds((await send(routes.send, "one")).html);
  const body = await streamBody(routes, ids);
  assertStringIncludes(body, "Agent turn failed.");
  assertStringIncludes(body, `event: ${SSE_CLOSE_EVENT}`);
});

Deno.test("a failed turn leaves a result for each stored tool call", async () => {
  const call = (id: string) => ({ id, name: "save", arguments: {} });
  const repository = createRepository();
  const routes = createGenUIRoutes({
    handler: {
      tools: [],
      async *handleTurn() {
        yield {
          tag: "transcript",
          message: {
            role: "assistant",
            content: "",
            toolCalls: [call("first"), call("second")],
          },
        };
        yield {
          tag: "transcript",
          message: { role: "tool_result", toolCallId: "first", content: "ok" },
        };
        throw new Error("The handler stopped.");
      },
    },
    repository,
  });

  const ids = streamIds((await send(routes.send, "one")).html);
  assertStringIncludes(await streamBody(routes, ids), "Agent turn failed.");

  const conversation = await repository.getConversation(
    asConversationId(ids.conversationId),
  );
  assertEquals(conversation?.messages.slice(2), [
    { role: "tool_result", toolCallId: "first", content: "ok" },
    {
      role: "tool_result",
      toolCallId: "second",
      content: "Tool call failed.",
      isError: true,
    },
  ]);
});

Deno.test("createGenUIRoutes accepts turnTimeoutMs from 1 to the timer maximum", () => {
  const create = (turnTimeoutMs: number) => () =>
    createGenUIRoutes({
      handler: completeHandler(),
      repository: createRepository(),
      turnTimeoutMs,
    });
  for (const invalid of [0, -1, 1.5, Number.NaN, 2_147_483_648]) {
    assertThrows(create(invalid), TypeError, "turnTimeoutMs");
  }
  create(1)();
  create(2_147_483_647)();
});

Deno.test("with owner, a conversation is open only to the owner who started it", async () => {
  const histories: string[][] = [];
  const repository = createRepository();
  const routes = createGenUIRoutes({
    handler: {
      tools: [],
      async *handleTurn({ message, history }) {
        histories.push([...history.map((entry) => entry.content), message]);
        yield { tag: "completed" };
      },
    },
    repository,
    owner: (request) =>
      Promise.resolve(request.headers.get("x-user") ?? undefined),
  });
  const sendAs = async (
    user: string | undefined,
    message: string,
    conversationId?: string,
  ): Promise<{ readonly status: number; readonly html: string }> => {
    const body = new FormData();
    body.set("message", message);
    if (conversationId) body.set("conversation_id", conversationId);
    const response = await routes.send.handle(
      new Request("http://localhost/genui/send", {
        method: "POST",
        headers: user ? { "x-user": user } : undefined,
        body,
      }),
    );
    return { status: response.status, html: await response.text() };
  };
  const streamAs = async (
    user: string | undefined,
    conversationId: string,
    turnId: string,
  ) => {
    const response = await routes.stream.handle(
      new Request(
        `http://localhost/genui/stream/${conversationId}/${turnId}`,
        { headers: user ? { "x-user": user } : undefined },
      ),
    );
    return {
      status: response.status,
      headers: [...response.headers],
      body: await response.text(),
    };
  };

  const alice = streamIds((await sendAs("alice", "from alice")).html);
  const bob = streamIds(
    (await sendAs("bob", "from bob", alice.conversationId)).html,
  );
  await new Promise((resolve) => setTimeout(resolve, 0));

  assertEquals(bob.conversationId === alice.conversationId, false);
  assertEquals(histories, [["from alice"], ["from bob"]]);
  assertEquals(
    await streamAs("bob", alice.conversationId, alice.turnId),
    await streamAs("bob", alice.conversationId, "missing-turn"),
  );
  assertEquals(
    (await streamAs("bob", alice.conversationId, alice.turnId)).status,
    404,
  );
  assertEquals(
    (await streamAs("alice", alice.conversationId, alice.turnId)).status,
    200,
  );
  assertEquals((await sendAs(undefined, "anonymous")).status, 401);
  assertEquals(
    (await streamAs(undefined, alice.conversationId, alice.turnId)).status,
    401,
  );
  const again = streamIds(
    (await sendAs("alice", "again", alice.conversationId)).html,
  );
  assertEquals(again.conversationId, alice.conversationId);
});

Deno.test("a cut reply is reported, and an empty reply leaves no assistant message", async () => {
  const requests: (readonly Message[])[] = [];
  const provider: AIProvider = {
    async *stream(messages) {
      requests.push(messages);
      if (requests.length === 1) {
        yield {
          tag: "tool_call",
          call: { id: "cut", name: "chart", arguments: {} },
        };
        yield { tag: "done", stop: "truncated" };
        return;
      }
      yield { tag: "text", content: "\n\n" };
      yield { tag: "done" };
    },
  };
  const routes = createGenUIRoutes({
    handler: createGenUIHandler({ catalog: createCatalog([]), provider }),
    repository: createRepository(),
  });

  const ids = streamIds((await send(routes.send, "one")).html);
  const cut = await streamBody(routes, ids);
  assertStringIncludes(cut, "The reply was cut off.");
  assertEquals(cut.includes("genui-tool-output"), false);
  for (const message of ["two", "three"]) {
    const next = await send(routes.send, message, ids.conversationId);
    await streamBody(routes, streamIds(next.html));
  }

  assertEquals(
    requests[2].map((message) => message.role),
    ["system", "user", "user", "user"],
  );
});

Deno.test("a cut reply keeps its text in the history", async () => {
  const requests: (readonly Message[])[] = [];
  const provider: AIProvider = {
    async *stream(messages) {
      requests.push(messages);
      yield { tag: "text", content: "Half an" };
      yield { tag: "done", stop: "truncated" };
    },
  };
  const routes = createGenUIRoutes({
    handler: createGenUIHandler({ catalog: createCatalog([]), provider }),
    repository: createRepository(),
  });

  const ids = streamIds((await send(routes.send, "one")).html);
  await streamBody(routes, ids);
  const next = await send(routes.send, "two", ids.conversationId);
  await streamBody(routes, streamIds(next.html));

  assertEquals(requests[1].slice(1), [
    { role: "user", content: "one" },
    { role: "assistant", content: "Half an" },
    { role: "user", content: "two" },
  ]);
});

Deno.test("a long reply stays replayable from the start", async () => {
  const deltas = Array.from(
    { length: 400 },
    (_, index) => `${index} `.padEnd(20, "x"),
  );
  const provider: AIProvider = {
    async *stream() {
      for (const content of deltas) yield { tag: "text", content };
      yield { tag: "done" };
    },
  };
  const routes = createGenUIRoutes({
    handler: createGenUIHandler({ catalog: createCatalog([]), provider }),
    repository: createRepository(),
  });
  const ids = streamIds((await send(routes.send, "go")).html);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const response = await routes.stream.handle(
    streamRequest(ids.conversationId, ids.turnId),
  );

  assertEquals(response.status, 200);
  const appended = (await response.text()).matchAll(
    /hx-swap-oob="beforeend:#genui-assistant-text-turn-1">([^<]*)</g,
  );
  assertEquals(
    [...appended].map((match) => match[1]).join(""),
    deltas.join(""),
  );
});

Deno.test("throwing owner callback reports privately and returns generic 500 on send and stream", async () => {
  const secret = new Error("private auth backend failure");
  const reported: unknown[] = [];
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
    owner: () => {
      throw secret;
    },
    reportError: (cause) => {
      reported.push(cause);
    },
  });

  const sendResult = await send(routes.send, "hello");
  assertEquals(sendResult.response.status, 500);
  assertEquals(sendResult.html, "Internal Server Error");

  const streamResponse = await routes.stream.handle(
    streamRequest("conversation-1", "turn-1"),
  );
  const streamBodyText = await streamResponse.text();
  assertEquals(streamResponse.status, 500);
  assertEquals(streamBodyText, "Internal Server Error");

  assertEquals(reported, [secret, secret]);
});

Deno.test("chat page input has accessible name and messages omits role=log", async () => {
  const routes = createGenUIRoutes({
    handler: completeHandler(),
    repository: createRepository(),
  });

  const response = await routes.page.handle(
    new Request("http://localhost/genui", { method: "GET" }),
  );
  const html = await response.text();

  assertEquals(response.status, 200);
  assertStringIncludes(html, 'aria-label="Message"');
  assertEquals(html.includes('role="log"'), false);
  const inputMatch = html.match(/<input\b[^>]*name="message"[^>]*>/);
  assertExists(inputMatch);
  assertEquals(/\brequired\b/.test(inputMatch[0]), false);
});
