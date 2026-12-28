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
import { render, unsafeHtml } from "./render.ts";
import { reportFailure } from "./report-failure.ts";
import { fail, type Result } from "./result.ts";
import { MAX_TIMER_MS, renderSSE } from "./sse.ts";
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

/**
 * Create a source from a change feed. It subscribes before it reads, so it
 * misses no change. When changes arrive faster than the client reads them, it
 * skips the old states.
 *
 * @param subscribe - Calls `wake` after each change, and returns the function
 * that stops this
 * @param read - Reads the complete current state
 */
export const watch = <T>(
  subscribe: (wake: () => void) => () => void,
  read: (signal: AbortSignal) => Promise<T>,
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
        yield await read(signal);
        await change.promise;
      }
    } finally {
      stop();
    }
  };

/** The view of each state. A defect gives the `failed` view, and ends. */
async function* views<T, E>(
  region: Region<T, E>,
  signal: AbortSignal,
  reportError: (cause: unknown) => void | Promise<void>,
): AsyncGenerator<Renderable> {
  let hasState = false;
  try {
    for await (const state of region.source(signal)) {
      hasState = true;
      const view = state.ok
        ? region.view(state.value)
        : region.failed(state.error);
      yield [view, END];
    }
    if (!hasState) throw new Error("The source ended without a state.");
  } catch (cause) {
    if (signal.aborted) return;
    reportFailure(reportError, cause);
    yield region.failed(UNAVAILABLE);
  }
}

/**
 * Answer a GET request for a region.
 *
 * An `EventSource` gets each state as a Server-Sent Event. Each other request
 * gets the first state as HTML. Check the access before you call this function.
 */
export const serveRegion = async <T, E>(
  request: Request,
  region: Region<T, E>,
  options: ServeRegionOptions = {},
): Promise<Response> => {
  const { maxAgeMs = DEFAULT_MAX_AGE_MS, reportError = console.error } =
    options;

  if (request.headers.get("accept")?.includes("text/event-stream")) {
    const response = renderSSE(
      (signal) => views(region, signal, reportError),
      { maxAgeMs, reportError },
    );
    response.headers.set("vary", "accept");
    return response;
  }

  const own = new AbortController();
  const signal = AbortSignal.any([request.signal, own.signal]);
  const headers = { vary: "accept" };
  try {
    for await (const view of views(region, signal, reportError)) {
      return render(view, { headers });
    }
    // Only an aborted request gets here.
    return render(null, { headers });
  } finally {
    own.abort();
  }
};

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
 * @param live - Keep the region current through Server-Sent Events
 */
export const place = <T, E>(
  region: Region<T, E>,
  fallback: Renderable,
  live = false,
): Renderable => {
  const { target, href, source, view, failed } = region;
  const loader = jsx("div", {
    get: href,
    trigger: "load",
    target,
    swap: "innerHTML",
    children: fallback,
  });
  return jsx("div", {
    id: idName(target),
    ...(live &&
      { sseConnect: href.path, sseResume: true, swap: "innerHTML" }),
    children: stateNode(
      (signal) => firstState(source, signal),
      { fallback, view, failed },
      live ? fallback : loader,
    ),
  });
};
