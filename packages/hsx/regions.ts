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
import type { Result } from "./result.ts";
import { renderSSE } from "./sse.ts";

export { type Fail, fail, match, type Ok, ok, type Result } from "./result.ts";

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

const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;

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

/**
 * Put a region in a page. The page shows the fallback until the region arrives.
 *
 * @param live - Keep the region current through Server-Sent Events. Without it,
 * HTMX loads the region one time.
 */
export const place = <T, E>(
  region: Region<T, E>,
  fallback: Renderable,
  live = false,
): Renderable =>
  jsx("div", {
    id: idName(region.target),
    swap: "innerHTML",
    ...(live
      ? { sseConnect: region.href.path, sseResume: true }
      : { get: region.href, trigger: "load" }),
    children: fallback,
  });
