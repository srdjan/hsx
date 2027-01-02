// @light-fp adapter -- streams an HTTP response
/**
 * Server-Sent Events rendering support for HSX.
 *
 * Produces SSE responses from async iterables of Renderable values,
 * compatible with HTMX's SSE extension for streaming widget updates.
 *
 * @module sse
 */

import { reportFailure } from "./report-failure.ts";
import type { Renderable } from "./jsx-runtime.ts";
import { renderHtml, type RenderHtmlOptions } from "./render.ts";

// =============================================================================
// Types
// =============================================================================

/**
 * The values of a stream. Use the function form when the source waits for
 * events: its signal aborts when the client leaves or the stream fails.
 */
export type SSESource =
  | AsyncIterable<Renderable>
  | ((signal: AbortSignal) => AsyncIterable<Renderable>);

/** Options for SSE response generation. */
export type SSEOptions = {
  /** SSE event name. Defaults to "message". */
  readonly event?: string;
  /** Render options passed through to renderHtml. */
  readonly renderOptions?: RenderHtmlOptions;
  /**
   * Closes the connection after this time without the final close frame. A
   * browser that can resume the stream then connects again. Default: no limit.
   */
  readonly maxAgeMs?: number;
  /**
   * Closes the connection when this signal aborts. A browser that can resume
   * the stream connects again at once, so the route checks the access again.
   */
  readonly until?: AbortSignal;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: (cause: unknown) => void | Promise<void>;
};

export type SSEFrame = {
  readonly event: string;
  readonly data: string;
  readonly id?: string;
  readonly retry?: number;
};

function assertEventName(event: string): void {
  if (event.length === 0 || /[\r\n\0]/.test(event)) {
    throw new TypeError("Invalid SSE event name");
  }
}

// =============================================================================
// SSE Encoding
// =============================================================================

const TEXT_ENCODER = new TextEncoder();
const PUBLIC_STREAM_ERROR = "Stream failed.";
/** The wait of Chrome before it opens a closed stream again. */
const NORMAL_RETRY_MS = 3000;
/** A longer timer runs at once. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Terminal frame name. A browser `EventSource` reconnects whenever the server
 * closes the stream, which for an AI response would replay the whole turn, so
 * every HSX SSE producer sends this event as its last frame and the client bus
 * closes the connection when it arrives.
 */
export const SSE_CLOSE_EVENT = "hsx-sse-close";

/**
 * Encode an SSE frame from event name and data string.
 * Multi-line data is split into multiple `data:` lines per SSE spec.
 */
export function encodeSSEFrame(frame: SSEFrame): Uint8Array {
  assertEventName(frame.event);
  if (frame.id !== undefined && /[\r\n\0]/.test(frame.id)) {
    throw new TypeError("Invalid SSE event id");
  }
  if (
    frame.retry !== undefined &&
    (!Number.isSafeInteger(frame.retry) || frame.retry < 0)
  ) {
    throw new TypeError("Invalid SSE retry value");
  }
  const head = `${frame.id !== undefined ? `id: ${frame.id}\n` : ""}${
    frame.retry !== undefined ? `retry: ${frame.retry}\n` : ""
  }event: ${frame.event}\n`;
  // Fast path: SSR HTML is usually single-line, avoiding regex split + join.
  if (!frame.data.includes("\n") && !frame.data.includes("\r")) {
    return TEXT_ENCODER.encode(`${head}data: ${frame.data}\n\n`);
  }
  const lines: string[] = [];
  // The SSE parser breaks lines on CR, LF, or CRLF, so splitting on LF alone
  // would let a bare CR in rendered HTML start a new field line - enough to
  // forge a close frame from user content.
  for (const line of frame.data.split(/\r\n|\r|\n/)) {
    lines.push(`data: ${line}`);
  }
  return TEXT_ENCODER.encode(`${head}${lines.join("\n")}\n\n`);
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Render an async iterable of Renderable values as a Server-Sent Events response.
 *
 * Each yielded Renderable is rendered to HTML via renderHtml() and emitted
 * as an SSE data frame, followed by a single SSE_CLOSE_EVENT frame. Pairs with
 * the HSX client bus, which owns the EventSource because HTMX 4 dropped SSE
 * from core:
 *
 * ```tsx
 * <div sseConnect="/stream" sseSwap="message" swap="beforeend">
 *   {/* widgets appear here as SSE events arrive *\/}
 * </div>
 * ```
 *
 * A source that waits for events must stop when the client leaves. A plain
 * iterable cannot: a generator runs its `finally` only after its current
 * `await` ends. Pass a function, and give its signal to each wait.
 *
 * @param source - Async iterable of Renderable values, or a function that
 * takes an AbortSignal and returns one
 * @param options - SSE and render options
 * @returns HTTP Response with Content-Type: text/event-stream
 */
export function renderSSE(
  source: SSESource,
  options: SSEOptions = {},
): Response {
  const event = options.event ?? "message";
  assertEventName(event);
  const renderOpts = options.renderOptions ?? {};
  return streamSSE(
    typeof source === "function" ? source : () => source,
    (view) => ({ event, data: renderHtml(view, renderOpts) }),
    options,
  );
}

export function streamSSE<T>(
  source: (signal: AbortSignal) => AsyncIterable<T>,
  frame: (value: T) => SSEFrame,
  options: SSEOptions,
): Response {
  const reportError = options.reportError ?? console.error;
  const maxAgeMs = options.maxAgeMs ?? Infinity;
  const abort = new AbortController();
  const iterator = source(abort.signal)[Symbol.asyncIterator]();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finalize = (): void => {
    clearTimeout(timer);
    abort.abort();
    try {
      void Promise.resolve(iterator.return?.()).catch((cause) =>
        reportFailure(reportError, cause)
      );
    } catch (cause) {
      reportFailure(reportError, cause);
    }
  };

  // After the stream closes, the source can still yield or abort. Both are normal.
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const end = (retry?: number): void => {
        cancelled = true;
        finalize();
        if (retry !== undefined) {
          controller.enqueue(TEXT_ENCODER.encode(`retry: ${retry}\n\n`));
        }
        controller.close();
      };
      // The browser returns at once, so the route checks the access again. When
      // the route accepts it with the same signal, the normal wait comes back.
      if (options.until?.aborted) return end(NORMAL_RETRY_MS);
      options.until?.addEventListener("abort", () => end(0), {
        signal: abort.signal,
      });
      if (!Number.isFinite(maxAgeMs)) return;
      timer = setTimeout(() => end(), Math.min(maxAgeMs, MAX_TIMER_MS));
    },
    async pull(controller) {
      try {
        while (true) {
          const next = await iterator.next();
          if (cancelled) return;
          if (next.done) {
            clearTimeout(timer);
            abort.abort();
            controller.enqueue(
              encodeSSEFrame({ event: SSE_CLOSE_EVENT, data: "" }),
            );
            controller.close();
            return;
          }
          const nextFrame = frame(next.value);
          if (nextFrame.data.length > 0) {
            controller.enqueue(encodeSSEFrame(nextFrame));
            return;
          }
        }
      } catch (error) {
        if (cancelled) return;
        finalize();
        reportFailure(reportError, error);
        controller.enqueue(encodeSSEFrame({
          event: "error",
          data: JSON.stringify({ error: PUBLIC_STREAM_ERROR }),
        }));
        controller.enqueue(
          encodeSSEFrame({ event: SSE_CLOSE_EVENT, data: "" }),
        );
        controller.close();
      }
    },
    cancel() {
      cancelled = true;
      finalize();
    },
  }, { highWaterMark: 0 });

  return createSSEResponse(stream);
}

/** Create an HTTP Response with SSE headers from a ReadableStream. */
export function createSSEResponse(
  stream: ReadableStream<Uint8Array>,
): Response {
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "connection": "keep-alive",
    },
  });
}
