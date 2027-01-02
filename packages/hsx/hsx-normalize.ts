import type { BoundRoute } from "./hsx-types.ts";
import type { VNode } from "./jsx-runtime.ts";

/** Script and ancestor state packed into `RenderContext.flags`. */
export const FLAG_HTMX = 1;
export const FLAG_BUS = 2;
export const FLAG_DRAG = 4;
export const FLAG_PREFETCH = 8;
export const FLAG_SCRIPT_MASK = 15;
export const FLAG_IN_SVG = 16;
export const FLAG_IN_MATH = 32;
export const FLAG_FOREIGN_MASK = 48;
export const FLAG_IN_FORM = 64;

export interface RenderContext {
  depth: number;
  nodes: number;
  readonly maxDepth?: number;
  readonly maxNodes?: number;
  /** Bitmask of FLAG_HTMX | FLAG_BUS | FLAG_DRAG | FLAG_PREFETCH | FLAG_IN_SVG | FLAG_IN_MATH | FLAG_IN_FORM. */
  flags: number;
  readonly ancestors: string[];
  onElement?: (
    tag: string,
    props: Record<string, unknown>,
    ancestors: ReadonlyArray<string>,
  ) => void;
  /** Internal page validator from hsxPage (reads ancestors without mutating). */
  pageOnElement?: (
    tag: string,
    props: Record<string, unknown>,
    ancestors: ReadonlyArray<string>,
  ) => void;
  readonly onText?: (text: string, ancestors: readonly string[]) => unknown;
  /** override for HTMX script injection (true = force, false = disable) */
  injectHtmxOverride?: boolean;
  /** override for client-bus script injection (true = force, false = disable) */
  injectBusOverride?: boolean;
  /** Set by renderStream(): the HTML for a component that can arrive late. */
  readonly late?: RenderLate;
  /** Set by hsxComponent(): reads the HTML of each element with children. */
  readonly keep: KeepElement | undefined;
}

/** Gives the HTML back. */
export type KeepElement = (props: Props, html: string) => string;

/** Gives no HTML for a component that must render now. */
export type RenderLate = (
  node: VNode,
  ctx: RenderContext,
) => string | undefined;

export type Props = Readonly<Record<string, unknown>>;

/**
 * HTTP verbs that map to hx-* attributes. HTMX 4.0.0 added `query`, the safe
 * read method for requests whose parameters do not fit in a URL.
 */
export const HTTP_VERBS = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "query",
] as const;

/**
 * HSX attributes that map to hx-* attributes (non-verb).
 *
 * Every entry here is an attribute HTMX 4.0.0 actually reads. HTMX 4
 * removed `hx-ext` (including the extension script is enough) and moved SSE
 * out of core, so neither has an alias; SSE lives in HSX_BUS_ATTRS below.
 */
const HSX_NON_VERB_ATTRS = [
  ["target", "hx-target"],
  ["swap", "hx-swap"],
  ["trigger", "hx-trigger"],
  ["vals", "hx-vals"],
  ["headers", "hx-headers"],
  ["indicator", "hx-indicator"],
  ["disableElt", "hx-disable"],
  ["sync", "hx-sync"],
  ["confirm", "hx-confirm"],
  ["select", "hx-select"],
  ["selectOob", "hx-select-oob"],
  ["pushUrl", "hx-push-url"],
  ["replaceUrl", "hx-replace-url"],
  ["swapOob", "hx-swap-oob"],
  ["include", "hx-include"],
  ["encoding", "hx-encoding"],
  ["preserve", "hx-preserve"],
  ["validate", "hx-validate"],
  ["config", "hx-config"],
  ["morphSkip", "hx-morph-skip"],
  ["morphSkipChildren", "hx-morph-skip-children"],
  ["ignore", "hx-ignore"],
  ["historyElt", "hx-history-elt"],
] as const;

const INHERITABLE_ATTR_NAMES = [
  "target",
  "include",
  "swap",
  "trigger",
  "vals",
  "confirm",
  "headers",
  "indicator",
  "disableElt",
  "sync",
  "select",
  "selectOob",
  "pushUrl",
  "replaceUrl",
  "config",
  "encoding",
  "validate",
] as const;

const HSX_BUS_ATTRS = [
  ["emit", "data-hsx-emit"],
  ["emitDetail", "data-hsx-detail"],
  ["on", "data-hsx-on"],
  ["act", "data-hsx-act"],
  ["busTrigger", "data-hsx-trigger"],
  ["sseConnect", "data-hsx-sse-connect"],
  ["sseSwap", "data-hsx-sse-swap"],
  ["sseResume", "data-hsx-sse-resume"],
] as const;

/**
 * Every alias key this module consumes. Exported so jsx-runtime.ts can assert
 * at compile time that HsxAttrs declares a prop for each one - the two lists
 * are written by hand and would otherwise drift silently.
 */
export type HsxAliasKey =
  | typeof HTTP_VERBS[number]
  | typeof HSX_NON_VERB_ATTRS[number][0]
  | typeof HSX_BUS_ATTRS[number][0]
  | `${typeof INHERITABLE_ATTR_NAMES[number]}Inherited`
  | "boostInherited"
  | "statusSwap"
  | "drop";

/** Prop descriptor kinds packed in PROP_INFO. */
export const PROP_PLAIN = 0;
export const PROP_VERB = 1;
export const PROP_HTMX = 2;
export const PROP_STATUS = 3;
export const PROP_BUS = 4;
export const PROP_DRAG = 5;
export const PROP_PARAMS = 6;

/** Per-attribute metadata bitflags packed in `PropInfo.flags`. */
export const PF_TRISTATE = 1;
export const PF_ID_REF = 2;
export const PF_ADDRESS = 4;
export const PF_ARIA = 8;
export const PF_STYLE = 16;
export const PF_PREFETCH = 32;
export const PF_FORM_ACT = 64;

export type PropInfo = {
  readonly output: string;
  readonly kind: number;
  readonly order: number;
  readonly flags: number;
};

const plain = (output: string, flags: number): PropInfo => ({
  output: output,
  kind: PROP_PLAIN,
  order: 0,
  flags: flags,
});

const hsx = (
  output: string,
  kind: number,
  order: number,
  flags: number,
): PropInfo => ({
  output: output,
  kind: kind,
  order: order,
  flags: flags,
});

/**
 * Single static table for all HSX aliases, JSX attribute aliases, and common
 * standard HTML/SVG/ARIA attributes. Eliminates per-attribute runtime cache
 * lookups (`HTML_ATTRIBUTE_NAMES`, `HSX_ATTRIBUTES`, `ALIASES`).
 */
export const PROP_INFO: Readonly<Record<string, PropInfo>> = {
  // HTTP verbs (orders 0..5, bit position 1 << order)
  get: hsx("hx-get", PROP_VERB, 0, PF_ADDRESS),
  post: hsx("hx-post", PROP_VERB, 1, PF_ADDRESS),
  put: hsx("hx-put", PROP_VERB, 2, PF_ADDRESS),
  patch: hsx("hx-patch", PROP_VERB, 3, PF_ADDRESS),
  delete: hsx("hx-delete", PROP_VERB, 4, PF_ADDRESS),
  query: hsx("hx-query", PROP_VERB, 5, PF_ADDRESS),

  // Non-verb HSX attributes (orders 6..28)
  target: hsx("hx-target", PROP_HTMX, 6, 0),
  swap: hsx("hx-swap", PROP_HTMX, 7, 0),
  trigger: hsx("hx-trigger", PROP_HTMX, 8, 0),
  vals: hsx("hx-vals", PROP_HTMX, 9, 0),
  headers: hsx("hx-headers", PROP_HTMX, 10, 0),
  indicator: hsx("hx-indicator", PROP_HTMX, 11, 0),
  disableElt: hsx("hx-disable", PROP_HTMX, 12, 0),
  sync: hsx("hx-sync", PROP_HTMX, 13, 0),
  confirm: hsx("hx-confirm", PROP_HTMX, 14, PF_ADDRESS),
  select: hsx("hx-select", PROP_HTMX, 15, 0),
  selectOob: hsx("hx-select-oob", PROP_HTMX, 16, 0),
  pushUrl: hsx("hx-push-url", PROP_HTMX, 17, PF_TRISTATE),
  replaceUrl: hsx("hx-replace-url", PROP_HTMX, 18, 0),
  swapOob: hsx("hx-swap-oob", PROP_HTMX, 19, 0),
  include: hsx("hx-include", PROP_HTMX, 20, 0),
  encoding: hsx("hx-encoding", PROP_HTMX, 21, 0),
  preserve: hsx("hx-preserve", PROP_HTMX, 22, 0),
  validate: hsx("hx-validate", PROP_HTMX, 23, PF_TRISTATE),
  config: hsx("hx-config", PROP_HTMX, 24, 0),
  morphSkip: hsx("hx-morph-skip", PROP_HTMX, 25, 0),
  morphSkipChildren: hsx("hx-morph-skip-children", PROP_HTMX, 26, 0),
  ignore: hsx("hx-ignore", PROP_HTMX, 27, 0),
  historyElt: hsx("hx-history-elt", PROP_HTMX, 28, 0),

  // Inherited HSX attributes (orders 29..46)
  targetInherited: hsx("hx-target:inherited", PROP_HTMX, 29, 0),
  swapInherited: hsx("hx-swap:inherited", PROP_HTMX, 30, 0),
  triggerInherited: hsx("hx-trigger:inherited", PROP_HTMX, 31, 0),
  valsInherited: hsx("hx-vals:inherited", PROP_HTMX, 32, 0),
  headersInherited: hsx("hx-headers:inherited", PROP_HTMX, 33, 0),
  indicatorInherited: hsx("hx-indicator:inherited", PROP_HTMX, 34, 0),
  disableEltInherited: hsx("hx-disable:inherited", PROP_HTMX, 35, 0),
  syncInherited: hsx("hx-sync:inherited", PROP_HTMX, 36, 0),
  confirmInherited: hsx("hx-confirm:inherited", PROP_HTMX, 37, PF_ADDRESS),
  selectInherited: hsx("hx-select:inherited", PROP_HTMX, 38, 0),
  selectOobInherited: hsx("hx-select-oob:inherited", PROP_HTMX, 39, 0),
  pushUrlInherited: hsx("hx-push-url:inherited", PROP_HTMX, 40, PF_TRISTATE),
  replaceUrlInherited: hsx("hx-replace-url:inherited", PROP_HTMX, 41, 0),
  includeInherited: hsx("hx-include:inherited", PROP_HTMX, 42, 0),
  encodingInherited: hsx("hx-encoding:inherited", PROP_HTMX, 43, 0),
  validateInherited: hsx("hx-validate:inherited", PROP_HTMX, 44, PF_TRISTATE),
  configInherited: hsx("hx-config:inherited", PROP_HTMX, 45, 0),
  boostInherited: hsx("hx-boost:inherited", PROP_HTMX, 46, PF_TRISTATE),

  // Status swap (order 47)
  statusSwap: hsx("hx-status", PROP_STATUS, 47, 0),

  // Client-bus attributes (orders 48..55)
  emit: hsx("data-hsx-emit", PROP_BUS, 48, 0),
  emitDetail: hsx("data-hsx-detail", PROP_BUS, 49, 0),
  on: hsx("data-hsx-on", PROP_BUS, 50, 0),
  act: hsx("data-hsx-act", PROP_BUS, 51, 0),
  busTrigger: hsx("data-hsx-trigger", PROP_BUS, 52, 0),
  sseConnect: hsx("data-hsx-sse-connect", PROP_BUS, 53, 0),
  sseSwap: hsx("data-hsx-sse-swap", PROP_BUS, 54, 0),
  sseResume: hsx("data-hsx-sse-resume", PROP_BUS, 55, 0),

  // Drag-and-drop (orders 56..57)
  drag: hsx("data-hsx-drag", PROP_DRAG, 56, 0),
  drop: hsx("data-hsx-drop", PROP_DRAG, 57, 0),

  // Removed params prop guard
  params: hsx("params", PROP_PARAMS, 58, 0),

  // JSX attribute aliases
  className: plain("class", 0),
  htmlFor: plain("for", PF_ID_REF),
  httpEquiv: plain("http-equiv", 0),
  acceptCharset: plain("accept-charset", 0),

  // Pre-validated common HTML, SVG, and ARIA attributes
  id: plain("id", 0),
  class: plain("class", 0),
  style: plain("style", PF_STYLE),
  type: plain("type", 0),
  name: plain("name", 0),
  value: plain("value", 0),
  href: plain("href", PF_ADDRESS),
  src: plain("src", PF_ADDRESS),
  action: plain("action", PF_ADDRESS),
  method: plain("method", 0),
  formaction: plain("formaction", PF_ADDRESS | PF_FORM_ACT),
  formmethod: plain("formmethod", PF_FORM_ACT),
  "xlink:href": plain("xlink:href", PF_ADDRESS),
  data: plain("data", PF_ADDRESS),
  for: plain("for", PF_ID_REF),
  form: plain("form", PF_ID_REF),
  list: plain("list", PF_ID_REF),
  commandfor: plain("commandfor", PF_ID_REF),
  popovertarget: plain("popovertarget", PF_ID_REF),
  command: plain("command", 0),
  popover: plain("popover", 0),
  "data-hsx-prefetch": plain("data-hsx-prefetch", PF_PREFETCH),
  "data-variant": plain("data-variant", 0),
  "data-size": plain("data-size", 0),
  "data-tone": plain("data-tone", 0),
  "data-theme": plain("data-theme", 0),
  role: plain("role", 0),
  title: plain("title", 0),
  lang: plain("lang", 0),
  dir: plain("dir", 0),
  charset: plain("charset", 0),
  rel: plain("rel", 0),
  content: plain("content", 0),
  tabindex: plain("tabindex", 0),
  disabled: plain("disabled", 0),
  checked: plain("checked", 0),
  selected: plain("selected", 0),
  required: plain("required", 0),
  readonly: plain("readonly", 0),
  placeholder: plain("placeholder", 0),
  autocomplete: plain("autocomplete", 0),
  autofocus: plain("autofocus", 0),
  autoFocus: plain("autoFocus", 0),
  hidden: plain("hidden", 0),
  open: plain("open", 0),
  novalidate: plain("novalidate", 0),
  enctype: plain("enctype", 0),
  accept: plain("accept", 0),
  multiple: plain("multiple", 0),
  alt: plain("alt", 0),
  width: plain("width", 0),
  height: plain("height", 0),
  loading: plain("loading", 0),
  decoding: plain("decoding", 0),
  fetchpriority: plain("fetchpriority", 0),
  datetime: plain("datetime", 0),
  scope: plain("scope", 0),
  colspan: plain("colspan", 0),
  rowspan: plain("rowspan", 0),
  min: plain("min", 0),
  max: plain("max", 0),
  step: plain("step", 0),
  low: plain("low", 0),
  high: plain("high", 0),
  optimum: plain("optimum", 0),
  rows: plain("rows", 0),
  cols: plain("cols", 0),
  maxlength: plain("maxlength", 0),
  minlength: plain("minlength", 0),
  pattern: plain("pattern", 0),
  inputmode: plain("inputmode", 0),
  spellcheck: plain("spellcheck", 0),
  inert: plain("inert", 0),
  slot: plain("slot", 0),
  shadowrootmode: plain("shadowrootmode", 0),
  viewBox: plain("viewBox", 0),
  xmlns: plain("xmlns", 0),
  d: plain("d", 0),
  fill: plain("fill", 0),
  stroke: plain("stroke", 0),
  "stroke-width": plain("stroke-width", 0),
  "stroke-linecap": plain("stroke-linecap", 0),
  "stroke-linejoin": plain("stroke-linejoin", 0),
  cx: plain("cx", 0),
  cy: plain("cy", 0),
  r: plain("r", 0),
  rx: plain("rx", 0),
  ry: plain("ry", 0),
  x: plain("x", 0),
  y: plain("y", 0),
  x1: plain("x1", 0),
  y1: plain("y1", 0),
  x2: plain("x2", 0),
  y2: plain("y2", 0),
  points: plain("points", 0),
  transform: plain("transform", 0),
  "aria-label": plain("aria-label", PF_ARIA),
  "aria-labelledby": plain("aria-labelledby", PF_ARIA),
  "aria-describedby": plain("aria-describedby", PF_ARIA),
  "aria-hidden": plain("aria-hidden", PF_ARIA),
  "aria-live": plain("aria-live", PF_ARIA),
  "aria-controls": plain("aria-controls", PF_ARIA),
  "aria-haspopup": plain("aria-haspopup", PF_ARIA),
  "aria-expanded": plain("aria-expanded", PF_ARIA),
  "aria-selected": plain("aria-selected", PF_ARIA),
  "aria-current": plain("aria-current", PF_ARIA),
  "aria-invalid": plain("aria-invalid", PF_ARIA),
  "aria-busy": plain("aria-busy", PF_ARIA),
  "aria-disabled": plain("aria-disabled", PF_ARIA),
  "aria-pressed": plain("aria-pressed", PF_ARIA),
  "aria-checked": plain("aria-checked", PF_ARIA),
  "aria-atomic": plain("aria-atomic", PF_ARIA),
  "aria-modal": plain("aria-modal", PF_ARIA),
};

/**
 * The name of each HSX attribute, before it becomes `hx-*` or `data-hsx-*`.
 * Exported from `@srdjan/hsx/core` for tooling (such as `@srdjan/hsx-lens`).
 */
export const HSX_ATTRIBUTES: ReadonlySet<string> = new Set<string>([
  "behavior",
  "params",
  ...HTTP_VERBS,
  ...HSX_NON_VERB_ATTRS.map(([name]) => name),
  ...INHERITABLE_ATTR_NAMES.map((name) => `${name}Inherited`),
  "boostInherited",
  "statusSwap",
  ...HSX_BUS_ATTRS.map(([name]) => name),
  "drag",
  "drop",
]);

export function isBoundRoute(x: unknown): x is BoundRoute {
  return (
    typeof x === "object" &&
    x !== null &&
    "tag" in x &&
    x.tag === "bound-route" &&
    "path" in x &&
    typeof x.path === "string"
  );
}

export function asUrl(urlish: unknown): string {
  if (typeof urlish === "string") return urlish;
  if (isBoundRoute(urlish)) return urlish.path;
  if (
    typeof urlish === "object" && urlish !== null &&
    "bind" in urlish && "match" in urlish
  ) {
    throw new TypeError(
      "Route templates must be bound before use in JSX attributes.",
    );
  }
  throw new TypeError(
    "HSX URL attributes accept only strings or bound routes.",
  );
}

/** Response-status keys accepted by `statusSwap`: `404`, `40x`, `4xx`. */
const STATUS_KEY = /^[1-5](?:\d{2}|\dx|xx)$/;

export function parseStatusEntries(
  value: unknown,
): ReadonlyArray<readonly [string, unknown]> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(
      `statusSwap must be an object keyed by response code, e.g. statusSwap={{ "422": "target:#errors" }}.`,
    );
  }
  const entries = Object.entries(value);
  for (const [code] of entries) {
    if (!STATUS_KEY.test(code)) {
      throw new Error(
        `Invalid statusSwap key "${code}". Use a response code (404) or a class (40x, 4xx).`,
      );
    }
  }
  return entries;
}

/** Browsing-context keywords: a native `target`, never a CSS selector. */
export function isNativeTarget(value: string): boolean {
  const len = value.length;
  if (len < 4 || len > 7 || value.charCodeAt(0) !== 95) return false;
  const lower = value.toLowerCase();
  return lower === "_blank" || lower === "_self" ||
    lower === "_parent" || lower === "_top";
}

/**
 * Returns the forbidden swap style name if `swap` replaces the SSE element
 * itself, or `undefined` when additive.
 */
export function invalidSseSwapStyle(swap: string): string | undefined {
  const trimmed = swap.trim();
  const space = trimmed.indexOf(" ");
  const tab = trimmed.indexOf("\t");
  const end = space < 0 ? tab : tab < 0 ? space : space < tab ? space : tab;
  const style = end < 0 ? trimmed : trimmed.slice(0, end);
  return style === "outerHTML" || style === "outerMorph" ||
      style === "outerSync" || style === "delete"
    ? style
    : undefined;
}

/**
 * The form method that sends the request of a verb without JavaScript. HTML has
 * only GET and POST. For another verb, "dialog" makes the browser send nothing.
 */
export const nativeMethod = (verb: string): string =>
  verb === "get" || verb === "post" ? verb : "dialog";

export const isSizeLimit = (
  value: unknown,
): value is { readonly maxBytes: number; readonly message: string } =>
  typeof value === "object" && value !== null &&
  "maxBytes" in value && typeof value.maxBytes === "number" &&
  "message" in value && typeof value.message === "string";
