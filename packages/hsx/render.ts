import type {
  ComponentType,
  JsxProps,
  PageRenderable,
  Renderable,
  UnsafeHtml,
} from "./jsx-runtime.ts";
import {
  createUnsafeHtml,
  Fragment,
  isPageRenderable,
  isUnsafeHtml,
  isVNode,
} from "./jsx-runtime.ts";
import {
  aliasesOf,
  type AttributeError,
  expandAliases,
  SEMANTIK,
  usesAlias,
} from "./semantik-attrs.ts";
import {
  isBoundRoute,
  type KeepElement,
  normalizeAnchorProps,
  normalizeButtonProps,
  normalizeFormProps,
  normalizeGenericHsxProps,
  normalizeInputProps,
  type Props,
  type RenderContext,
  type RenderLate,
} from "./hsx-normalize.ts";
import { isObject } from "./is-object.ts";
import { plainAddress } from "./plain-address.ts";
import { PREFETCH_SCRIPT } from "./prefetch-script.ts";
import { BUS_HREF, DRAG_HREF, HTMX_HREF } from "./script-hrefs.ts";

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

/** The checked start and end of a tag, and its shortcuts. A void element has no end. */
type TagParts = {
  readonly open: string;
  readonly close: string;
  readonly aliases: ReturnType<typeof aliasesOf>;
};
const ELEMENT_TAGS = new Map<string, TagParts>();
/** An application can pass names from its users, so each cache has a limit. */
const MAX_CACHED_NAMES = 256;
const MAX_CACHED_NAME_LENGTH = 64;

/** Map of characters to their HTML entity equivalents */
const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#x27;",
};

const HTML_ESCAPE_RE = /[&<>"']/g;
const ATTRIBUTE_NAME_RE = /^[A-Za-z_:][A-Za-z0-9:._-]*$/;

const escapeClosingTag = (text: string, tagName: string): string => {
  const segments = text.split("</");
  if (segments.length === 1) return text;
  return segments
    .map((segment, index) => {
      if (index === 0) return segment;
      const prefix = segment.toLowerCase().startsWith(tagName) ? "<\\/" : "</";
      return `${prefix}${segment}`;
    })
    .join("");
};

const escapeRawText = (tag: string, text: string): string =>
  tag === "script"
    ? escapeClosingTag(text, "script").replaceAll("<!--", "\\u003c!--")
    : escapeClosingTag(text, "style");
const ELEMENT_NAME_RE = /^[A-Za-z][A-Za-z0-9:._-]*$/;

/**
 * True inside SVG or MathML, where the browser reads the text of `<style>` and
 * `<script>` as normal markup, so it needs the normal escapes. The content of
 * an SVG `<foreignObject>` is HTML again.
 */
const isForeignContent = (ancestors: readonly string[]): boolean => {
  const names = ancestors.map((tag) => tag.toLowerCase());
  return names.includes("math") ||
    names.lastIndexOf("svg") > names.lastIndexOf("foreignobject");
};

type Foreign = "svg" | "math" | "math-text" | "annotation-xml" | undefined;
const MATH_TEXT: readonly string[] = ["mi", "mo", "mn", "ms", "mtext"];

// propsToAttrs quotes each value. The first emitted encoding wins, even if bare.
function annotationIsHtml(attrs: string): boolean {
  const parts = attrs.toLowerCase().split('"');
  for (const [i, names] of parts.entries()) {
    if (i % 2 !== 0) continue;
    if (names.includes(" encoding ")) return false;
    if (names.endsWith(" encoding=")) {
      const value = parts[i + 1];
      return value === "text/html" || value === "application/xhtml+xml";
    }
  }
  return false;
}

// HTML integration points affect shortcuts only. Keep the raw text guard above.
function childContext(
  parent: Foreign,
  tag: string,
  attrs: string,
): Foreign {
  const name = tag.toLowerCase();
  if (parent === "svg") {
    return name === "desc" || name === "title" || name === "foreignobject"
      ? undefined
      : "svg";
  }
  if (parent === "math" || parent === "annotation-xml") {
    if (parent === "annotation-xml" && name === "svg") return "svg";
    if (MATH_TEXT.includes(name)) return "math-text";
    if (name !== "annotation-xml") return "math";
    return annotationIsHtml(attrs) ? undefined : "annotation-xml";
  }
  if (parent === "math-text" && (name === "mglyph" || name === "malignmark")) {
    return "math";
  }
  return name === "svg" || name === "math" ? name : undefined;
}

const fail = (message: string): never => {
  throw new TypeError(message);
};

/** A value that `await` unwraps, such as a Promise. */
const isThenable = (value: unknown): boolean =>
  typeof value === "object" && value !== null && "then" in value &&
  typeof value.then === "function";

function escapeChar(char: string): string {
  return HTML_ESCAPE_MAP[char];
}

/** Escape HTML special characters in text content. */
export function escapeHtml(text: string): string {
  // Most text needs no escape, and a test is faster than a replacement. The
  // expression is global: a failed test and a replacement both reset its index.
  if (typeof text === "string" && !HTML_ESCAPE_RE.test(text)) return text;
  return text.replace(HTML_ESCAPE_RE, escapeChar);
}

/**
 * Mark pre-sanitized HTML to be emitted verbatim without escaping.
 *
 * SECURITY: Only pass strings produced by an HTML sanitizer (such as DOMPurify)
 * or trusted static templates. Never pass untrusted user input. The returned
 * node is symbol-branded so plain JSON objects cannot forge it.
 */
export function unsafeHtml(html: string): UnsafeHtml {
  if (typeof html !== "string") {
    return fail("unsafeHtml requires a string");
  }
  return createUnsafeHtml(html);
}

/**
 * Valid CSS property name pattern.
 * Accepts standard properties (letters, hyphens after first char) and
 * CSS custom properties (--variable-name).
 * Prevents CSS injection via malicious property names like "color;background:url(...)".
 */
const CSS_PROPERTY_RE = /^(-{2}[a-zA-Z0-9_-]+|[a-zA-Z][a-zA-Z-]*)$/;

/**
 * Check if a value is a valid CSS property value (string or finite number).
 * Rejects NaN, Infinity, and non-primitive values.
 */
function isValidStyleValue(v: unknown): v is string | number {
  if (typeof v === "string") return true;
  if (typeof v === "number") return Number.isFinite(v);
  return false;
}

/**
 * Convert a style object to a CSS string.
 * Sanitizes property names and values to prevent CSS injection.
 *
 * Security measures:
 * - Property names must match /^[a-zA-Z][a-zA-Z-]*$/ (no semicolons, colons, etc.)
 * - Values must be strings or finite numbers (no NaN, Infinity)
 * - Value strings have ;{} removed to prevent breaking out of CSS context
 * - A declaration that can load a file is left out. A backslash counts too,
 *   because a CSS escape can hide the function name.
 */
const CAMEL_TO_KEBAB_RE = /[A-Z]/g;
const CSS_BREAK_CHARS_RE = /[;{}]/g;
const CSS_UNSAFE_VALUE_RE =
  /\\|(?:url|src|image|image-set|expression)\s*\(|@import/i;

function camelToKebab(m: string): string {
  return "-" + m.toLowerCase();
}

function styleObjectToCss(style: Props): string {
  let result = "";
  for (const k of Object.keys(style)) {
    const v = style[k];
    if (!CSS_PROPERTY_RE.test(k)) continue;
    if (!isValidStyleValue(v)) continue;
    const value = String(v).replace(CSS_BREAK_CHARS_RE, "");
    if (CSS_UNSAFE_VALUE_RE.test(value)) continue;
    // The name of a custom property is case-sensitive.
    const prop = k.startsWith("--")
      ? k
      : k.replace(CAMEL_TO_KEBAB_RE, camelToKebab);
    result += `${prop}:${value};`;
  }
  return result;
}

/** Known aliases and a bounded set of checked attribute names. */
const HTML_ATTRIBUTE_NAMES = new Map([
  ["className", "class"],
  ["htmlFor", "for"],
  ["httpEquiv", "http-equiv"],
  ["acceptCharset", "accept-charset"],
]);

function checkedAttributeName(key: string): string {
  if (!ATTRIBUTE_NAME_RE.test(key)) {
    return fail(`Invalid HTML attribute name: "${key}"`);
  }
  if (/^on/i.test(key)) {
    return fail(`Inline event-handler attributes are not supported: "${key}"`);
  }
  if (
    key.length <= MAX_CACHED_NAME_LENGTH &&
    HTML_ATTRIBUTE_NAMES.size < MAX_CACHED_NAMES
  ) {
    const _cached = HTML_ATTRIBUTE_NAMES.set(key, key);
  }
  return key;
}

/** Attributes that name one element by its bare ID, without the `#`. */
const ID_REFERENCES: readonly string[] = [
  "commandfor",
  "popovertarget",
  "for",
  "form",
  "list",
];

function propsToAttrs(props: Props): string {
  let result = "";
  for (const key of Object.keys(props)) {
    const prop = props[key];
    const value = isBoundRoute(prop) ? prop.path : prop;
    if (
      key === "children" ||
      value === undefined ||
      value === null ||
      typeof value === "function"
    ) continue;

    const attrName = HTML_ATTRIBUTE_NAMES.get(key) ?? checkedAttributeName(key);

    if (typeof value === "boolean") {
      if (attrName.startsWith("aria-")) result += ` ${attrName}="${value}"`;
      else if (value) result += ` ${attrName}`;
      continue;
    }

    if (key === "style" && isObject(value) && !Array.isArray(value)) {
      result += ` style="${escapeHtml(styleObjectToCss(value))}"`;
      continue;
    }

    if (typeof value === "string" || typeof value === "number") {
      const text = String(value);
      // A branded Id starts with "#", because HTMX needs a selector.
      const bare = text.startsWith("#") &&
          ID_REFERENCES.includes(attrName.toLowerCase())
        ? text.slice(1)
        : text;
      result += ` ${attrName}="${escapeHtml(plainAddress(attrName, bare))}"`;
      continue;
    }

    // Fallback: JSON stringify for objects (hx-vals, hx-headers, etc.)
    try {
      result += ` ${attrName}="${escapeHtml(JSON.stringify(value))}"`;
    } catch (e) {
      const message = e instanceof TypeError ? e.message : "";
      // V8 says "circular", and JavaScriptCore says "cyclic".
      if (message.includes("circular") || message.includes("cyclic")) {
        throw new Error(
          `Cannot serialize attribute "${attrName}": circular reference detected. ` +
            `Ensure objects passed to hx-vals, hx-headers, etc. are JSON-serializable.`,
        );
      }
      throw e;
    }
  }
  return result;
}

function assertNoManualHxProps(tag: string, props: Props): void {
  for (const key in props) {
    if (key === "children") continue;
    // HTMX reads both prefixes, and HTML ignores the case of a name.
    const name = key.toLowerCase();
    if (name.startsWith("hx-") || name.startsWith("data-hx-")) {
      throw new Error(
        `Manual hx-* props are disallowed; use HSX aliases (get/post/target/...) instead. Found ${key} on <${tag}>.`,
      );
    }
  }
}

/**
 * Enforce render limits to prevent DoS attacks.
 * Throws if maxDepth or maxNodes is exceeded.
 */
function enforceLimits(ctx: RenderContext): void {
  if (ctx.maxDepth !== undefined && ctx.depth >= ctx.maxDepth) {
    throw new Error(
      `Maximum render depth exceeded: ${ctx.maxDepth} (at depth ${ctx.depth})`,
    );
  }
  if (ctx.maxNodes !== undefined && ctx.nodes >= ctx.maxNodes) {
    throw new Error(
      `Maximum node count exceeded: ${ctx.maxNodes} (at node ${ctx.nodes})`,
    );
  }
  ctx.nodes++;
}

/**
 * Normalize props based on element type.
 * Maps HSX attributes to hx-* attributes.
 */
function normalizeProps(tag: string, props: Props, ctx: RenderContext): Props {
  switch (tag) {
    case "form":
      return normalizeFormProps(props, ctx);
    case "a":
      return normalizeAnchorProps(props, ctx);
    case "button":
      return normalizeButtonProps(props, ctx);
    case "input":
      return normalizeInputProps(props, ctx);
    case "base":
      // <base target> names a browsing context, never an HTMX target.
      return props;
    default:
      return normalizeGenericHsxProps(props, ctx);
  }
}

/**
 * Render a function component (including Fragment).
 */
function renderComponent(
  component: ComponentType,
  props: JsxProps,
  ctx: RenderContext,
  foreign: Foreign,
): string {
  ctx.depth++;
  const rendered = component(props);

  if (component !== Fragment && rendered instanceof Promise) {
    const name = component.name || "(anonymous component)";
    throw new Error(
      `Async components are not supported in SSR rendering. ` +
        `Component "${name}" returned a Promise. ` +
        `Use synchronous components or fetch data before rendering.`,
    );
  }

  const html = renderChild(rendered, ctx, foreign);
  ctx.depth--;
  return html;
}

/**
 * Render raw text content (for script/style elements) without HTML escaping.
 * Only accepts string/number children - other types are ignored.
 */
function renderRawText(node: unknown): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (Array.isArray(node)) {
    let result = "";
    for (let i = 0; i < node.length; i++) result += renderRawText(node[i]);
    return result;
  }
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  // Non-string content in raw text elements is ignored
  return "";
}

/**
 * The script tags that the HTML needs. Their order is irrelevant: the scripts
 * have no load-time coupling.
 */
export function scriptTags(
  ctx: RenderContext,
  html: string,
): readonly string[] {
  return [
    (ctx.injectHtmxOverride ?? ctx.usesHtmx)
      ? `<script src="${HTMX_HREF}"></script>`
      : "",
    (ctx.injectBusOverride ?? ctx.usesBus)
      ? `<script src="${BUS_HREF}"></script>`
      : "",
    html.includes(' data-hsx-prefetch="')
      ? `<script type="speculationrules">${PREFETCH_SCRIPT}</script>`
      : "",
    ctx.usesDrag ? `<script src="${DRAG_HREF}"></script>` : "",
  ];
}

function checkedTagParts(tag: string): TagParts {
  // The string value of an object can change after the check.
  if (typeof tag !== "string" || !ELEMENT_NAME_RE.test(tag)) {
    return fail(`Invalid HTML element name: "${tag}"`);
  }
  const parts = {
    open: `<${tag}`,
    close: VOID_ELEMENTS.has(tag) ? "" : `</${tag}>`,
    aliases: aliasesOf(tag),
  };
  if (
    tag.length <= MAX_CACHED_NAME_LENGTH && ELEMENT_TAGS.size < MAX_CACHED_NAMES
  ) {
    const _cached = ELEMENT_TAGS.set(tag, parts);
  }
  return parts;
}

function attributeError(tag: string, error: AttributeError): never {
  switch (error.tag) {
    case "invalid": {
      const value = typeof error.value === "string"
        ? JSON.stringify(error.value)
        : typeof error.value;
      return fail(`<${tag}> invalid ${error.alias} ${value}`);
    }
    case "conflict":
      return fail(`<${tag}> ${error.alias} conflicts with ${error.name}`);
  }
}

function renderElement(
  tag: string,
  rawProps: Props,
  ctx: RenderContext,
  semantik: boolean,
  foreign: Foreign,
): string {
  const parts = ELEMENT_TAGS.get(tag) ?? checkedTagParts(tag);

  // Reject manual hx-* usage; HSX normalization is the only allowed path.
  assertNoManualHxProps(tag, rawProps);

  // Validation callback (used by hsxPage to validate during render)
  if (ctx.onElement) {
    ctx.onElement(tag, rawProps, [...ctx.ancestors]);
  }

  let input = rawProps;
  if (
    semantik && parts.aliases && usesAlias(rawProps, parts.aliases) &&
    (foreign === undefined || foreign === "math-text")
  ) {
    const expanded = expandAliases(rawProps, parts.aliases);
    if (!expanded.ok) return attributeError(tag, expanded.error);
    input = expanded.value;
  }
  let props = normalizeProps(tag, input, ctx);
  if (tag === "textarea" && props.value != null) {
    // HTML has no textarea value attribute: the content is the value.
    const { value, ...rest } = props;
    props = { ...rest, children: value };
  }
  const attrs = propsToAttrs(props);
  const children = props.children;

  // Void elements have no children or closing tag
  if (parts.close === "") {
    return `${parts.open}${attrs}>`;
  }

  // Raw text elements (script, style): do NOT HTML-escape content, but
  // prevent closing tags (and HTML comments in script) from breaking out.
  if (
    (tag === "script" || tag === "style") && !isForeignContent(ctx.ancestors)
  ) {
    const inner = escapeRawText(tag, renderRawText(children));
    return `<${tag}${attrs}>${inner}</${tag}>`;
  }

  // A single text child needs its ancestors only for the text callback.
  ctx.depth++;
  let inner: string;
  if (
    !ctx.onText &&
    (typeof children === "string" || typeof children === "number")
  ) {
    enforceLimits(ctx);
    inner = typeof children === "string"
      ? escapeHtml(children)
      : String(children);
  } else {
    ctx.ancestors.push(tag);
    inner = renderChild(children, ctx, childContext(foreign, tag, attrs));
    ctx.ancestors.pop();
  }
  ctx.depth--;

  if (tag === "body") {
    return `<body${attrs}>${inner}${scriptTags(ctx, inner).join("")}</body>`;
  }

  const html = `${parts.open}${attrs}>${inner}${parts.close}`;
  return ctx.keep === undefined ? html : ctx.keep(props, html);
}

function renderPage(
  page: PageRenderable,
  ctx: RenderContext,
  foreign: Foreign,
): string {
  page.validateRoot?.(page.tree);
  const previous = {
    onElement: ctx.onElement,
    injectHtmx: ctx.injectHtmxOverride,
    injectBus: ctx.injectBusOverride,
  };
  if (page.onElement !== undefined) {
    const outer = ctx.onElement;
    ctx.onElement = outer === undefined
      ? page.onElement
      : (tag, props, ancestors) => {
        outer(tag, props, ancestors);
        page.onElement?.(tag, props, ancestors);
      };
  }
  if (page.injectHtmx !== undefined) {
    ctx.injectHtmxOverride = page.injectHtmx;
  }
  if (page.injectBus !== undefined) ctx.injectBusOverride = page.injectBus;

  const html = renderChild(page.tree, ctx, foreign);
  // A streamed page can still get late parts, which need the same checks.
  if (ctx.late === undefined) page.onRendered?.();
  ctx.onElement = previous.onElement;
  ctx.injectHtmxOverride = previous.injectHtmx;
  ctx.injectBusOverride = previous.injectBus;
  // Without a doctype the browser lays the page out in quirks mode.
  return `<!DOCTYPE html>${html}`;
}

function renderText(text: string, ctx: RenderContext): string {
  if (ctx.onText) {
    const _ignored = ctx.onText(text, [...ctx.ancestors]);
  }
  return escapeHtml(text);
}

/**
 * Render a node (element, component, or primitive) to an HTML string.
 */
export function renderNode(node: unknown, ctx: RenderContext): string {
  return renderChild(node, ctx, undefined);
}

function renderChild(
  node: unknown,
  ctx: RenderContext,
  foreign: Foreign,
): string {
  enforceLimits(ctx);

  // Primitives: null, undefined, boolean render as empty
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }

  // Arrays: render each child and concatenate
  if (Array.isArray(node)) {
    let result = "";
    for (let i = 0; i < node.length; i++) {
      result += renderChild(node[i], ctx, foreign);
    }
    return result;
  }

  // Text: escape and return
  if (typeof node === "string" || typeof node === "number") {
    return renderText(String(node), ctx);
  }

  if (isPageRenderable(node)) return renderPage(node, ctx, foreign);
  if (isUnsafeHtml(node)) return node.props.html;

  // Non-VNode objects: convert to string and escape
  if (!isVNode(node)) {
    if (isThenable(node)) {
      return fail(
        "A child is a Promise. You must await the value before you render it.",
      );
    }
    return renderText(String(node), ctx);
  }

  // Function components
  if (typeof node.type === "function") {
    const late = ctx.late === undefined ? undefined : ctx.late(node, ctx);
    return late ?? renderComponent(node.type, node.props, ctx, foreign);
  }

  // Native HTML elements
  return renderElement(
    node.type,
    node.props ?? {},
    ctx,
    node[SEMANTIK] ?? false,
    foreign,
  );
}

/**
 * Options for controlling the rendering process.
 */
export interface RenderHtmlOptions {
  /**
   * Maximum nesting depth allowed before throwing an error.
   * Prevents stack overflow from deeply nested component trees.
   * @default undefined (no limit)
   */
  maxDepth?: number;

  /**
   * Maximum number of nodes to render before throwing an error.
   * Prevents DoS attacks from extremely large trees.
   * @default undefined (no limit)
   */
  maxNodes?: number;

  /**
   * Control HTMX script injection.
   * - true: always inject
   * - false: never inject
   * - undefined: auto (inject when HSX is used)
   */
  injectHtmx?: boolean;

  /**
   * Control client-bus script injection (/static/hsx-bus.js).
   * - true: always inject
   * - false: never inject
   * - undefined: auto (inject when emit, on, act, sseConnect, or a once() key is used)
   */
  injectBus?: boolean;

  /**
   * Prepend `<!DOCTYPE html>` when rendering a full document outside `hsxPage`.
   * Already-prefixed `hsxPage` output is never doubled.
   * @default false
   */
  readonly doctype?: boolean;

  /**
   * Called for each HTML element during rendering, before its children are rendered.
   * Throw an Error to reject the element. Used by hsxPage for structural validation.
   */
  readonly onElement?: (
    tag: string,
    props: Record<string, unknown>,
    ancestors: ReadonlyArray<string>,
  ) => void;

  /**
   * Called before escaping each text value. The ancestor list is empty for
   * root text. Raw script and style content and unsafeHtml bypass this hook.
   * The renderer ignores the return value.
   */
  readonly onText?: (text: string, ancestors: readonly string[]) => unknown;
}

/**
 * Render a JSX tree to an HTML string.
 *
 * Processes the JSX tree, normalizes HSX attributes to hx-* attributes,
 * and automatically injects the HTMX script tag when HTMX features are used.
 *
 * Note: Only an `hsxPage()` page starts with `<!DOCTYPE html>`. Add it yourself
 * when you render a plain `<html>` tree.
 *
 * @param node - The JSX element or component to render
 * @param options - Rendering options (maxDepth, maxNodes)
 * @param options.injectHtmx - Force (true) or suppress (false) HTMX script injection. Default auto based on HSX usage.
 * @returns The rendered HTML string
 *
 * @throws {Error} If maxDepth is exceeded
 * @throws {Error} If maxNodes is exceeded
 *
 * @example
 * ```tsx
 * function Page() {
 *   return (
 *     <html>
 *       <body>
 *         <h1>Hello</h1>
 *         <button get="/api/data">Load</button>
 *       </body>
 *     </html>
 *   );
 * }
 *
 * const html = renderHtml(<Page />);
 * // The body ends with a script tag for the current version of HTMX.
 * ```
 */
export function renderHtml(
  node: Renderable,
  options: RenderHtmlOptions = {},
): string {
  return renderDocument(node, options, undefined, undefined);
}

/**
 * `renderHtml()`, where a component can also arrive later, and where the caller
 * can read the HTML of each element.
 */
export function renderDocument(
  node: Renderable,
  options: RenderHtmlOptions,
  late: RenderLate | undefined,
  keep: KeepElement | undefined,
): string {
  const ctx: RenderContext = {
    depth: 0,
    nodes: 0,
    maxDepth: options.maxDepth,
    maxNodes: options.maxNodes,
    usesHtmx: false,
    usesBus: false,
    usesDrag: false,
    injectHtmxOverride: options.injectHtmx,
    injectBusOverride: options.injectBus,
    ancestors: [],
    onElement: options.onElement,
    onText: options.onText,
    late: late,
    keep: keep,
  };
  const html = renderNode(node, ctx);
  return options.doctype && !html.startsWith("<!DOCTYPE html>")
    ? `<!DOCTYPE html>${html}`
    : html;
}

/** A response with one of these statuses must not have a body. */
export const isNullBodyStatus = (status: number): boolean =>
  status === 204 || status === 205 || status === 304;

/**
 * Render a JSX tree directly to an HTTP Response.
 *
 * Convenience wrapper around `renderHtml` that returns a Response object
 * suitable for use with Deno.serve() or similar HTTP frameworks.
 *
 * @param node - The JSX element or component to render
 * @param options - Rendering and response options
 * @param options.status - HTTP status code (default: 200)
 * @param options.headers - Additional headers to include
 * @param options.maxDepth - Maximum nesting depth
 * @param options.maxNodes - Maximum node count
 * @param options.injectHtmx - Force (true) or suppress (false) HTMX script injection. Default auto.
 * @returns HTTP Response with HTML content
 *
 * @example
 * ```tsx
 * Deno.serve((_req) => render(<Page />));
 *
 * // With custom status:
 * return render(<NotFound />, { status: 404 });
 *
 * // With custom headers:
 * return render(<Page />, {
 *   headers: { "X-Custom-Header": "value" }
 * });
 * ```
 */
export function render(
  node: Renderable,
  options: RenderHtmlOptions & { status?: number; headers?: HeadersInit } = {},
): Response {
  return htmlResponse(renderHtml(node, options), options);
}

/** An HTTP response with this HTML. */
export function htmlResponse(
  html: string,
  options: { readonly status?: number; readonly headers?: HeadersInit },
): Response {
  const headers = new Headers(options.headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "text/html; charset=utf-8");
  }
  const responseStatus = options.status ?? 200;
  return new Response(isNullBodyStatus(responseStatus) ? null : html, {
    status: responseStatus,
    headers,
  });
}
