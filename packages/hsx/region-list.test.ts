import { assertEquals, assertRejects } from "@std/assert";
import { id, route } from "./hsx-types.ts";
import { jsx } from "./jsx-runtime.ts";
import {
  changes,
  fail,
  ok,
  type Region,
  serveRegion,
  share,
  watch,
} from "./regions.ts";

const href = route("/room").bind();
const get = (accept = "text/event-stream") =>
  new Request("http://localhost/room", { headers: { accept } });

const press: Region<number, never> = {
  target: id("press"),
  href,
  async *source() {
    yield ok(7);
  },
  revision: (count) => count,
  view: (count) => `${count} copies`,
  failed: (error) => error.tag,
};

const job: Region<string, { readonly tag: "held" }> = {
  target: id("job"),
  href,
  async *source() {
    yield fail({ tag: "held" } as const);
    yield ok("ready");
  },
  view: (title) => title,
  failed: (error) => error.tag,
};

function checkViewType() {
  const wrong = { ...press, view: (value: string) => value };
  // @ts-expect-error The press supplies numbers to its view.
  void serveRegion(get(), [job, wrong]);
}

void checkViewType;

const frames = (response: Response) => {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  return {
    next: async () => decoder.decode((await reader.read()).value),
    cancel: () => reader.cancel(),
  };
};

Deno.test("HTML gives the first state of each region under its target ID", async () => {
  const response = await serveRegion(get("text/html"), [press, job]);
  assertEquals(response.headers.get("vary"), "accept");
  assertEquals(
    await response.text(),
    '<div id="press"><!--hsx-revision:7-->7 copies<!----></div>' +
      '<div id="job">held<!----></div>',
  );
});

Deno.test("a duplicate target names the region in a TypeError", async () => {
  const other = { ...job, target: press.target };
  await assertRejects(
    () => serveRegion(get(), [press, other]),
    TypeError,
    "#press",
  );
  await assertRejects(
    () => serveRegion(get("text/html"), [press, other]),
    TypeError,
    "#press",
  );
});

Deno.test("a target named after the close event still sends a state", async () => {
  const response = await serveRegion(get(), [{
    ...press,
    target: id("hsx-sse-close"),
  }]);
  assertEquals(response.headers.get("vary"), "accept");
  assertEquals(
    await response.text(),
    "event: #hsx-sse-close\ndata: <!--hsx-revision:7-->7 copies<!---->\n\n" +
      "event: hsx-sse-close\ndata: \n\n",
  );
});

Deno.test("a fault reports privately while a waiting region can still finish", async () => {
  const ready = Promise.withResolvers<void>();
  const late = {
    ...press,
    async *source() {
      await ready.promise;
      yield ok(7);
    },
  };
  const fault = new Error("private");
  const broken: typeof job = {
    ...job,
    source: () => {
      throw fault;
    },
  };
  const childFault = new Error("private child");
  const child = () => {
    throw childFault;
  };
  const label: typeof press = {
    ...press,
    target: id("label"),
    view: () => jsx(child, {}),
  };
  const reported: unknown[] = [];
  const stream = frames(
    await serveRegion(get(), [late, broken, label], {
      maxAgeMs: 500,
      reportError: (cause) => void reported.push(cause),
    }),
  );
  assertEquals([await stream.next(), await stream.next()].sort(), [
    "event: #job\ndata: unavailable\n\n",
    "event: #label\ndata: unavailable\n\n",
  ]);
  assertEquals(new Set(reported), new Set([fault, childFault]));
  ready.resolve();
  assertEquals(
    await stream.next(),
    "event: #press\ndata: <!--hsx-revision:7-->7 copies<!---->\n\n",
  );
  assertEquals(await stream.next(), "event: hsx-sse-close\ndata: \n\n");
  assertEquals(await stream.next(), "");
});

Deno.test("a broken failed view ends the answer and keeps both causes private", async () => {
  const child = () => {
    throw new Error("child");
  };
  const broken = {
    ...press,
    view: () => jsx(child, {}),
    failed: () => {
      throw new Error("fallback");
    },
  };
  const reported: unknown[] = [];
  const reportError = (cause: unknown) => void reported.push(cause);
  const response = await serveRegion(get(), [broken], { reportError });
  assertEquals(
    await response.text(),
    'event: error\ndata: {"error":"Stream failed."}\n\n' +
      "event: hsx-sse-close\ndata: \n\n",
  );
  assertEquals(reported, [new Error("child"), new Error("fallback")]);
  await assertRejects(
    () => serveRegion(get("text/html"), [broken], { reportError }),
    Error,
    "fallback",
  );
});

Deno.test("a shared failed view that throws ends the stream without a retry", async () => {
  const broken = share((): typeof job => ({
    ...job,
    failed: (error) => {
      if (error.tag === "held") throw new Error("held view");
      return error.tag;
    },
  }));
  const reported: unknown[] = [];
  const response = await serveRegion(get(), [broken()], {
    maxAgeMs: 500,
    reportError: (cause) => void reported.push(cause),
  });
  assertEquals(
    await response.text(),
    'event: error\ndata: {"error":"Stream failed."}\n\n' +
      "event: hsx-sse-close\ndata: \n\n",
  );
  assertEquals(reported, [new Error("held view")]);
});

Deno.test("a slow reader gets only the newest state of each target", async () => {
  const start = Promise.withResolvers<void>();
  const doneA = Promise.withResolvers<void>();
  const doneB = Promise.withResolvers<void>();
  const a = {
    ...press,
    async *source() {
      yield ok(1);
      await start.promise;
      yield ok(2);
      yield ok(3);
      doneA.resolve();
    },
  };
  const b = {
    ...job,
    async *source() {
      await start.promise;
      yield ok("queued");
      yield ok("printing");
      doneB.resolve();
    },
  };
  const stream = frames(await serveRegion(get(), [a, b], { maxAgeMs: 500 }));
  await stream.next();
  start.resolve();
  await Promise.all([doneA.promise, doneB.promise]);
  assertEquals([await stream.next(), await stream.next()].sort(), [
    "event: #job\ndata: printing<!---->\n\n",
    "event: #press\ndata: <!--hsx-revision:3-->3 copies<!---->\n\n",
  ]);
  assertEquals(await stream.next(), "event: hsx-sse-close\ndata: \n\n");
});

Deno.test("a list joins the shared live state while HTML reads fresh data", async () => {
  const updates = changes();
  let count = 7;
  const open = share((): typeof press => ({
    ...press,
    source: watch(updates.on(), () => Promise.resolve(ok(count))),
  }));
  const options = { maxAgeMs: 500 };
  const first = frames(await serveRegion(get(), open(), options));
  assertEquals(
    await first.next(),
    "event: message\ndata: <!--hsx-revision:7-->7 copies<!---->\n\n",
  );
  count = 8;
  const second = frames(await serveRegion(get(), [open()], options));
  assertEquals(
    await second.next(),
    "event: #press\ndata: <!--hsx-revision:7-->7 copies<!---->\n\n",
  );
  const html = await serveRegion(get("text/html"), [open()]);
  assertEquals(
    await html.text(),
    '<div id="press"><!--hsx-revision:8-->8 copies<!----></div>',
  );
  await first.cancel();
  updates.notify();
  assertEquals(
    await second.next(),
    "event: #press\ndata: <!--hsx-revision:8-->8 copies<!---->\n\n",
  );
  await second.cancel();
});

for (
  const [reason, maxAgeMs] of [
    ["until", Infinity],
    ["maxAgeMs", 20],
    ["cancel", Infinity],
  ] as const
) {
  Deno.test(`${reason} stops both sources without a close event`, async () => {
    const active = new Set<string>();
    const wall = ["left", "right"].map((name) => ({
      ...press,
      target: id(name),
      source: watch(() => {
        active.add(name);
        return () => void active.delete(name);
      }, () => Promise.resolve(ok(7))),
    }));
    const session = new AbortController();
    const stream = frames(
      await serveRegion(get(), wall, {
        until: session.signal,
        maxAgeMs,
      }),
    );
    await stream.next();
    await stream.next();
    assertEquals(active, new Set(["left", "right"]));
    await {
      until: () => session.abort(),
      cancel: stream.cancel,
      maxAgeMs: () => undefined,
    }[reason]();
    // Only `until` makes the browser return at once.
    assertEquals(
      await stream.next(),
      reason === "until" ? "retry: 0\n\n" : "",
    );
    assertEquals(active.size, 0);
  });
}
