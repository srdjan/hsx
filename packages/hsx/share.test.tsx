/**
 * Tests for shared regions: one source and one render for all live clients.
 *
 * Run with: deno test --allow-read packages/hsx/share.test.tsx
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { id, route } from "./hsx-types.ts";
import { ok, type Region, serveRegion, share, watch } from "./regions.ts";

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Boards with a value for each name. It counts reads, renders, and subscriptions. */
const createBoards = (readMs = 0) => {
  const wakes = new Set<() => void>();
  const values = new Map<string, number>();
  const used = { reads: 0, renders: 0 };
  const Board = ({ value }: { value: string }): string => {
    used.renders++;
    return value;
  };
  const state = { broken: false };
  const boards = share((name: string): Region<number, never> => ({
    target: id("board"),
    href: route("/boards/:name").bind({ name }),
    source: watch((wake) => {
      wakes.add(wake);
      return () => void wakes.delete(wake);
    }, async () => {
      used.reads++;
      if (state.broken) throw new Error("secret detail");
      const value = values.get(name) ?? 0;
      await pause(readMs);
      return ok(value);
    }),
    view: (value) => <Board value={`${name}=${value}`} />,
    failed: (error) => error.tag,
  }));
  const set = (name: string, value: number): void => {
    values.set(name, value);
    wakes.forEach((wake) => wake());
  };
  return { boards, set, used, state, subscriptions: () => wakes.size };
};

const get = (accept: string): Request =>
  new Request("http://localhost/boards/a", { headers: { accept } });

/** A live client. `text()` is all that it got until now. */
const connect = async (
  region: Region<number, never>,
  options: Parameters<typeof serveRegion>[2] = {},
) => {
  const response = await serveRegion(get("text/event-stream"), region, {
    maxAgeMs: 5000,
    ...options,
  });
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const read = async (): Promise<void> => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      text += decoder.decode(value);
    }
  };
  return { read, reader, text: () => text, stop: () => reader.cancel() };
};

const until = async (isTrue: () => boolean): Promise<void> => {
  for (let wait = 0; wait < 400 && !isTrue(); wait++) await pause(5);
  assert(isTrue(), "The state did not arrive.");
};

const lastState = (text: string): string | undefined =>
  text.match(/\w+=\d+/g)?.at(-1);

Deno.test("100 live clients share one read and one render of each state", async () => {
  const { boards, set, used, subscriptions } = createBoards(1);
  const clients = await Promise.all(
    Array.from({ length: 100 }, () => connect(boards("a"))),
  );
  const reading = clients.map((client) => client.read());
  for (let value = 1; value <= 100; value++) {
    set("a", value);
    await pause(value % 3);
  }
  await until(() =>
    clients.every((client) => lastState(client.text()) === "a=100")
  );

  assert(used.reads <= 101, `${used.reads} reads`);
  assert(used.renders <= 101, `${used.renders} renders`);
  assertEquals(subscriptions(), 1);
  await Promise.all(clients.map((client) => client.stop()));
  await Promise.all(reading);
  assertEquals(subscriptions(), 0);
});

Deno.test("a client that reads slowly gets only the newest state", async () => {
  const { boards, set, used } = createBoards();
  const fast = await connect(boards("a"));
  const slow = await connect(boards("a"));
  void fast.read();
  await slow.reader.read();
  for (let value = 1; value <= 5; value++) {
    set("a", value);
    await until(() => lastState(fast.text()) === `a=${value}`);
  }

  const next = await slow.reader.read();
  assertEquals(lastState(new TextDecoder().decode(next.value)), "a=5");
  assertEquals(used.reads, 6);
  await Promise.all([fast.stop(), slow.stop()]);
});

Deno.test("each key has its own source, which stops with its last client", async () => {
  const { boards, set, subscriptions } = createBoards();
  const first = await connect(boards("a"));
  const second = await connect(boards("a"));
  const other = await connect(boards("b"));
  [first, second, other].forEach((client) => void client.read());
  await until(() => lastState(other.text()) === "b=0");
  assertEquals(subscriptions(), 2);

  await first.stop();
  set("a", 7);
  await until(() => lastState(second.text()) === "a=7");
  assertEquals(other.text().includes("a="), false);

  await second.stop();
  await until(() => subscriptions() === 1);
  set("a", 8);
  const returned = await connect(boards("a"));
  void returned.read();
  await until(() => lastState(returned.text()) === "a=8");
  await Promise.all([returned.stop(), other.stop()]);
  await until(() => subscriptions() === 0);
});

Deno.test("a fragment reads the current state while live clients wait for theirs", async () => {
  const { boards, set } = createBoards(20);
  const client = await connect(boards("a"));
  void client.read();
  await until(() => lastState(client.text()) === "a=0");

  set("a", 1);
  const fragment = await serveRegion(get("text/html"), boards("a"));
  assertStringIncludes(await fragment.text(), "a=1");
  await client.stop();
});

Deno.test("a defect closes all live clients, and a new client starts again", async () => {
  const { boards, set, state, subscriptions } = createBoards();
  const reported: unknown[] = [];
  const reportError = (cause: unknown) => void reported.push(cause);
  const clients = await Promise.all(
    [1, 2, 3].map(() => connect(boards("a"), { reportError })),
  );
  const reading = clients.map((client) => client.read());
  await until(() => clients.every((client) => client.text().includes("a=0")));

  state.broken = true;
  set("a", 1);
  await Promise.all(reading);
  for (const client of clients) {
    assertStringIncludes(client.text(), "unavailable");
    assertStringIncludes(client.text(), "hsx-sse-close");
    assertEquals(client.text().includes("secret"), false);
  }
  assertEquals(reported.length, 1);
  assertEquals(subscriptions(), 0);

  state.broken = false;
  const returned = await connect(boards("a"));
  void returned.read();
  await until(() => lastState(returned.text()) === "a=1");
  await returned.stop();
});

Deno.test("the source stops when its last client leaves during the first read", async () => {
  const signals: AbortSignal[] = [];
  const boards = share((): Region<number, never> => ({
    target: id("board"),
    href: route("/board").bind(),
    source: async function* (signal) {
      signals.push(signal);
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
      yield ok(1);
    },
    view: (value) => value,
    failed: (error) => error.tag,
  }));
  const first = await connect(boards());
  const second = await connect(boards());
  const reading = [first.read(), second.read()];
  await until(() => signals.length === 1);

  await first.stop();
  await pause(5);
  assertEquals(signals.map((signal) => signal.aborted), [false]);
  await second.stop();
  assertEquals(signals.map((signal) => signal.aborted), [true]);
  await Promise.all(reading);
});

Deno.test("a source that stops slowly does not affect the next one", async () => {
  let sources = 0;
  const boards = share((): Region<number, never> => ({
    target: id("board"),
    href: route("/board").bind(),
    source: async function* (signal) {
      yield ok(++sources);
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
      await pause(20);
    },
    view: (value) => `n=${value}`,
    failed: (error) => error.tag,
  }));
  const old = await connect(boards());
  void old.read();
  await until(() => lastState(old.text()) === "n=1");
  await old.stop();

  const first = await connect(boards());
  void first.read();
  await until(() => lastState(first.text()) === "n=2");
  await pause(40);
  const second = await connect(boards());
  void second.read();
  await until(() => second.text().includes("n="));
  assertEquals(lastState(second.text()), "n=2");
  await Promise.all([first.stop(), second.stop()]);
});
