/**
 * Tests for regions: one view for a page, a fragment, and a live stream.
 *
 * Run with: deno test --allow-read packages/hsx/regions.test.ts
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { id, route } from "./hsx-types.ts";
import {
  fail,
  ok,
  place,
  type Region,
  renderStream,
  serveRegion,
  share,
  type Source,
  watch,
} from "./regions.ts";
import { jsx } from "./jsx-runtime.ts";
import { renderHtml } from "./render.ts";

/** A value with a change feed. It counts the active subscriptions. */
const createStore = <T>(initial: T) => {
  const wakes = new Set<() => void>();
  let value = initial;
  return {
    get: () => value,
    set(next: T) {
      value = next;
      wakes.forEach((wake) => wake());
    },
    subscribe(wake: () => void) {
      wakes.add(wake);
      return () => void wakes.delete(wake);
    },
    subscriptions: () => wakes.size,
  };
};

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const stockRegion = (
  store: ReturnType<typeof createStore<number>>,
): Region<number, { readonly tag: "closed" }> => ({
  target: id("stock"),
  href: route("/stock").bind(),
  source: watch(
    store.subscribe,
    () =>
      Promise.resolve(
        store.get() < 0 ? fail({ tag: "closed" }) : ok(store.get()),
      ),
  ),
  view: (count) => count > 0 ? jsx("b", { children: count }) : null,
  failed: (error) => jsx("p", { role: "alert", children: error.tag }),
});

const get = (accept: string): Request =>
  new Request("http://localhost/stock", { headers: { accept } });

const live = "text/event-stream";

/** Reads frames from a live response, and gives the data of each frame. */
const frames = (response: Response) => {
  const reader = response.body!.pipeThrough(new TextDecoderStream())
    .getReader();
  return {
    async next(): Promise<string | undefined> {
      const { value } = await reader.read();
      return value?.split("\n").filter((line) => line.startsWith("data: "))
        .map((line) => line.slice(6)).join("\n");
    },
    stop: () => reader.cancel(),
  };
};

Deno.test("watch ends with the newest state in each order of reads and changes", async () => {
  const run = async (seed: number): Promise<void> => {
    // Each run has its own repeatable order of delays.
    let random = seed;
    const delay = () => pause((random = random * 48271 % 2147483647) % 4);
    const store = createStore(0);
    const source = watch(store.subscribe, async () => {
      const value = store.get();
      await delay();
      return value;
    });
    const client = new AbortController();
    const seen: number[] = [];
    const reading = (async () => {
      for await (const value of source(client.signal)) {
        seen.push(value);
        await delay();
      }
    })();
    for (let value = 1; value <= 10; value++) {
      await delay();
      store.set(value);
    }
    for (let wait = 0; wait < 200 && seen.at(-1) !== 10; wait++) {
      await pause(5);
    }
    client.abort();
    await reading;

    assertEquals(seen.at(-1), 10, `seed ${seed}: ${seen}`);
    assertEquals(store.subscriptions(), 0);
  };
  await Promise.all(Array.from({ length: 100 }, (_, index) => run(index + 1)));
});

Deno.test("serveRegion gives the same HTML as a fragment and as a live frame", async () => {
  for (const [value, html] of [[7, "<b>7</b>"], [0, ""], [-1, "closed"]]) {
    const store = createStore(Number(value));
    const base = stockRegion(store);
    const signals: AbortSignal[] = [];
    const region: typeof base = {
      ...base,
      source: (signal) => {
        signals.push(signal);
        return base.source(signal);
      },
    };

    const fragment = await serveRegion(get("text/html"), region);
    const stream = await serveRegion(get(live), region, { maxAgeMs: 1000 });
    const reader = frames(stream);
    const text = await fragment.text();

    assertStringIncludes(text, String(html));
    assertEquals(await reader.next(), text);
    assertEquals(fragment.headers.get("vary"), "accept");
    assertEquals(stream.headers.get("vary"), "accept");
    await reader.stop();
    await pause(0);
    assertEquals(store.subscriptions(), 0);
    assertEquals(signals.map((signal) => signal.aborted), [true, true]);
  }
});

Deno.test("a streamed page carries the first revision of a live region", async () => {
  const region = { ...stockRegion(createStore(2)), revision: () => 0 };
  const page = await renderStream(place(region, "Loading", true));
  assertStringIncludes(
    await page.text(),
    "<!--hsx-revision:0--><b>2</b></div>",
  );
});

Deno.test("a fragment and shared live states carry a revision even when empty", async () => {
  const store = createStore(2);
  const region = share(() => ({
    ...stockRegion(store),
    revision: (count: number) => 9 - count,
  }))();
  const fragment = await serveRegion(get("text/html"), region);
  const reader = frames(
    await serveRegion(get(live), region, { maxAgeMs: 1000 }),
  );
  const first = await reader.next();
  store.set(0);
  const empty = await reader.next();
  store.set(-1);
  const closed = await reader.next();
  await reader.stop();

  assertEquals([await fragment.text(), first, empty, closed], [
    "<!--hsx-revision:7--><b>2</b><!---->",
    "<!--hsx-revision:7--><b>2</b><!---->",
    "<!--hsx-revision:9--><!---->",
    '<p role="alert">closed</p><!---->',
  ]);
});

Deno.test("a region with an invalid revision shows only its failed view", async () => {
  for (const value of [-1, 1.5, Infinity, 9007199254740992]) {
    const region = { ...stockRegion(createStore(2)), revision: () => value };
    const response = await serveRegion(get("text/html"), region, {
      reportError: () => {},
    });
    assertEquals(await response.text(), '<p role="alert">unavailable</p>');
  }
});

Deno.test("a live region sends each new state, also an empty one", async () => {
  const store = createStore(2);
  // The limit makes a missing frame fail the test, and not stop it.
  const reader = frames(
    await serveRegion(get(live), stockRegion(store), { maxAgeMs: 1000 }),
  );

  assertEquals(await reader.next(), "<b>2</b><!---->");
  store.set(0);
  assertEquals(await reader.next(), "<!---->");
  store.set(5);
  store.set(6);
  assertEquals(await reader.next(), "<b>6</b><!---->");
  await reader.stop();
});

Deno.test("a defect shows the failed view, and only the server sees its cause", async () => {
  const throws: Source<never> = () => {
    throw new Error("secret detail");
  };
  const hasNoState: Source<never> = async function* () {};
  for (const source of [throws, hasNoState]) {
    for (const accept of ["text/html", live]) {
      const reported: unknown[] = [];
      const region: Region<number, never> = {
        ...stockRegion(createStore(1)),
        source,
        failed: (error) => error.tag,
      };
      const response = await serveRegion(get(accept), region, {
        reportError: (cause) => void reported.push(cause),
      });
      const text = await response.text();

      assertStringIncludes(text, "unavailable");
      assertEquals(text.includes("secret"), false);
      assertEquals(reported.length, 1);
    }
  }
});

Deno.test("a live connection ends after its time limit, and lets the browser return", async () => {
  const store = createStore(3);
  const region = stockRegion(store);
  const limited = await serveRegion(get(live), region, { maxAgeMs: 20 });

  const text = await limited.text();
  assertStringIncludes(text, "<b>3</b>");
  assertEquals(text.includes("hsx-sse-close"), false);
  assertEquals(store.subscriptions(), 0);

  const unlimited = frames(
    await serveRegion(get(live), region, { maxAgeMs: Infinity }),
  );
  await unlimited.next();
  await pause(20);
  assertEquals(store.subscriptions(), 1);
  await unlimited.stop();
});

Deno.test("place makes a live region that replaces its nodes, or morphs them", () => {
  const region = stockRegion(createStore(1));
  const replaced = renderHtml(place(region, "Loading", true));
  const morphed = renderHtml(place(region, "Loading", "morph"));
  assertStringIncludes(replaced, 'hx-swap="innerHTML"');
  assertStringIncludes(morphed, 'hx-swap="innerMorph"');
  assertEquals(morphed.replace("innerMorph", "innerHTML"), replaced);
  assertEquals(
    renderHtml(place(region, "Loading")).includes("data-hsx-sse-connect"),
    false,
  );
});
