// @light-fp adapter -- serves HTTP requests
/**
 * HSX Regions - one part of a page, written once.
 *
 * A region has a target, a view for its state, and a source that can stop. The
 * page shows it with `place()`, and its route answers with `serveRegion()`: HTML
 * for HTMX, or a stream of Server-Sent Events for a live region.
 *
 * @example
 * ```tsx
 * import { id, route } from "@srdjan/hsx";
 * import { place, type Region, serveRegion, watch } from "@srdjan/hsx/regions";
 *
 * const stockRoute = route("/stock");
 *
 * const stock: Region<number, StockError> = {
 *   target: id("stock"),
 *   href: stockRoute.bind(),
 *   source: watch(shop.onStockChange, () => shop.readStock()),
 *   view: (count) => <output>{count} available</output>,
 *   failed: (error) => <p role="alert">{error.tag}</p>,
 * };
 *
 * // In the page:
 * place(stock, <Loading />, true);
 *
 * // At the route:
 * if (stockRoute.match(pathname)) return serveRegion(request, stock);
 * ```
 *
 * @module
 */

import { type BoundRoute, type Id, idName } from "./hsx-types.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { render, renderHtml, unsafeHtml } from "./render.ts";
import { reportFailure } from "./report-failure.ts";
import { fail, ok, type Result } from "./result.ts";
import { MAX_TIMER_MS, renderSSE, type SSEFrame, streamSSE } from "./sse.ts";
import { late } from "./stream.ts";

export { type Fail, fail, match, type Ok, ok, type Result } from "./result.ts";
export { renderStream, type StreamOptions } from "./stream.ts";
export { STREAM_SCRIPT_HASH } from "./stream-script.ts";

/**
 * The complete current state, and again after each change. The source stops when
 * the signal aborts.
 */
export type Source<T> = (signal: AbortSignal) => AsyncIterable<T>;

/**
 * The source threw an error, or ended without a state. The view gets no detail:
 * the cause goes to `reportError`.
 */
export type LoadFault = { readonly tag: "unavailable" };

/** One part of a page. `E` is the type of the failures that you expect. */
export type Region<T, E> = {
  /** The ID of the element that `place()` creates. */
  readonly target: Id<string>;
  /** The route that answers with `serveRegion()`. */
  readonly href: BoundRoute;
  readonly source: Source<Result<T, E>>;
  /**
   * A live region ignores older snapshots from HTTP and SSE. Return a
   * nonnegative safe integer that increases with each change to the data.
   * This number is independent of the SSE event ID.
   */
  readonly revision?: (value: T) => number;
  readonly view: (value: T) => Renderable;
  readonly failed: (error: E | LoadFault) => Renderable;
};

export type ServeRegionOptions = {
  /**
   * The longest time that one live connection stays open. The browser then
   * connects again, so the route checks the access again. `Infinity` sets no
   * limit.
   * @default 300_000 (5 minutes)
   */
  readonly maxAgeMs?: number;
  /**
   * Ends the live connection when this signal aborts, for example at a sign-out.
   * The browser then connects again, so the route checks the access again.
   */
  readonly until?: AbortSignal;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: (cause: unknown) => void | Promise<void>;
};

/** The views of one part of a streamed page. */
export type DeferOptions<T, E> = {
  /** The page shows this until the data arrives. */
  readonly fallback: Renderable;
  readonly view: (value: T) => Renderable;
  readonly failed: (error: E | LoadFault) => Renderable;
  /**
   * The longest time that the page waits for the data. After it, the signal
   * aborts and the page shows `failed`.
   * @default 10_000
   */
  readonly timeoutMs?: number;
};

const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 10_000;

const UNAVAILABLE: LoadFault = { tag: "unavailable" };

/**
 * Ends each state. renderSSE and the client bus skip an empty frame, but a state
 * with an empty view must clear the region.
 */
const END = unsafeHtml("<!---->");

// A variadic tail has no last segment. Build its prefixes from the front.
type Prefix<Key extends readonly string[]> = Key extends
  readonly [...infer Rest extends string[], string] ? Key | Prefix<Rest>
  : Key extends
    readonly [infer Head extends string, ...infer Tail extends string[]]
    ? [] | [Head, ...Prefix<Tail>]
  : Key;

/** A local change feed for a complete key and its prefixes. */
export type Changes<Key extends readonly string[] = []> = {
  /** Pass this subscription to `watch`. An empty prefix selects all changes. */
  readonly on: (...prefix: Prefix<Key>) => (wake: () => void) => () => void;
  /** After a write commits, wake the readers that depend on this key. */
  readonly notify: (...key: Key) => void;
};

/**
 * Create one feed per application. A notice carries no data. Each reader
 * loads its own view. Only subscribers to this instance receive notices.
 *
 * @example
 * ```ts
 * const stock = changes<[shop: string, item: string]>();
 * const totals = watch(stock.on("north"), readTotals);
 * const tea = watch(stock.on("north", "tea"), readTea);
 * stock.notify("north", "tea"); // Both views read again.
 * ```
 */
export const changes = <Key extends readonly string[] = []>(): Changes<Key> => {
  const groups = new Map<string, Set<() => void>>();
  return {
    on: (...prefix) => (wake) => {
      const name = JSON.stringify(prefix);
      const group = groups.get(name) ?? new Set<() => void>();
      const listener = () => wake();
      group.add(listener);
      groups.set(name, group);
      return () => {
        if (group.delete(listener) && group.size === 0) groups.delete(name);
      };
    },
    notify: (...key) => {
      // A wake can change subscriptions at any prefix of this key.
      const pending: (() => void)[] = [];
      for (let n = key.length; n >= 0; n--) {
        const group = groups.get(JSON.stringify(key.slice(0, n)));
        group?.forEach((wake) => pending.push(wake));
      }
      pending.forEach((wake) => wake());
    },
  };
};

/** Ends after the time, or at once with an abort. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end);
  });

/**
 * Create a source from a change feed. It subscribes before it reads, so it
 * misses no change. When changes arrive faster than the client reads them, it
 * skips the old states. Thus it does not fit a log, where each entry counts.
 *
 * @param subscribe - Calls `wake` after each change, and returns the function
 * that stops this
 * @param read - Reads the complete current state
 * @param options - `minIntervalMs` is the shortest time between the starts of
 * two reads. The first change after a quiet time still comes at once, and the
 * last change always arrives.
 */
export const watch = <T>(
  subscribe: (wake: () => void) => () => void,
  read: (signal: AbortSignal) => Promise<T>,
  options?: { readonly minIntervalMs: number },
): Source<T> =>
  async function* (signal) {
    let change = Promise.withResolvers<void>();
    const wake = () => change.resolve();
    const stop = subscribe(wake);
    signal.addEventListener("abort", wake, { once: true });
    try {
      while (!signal.aborted) {
        // Set before the read, so a change during the read causes one more read.
        change = Promise.withResolvers<void>();
        const next = performance.now() + (options?.minIntervalMs ?? 0);
        yield await read(signal);
        await change.promise;
        const rest = next - performance.now();
        if (rest > 0 && !signal.aborted) await pause(rest, signal);
      }
    } finally {
      stop();
    }
  };

const regionView = <T, E>(region: Region<T, E>, value: T): Renderable => {
  if (region.revision === undefined) return region.view(value);
  const revision = region.revision(value);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new RangeError(
      "Region.revision must return a nonnegative safe integer.",
    );
  }
  return [unsafeHtml(`<!--hsx-revision:${revision}-->`), region.view(value)];
};

/** The view of each state. A defect gives the `failed` view, and ends. */
async function* views<T, E>(
  region: Region<T, E>,
  signal: AbortSignal,
  reportError: (cause: unknown) => void | Promise<void>,
): AsyncGenerator<Renderable> {
  let hasState = false;
  let renderingFailure = false;
  try {
    for await (const state of region.source(signal)) {
      hasState = true;
      renderingFailure = !state.ok;
      const view = state.ok
        ? regionView(region, state.value)
        : region.failed(state.error);
      // Render here so a child component can fail only this region.
      yield unsafeHtml(renderHtml([view, END]));
      renderingFailure = false;
    }
    if (!hasState) throw new Error("The source ended without a state.");
  } catch (cause) {
    if (signal.aborted) return;
    if (renderingFailure) throw cause;
    reportFailure(reportError, cause);
    yield unsafeHtml(renderHtml(region.failed(UNAVAILABLE)));
  }
}

type LiveViews = (
  signal: AbortSignal,
  reportError: (cause: unknown) => void | Promise<void>,
) => AsyncIterable<Renderable>;

/** The live views of each region that `share()` made. */
const sharedViews = new WeakMap<object, LiveViews>();

/** The newest view of a shared region. `done` marks the last one. */
type Shown = { readonly view: Renderable; readonly done: boolean };

/** Runs one source, and gives its newest view to each client. */
const startShared = <T, E>(
  region: Region<T, E>,
  reportError: (cause: unknown) => void | Promise<void>,
  onEnd: () => void,
): Source<Shown> => {
  const own = new AbortController();
  const wakes = new Set<() => void>();
  const first = Promise.withResolvers<Shown>();
  let newest = first.promise;
  let clients = 0;
  const end = (): void => {
    if (own.signal.aborted) return;
    own.abort();
    onEnd();
  };
  const run = async (): Promise<Shown> => {
    let view: Renderable = null;
    for await (const next of views(region, own.signal, reportError)) {
      view = next;
      const shown = { view, done: false };
      first.resolve(shown);
      newest = Promise.resolve(shown);
      wakes.forEach((wake) => wake());
    }
    return { view, done: true };
  };
  const last = run();
  last.then(first.resolve, first.reject).then(() => {
    newest = last;
    end();
    wakes.forEach((wake) => wake());
  });
  const states = watch((wake) => {
    wakes.add(wake);
    return () => void wakes.delete(wake);
  }, () => newest);
  return (signal) => {
    clients++;
    signal.addEventListener("abort", () => {
      if (--clients === 0) end();
    }, { once: true });
    return states(signal);
  };
};

/**
 * Give all live clients with the same key one source and one render.
 *
 * Without this, each live client reads the data again after each change. A page
 * and a fragment still read the data themselves, so a user sees their own change.
 *
 * All clients with one key get the same HTML. So the key must contain each fact
 * that decides who can see the region, such as a tenant or a role. Call this
 * once, and keep the result for the life of the server.
 *
 * @param open - Makes the region for a key
 *
 * @example
 * ```tsx
 * const scores = share((game: string): Region<Score[], never> => ({
 *   target: id("scores"),
 *   href: scoresRoute.bind({ game }),
 *   source: watch(onScore, async () => ok(await readScores(game))),
 *   view: (rows) => <Scores rows={rows} />,
 *   failed: () => <p role="alert">There are no scores now.</p>,
 * }));
 *
 * serveRegion(request, scores("chess"));
 * ```
 */
export const share = <Key extends readonly string[], T, E>(
  open: (...key: Key) => Region<T, E>,
): (...key: Key) => Region<T, E> => {
  const running = new Map<string, Source<Shown>>();
  return (...key) => {
    const name = JSON.stringify(key);
    const region = { ...open(...key) };
    sharedViews.set(region, async function* (signal, reportError) {
      const source = running.get(name) ??
        startShared(region, reportError, () => running.delete(name));
      running.set(name, source);
      let last: Renderable;
      for await (const { view, done } of source(signal)) {
        if (view !== last) yield view;
        last = view;
        if (done) return;
      }
    });
    return region;
  };
};

/** The state of the work for one key. */
export type WorkState<T> = {
  /**
   * `idle`: no run is known. `stopping`: `stop` was called, and the run has not
   * ended. `stopped`: the run has ended after a stop, so it writes nothing more.
   */
  readonly status:
    | "idle"
    | "running"
    | "stopping"
    | "stopped"
    | "done"
    | "failed";
  /** The last value of the newest run. A run without a value has none. */
  readonly value?: T;
};

/** Long work that `work()` made. The arguments are the key. */
export type Work<Key extends readonly string[], T> = {
  /** Starts a run. `false`: this key has a run that has not ended. */
  readonly start: (...key: Key) => boolean;
  /** Stops the run. `false`: no run is active, or it stops already. */
  readonly stop: (...key: Key) => boolean;
  /** The present state, and again after each change. It never ends itself. */
  readonly source: (...key: Key) => Source<Result<WorkState<T>, never>>;
};

export type WorkOptions = {
  /** Private sink for the cause of a failed run. Default: `console.error`. */
  readonly reportError?: (cause: unknown) => void | Promise<void>;
};

/** `work()` keeps this number of ended runs that no person watches. */
const ENDED_RUNS = 100;

/**
 * Long work that continues when no person watches it, such as an import.
 *
 * A key has at most one run. `run` gives a value after each step, and each
 * viewer gets the newest value: a slow viewer does not slow the run. `stop`
 * aborts the signal, and the run gets no step after its present one. A run that
 * throws gets the status `failed`, and its cause goes to `reportError`.
 *
 * The work is in the memory of one process, and it ends with the process. The
 * newest 100 ended runs stay, and each ended run that a person watches. After
 * that, the status of the key is `idle`. So keep the result in your data.
 *
 * Call this once, and keep the result for the life of the server. Check the
 * access before `start`, `stop`, and `serveRegion()`.
 *
 * @param run - Does the work for a key, and gives the progress after each step
 *
 * @example
 * ```tsx
 * const imports = work(async function* (signal, file: string) {
 *   for (let row = await rowsDone(file); row < ROWS; row += 100) {
 *     await writeRows(file, row, 100, signal);
 *     yield row + 100;
 *   }
 * });
 *
 * const progress = (file: string): Region<WorkState<number>, never> => ({
 *   target: id("progress"),
 *   href: progressRoute.bind({ file }),
 *   source: imports.source(file),
 *   view: ({ status, value = 0 }) => <p>{status}: {value} rows</p>,
 *   failed: () => <p role="alert">The import is not available.</p>,
 * });
 *
 * imports.start("contacts"); // In the handler of a POST request.
 * ```
 */
export const work = <Key extends readonly string[], T>(
  run: (signal: AbortSignal, ...key: Key) => AsyncIterable<T>,
  options: WorkOptions = {},
): Work<Key, T> => {
  type Run = { state: WorkState<T>; readonly stop: AbortController };
  const { reportError = console.error } = options;
  const runs = new Map<string, Run>();
  const viewers = new Map<string, Set<() => void>>();
  const status = (name: string) => runs.get(name)?.state.status;
  const active = (name: string): boolean =>
    status(name) === "running" || status(name) === "stopping";
  const set = (name: string, own: Run, state: WorkState<T>): void => {
    own.state = state;
    viewers.get(name)?.forEach((wake) => wake());
  };
  /** Removes the oldest ended runs that no person watches. */
  const forget = (): void => {
    const ended = [...runs.keys()].filter((name) =>
      !active(name) && !viewers.has(name)
    );
    ended.slice(0, -ENDED_RUNS).forEach((name) => runs.delete(name));
  };
  const perform = async (name: string, own: Run, key: Key): Promise<void> => {
    const { signal } = own.stop;
    let failed = false;
    try {
      for await (const value of run(signal, ...key)) {
        set(name, own, { status: own.state.status, value });
        // The loop ends the generator, and waits for its `finally` blocks.
        if (signal.aborted) break;
      }
    } catch (cause) {
      // A step that the stop ends throws the reason, or its own AbortError.
      const stopped = signal.aborted && (cause === signal.reason ||
        cause instanceof Error && cause.name === "AbortError");
      failed = !stopped;
      if (failed) reportFailure(reportError, cause);
    }
    // The newest ended run is the last in the map.
    runs.delete(name);
    runs.set(name, own);
    set(name, own, {
      ...own.state,
      status: failed ? "failed" : signal.aborted ? "stopped" : "done",
    });
    forget();
  };
  return {
    start: (...key) => {
      const name = JSON.stringify(key);
      if (active(name)) return false;
      const own: Run = {
        state: { status: "idle" },
        stop: new AbortController(),
      };
      runs.set(name, own);
      set(name, own, { status: "running" });
      void perform(name, own, key);
      return true;
    },
    stop: (...key) => {
      const name = JSON.stringify(key);
      const own = runs.get(name);
      if (own?.state.status !== "running") return false;
      set(name, own, { ...own.state, status: "stopping" });
      own.stop.abort();
      return true;
    },
    source: (...key) => {
      const name = JSON.stringify(key);
      return watch(
        (wake) => {
          const group = viewers.get(name) ?? new Set<() => void>();
          viewers.set(name, group.add(wake));
          return () => {
            if (!group.delete(wake) || group.size > 0) return;
            viewers.delete(name);
            if (!active(name)) forget();
          };
        },
        () => Promise.resolve(ok(runs.get(name)?.state ?? { status: "idle" })),
      );
    },
  };
};

async function* regionEvents<T, E>(
  regions: readonly Region<T, E>[],
  signal: AbortSignal,
  live: (
    region: Region<T, E>,
    signal: AbortSignal,
  ) => AsyncIterable<Renderable>,
): AsyncGenerator<SSEFrame> {
  // Updating a key keeps its place in the queue. A busy source cannot
  // put a second frame ahead of another region that is ready.
  const pending = new Map<string, string>();
  let active = regions.length;
  let failure: { cause: unknown } | undefined;
  let change = Promise.withResolvers<void>();
  const wake = () => change.resolve();
  signal.addEventListener("abort", wake, { once: true });
  const read = async (region: Region<T, E>) => {
    for await (const view of live(region, signal)) {
      if (signal.aborted) return;
      pending.set(region.target, renderHtml(view) || "<!---->");
      wake();
    }
    active--;
    wake();
  };
  void Promise.all(regions.map(read)).catch((cause) => {
    failure = { cause };
    wake();
  });
  while (!signal.aborted) {
    if (failure) throw failure.cause;
    const next = pending.entries().next();
    if (next.done) {
      if (!active) return;
      change = Promise.withResolvers<void>();
      await change.promise;
      continue;
    }
    const [event, data] = next.value;
    pending.delete(event);
    yield { event, data };
  }
}

type CheckedRegion<R> = R extends Region<infer T, infer E> ? Region<T, E>
  : never;

/**
 * Serve several regions at one URL. Check access to all of them first.
 * Each event uses the target with `#`. A duplicate target causes a TypeError.
 * A slow reader gets the latest pending state per target. The last source
 * ends the stream. HTML gives each target a div with its ID and first state.
 */
export function serveRegion<const R extends readonly unknown[]>(
  request: Request,
  regions: R & { readonly [K in keyof R]: CheckedRegion<R[K]> },
  options?: ServeRegionOptions,
): Promise<Response>;
/**
 * Answer a GET request for a region.
 *
 * An `EventSource` gets each state as a `message` event. Each other request
 * gets the first state as HTML. Check the access before you call this function.
 */
export function serveRegion<T, E>(
  request: Request,
  region: Region<T, E>,
  options?: ServeRegionOptions,
): Promise<Response>;
export async function serveRegion<T, E>(
  request: Request,
  region: Region<T, E> | readonly Region<T, E>[],
  options: ServeRegionOptions = {},
): Promise<Response> {
  const { maxAgeMs = DEFAULT_MAX_AGE_MS, until, reportError = console.error } =
    options;

  const single = "target" in region;
  if (!single) {
    const seen = new Set<string>();
    for (const { target } of region) {
      if (seen.has(target)) throw new TypeError(`Duplicate ${target}`);
      seen.add(target);
    }
  }

  if (request.headers.get("accept")?.includes("text/event-stream")) {
    const live = (member: Region<T, E>, signal: AbortSignal) =>
      sharedViews.get(member)?.(signal, reportError) ??
        views(member, signal, reportError);
    const settings = { maxAgeMs, until, reportError };
    const response = single
      ? renderSSE((signal) => live(region, signal), settings)
      : streamSSE(
        (signal) => regionEvents(region, signal, live),
        (frame) => frame,
        settings,
      );
    response.headers.set("vary", "accept");
    return response;
  }

  const own = new AbortController();
  const signal = AbortSignal.any([request.signal, own.signal]);
  const headers = { vary: "accept" };
  const first = async (member: Region<T, E>) => {
    for await (const view of views(member, signal, reportError)) {
      return single
        ? view
        : jsx("div", { id: idName(member.target), children: view });
    }
    // Only an aborted request gets here.
    return null;
  };
  try {
    return render(
      single ? await first(region) : await Promise.all(region.map(first)),
      { headers },
    );
  } finally {
    own.abort();
  }
}

const rejectOnAbort = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    })
  );

/** Loads one state. A defect or a timeout gives the fault and reports its cause. */
const loadState = async <T, E>(
  load: (signal: AbortSignal) => Promise<Result<T, E>>,
  timeoutMs: number,
  page: AbortSignal,
  report: (cause: unknown) => void,
): Promise<Result<T, E | LoadFault>> => {
  const own = new AbortController();
  const timer = setTimeout(
    () => own.abort(new Error(`No data after ${timeoutMs} ms.`)),
    Math.min(timeoutMs, MAX_TIMER_MS),
  );
  const signal = AbortSignal.any([page, own.signal]);
  try {
    return await Promise.race([load(signal), rejectOnAbort(signal)]);
  } catch (cause) {
    if (!page.aborted) report(cause);
    return fail(UNAVAILABLE);
  } finally {
    clearTimeout(timer);
  }
};

const stateNode = <T, E>(
  load: (signal: AbortSignal) => Promise<Result<T, E>>,
  options: DeferOptions<T, E>,
  /** What a page shows when it is not a stream. */
  children?: Renderable,
): Renderable => {
  const { fallback, view, failed, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  return late({
    fallback,
    children,
    unavailable: () => failed(UNAVAILABLE),
    load: async (signal, report) => {
      const state = await loadState(load, timeoutMs, signal, report);
      return () => state.ok ? view(state.value) : failed(state.error);
    },
  });
};

/**
 * One slow part of a streamed page. It needs no route and no ID.
 *
 * The page goes to the browser at once with the fallback. The part arrives in
 * the same response when its data is ready. Data that is ready at once goes
 * into the page with no fallback. Use it with `renderStream()` or
 * `Page.stream()`.
 *
 * @param load - Reads the data. It starts when the page renders
 *
 * @example
 * ```tsx
 * <section>
 *   {defer((signal) => readReviews(product, signal), {
 *     fallback: <p>Loading reviews</p>,
 *     view: (reviews) => <Reviews reviews={reviews} />,
 *     failed: () => <p role="alert">There are no reviews now.</p>,
 *   })}
 * </section>;
 * ```
 */
export const defer = <T, E>(
  load: (signal: AbortSignal) => Promise<Result<T, E>>,
  options: DeferOptions<NoInfer<T>, E>,
): Renderable => stateNode(load, options);

const firstState = async <T>(
  source: Source<T>,
  signal: AbortSignal,
): Promise<T> => {
  for await (const state of source(signal)) return state;
  throw new Error("The source ended without a state.");
};

/**
 * Put a region in a page. The page shows the fallback until the region arrives.
 *
 * In a streamed page, the first state arrives in the same response. In each
 * other page, the browser requests it.
 *
 * @param live - Keep the region current through Server-Sent Events. `true`
 * replaces the nodes of the region with each state. `"morph"` changes the
 * present nodes with the morph of HTMX, so the focus, the selection, and the
 * scroll position stay. Give an `id` to each element that can move.
 *
 * With `"morph"`, a field with the focus keeps its text. A field without the
 * focus keeps its text while each state has the same `value` for it. To keep a
 * field in each case, give it `morphSkip`.
 *
 * On one page, live regions with the same `href` share one stream. When the
 * client bus starts recovery, it makes one HTML request per `href`.
 * The status 200 makes the region live again. A network failure, 408,
 * 429, or 5xx keeps the last state, sets `data-hsx-live="lost"` and
 * `aria-busy="true"`, and tries again after 1, 2, 4, up to 30 seconds. Each
 * other answer sets `data-hsx-live="ended"`, stops the requests, and puts its
 * HTML fragment, or a fixed message, in the region. The events `liveLost` and
 * `liveBack` tell the page.
 *
 * A live region has a stream only while the page is visible. A hidden tab, and
 * a page in the back/forward cache, close it with no event. A visible page opens
 * a new stream with the present state of each region.
 */
export const place = <T, E>(
  region: Region<T, E>,
  fallback: Renderable,
  live: boolean | "morph" = false,
): Renderable => {
  const { target, href, source, failed } = region;
  const loader = jsx("div", {
    get: href,
    trigger: "load",
    target,
    swap: "innerHTML",
    children: fallback,
  });
  return jsx("div", {
    id: idName(target),
    ...(live && {
      sseConnect: href.path,
      sseResume: true,
      // The client bus recovers only a region with this mark.
      "data-hsx-live": "",
      swap: live === "morph" ? "innerMorph" : "innerHTML",
    }),
    children: stateNode(
      (signal) => firstState(source, signal),
      { fallback, view: (value) => regionView(region, value), failed },
      live ? fallback : loader,
    ),
  });
};
