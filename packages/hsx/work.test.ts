/**
 * Tests for `work()`: a run that continues when no person watches it.
 *
 * Run with: deno test packages/hsx/work.test.ts
 */

import { assert, assertEquals } from "@std/assert";
import { type Source, work, type WorkState } from "./regions.ts";
import type { Result } from "./result.ts";

type States<T> = Source<Result<WorkState<T>, never>>;

/** Reads the present state as a new viewer, and leaves. */
const now = async <T>(source: States<T>): Promise<WorkState<T>> => {
  const own = new AbortController();
  try {
    for await (const state of source(own.signal)) {
      if (state.ok) return state.value;
    }
    throw new Error("The source ended without a state.");
  } finally {
    own.abort();
  }
};

/** Waits until a new viewer gets this status. */
const untilStatus = async <T>(
  source: States<T>,
  status: WorkState<T>["status"],
): Promise<WorkState<T>> => {
  const own = new AbortController();
  const timer = setTimeout(() => own.abort(), 2000);
  try {
    for await (const state of source(own.signal)) {
      if (state.ok && state.value.status === status) return state.value;
    }
    throw new Error(`The status "${status}" did not arrive.`);
  } finally {
    clearTimeout(timer);
    own.abort();
  }
};

/** A viewer that stays, and records each status change that it gets. */
const viewer = <T>(source: States<T>) => {
  const own = new AbortController();
  const seen: string[] = [];
  const read = (async () => {
    for await (const state of source(own.signal)) {
      if (state.ok && seen.at(-1) !== state.value.status) {
        seen.push(state.value.status);
      }
    }
  })();
  return {
    seen,
    leave: () => {
      own.abort();
      return read;
    },
  };
};

const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

Deno.test("work: a run continues with no viewer, and a late viewer gets the present state first", async () => {
  const ended = Promise.withResolvers<void>();
  const count = work(async function* (_signal, name: string) {
    try {
      for (let n = 1; n <= 3; n++) {
        await turn();
        yield `${name}${n}`;
      }
    } finally {
      ended.resolve();
    }
  });
  assertEquals(await now(count.source("a")), { status: "idle" });
  assertEquals(count.start("a"), true);
  assertEquals(await now(count.source("a")), { status: "running" });

  // No viewer is present during the run.
  await ended.promise;
  await turn();
  assertEquals(await now(count.source("a")), { status: "done", value: "a3" });
  assertEquals(await now(count.source("b")), { status: "idle" });
});

Deno.test("work: one key has one run, also while that run stops", async () => {
  const gate = Promise.withResolvers<void>();
  const started: string[] = [];
  const jobs = work(async function* (_signal, name: string) {
    started.push(name);
    yield 1;
    // This step ignores the signal.
    await gate.promise;
    yield 2;
    yield 3;
  });

  assertEquals([jobs.start("a"), jobs.start("a")], [true, false]);
  assertEquals(jobs.start("b"), true);
  await turn();
  assertEquals(jobs.stop("a"), true);
  assertEquals(jobs.stop("a"), false);
  assertEquals(jobs.start("a"), false);
  await turn();
  assertEquals((await now(jobs.source("a"))).status, "stopping");
  assertEquals(started, ["a", "b"]);

  gate.resolve();
  // The step that ran during the stop counts. The run gets no step after it.
  assertEquals(await untilStatus(jobs.source("a"), "stopped"), {
    status: "stopped",
    value: 2,
  });
  assertEquals((await untilStatus(jobs.source("b"), "done")).value, 3);
  assertEquals(jobs.stop("a"), false);
  assertEquals(jobs.start("a"), true);
  assertEquals(started, ["a", "b", "a"]);
  jobs.stop("a");
  gate.resolve();
  await untilStatus(jobs.source("a"), "stopped");
});

Deno.test("work: the status is stopped only after the run has ended", async () => {
  const cleanup = Promise.withResolvers<void>();
  const reported: unknown[] = [];
  let writes = 0;
  const jobs = work(async function* (signal, kind: string) {
    try {
      while (true) {
        await turn();
        if (kind === "throws") signal.throwIfAborted();
        writes++;
        yield writes;
      }
    } finally {
      if (kind === "slow") {
        await cleanup.promise;
        writes += 100;
      }
    }
  }, { reportError: (cause) => void reported.push(cause) });

  jobs.start("slow");
  await untilStatus(jobs.source("slow"), "running");
  const watching = viewer(jobs.source("slow"));
  await turn();
  jobs.stop("slow");
  await turn();
  await turn();
  assertEquals((await now(jobs.source("slow"))).status, "stopping");
  const before = writes;
  cleanup.resolve();
  await untilStatus(jobs.source("slow"), "stopped");
  assertEquals(writes, before + 100);
  await turn();
  assertEquals(watching.seen, ["running", "stopping", "stopped"]);
  await watching.leave();

  // A run that throws because of the stop is stopped, not failed.
  jobs.start("throws");
  await turn();
  jobs.stop("throws");
  assertEquals(
    (await untilStatus(jobs.source("throws"), "stopped")).status,
    "stopped",
  );
  assertEquals(reported, []);
});

Deno.test("work: a fault during a stop is a failure, and an abort error is not", async () => {
  const reported: unknown[] = [];
  const jobs = work(async function* (signal, kind: string) {
    yield 1;
    await new Promise((resolve) => signal.addEventListener("abort", resolve));
    throw kind === "abort"
      ? new DOMException("The write was aborted.", "AbortError")
      : new Error("The last batch is lost.");
  }, { reportError: (cause) => void reported.push(cause) });
  for (const kind of ["abort", "fault"]) {
    jobs.start(kind);
    await turn();
    jobs.stop(kind);
  }
  assertEquals((await untilStatus(jobs.source("abort"), "stopped")).value, 1);
  assertEquals((await untilStatus(jobs.source("fault"), "failed")).value, 1);
  assertEquals(reported.map(String), ["Error: The last batch is lost."]);
});

Deno.test("work: a run that throws fails, keeps its value, and can start again", async () => {
  const reported: unknown[] = [];
  let broken = true;
  const jobs = work(async function* () {
    yield "first";
    await turn();
    if (broken) throw new Error("secret detail");
    yield "second";
  }, { reportError: (cause) => void reported.push(cause) });

  jobs.start();
  assertEquals(await untilStatus(jobs.source(), "failed"), {
    status: "failed",
    value: "first",
  });
  assertEquals(reported.map(String), ["Error: secret detail"]);

  broken = false;
  assertEquals(jobs.start(), true);
  assertEquals((await untilStatus(jobs.source(), "done")).value, "second");
});

Deno.test("work: each viewer sees a new start after the end", async () => {
  const step = Promise.withResolvers<void>();
  let runs = 0;
  const jobs = work(async function* () {
    // The second run is slow before its first value.
    if (++runs === 2) await step.promise;
    else await turn();
    yield runs;
  });
  const viewers = [viewer(jobs.source()), viewer(jobs.source())];
  jobs.start();
  await untilStatus(jobs.source(), "done");
  await turn();
  jobs.start();
  await turn();
  for (const { seen } of viewers) {
    assertEquals(seen, ["idle", "running", "done", "running"]);
  }
  step.resolve();
  await untilStatus(jobs.source(), "done");
  await turn();
  for (const { seen, leave } of viewers) {
    assertEquals(seen.at(-1), "done");
    await leave();
  }
});

Deno.test("work: a viewer that does not read does not slow the run", async () => {
  const jobs = work(async function* () {
    for (let n = 1; n <= 1000; n++) yield n;
  });
  const own = new AbortController();
  const slow = jobs.source()(own.signal)[Symbol.asyncIterator]();
  assertEquals((await slow.next()).value?.ok, true);

  jobs.start();
  assertEquals((await untilStatus(jobs.source(), "done")).value, 1000);
  // The slow viewer gets the newest state, not the 1,000 old ones.
  const next = await slow.next();
  assert(next.value?.ok);
  assertEquals(next.value.value, { status: "done", value: 1000 });
  own.abort();
  await slow.next();
});

Deno.test("work: only the newest 100 ended runs stay, and one that a viewer watches", async () => {
  const jobs = work(async function* (_signal, name: string) {
    yield name;
  });
  const end = async (name: string): Promise<void> => {
    jobs.start(name);
    await untilStatus(jobs.source(name), "done");
  };
  await end("watched");
  const watching = viewer(jobs.source("watched"));
  await end("first");
  // The run that ends has a viewer here, so it does not count at that time.
  for (let n = 0; n <= 100; n++) await end(`run ${n}`);

  assertEquals(await now(jobs.source("first")), { status: "idle" });
  assertEquals((await now(jobs.source("run 0"))).status, "done");
  assertEquals(await now(jobs.source("watched")), {
    status: "done",
    value: "watched",
  });
  assertEquals(watching.seen, ["done"]);
  await watching.leave();
});
