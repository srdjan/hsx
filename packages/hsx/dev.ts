// @light-fp adapter -- wraps Deno.serve during development
/**
 * The open page follows each edit. Load this module before the server:
 *
 * ```sh
 * deno run --watch --preload=jsr:@srdjan/hsx/dev --allow-net server.tsx
 * ```
 *
 * The application does not import it, so it cannot run in production by
 * accident.
 *
 * @module
 */
import devScript from "./runtime/hsx-dev.js" with { type: "text" };
import { createSSEResponse, encodeSSEFrame } from "./sse.ts";

const STREAM_PATH = "/__hsx/dev";
const SCRIPT_PATH = "/__hsx/dev.js";
/** Each start of the server has its own ID, so a page knows that it is old. */
const RUN = crypto.randomUUID();

const pages = new Set<ReadableStreamDefaultController<Uint8Array>>();

const showFault = (cause: unknown): void => {
  const text = cause instanceof Error ? cause.stack ?? cause.message : cause;
  const data = String(text).replaceAll("file://", "")
    .split("\n").slice(0, 6).join("\n");
  for (const page of pages) {
    page.enqueue(encodeSSEFrame({ event: "fault", data }));
  }
};

const openStream = (): Response => {
  let page: ReadableStreamDefaultController<Uint8Array>;
  return createSSEResponse(
    new ReadableStream({
      start(controller) {
        page = controller;
        page.enqueue(encodeSSEFrame({ event: "run", data: RUN }));
        pages.add(page);
      },
      cancel: () => void pages.delete(page),
    }),
  );
};

/** A streamed page stays a stream: the script goes after its last byte. */
const withScript = (response: Response): Response => {
  const headers = new Headers(response.headers);
  if (
    !response.body || headers.has("content-encoding") ||
    !headers.get("content-type")?.startsWith("text/html")
  ) return response;
  let isPage: boolean | undefined;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(bytes, page) {
        isPage ??= /^\s*<(!doctype|html)\b/i.test(
          new TextDecoder().decode(bytes),
        );
        page.enqueue(bytes);
      },
      flush(page) {
        if (!isPage) return;
        const tag = `<script src="${SCRIPT_PATH}" data-run="${RUN}"></script>`;
        page.enqueue(new TextEncoder().encode(tag));
      },
    }),
  );
  headers.delete("content-length");
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

/** The faults can show private data, so another computer gets no script. */
const isLocal = ({ hostname }: URL): boolean =>
  /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);

const wrap =
  (handler: Deno.ServeHandler<Deno.Addr>): Deno.ServeHandler<Deno.Addr> =>
  async (request, info) => {
    const url = new URL(request.url);
    if (!isLocal(url)) return handler(request, info);
    if (url.pathname === STREAM_PATH) return openStream();
    if (url.pathname === SCRIPT_PATH) {
      return new Response(devScript, {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    }
    try {
      return withScript(await handler(request, info));
    } catch (cause) {
      showFault(cause);
      throw cause;
    }
  };

const { serve } = Deno;
const { error } = console;

// HSX reports the fault of a component here, and answers with a 500.
console.error = (...values: unknown[]): void => {
  values.filter((value) => value instanceof Error).forEach(showFault);
  error(...values);
};

type Options = Deno.ServeTcpOptions & {
  readonly handler?: Deno.ServeHandler<Deno.Addr>;
};
type Handler = Deno.ServeHandler<Deno.Addr>;

/** `Deno.serve` takes a handler, options and a handler, or only options. */
const serveWithScript = (first: Handler | Options, second?: Handler) => {
  const [options, handler] = typeof first === "function"
    ? [{}, first]
    : [first, second ?? first.handler];
  if (!handler) throw new TypeError("Deno.serve needs a handler.");
  return serve({ ...options, handler: wrap(handler) });
};
Object.assign(Deno, { serve: serveWithScript });
