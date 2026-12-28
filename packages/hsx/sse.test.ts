/**
 * Unit tests for SSE rendering support.
 *
 * Run with: deno test --allow-read --allow-net packages/hsx/sse.test.ts
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { jsx } from "hsx/jsx-runtime";
import { encodeSSEFrame, renderSSE, SSE_CLOSE_EVENT } from "./sse.ts";

// =============================================================================
// Helpers
// =============================================================================

async function collectSSEResponse(response: Response): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let result = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

async function* yieldRenderables(
  items: Array<ReturnType<typeof jsx> | string>,
): AsyncIterable<ReturnType<typeof jsx> | string> {
  for (const item of items) {
    yield item;
  }
}

// =============================================================================
// Tests
// =============================================================================

Deno.test("renderSSE returns correct content-type header", () => {
  const response = renderSSE(yieldRenderables([]));
  assertEquals(response.headers.get("content-type"), "text/event-stream");
  assertEquals(response.headers.get("cache-control"), "no-cache");
});

Deno.test("renderSSE emits SSE frames for each renderable", async () => {
  const chunks = [
    jsx("div", { children: "Hello" }),
    jsx("p", { children: "World" }),
  ];

  const response = renderSSE(yieldRenderables(chunks));
  const output = await collectSSEResponse(response);

  assertStringIncludes(output, "event: message");
  assertStringIncludes(output, "data: <div>Hello</div>");
  assertStringIncludes(output, "data: <p>World</p>");
});

Deno.test("renderSSE uses custom event name", async () => {
  const chunks = [jsx("span", { children: "test" })];

  const response = renderSSE(yieldRenderables(chunks), {
    event: "widget",
  });
  const output = await collectSSEResponse(response);

  assertStringIncludes(output, "event: widget");
  assertStringIncludes(output, "data: <span>test</span>");
});

Deno.test("renderSSE skips empty renderables", async () => {
  async function* gen() {
    yield jsx("div", { children: "visible" });
    yield null as unknown as ReturnType<typeof jsx>;
    yield jsx("span", { children: "also visible" });
  }

  const response = renderSSE(gen());
  const output = await collectSSEResponse(response);

  // Null renders as empty string, which is skipped
  const eventCount = (output.match(/event: message/g) || []).length;
  assertEquals(eventCount, 2);
});

Deno.test("renderSSE keeps failures private and reports only when injected", async () => {
  async function* failing() {
    yield jsx("div", { children: "ok" });
    throw new Error("test error");
  }

  const reported: unknown[] = [];
  const response = renderSSE(failing(), {
    reportError: (cause) => {
      reported.push(cause);
      return new Promise<void>(() => {});
    },
  });
  const output = await collectSSEResponse(response);

  assertStringIncludes(output, "event: error");
  assertStringIncludes(output, "Stream failed.");
  assertEquals(output.includes("test error"), false);
  assertEquals((reported[0] as Error).message, "test error");
});

Deno.test("renderSSE logs a failure when no reporter is set", async () => {
  const failure = new Error("source failed");
  async function* failing(): AsyncIterable<ReturnType<typeof jsx>> {
    yield jsx("p", { children: "before" });
    throw failure;
  }

  const logged: unknown[] = [];
  const original = console.error;
  console.error = (cause: unknown) => void logged.push(cause);
  try {
    await collectSSEResponse(renderSSE(failing()));
  } finally {
    console.error = original;
  }

  assertEquals(logged, [failure]);
});

// A browser EventSource reconnects whenever the server closes the stream, so
// every producer must announce the end of the stream explicitly.
Deno.test("renderSSE ends the stream with a close frame", async () => {
  const response = renderSSE(yieldRenderables([jsx("p", { children: "x" })]));
  const output = await collectSSEResponse(response);

  assertStringIncludes(output, `event: ${SSE_CLOSE_EVENT}`);
  assertEquals(output.trimEnd().endsWith("data:"), true);
});

Deno.test("renderSSE closes the stream after an error frame", async () => {
  async function* failing(): AsyncIterable<ReturnType<typeof jsx>> {
    yield jsx("p", { children: "before" });
    throw new Error("boom");
  }

  const output = await collectSSEResponse(renderSSE(failing()));
  assertStringIncludes(output, "event: error");
  assertStringIncludes(output, `event: ${SSE_CLOSE_EVENT}`);
});

Deno.test("renderSSE finalizes a failing iterator without awaiting cleanup", async () => {
  const failure = new Error("private iterator detail");
  let returns = 0;
  const chunks: AsyncIterable<ReturnType<typeof jsx>> = {
    [Symbol.asyncIterator]() {
      return {
        next: () => Promise.reject(failure),
        return: () => {
          returns++;
          return new Promise<IteratorResult<ReturnType<typeof jsx>>>(() => {});
        },
      };
    },
  };

  const output = await collectSSEResponse(renderSSE(chunks));

  assertStringIncludes(output, "Stream failed.");
  assertEquals(output.includes(failure.message), false);
  assertEquals(returns, 1);
});

// A bare CR is an SSE line terminator. If encodeSSEFrame only split on LF, a
// CR inside rendered HTML would start a new field line on the wire, letting
// user content forge a close frame and end the stream early.
Deno.test("encodeSSEFrame keeps a carriage return inside the data payload", () => {
  const frame = new TextDecoder().decode(
    encodeSSEFrame({
      event: "message",
      data: `a\revent: ${SSE_CLOSE_EVENT}`,
    }),
  );

  assertEquals(
    frame.split("\n").filter((l) => l.startsWith("event:")).length,
    1,
  );
  assertStringIncludes(frame, "data: a");
  assertStringIncludes(frame, `data: event: ${SSE_CLOSE_EVENT}`);
});

Deno.test("encodeSSEFrame rejects forged or empty event names", () => {
  for (const event of ["", "message\rdata: forged", "message\n", "bad\0name"]) {
    assertThrows(
      () => encodeSSEFrame({ event, data: "safe" }),
      TypeError,
      "Invalid SSE event name",
    );
  }
});

Deno.test("encodeSSEFrame emits id and retry fields", () => {
  const frame = new TextDecoder().decode(
    encodeSSEFrame({ event: "message", data: "ok", id: "turn:3", retry: 500 }),
  );
  assertEquals(
    frame,
    "id: turn:3\nretry: 500\nevent: message\ndata: ok\n\n",
  );
});

Deno.test("renderSSE is pull-driven and finalizes an unread iterator", async () => {
  let nextCalls = 0;
  let returnCalls = 0;
  const chunks: AsyncIterable<ReturnType<typeof jsx>> = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          nextCalls++;
          return Promise.resolve({
            done: false as const,
            value: jsx("p", { children: "chunk" }),
          });
        },
        return() {
          returnCalls++;
          return Promise.resolve({ done: true as const, value: undefined });
        },
      };
    },
  };

  const response = renderSSE(chunks);
  assertEquals(nextCalls, 0);
  await response.body?.cancel();
  assertEquals(nextCalls, 0);
  assertEquals(returnCalls, 1);
});

Deno.test("renderSSE rejects invalid configured event names", () => {
  assertThrows(
    () => renderSSE(yieldRenderables(["ok"]), { event: "bad\nevent" }),
    TypeError,
    "Invalid SSE event name",
  );
});

// A server always has a read open, so a client leaves while the source works.
Deno.test("renderSSE reports nothing when the client leaves", async () => {
  const reported: unknown[] = [];
  let finished = false;
  const working = Promise.withResolvers<void>();
  const source = Promise.withResolvers<void>();
  const response = renderSSE(
    (async function* () {
      try {
        yield jsx("p", { children: "first" });
        working.resolve();
        await source.promise;
        yield jsx("p", { children: "late" });
      } finally {
        finished = true;
      }
    })(),
    { reportError: (cause) => void reported.push(cause) },
  );
  const reader = response.body!.getReader();
  await reader.read();
  const open = reader.read();
  await working.promise;
  await reader.cancel();
  source.resolve();
  await open;
  await new Promise((resolve) => setTimeout(resolve, 0));

  assertEquals(finished, true);
  assertEquals(reported, []);
});

// A generator that waits cannot run its `finally`, so the source needs a signal.
Deno.test("renderSSE stops a source that waits when the client disconnects", async () => {
  const subscribed = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    () =>
      renderSSE(async function* (signal) {
        try {
          yield jsx("p", { children: "first" });
          subscribed.resolve();
          await new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason))
          );
        } finally {
          released.resolve();
        }
      }),
  );
  const client = new AbortController();
  const response = await fetch(`http://127.0.0.1:${server.addr.port}/`, {
    signal: client.signal,
  });
  await response.body!.getReader().read();
  await subscribed.promise;
  client.abort();

  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000, "still waiting");
    released.promise.then(() => {
      clearTimeout(timer);
      resolve("released");
    });
  });
  assertEquals(outcome, "released");
  await server.shutdown();
});
