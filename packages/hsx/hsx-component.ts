// @light-fp adapter -- serves HTTP requests
/**
 * HSX Component - Co-located route, handler, and component definitions.
 *
 * An HSX Component bundles:
 * - A type-safe route definition
 * - A request handler that produces props
 * - A render function that consumes those props
 *
 * The type system ensures handler output matches component props at compile time.
 *
 * @module hsx-component
 */

import {
  APPROVAL_FIELD,
  approvalFor,
  checkApproval,
  newApprovalKey,
} from "./approval.ts";
import { type AgentPart, keepIn, markAgentView } from "./agent-view.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { reportFailure } from "./report-failure.ts";
import { entityTag, holdsTag } from "./entity-tag.ts";
import {
  htmlResponse,
  isNullBodyStatus,
  renderDocument,
  renderHtml,
  unsafeHtml,
} from "./render.ts";
import { limitBody } from "./request-body.ts";
import {
  type BoundRoute,
  type EventName,
  type Id,
  idName,
  type MatchedParamsFromPath,
  type Route,
  route,
} from "./hsx-types.ts";

// =============================================================================
// Types
// =============================================================================

/** HTTP methods supported by HSX Components */
export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "QUERY";

/** Gives null for a route that leaves this origin. */
const localPath = ({ path }: { readonly path: string }): string | null =>
  !path.startsWith("/") || path.startsWith("//") || /[\\\p{Cc}]/u.test(path)
    ? null
    : path;

/**
 * A route for a path from untrusted text, such as `next` in the address of a
 * sign-in page. It is undefined when the text is not a path on this origin.
 */
export const localRoute = (
  text: string | null | undefined,
): BoundRoute | undefined => {
  const path = localPath({ path: text ?? "" });
  return path === null
    ? undefined
    : { tag: "bound-route", template: path, path };
};

const LEAVE_ERROR = "leave must be a path on this origin.";

/**
 * Error type for handlers that need to return an intentional HTTP response.
 *
 * Throw this from an `hsxComponent` handler when the failure is a boundary
 * condition, such as invalid input, rather than an unexpected server error.
 */
export class HsxHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly headers?: HeadersInit;
  /**
   * The page for a person, such as a sign-in page. HTMX gets the status with
   * HX-Redirect, a browser navigation gets a 303, and another client gets the
   * status and the text. The address must be a path on this origin.
   */
  readonly leave?: BoundRoute<string>;

  constructor(
    status: number,
    message: string,
    options: {
      readonly body?: string;
      readonly headers?: HeadersInit;
      readonly leave?: BoundRoute<string>;
      readonly cause?: unknown;
    } = {},
  ) {
    if (options.leave && localPath(options.leave) === null) {
      throw new TypeError(LEAVE_ERROR);
    }
    super(message, { cause: options.cause });
    this.name = "HsxHttpError";
    this.status = status;
    this.body = options.body ?? message;
    this.headers = options.headers;
    this.leave = options.leave;
  }
}

/** Without HX-Push-Url, HTMX changes the address but not the page. */
function responseFromHsxHttpError(error: HsxHttpError): Response {
  const headers = new Headers(error.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "text/plain; charset=utf-8");
  }
  if (error.status >= 400 && !headers.has("hx-push-url")) {
    headers.set("hx-push-url", "false");
  }
  return new Response(isNullBodyStatus(error.status) ? null : error.body, {
    status: error.status,
    headers,
  });
}

/**
 * Input contract that makes a component agent-callable.
 *
 * `schema` is the JSON schema exposed to the AI model as the tool's
 * parameters. Agent adapters compile and enforce it before invocation.
 */
export type AgentInputSchema = {
  readonly schema: Record<string, unknown>;
};

/**
 * Pure metadata describing how an agent invokes a component as a tool.
 *
 * Present on a component only when it declares both `describe` and `input`.
 * It carries no behaviour: `@srdjan/hsx-agent` reads it to build tool
 * definitions and to synthesize the request that drives `handle()`.
 */
export type AgentDescriptor = {
  readonly name: string;
  readonly description: string;
  readonly schema: Record<string, unknown>;
  readonly method: HttpMethod;
  /** The ID of the only element that a model and a chat client get. */
  readonly view?: Id<string>;
};

/** Private sink for handler failures. */
export type HsxErrorReporter = (
  cause: unknown,
) => void | Promise<void>;

/**
 * Pure metadata describing the client-bus events a component participates in.
 *
 * Present only when the component declares `emits` and/or `consumes`. Like
 * {@link AgentDescriptor} it carries no behaviour - the element-level
 * `emit`/`on` attributes do the wiring. Tooling can read `.events` to discover
 * what a component publishes and subscribes to (e.g. to draw an event graph or
 * check that every consumer has a producer).
 */
export type EventsDescriptor = {
  readonly emits: ReadonlyArray<string>;
  readonly consumes: ReadonlyArray<string>;
};

/**
 * The parts of the `preview` option of {@link hsxComponent}.
 *
 * @typeParam Params - Path parameters extracted from the route
 * @typeParam Plan - The change that `plan` computes and `handler` applies
 */
export type HsxPreview<Params, Plan> = {
  /**
   * Read the data and compute the change. Write nothing: HSX calls `plan` for
   * each request, also for one that it does not approve.
   */
  readonly plan: (req: Request, params: Params) => Plan | Promise<Plan>;
  /**
   * Show the change, with a submit button. HSX puts this into a form. Give no
   * control a `name`. Show the old values, so that a second approval of an
   * applied change fails. A time or a random ID prevents each approval.
   */
  readonly view: (plan: Plan) => Renderable;
  /** The note above a preview that replaces an approved one. */
  readonly changed?: Renderable;
  /**
   * The page with the form, for a browser that sends the form itself. HSX sets
   * the status and `Cache-Control: no-store`. Without `page`, that browser
   * gets the form alone.
   */
  readonly page?: (form: Renderable) => Response | Promise<Response>;
  /**
   * An HMAC SHA-256 key with the usages `sign` and `verify`. Give all servers
   * of one application the same key. The default is a new key for each process.
   */
  readonly key?: CryptoKey;
};

/**
 * Options for creating an HSX Component.
 *
 * @typeParam Params - Path parameters extracted from the route
 * @typeParam Props - The props type for the render function
 * @typeParam Plan - The plan of `preview`. Without `preview`, it is `undefined`
 */
export interface HsxComponentOptions<Params, Props, Plan = undefined> {
  /**
   * HTTP methods this component handles. `GET` also answers `HEAD`.
   * @default ["GET"]
   */
  methods?: HttpMethod[];

  /**
   * Natural-language description of what this component does. Together with
   * `input`, this makes the component agent-callable (it gains an `.agent`
   * descriptor). Without both fields the component is invisible to agents.
   */
  describe?: string;

  /**
   * Input contract for agent tool-calls. Together with `describe`, makes the
   * component agent-callable.
   */
  input?: AgentInputSchema;

  /**
   * Override the tool name derived from method + path. Must match
   * /^[a-zA-Z0-9_-]{1,64}$/ to satisfy AI provider tool-name rules.
   * For agent-callable components, the name is validated when `.agent` is read.
   */
  agentName?: string;

  /**
   * The ID of the only element of an answer that a model and a chat client get.
   * Keep private data and forms outside it. A person in a chat of the
   * application still gets the complete answer.
   */
  agentView?: Id<string>;

  /**
   * Client-bus events this component publishes. Documentation/typing only -
   * produces the `.events` descriptor; the `emit` attribute does the wiring.
   */
  emits?: ReadonlyArray<EventName<string, unknown>>;

  /**
   * Client-bus events this component subscribes to. Documentation/typing only -
   * produces the `.events` descriptor; the `on` attribute does the wiring.
   */
  consumes?: ReadonlyArray<EventName<string, unknown>>;

  /**
   * A person must approve the change before `handler` runs. The component
   * accepts POST only, with URL-encoded fields of at most 64 KiB.
   *
   * A request without an approval gets status 202 and a form: the fields of
   * the request, the `view` of the `plan`, and a hidden approval. When the form
   * comes back, HSX makes the plan again. If the view gives the same HTML,
   * `handler` gets that plan. If not, the answer is status 409 with the new
   * preview. An approval is good for ten minutes, for one path and one set of
   * fields.
   */
  preview?: HsxPreview<Params, Plan>;

  /**
   * Handler function that processes the request and returns props.
   * The props returned MUST match the render function's expected props.
   * With `preview`, the third argument is the plan that the person approved.
   * Apply this plan, and refuse it when the data no longer agrees with it.
   */
  handler: (
    req: Request,
    params: Params,
    plan: Plan,
  ) => Props | Promise<Props>;

  /**
   * Render function that produces JSX from props.
   * Props type is enforced to match handler return type.
   */
  render: (props: Props) => Renderable;

  /**
   * For a request that needs a full page, use the handler result here instead
   * of in `render`: a browser navigation, a boosted link, or a history restore.
   * Return a response with its own status and headers, or a local route for a
   * 303 redirect. HSX keeps the component's Vary header on both responses.
   *
   * With "back", a form that the browser sends itself gets a 303 to the page
   * that sent it, with its filter and page number. A GET, a request without a
   * Referer of this host, and a status of 400 or more get `render`.
   */
  native?: ((props: Props) => Response | BoundRoute<string>) | "back";

  /**
   * HTTP status for `render`, or a function of the handler result.
   * If TypeScript infers the handler parameters, put `handler` before `status`.
   * With 204 and no `native`, a form that the browser sends itself gets a 303
   * back to its page.
   * @default 200
   */
  status?: number | ((props: Props) => number);

  /**
   * A short value that changes when the HTML changes. A browser that already
   * holds the HTML for this value gets a 304, and HSX calls neither `render`
   * nor `native`.
   */
  etag?: (props: Props) => string | number | undefined;

  /**
   * After a change, send the person to another page: return its route. HTMX
   * gets a 204 with HX-Redirect, and a browser navigation gets a 303. An agent
   * and an MCP client get `render`. Return `undefined` to answer with `render`
   * or `native`. The address must be a path on this origin.
   */
  leave?: (props: Props) => BoundRoute<string> | undefined;

  /**
   * Additional headers for `render` and `leave`, or a function of the handler
   * result. Only Vary also applies to `native`.
   */
  headers?: HeadersInit | ((props: Props) => HeadersInit);

  /**
   * Other origins that may send POST, PUT, PATCH, and DELETE requests, such as
   * "https://admin.example.com". By default, a browser gets a 403 when it sends
   * one of these requests from another origin.
   */
  allowedOrigins?: ReadonlyArray<string>;

  /**
   * Private sink for the cause of a failure. The default logs an unexpected
   * failure with `console.error`, and does not log an `HsxHttpError`.
   */
  reportError?: HsxErrorReporter;
}

/**
 * An HSX Component combines a Route with a handler and renderer.
 *
 * It can be used:
 * - As a bound Route in JSX attributes: `<button get={MyComponent.bind()}>`
 * - As a handler: `MyComponent.handle(req)`
 * - For pattern matching: `MyComponent.match(pathname)`
 * - For testing: `<MyComponent.Component {...props} />`
 */
export type HsxComponent<
  Path extends string,
  Props = unknown,
> = Route<Path> & {
  /**
   * Handle an incoming request and return a Response.
   * Extract the parameters and pass the handler result to `render` or `native`.
   */
  handle(req: Request): Promise<Response>;

  /** The raw render component for testing or composition. */
  Component: (props: Props) => Renderable;

  /**
   * HTTP methods this component handles.
   */
  readonly methods: readonly HttpMethod[];

  /**
   * Agent tool metadata, present only when the component declared both
   * `describe` and `input`. Undefined for components not exposed to agents.
   */
  readonly agent?: AgentDescriptor;

  /**
   * Client-bus event metadata, present only when the component declared
   * `emits` and/or `consumes`. Undefined otherwise.
   */
  readonly events?: EventsDescriptor;
};

// =============================================================================
// Agent Descriptor
// =============================================================================

/** Methods that read rather than mutate. QUERY is a read that carries a body. */
const READ_METHODS: ReadonlySet<HttpMethod> = new Set(["GET", "QUERY"]);

/** The method an agent invokes: the first mutation, else the first read. */
function primaryMethod(methods: readonly HttpMethod[]): HttpMethod {
  return methods.find((m) => !READ_METHODS.has(m)) ?? methods[0] ?? "GET";
}

/** Derive an AI-tool-safe name from method + path, e.g. POST /users/:id -> post_users_id. */
function slugifyToolName(method: HttpMethod, path: string): string {
  const segments = path
    .split("/")
    .filter((s) => s.length > 0)
    .map((s) => (s.startsWith(":") ? s.slice(1) : s));
  const raw = `${method.toLowerCase()}_${segments.join("_")}`;
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_");
}

const AGENT_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

function assertAgentName(name: string): void {
  if (!AGENT_NAME_RE.test(name)) {
    throw new TypeError(
      `Invalid agent name "${name}". Agent names must match ` +
        "/^[A-Za-z0-9_-]{1,64}$/.",
    );
  }
}

const methodNotAllowed = (methods: readonly HttpMethod[]): Response =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: {
      "allow": methods.join(", "),
      "content-type": "text/plain; charset=utf-8",
    },
  });

/**
 * A browser states the relation in Sec-Fetch-Site, which stays correct behind a
 * TLS proxy. Older browsers and plain-HTTP hosts send only Origin. A client that
 * sends neither header is not a browser.
 */
const isFromOtherOrigin = (req: Request): boolean => {
  const site = req.headers.get("sec-fetch-site");
  if (site !== null) return site !== "same-origin" && site !== "none";
  const origin = req.headers.get("origin");
  if (origin === null) return false;
  return !URL.canParse(origin) ||
    new URL(origin).host !== new URL(req.url).host;
};

const isNavigation = (headers: Headers): boolean => {
  // HTMX asks for a full page on history restore and for a boosted link.
  if (headers.get("hx-request-type") === "full") return true;
  const mode = headers.get("sec-fetch-mode");
  if (mode !== null) return mode === "navigate";
  if (headers.has("hx-request")) return false;
  return (headers.get("accept") ?? "").split(",").some((entry) =>
    /^\s*text\/html\s*(?:;|$)/i.test(entry) &&
    !/;\s*q\s*=\s*0(?:\.0*)?\s*(?:;|$)/i.test(entry)
  );
};

/** Gives null for a route that leaves this origin. */
const nativeResponse = (result: Response | BoundRoute): Response | null => {
  if (result instanceof Response) return new Response(result.body, result);
  const path = localPath(result);
  return path === null
    ? null
    : new Response(null, { status: 303, headers: { Location: path } });
};

/**
 * After this change, the browser opens a page that `prefetch` can have loaded
 * before. The browser sends Sec-Fetch-Mode only where it accepts the header.
 */
const opensPage = ({ method, headers }: Request, answer: Response): boolean => {
  const mode = headers.get("sec-fetch-mode");
  return mode !== null && !READ_METHODS.has(method as HttpMethod) &&
    (mode === "navigate" || answer.headers.has("hx-redirect"));
};

const isOnThisHost = (req: Request, page: string): boolean =>
  URL.canParse(page) && new URL(page).host === new URL(req.url).host;

/** The page that sent this form, when it is on this host. */
const formPage = (req: Request): string | undefined => {
  const page = req.headers.get("referer") ?? "";
  return isOnThisHost(req, page) ? page : undefined;
};

/**
 * The page that a person sees, or opens with this request. For a fragment, a
 * form, or a live region, it is the page that sent the request. It is `/` when
 * the request does not name a page of this host.
 */
export const pageOf = (req: Request): BoundRoute => {
  const { headers, method, url } = req;
  const page = method === "GET" && isNavigation(headers)
    ? url
    : headers.get("hx-current-url") ?? headers.get("referer") ?? "";
  const { pathname, search } = new URL(
    isOnThisHost(req, page) ? page : "/",
    url,
  );
  return localRoute(pathname + search) ?? route("/").bind();
};

const varyForNavigation = (
  response: Response,
  extra?: HeadersInit,
): Response => {
  const { headers } = response;
  const vary = extra && new Headers(extra).get("vary");
  if (vary) headers.append("vary", vary);
  if (headers.get("vary")?.split(/,\s*/).includes("*")) {
    headers.set("vary", "*");
  } else {
    headers.append(
      "vary",
      "Sec-Fetch-Mode, HX-Request, HX-Request-Type, Accept",
    );
  }
  return response;
};

/**
 * Sends a person to another page. `stay` is the answer without the new address.
 * With HX-Redirect the browser loads the page, so its styles, scripts, and live
 * streams are those of the new page. An agent follows no address: undefined.
 */
const leaveResponse = (
  req: Request,
  path: string,
  stay: Response,
): Response | undefined => {
  const { headers } = stay;
  if (req.headers.has("hx-request")) {
    headers.set("hx-redirect", path);
    return stay;
  }
  if (!isNavigation(req.headers)) return undefined;
  headers.set("location", path);
  return new Response(null, { status: 303, headers });
};

const answerHttpError = (req: Request, error: HsxHttpError): Response => {
  const response = responseFromHsxHttpError(error);
  return error.leave
    ? leaveResponse(req, error.leave.path, response) ?? response
    : response;
};

// =============================================================================
// Preview
// =============================================================================

/** Render an answer, and say where its part for an agent is. */
const renderAnswer = (
  node: Renderable,
  part: AgentPart | undefined,
  init: { readonly status?: number; readonly headers?: HeadersInit } = {},
): Response => {
  const html = renderDocument(node, {}, undefined, keepIn(part));
  const response = htmlResponse(html, init);
  if (part?.html) markAgentView(response.headers, html, part.html);
  return response;
};

const PREVIEW_BODY_BYTES = 65_536;
const FORM_TYPE = "application/x-www-form-urlencoded";

let processKey: Promise<CryptoKey> | undefined;

type Gate<Plan> =
  | { readonly tag: "run"; readonly req: Request; readonly plan: Plan }
  | { readonly tag: "ask"; readonly response: Response };

/** Give the approved plan, or the form that asks a person for the approval. */
const previewGate = async <Params, Plan>(
  preview: HsxPreview<Params, Plan>,
  req: Request,
  params: Params,
  report: HsxErrorReporter,
  part: AgentPart | undefined,
): Promise<Gate<Plan>> => {
  // A file cannot go into the form, so a multipart body has no preview.
  if (
    req.body !== null &&
    !(req.headers.get("content-type") ?? "").toLowerCase().startsWith(FORM_TYPE)
  ) {
    throw new HsxHttpError(415, "Send the fields as a URL-encoded form.");
  }
  const sent = new URLSearchParams(
    await limitBody(req, PREVIEW_BODY_BYTES).text(),
  );
  const token = sent.get(APPROVAL_FIELD);
  sent.delete(APPROVAL_FIELD);
  // A browser sends CRLF for a line break, and HTMX sends LF.
  const fields = [...sent].map(([name, value]) =>
    [name, value.replace(/\r\n?/g, "\n")] as const
  );
  const url = new URL(req.url);
  const action = url.pathname + url.search;
  const headers = new Headers(req.headers);
  headers.set("content-type", FORM_TYPE);
  headers.delete("content-length");
  // The plan and the handler each read the fields, without the approval.
  const fieldsRequest = (): Request =>
    new Request(req.url, {
      method: req.method,
      headers,
      body: sent.toString(),
      signal: req.signal,
    });

  const plan = await preview.plan(fieldsRequest(), params);
  const html = renderDocument(preview.view(plan), {}, undefined, keepIn(part));
  const key = preview.key ?? await (processKey ??= newApprovalKey());
  const subject = JSON.stringify([req.method, action, fields]);
  const now = Date.now();
  const approval = await checkApproval(key, subject, html, token, now);
  if (approval === "approved") {
    return { tag: "run", req: fieldsRequest(), plan };
  }

  const changed = approval === "changed";
  if (
    changed &&
    renderHtml(preview.view(await preview.plan(fieldsRequest(), params))) !==
      html
  ) {
    reportFailure(
      report,
      new Error(
        `One request to ${url.pathname} gave two previews that differ. If the ` +
          "data did not change, no approval can match: remove each time and " +
          "random value from the preview.",
      ),
    );
  }
  const form = jsx("form", {
    method: "post",
    action,
    post: action,
    target: "this",
    swap: "outerHTML",
    statusSwap: { "409": "swap:outerHTML" },
    // A person must read the new preview before the next approval.
    ...(changed ? { tabindex: -1, autofocus: true } : {}),
    children: [
      ...fields.map(([name, value]) =>
        jsx("input", { type: "hidden", name, value })
      ),
      jsx("input", {
        type: "hidden",
        name: APPROVAL_FIELD,
        value: await approvalFor(key, subject, html, now),
      }),
      changed
        ? preview.changed ??
          jsx("p", { role: "alert", children: "The preview changed." })
        : null,
      unsafeHtml(html),
    ],
  });
  const response = preview.page && isNavigation(req.headers)
    ? await preview.page(form)
    : renderAnswer(form, part);
  const responseHeaders = new Headers(response.headers);
  // The approval is for one person.
  responseHeaders.set("cache-control", "no-store");
  return {
    tag: "ask",
    response: new Response(response.body, {
      status: changed ? 409 : 202,
      headers: responseHeaders,
    }),
  };
};

let processId: string | undefined;

/**
 * New view code can give other HTML for the same value, so a tag of an earlier
 * process never matches. A page and a fragment at one address never share a tag.
 */
const componentTag = (
  navigation: boolean,
  value: string | number,
): Promise<string> => {
  processId ??= crypto.randomUUID();
  return entityTag(JSON.stringify([processId, navigation, value]));
};

// =============================================================================
// hsxComponent Factory
// =============================================================================

/**
 * Create an HSX Component that co-locates route, handler, and render function.
 *
 * @example
 * ```tsx
 * const TodoList = hsxComponent("/todos", {
 *   methods: ["GET", "POST"],
 *
 *   async handler(req) {
 *     if (req.method === "POST") {
 *       const form = await req.formData();
 *       await addTodo(String(form.get("text")));
 *     }
 *     return { todos: await getTodos() };
 *   },
 *
 *   render({ todos }) {
 *     return (
 *       <ul id="todo-list">
 *         {todos.map(t => <li>{t.text}</li>)}
 *       </ul>
 *     );
 *   }
 * });
 *
 * // Use as route in JSX:
 * <form post={TodoList.bind()} target="#todo-list">
 *
 * // Use as handler:
 * if (TodoList.match(pathname)) return TodoList.handle(req);
 * ```
 */
export function hsxComponent<
  Path extends string,
  Props,
  Plan = undefined,
>(
  path: Path,
  options: HsxComponentOptions<MatchedParamsFromPath<Path>, Props, Plan>,
): HsxComponent<Path, Props> {
  const {
    methods: configuredMethods = ["GET"],
    preview,
    handler,
    render: renderFn,
    native: nativeOption,
    leave,
    status = 200,
    etag,
    headers: configuredHeaders = {},
    describe,
    input,
    agentName,
    agentView,
    emits,
    consumes,
    allowedOrigins = [],
    reportError,
  } = options;
  const native = nativeOption === "back" ? undefined : nativeOption;
  const methods: readonly HttpMethod[] = Object.freeze([
    ...configuredMethods,
  ]);

  if (preview && methods.join() !== "POST") {
    throw new TypeError(
      `The component ${path} has a preview, so its methods must be ["POST"].`,
    );
  }

  const componentRoute = route(path);

  const respond = async (req: Request): Promise<Response> => {
    try {
      // Enforce allowed HTTP methods
      if (!methods.includes(req.method as HttpMethod)) {
        return methodNotAllowed(methods);
      }

      const url = new URL(req.url);
      const params = componentRoute.match(url.pathname);

      if (params === null) {
        return new Response("Not Found", { status: 404 });
      }

      if (
        !READ_METHODS.has(req.method as HttpMethod) &&
        isFromOtherOrigin(req) &&
        !allowedOrigins.includes(req.headers.get("origin") ?? "")
      ) {
        throw new HsxHttpError(
          403,
          "Origin is not allowed. Check the allowedOrigins option.",
        );
      }

      const part = agentView && { id: idName(agentView) };
      const gate = preview &&
        await previewGate(
          preview,
          req,
          params,
          reportError ?? console.error,
          part,
        );
      if (gate?.tag === "ask") return gate.response;

      // Call handler to get props. Without a preview, Plan is undefined.
      const props = await handler(
        gate?.req ?? req,
        params,
        gate?.plan as Plan,
      );
      const headers = typeof configuredHeaders === "function"
        ? configuredHeaders(props)
        : configuredHeaders;
      const to = leave?.(props);
      if (to) {
        const path = localPath(to);
        if (path === null) throw new Error(LEAVE_ERROR);
        const stay = new Response(null, { status: 204, headers });
        const left = leaveResponse(req, path, stay);
        if (left) return left;
      }
      const navigation = native !== undefined && isNavigation(req.headers);
      const renderStatus = typeof status === "function"
        ? status(props)
        : status;
      const value = req.method === "GET" && (navigation || renderStatus === 200)
        ? etag?.(props)
        : undefined;
      const tag = value === undefined
        ? undefined
        : await componentTag(navigation, value);

      const answer = (): Response => {
        if (tag !== undefined && holdsTag(req, tag)) {
          return new Response(null, {
            status: 304,
            headers: navigation ? {} : headers,
          });
        }
        if (!navigation) {
          return renderAnswer(renderFn(props), part, {
            status: renderStatus,
            headers,
          });
        }
        const page = nativeResponse(native(props));
        if (!page) {
          throw new Error("native must return a path on this origin.");
        }
        return page;
      };
      const response = answer();
      if (
        tag !== undefined &&
        (response.status === 200 || response.status === 304)
      ) {
        response.headers.set("etag", `W/${tag}`);
        if (!response.headers.has("cache-control")) {
          response.headers.set("cache-control", "private, no-cache");
        }
      }
      if (native) {
        return varyForNavigation(response, navigation ? headers : undefined);
      }
      // A browser that sends a form stops the scripts that its page still
      // loads. A 204 keeps this page, so the page must load again.
      const goesBack = response.status === 204 ||
        (nativeOption === "back" && response.status < 400);
      const page = goesBack &&
          !READ_METHODS.has(req.method as HttpMethod) &&
          !req.headers.has("hx-request") && isNavigation(req.headers)
        ? formPage(req)
        : undefined;
      if (page === undefined) return response;
      const redirect = new Headers(headers);
      redirect.set("location", page);
      return new Response(null, { status: 303, headers: redirect });
    } catch (error) {
      if (error instanceof HsxHttpError) {
        if (reportError) reportFailure(reportError, error.cause ?? error);
        return answerHttpError(req, error);
      }

      reportFailure(reportError ?? console.error, error);

      // Return a generic error response to avoid leaking internal details
      return responseFromHsxHttpError(
        new HsxHttpError(500, "Internal Server Error"),
      );
    }
  };

  // Handle function - the core of the component. HEAD is GET without the body.
  const handle = async (req: Request): Promise<Response> => {
    if (req.method === "HEAD" && methods.includes("GET")) {
      const get = new Request(req, { method: "GET" });
      return new Response(null, await respond(get));
    }
    const response = await respond(req);
    if (opensPage(req, response)) {
      response.headers.append("clear-site-data", '"prefetchCache"');
    }
    return response;
  };

  let agent: AgentDescriptor | undefined;

  // Events descriptor: pure metadata, only when emits and/or consumes are set.
  const events: EventsDescriptor | undefined =
    (emits && emits.length > 0) || (consumes && consumes.length > 0)
      ? {
        emits: Object.freeze((emits ?? []).map(String)),
        consumes: Object.freeze((consumes ?? []).map(String)),
      }
      : undefined;

  // Create the component object
  const component: HsxComponent<Path, Props> = {
    ...componentRoute,
    handle,
    Component: renderFn,
    methods,
    get agent() {
      if (describe === undefined || input === undefined) return undefined;
      if (agent !== undefined) return agent;
      const method = primaryMethod(methods);
      const name = agentName ?? slugifyToolName(method, path);
      assertAgentName(name);
      agent = {
        name,
        description: describe,
        schema: input.schema,
        method,
        ...(agentView === undefined ? {} : { view: agentView }),
      };
      return agent;
    },
    events,
  };

  return component;
}

// =============================================================================
// Dispatch
// =============================================================================

/** The part of a component that {@link serveComponents} uses. */
export type ServableComponent = {
  readonly methods: readonly HttpMethod[];
  match(pathname: string): unknown;
  handle(req: Request): Response | Promise<Response>;
};

/** Shows an error in the layout of the application. */
export type ErrorPage = (
  error: { readonly status: number; readonly message: string },
) => Response | Promise<Response>;

/** Gives the error page to a person, and the text to each other client. */
const withErrorPage = async (
  req: Request,
  answer: Response,
  errorPage: ErrorPage,
): Promise<Response> => {
  const type = answer.headers.get("content-type") ?? "";
  if (answer.status < 400 || !type.startsWith("text/plain")) return answer;
  // A copy, because the headers of the answer can be read-only.
  const error = new Response(answer.body, answer);
  const headers = varyForNavigation(error).headers;
  const { pathname, search } = new URL(req.url);
  if (req.headers.has("hx-request")) {
    // HTMX does not swap an error. The browser loads the address for the page.
    const here = localPath({ path: pathname + search });
    const full = req.headers.get("hx-request-type") === "full";
    if (here !== null && full && req.method === "GET") {
      headers.set("hx-redirect", here);
    }
    return error;
  }
  if (!isNavigation(req.headers)) return error;
  const message = await error.text();
  try {
    const page = await errorPage({ status: error.status, message });
    const shown = new Response(page.body, {
      status: error.status,
      headers: page.headers,
    });
    for (const [name, value] of headers) {
      if (!/^(?:content|hx)-/.test(name)) shown.headers.append(name, value);
    }
    return shown;
  } catch (cause) {
    reportFailure(console.error, cause);
    return new Response(message, error);
  }
};

/**
 * Answer a request with the first component that matches its path and method.
 *
 * Returns `null` when no path matches, so that the server can try another
 * route. When a path matches but no component accepts the method, the response
 * is a 405 that names the methods of all matching components.
 *
 * With `errorPage`, a browser navigation gets that page for an error with a
 * text: an `HsxHttpError`, a defect, and a 405. The page gets the status and
 * the headers of the error. A boosted link gets HX-Redirect to the same
 * address, so that the browser loads the page. Each other client gets the
 * text. An error that `render` shows stays. If `errorPage` fails, the client
 * gets the text, and `console.error` gets the cause.
 *
 * @example
 * ```tsx
 * Deno.serve((req) => serveComponents([TodoList], req) ?? Page.render());
 * ```
 */
export function serveComponents(
  components: ReadonlyArray<ServableComponent>,
  req: Request,
  { errorPage }: { readonly errorPage?: ErrorPage } = {},
): Promise<Response> | null {
  if (errorPage && req.method === "HEAD") {
    // The page of an error needs its text, and a HEAD answer has none.
    const get = new Request(req, { method: "GET" });
    return serveComponents(components, get, { errorPage })
      ?.then((page) => new Response(null, page)) ?? null;
  }
  const { pathname } = new URL(req.url);
  const matching = components.filter((c) => c.match(pathname) !== null);
  if (matching.length === 0) return null;

  // A component that handles GET also answers HEAD.
  const method = req.method === "HEAD" ? "GET" : req.method;
  const component = matching.find((c) => c.methods.some((m) => m === method));
  const handle = async (): Promise<Response> =>
    await component?.handle(req) ??
      methodNotAllowed([...new Set(matching.flatMap((c) => c.methods))]);
  // A component answers its own errors. Another route, such as that of a live
  // region, can call the same guard.
  const answer = handle().catch((error) =>
    error instanceof HsxHttpError
      ? answerHttpError(req, error)
      : Promise.reject(error)
  );
  return errorPage
    ? answer.then((response) => withErrorPage(req, response, errorPage))
    : answer;
}
