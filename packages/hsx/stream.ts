// @light-fp adapter -- streams an HTTP response
/**
 * A page that arrives in parts. The browser shows the page at once, and each
 * slow part when it is ready.
 *
 * @module
 */

import type { RenderLate } from "./hsx-normalize.ts";
import {
  jsx,
  type JsxProps,
  type Renderable,
  type VNode,
} from "./jsx-runtime.ts";
import {
  render,
  renderDocument,
  type RenderHtmlOptions,
  renderNode,
  scriptTags,
  unsafeHtml,
} from "./render.ts";
import { reportFailure } from "./report-failure.ts";
import { STREAM_SCRIPT } from "./stream-script.ts";

type Report = (cause: unknown) => void;

/** A part of the page that `renderStream()` can send later. */
export type LateProps = {
  readonly fallback: Renderable;
  /** Loads the data, and gives the view. It must stop when the signal aborts. */
  readonly load: (
    signal: AbortSignal,
    report: Report,
  ) => Promise<() => Renderable>;
  /** The view when the loaded view cannot be rendered. */
  readonly unavailable: () => Renderable;
  /** The form of the part when the page cannot wait for it. */
  readonly children?: Renderable;
};

/** `renderStream()` handles this component. Each other renderer calls it. */
const Late = ({ children }: JsxProps): Renderable => {
  if (children !== undefined) return children;
  throw new Error(
    "defer() needs renderStream() or Page.stream(). It cannot be in a fallback, " +
      "<head>, <svg>, <math>, <template>, <textarea>, or <noscript>.",
  );
};

/** Creates a node that can arrive late. */
export const late = (props: LateProps): VNode => jsx(Late, { ...props });

const isLate = (
  node: VNode,
): node is VNode & { readonly props: LateProps } => node.type === Late;

/** The browser cannot put a late part into these elements. */
const CLOSED_ELEMENTS: ReadonlySet<string> = new Set([
  "head",
  "svg",
  "math",
  "template",
  "textarea",
  "noscript",
]);

const canArriveLate = (ancestors: readonly string[]): boolean =>
  !ancestors.some((tag) => CLOSED_ELEMENTS.has(tag.toLowerCase()));

export type StreamOptions = RenderHtmlOptions & {
  readonly status?: number;
  readonly headers?: HeadersInit;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: (cause: unknown) => void | Promise<void>;
};

type Part = {
  readonly fallback: string;
  readonly ready: Promise<void>;
  /** Undefined until the part is ready. */
  html?: string;
};

/** A part that is ready in this time goes into the page without a fallback. */
const HOLD_MS = 20;

/** Tells the start script that a part is complete. */
const PART_END = "<hsx-p></hsx-p>";

/**
 * Render a page, and send it before its slow parts are ready.
 *
 * The status and the headers are final when this function returns. A part that
 * is ready at once goes into the page. Each other part shows its fallback, and
 * arrives in the order in which the parts become ready.
 *
 * HTML without a `<body>`, such as the answer to an HTMX request, is not sent in
 * parts: the function waits for each part, and returns complete HTML.
 */
export const renderStream = async (
  node: Renderable,
  options: StreamOptions = {},
): Promise<Response> => {
  const { status, headers, reportError = console.error } = options;
  const report: Report = (cause) => reportFailure(reportError, cause);
  const abort = new AbortController();
  // Marks the place of a part in the HTML on the server. The mark is random and
  // never goes to a browser, so the text of a page cannot contain it.
  const mark = crypto.randomUUID();
  const marks = new RegExp(`${mark}:(\\d+);`, "g");
  /** The parts that the browser does not have yet. */
  const parts = new Map<number, Part>();
  /** The script tags that the parts need. */
  const scripts = new Set<string>();
  /** The HTML that can contain these tags already. */
  let sent = "";
  let count = 0;

  const renderLate: RenderLate = (node, ctx) => {
    if (!isLate(node) || !canArriveLate(ctx.ancestors)) return undefined;
    const { fallback, load, unavailable } = node.props;
    const position = { ...ctx, ancestors: [...ctx.ancestors] };
    const index = count++;

    /** Renders a view with the rules of its position in the page. */
    const show = (view: () => Renderable): string | undefined => {
      const first = count;
      try {
        // The node limit applies to the whole page.
        const { nodes } = ctx;
        const ancestors = [...position.ancestors];
        Object.assign(ctx, position, { nodes, ancestors });
        const html = renderNode(view(), ctx);
        scriptTags(ctx, html).forEach((tag) => scripts.add(tag));
        return html;
      } catch (cause) {
        report(cause);
        for (let inner = first; inner < count; inner++) parts.delete(inner);
        return undefined;
      }
    };
    const loadHtml = async (): Promise<void> => {
      const view = await load(abort.signal, report);
      if (parts.has(index)) part.html = show(view) ?? show(unavailable) ?? "";
    };

    // The browser removes the fallback, so it cannot contain a late part.
    const now = { ...ctx, late: undefined };
    const part: Part = {
      fallback: renderNode(fallback, now),
      ready: loadHtml(),
    };
    Object.assign(ctx, now, { late: renderLate });
    parts.set(index, part);
    return `${mark}:${index};`;
  };

  /** Puts each part that is ready into the HTML, and a fallback for the others. */
  const fill = (html: string): string =>
    html.replace(marks, (_, digits) => {
      const index = Number(digits);
      const part = parts.get(index);
      if (part?.html === undefined) {
        return `<?start name="h${index}">${part?.fallback ?? ""}<?end>`;
      }
      parts.delete(index);
      return fill(part.html);
    });

  /** Ends when each part is ready, also a part inside another part. */
  const allReady = async (): Promise<void> => {
    const waiting = [...parts.values()].filter((part) =>
      part.html === undefined
    );
    if (waiting.length === 0) return;
    await Promise.all(waiting.map((part) => part.ready));
    return allReady();
  };

  const takeScripts = (): string => {
    const tags = [...scripts].filter((tag) => !sent.includes(tag)).join("");
    sent += tags;
    return tags;
  };

  /** The parts that are ready now, and the scripts that they need. */
  const takeReady = (): string => {
    const templates = [...parts].map(([index, { html }]) => {
      if (html === undefined) return "";
      parts.delete(index);
      return `<template for="h${index}">${fill(html)}</template>${PART_END}`;
    });
    // A script stops the parser until it loads, so the content comes first.
    const tags = takeScripts();
    return `${templates.join("")}${tags}${tags && PART_END}`;
  };

  try {
    const shell = renderDocument(node, options, renderLate, undefined);
    sent = shell;
    if (count === 0) return render(unsafeHtml(shell), { status, headers });

    if (!shell.includes("</body>")) {
      await allReady();
      return render(unsafeHtml(fill(shell)), { status, headers });
    }

    const hold = Promise.withResolvers<void>();
    const timer = setTimeout(hold.resolve, HOLD_MS);
    await Promise.race([allReady(), hold.promise]);
    clearTimeout(timer);

    const page = fill(shell);
    const cut = page.lastIndexOf("</body>");
    const start = `${page.slice(0, cut)}${takeScripts()}`;
    const end = page.slice(cut);
    if (parts.size === 0) {
      return render(unsafeHtml(`${start}${end}`), { status, headers });
    }

    const body = new ReadableStream<string>({
      start: (controller) =>
        controller.enqueue(`${start}<script>${STREAM_SCRIPT}</script>`),
      async pull(controller) {
        if (parts.size === 0) {
          controller.enqueue(end);
          controller.close();
          abort.abort();
          return;
        }
        await Promise.race([...parts.values()].map((part) => part.ready));
        if (!abort.signal.aborted) controller.enqueue(takeReady());
      },
      cancel: () => abort.abort(),
    });
    return new Response(
      body.pipeThrough(new TextEncoderStream()),
      render(null, { status, headers }),
    );
  } catch (cause) {
    abort.abort();
    throw cause;
  }
};
