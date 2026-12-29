// @light-fp adapter -- serves HTTP page responses
import { render } from "./render.ts";
import { renderStream, type StreamOptions } from "./stream.ts";
import { PREFETCH_SCRIPT_HASH } from "./prefetch-script.ts";
import { STREAM_SCRIPT_HASH } from "./stream-script.ts";
import { isVNode } from "./jsx-runtime.ts";
import type {
  ComponentProps,
  ComponentType,
  PageRenderable,
  Renderable,
  VNode,
} from "./jsx-runtime.ts";
import { isObject } from "./is-object.ts";
import { LOADING_STYLES } from "./loading.ts";
import {
  checkElement,
  checkHtmlSkeleton,
  TAG_POLICY,
  withHtmxConfig,
} from "./hsx-page-policy.ts";

export { TAG_POLICY };

const policyDefaults = {
  "default-src": ["'none'"],
  "script-src": [
    "'self'",
    `'${STREAM_SCRIPT_HASH}'`,
    `'${PREFETCH_SCRIPT_HASH}'`,
  ],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:"],
  "font-src": ["'self'"],
  "connect-src": ["'self'"],
  "form-action": ["'self'"],
  "base-uri": ["'none'"],
  "frame-ancestors": ["'self'"],
  "frame-src": undefined,
  "manifest-src": undefined,
  "media-src": undefined,
  "object-src": undefined,
  "worker-src": undefined,
  "report-uri": undefined,
  "report-to": undefined,
} as const;

/** A directive that an application can set in pagePolicy(). */
export type PolicyDirective = keyof typeof policyDefaults;
const directives = Object.keys(policyDefaults) as PolicyDirective[];

/**
 * A strict Content Security Policy for HSX pages. Each list in `changes`
 * replaces the list for that directive. Use only trusted configuration.
 */
export const pagePolicy = (
  changes: Partial<Record<PolicyDirective, readonly string[]>> = {},
): string =>
  directives.flatMap((name) => {
    const values = changes[name] ?? policyDefaults[name];
    return values ? [[name, ...values].join(" ")] : [];
  }).join("; ");

export type HsxPageRenderOptions = {
  readonly status?: number;
  readonly headers?: HeadersInit;
};

export type HsxPageStreamOptions =
  & HsxPageRenderOptions
  & Pick<StreamOptions, "reportError">;

export interface HsxPageOptions {
  /**
   * Add a Content-Security-Policy header to render() and stream().
   * If the caller supplies another policy, the browser enforces both.
   * By default the page adds no policy. See {@link pagePolicy}.
   */
  readonly policy?: string;
  /**
   * When true, skips validation on subsequent renders after the first.
   * For parameterized pages with dynamic children, leave false (the default)
   * if each request's children should be validated.
   * @default false
   */
  validateOnce?: boolean;
  /**
   * Force (true) or suppress (false) the HTMX script. Default auto, based on
   * whether the page itself uses an HSX attribute.
   *
   * Applies to `render()` and to `Component`. In `Component`, it replaces the
   * `injectHtmx` option of the outer `render`/`renderHtml` call.
   */
  injectHtmx?: boolean;
  /**
   * Force (true) or suppress (false) the client-bus runtime. Default auto.
   *
   * Set this when the elements that need the bus arrive by a later swap rather
   * than in the first render - an SSE panel opened by a form POST, say. Auto
   * detection only sees the page it is rendering.
   *
   * Applies to `render()` and to `Component`, as `injectHtmx` does.
   */
  injectBus?: boolean;
  /**
   * Add the default `<meta name="htmx-config">` to `<head>`. Default true.
   *
   * That config stops HTMX 4 from swapping 4xx and 5xx bodies into the target.
   * Set it to false to take HTMX 4's own behaviour instead, or when the
   * surrounding application writes that meta tag itself.
   */
  injectHtmxConfig?: boolean;
}

export type HsxPage<P extends object = Record<never, never>> =
  & {
    /** The page component (use in JSX: `<Page.Component {...props} />`). */
    readonly Component: ComponentType<P>;
  }
  & (
    [keyof P] extends [never] ? {
        /** Render a full HTTP Response, optionally with custom status/headers. */
        render(options?: HsxPageRenderOptions): Response;
        /** Send the page before its slow parts are ready. */
        stream(options?: HsxPageStreamOptions): Promise<Response>;
      }
      : {
        /** Render a full HTTP Response with page props and optional status/headers. */
        render(
          props: ComponentProps<P>,
          options?: HsxPageRenderOptions,
        ): Response;
        /** Send the page before its slow parts are ready. */
        stream(
          props: ComponentProps<P>,
          options?: HsxPageStreamOptions,
        ): Promise<Response>;
      }
  );

export type ParameterizedHsxPage<P extends object> = HsxPage<P>;

const RENDER_OPTION_KEYS: ReadonlySet<string> = new Set([
  "status",
  "headers",
  "reportError",
]);

const isHeadersInitShape = (value: unknown): boolean => {
  if (value instanceof Headers) return true;
  if (Array.isArray(value)) {
    return value.every(
      (entry) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string" &&
        typeof entry[1] === "string",
    );
  }
  return isObject(value) &&
    Object.values(value).every((v) => typeof v === "string");
};

const isRenderOptionsOnly = (value: unknown): value is HsxPageStreamOptions => {
  if (!isObject(value) || Array.isArray(value)) return false;
  if (!Object.keys(value).every((key) => RENDER_OPTION_KEYS.has(key))) {
    return false;
  }
  if (
    value.status !== undefined &&
    !(typeof value.status === "number" &&
      Number.isInteger(value.status) &&
      value.status >= 100 &&
      value.status <= 599)
  ) {
    return false;
  }
  if (value.headers !== undefined && !isHeadersInitShape(value.headers)) {
    return false;
  }
  if (
    value.reportError !== undefined && typeof value.reportError !== "function"
  ) {
    return false;
  }
  return true;
};

function assertHtmlSkeleton(root: VNode): void {
  const violation = checkHtmlSkeleton(root);
  if (violation !== null) {
    throw new Error(violation);
  }
}

function validateElement(
  tag: string,
  props: Record<string, unknown>,
  ancestors: ReadonlyArray<string>,
): void {
  const violation = checkElement(tag, props, ancestors, LOADING_STYLES);
  if (violation !== null) {
    throw new Error(violation);
  }
}

/**
 * Create a full-page HSX component with strict structural and styling rules.
 *
 * Supports both zero-argument pages (`hsxPage(() => <html>...</html>)`) and
 * parameterized layout pages (`hsxPage((props: LayoutProps) => <html>...</html>)`).
 * Validation happens during the render pass itself via an `onElement` callback,
 * so components execute exactly once - no double-rendering.
 *
 * Note: Parameterized pages whose props include a numeric HTTP `status` or
 * `HeadersInit`-shaped `headers` field should declare `(props) => ...` without
 * a default parameter (`= {}`), or pass explicit options `Page.render(props, {})`.
 */
export function hsxPage<P extends object = Record<never, never>>(
  renderFn: (props: ComponentProps<P>) => Renderable,
  options: HsxPageOptions = {},
): HsxPage<P> {
  const {
    policy,
    validateOnce = false,
    injectHtmx,
    injectBus,
    injectHtmxConfig = true,
  } = options;
  const withConfig = (tree: VNode): VNode =>
    injectHtmxConfig ? withHtmxConfig(tree) : tree;
  let validated = false;

  const Component: ComponentType<P> = (props) => {
    const tree = renderFn(props);
    if (!isVNode(tree)) {
      throw new Error(
        "hsxPage render function must return a single <html> VNode",
      );
    }

    const shouldValidate = !validateOnce || !validated;
    const page: PageRenderable = {
      tag: "page-renderable",
      tree: withConfig(tree),
      validateRoot: shouldValidate ? assertHtmlSkeleton : undefined,
      onElement: shouldValidate ? validateElement : undefined,
      injectHtmx,
      injectBus,
      onRendered: () => {
        validated = true;
      },
    };
    return page;
  };

  /** Finds the props and the options in the arguments of a render function. */
  const readArguments = (
    first: unknown,
    second?: HsxPageStreamOptions,
  ): readonly [Renderable, HsxPageStreamOptions | undefined] => {
    const treatFirstAsOptions = second === undefined &&
      renderFn.length === 0 &&
      isRenderOptionsOnly(first);
    const responseOptions = treatFirstAsOptions ? first : second;
    const resolvedProps =
      (!treatFirstAsOptions && isObject(first) ? first : {}) as ComponentProps<
        P
      >;
    const page = Component(resolvedProps);
    if (policy === undefined) return [page, responseOptions];
    const headers = new Headers(responseOptions?.headers);
    headers.append("Content-Security-Policy", policy);
    return [page, { ...responseOptions, headers }];
  };

  return {
    Component,
    render: (first?: unknown, second?: HsxPageRenderOptions): Response =>
      render(...readArguments(first, second)),
    stream: async (
      first?: unknown,
      second?: HsxPageStreamOptions,
    ): Promise<Response> => await renderStream(...readArguments(first, second)),
  } as HsxPage<P>;
}
