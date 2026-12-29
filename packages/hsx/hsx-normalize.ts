import { type BoundRoute, ONCE_FIELD } from "./hsx-types.ts";
import type { VNode } from "./jsx-runtime.ts";

export interface RenderContext {
  depth: number;
  nodes: number;
  readonly maxDepth?: number;
  readonly maxNodes?: number;
  usesHtmx: boolean;
  /** set when any client-bus attribute (emit/on/act/...) is encountered */
  usesBus: boolean;
  /** set when an element has `drag` or `drop` */
  usesDrag: boolean;
  readonly ancestors: string[];
  onElement?: (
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
const HTTP_VERBS = [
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

/**
 * Attributes HTMX 4 resolves through the inheritance chain. HTMX 4 defaults
 * `implicitInheritance` to false, so a parent only reaches its descendants
 * when it carries the `:inherited` modifier.
 *
 * This is exactly the set HTMX 4.0.0 reads through its `attributeValue`
 * path. Attributes it reads with a plain `getAttribute` or a document-wide
 * `querySelectorAll` - `swapOob`, `preserve`, `morphSkip`, `morphSkipChildren`,
 * `ignore`, `historyElt` - are per-element and get no inherited variant.
 */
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

/**
 * `<name>Inherited` variants that emit `hx-<attr>:inherited`. `boostInherited`
 * is listed by hand because boost has no plain alias - `behavior="boost"` on an
 * anchor emits `hx-boost`, while boost on any other element is always meant for
 * that element's descendants.
 */
const HSX_INHERITED_ATTRS: ReadonlyArray<readonly [string, string]> = [
  ...HSX_NON_VERB_ATTRS
    .filter(([src]) => INHERITABLE_ATTR_NAMES.some((name) => name === src))
    .map(([src, hx]) => [`${src}Inherited`, `${hx}:inherited`] as const),
  ["boostInherited", "hx-boost:inherited"] as const,
];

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

/** Every source key that maps 1:1 onto a single hx-* attribute. */
const HSX_HX_ATTRS: ReadonlyArray<readonly [string, string]> = [
  ...HSX_NON_VERB_ATTRS,
  ...HSX_INHERITED_ATTRS,
];

/**
 * Response-status keys accepted by the `statusSwap` alias. HTMX 4 matches a status
 * against three patterns in order - the exact code, the tens class, then the
 * hundreds class - so `404`, `40x`, and `4xx` are all valid. The key becomes
 * part of an attribute name, so anything else is rejected rather than escaped.
 *
 * HTMX tests `noSwap` before `hx-status:` at each pattern, so a key that is
 * already in the page's `noSwap` list never fires. With the default `hsxPage`
 * config (`noSwap: [204, 304, "4xx", "5xx"]`) that rules out the `4xx` and
 * `5xx` keys: use the exact code (`422`) or the tens class (`42x`), or mount
 * your own `<HtmxConfig noSwap={...} />`.
 */
const STATUS_KEY = /^[1-5](?:\d{2}|\dx|xx)$/;

/**
 * Attributes where "false" means something absence does not, so a `false` prop
 * has to reach the browser as the string rather than dropping the attribute.
 *
 * `hx-boost` reads `hxBoost !== "false"`, which is how a child opts out of a
 * boost inherited from its container. `hx-validate` is compared against a
 * computed default, so a form that would validate by default needs the explicit
 * "false" to stop.
 *
 * HTMX pushes the URL of a boosted link by default, so `hx-push-url` needs the
 * explicit "false" to stop.
 *
 * `hx-replace-url` is deliberately absent: HTMX never replaces the URL by
 * default, so absence already means off. Everything else in the tables is
 * presence-keyed.
 */
const TRISTATE_HX_ATTRS: ReadonlySet<string> = new Set([
  "hx-validate",
  "hx-validate:inherited",
  "hx-boost:inherited",
  "hx-push-url",
  "hx-push-url:inherited",
]);

/**
 * Client-bus attributes that map to data-hsx-* attributes. These are read by
 * the bus runtime (packages/hsx/runtime/hsx-bus.js) in the browser; they are
 * NOT hx-* attributes, so the no-manual-hx-* rule is unaffected.
 */
const HSX_BUS_ATTRS = [
  ["emit", "data-hsx-emit"],
  ["emitDetail", "data-hsx-detail"],
  ["on", "data-hsx-on"],
  ["act", "data-hsx-act"],
  ["busTrigger", "data-hsx-trigger"],
  // SSE. HTMX 4 dropped SSE from core, so the bus runtime owns the
  // EventSource. It reads the insertion position from this element's hx-swap.
  ["sseConnect", "data-hsx-sse-connect"],
  ["sseSwap", "data-hsx-sse-swap"],
  ["sseResume", "data-hsx-sse-resume"],
] as const;

type Alias = {
  readonly name: string;
  readonly output: string;
  readonly kind: "verb" | "htmx" | "status" | "bus" | "drag";
  /** The place of the output among the HSX attributes of one element. */
  readonly order: number;
};

const ALIASES: ReadonlyMap<string, Alias> = new Map(
  [
    ...HTTP_VERBS.map((verb) => [verb, `hx-${verb}`, "verb"] as const),
    ...HSX_HX_ATTRS.map(([name, output]) => [name, output, "htmx"] as const),
    ["statusSwap", "hx-status", "status"] as const,
    ...HSX_BUS_ATTRS.map(([name, output]) => [name, output, "bus"] as const),
    ["drag", "data-hsx-drag", "drag"] as const,
    ["drop", "data-hsx-drop", "drag"] as const,
  ].map(([name, output, kind], order) => [
    name,
    { name: name, output: output, kind: kind, order: order },
  ]),
);

/**
 * The name of each HSX attribute, before it becomes `hx-*` or `data-hsx-*`.
 * needsHsxNormalization scans an element's own keys against this Set, keeping
 * detection O(props) not O(table) as the table grows.
 */
export const HSX_ATTRIBUTES: ReadonlySet<string> = new Set<string>([
  "behavior",
  "params",
  ...ALIASES.keys(),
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

function asUrl(urlish: unknown): string {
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

function markHtmx(ctx: RenderContext): void {
  ctx.usesHtmx = true;
}

function markBus(ctx: RenderContext): void {
  ctx.usesBus = true;
}

/**
 * Check if props contain any HSX attributes that need normalization.
 * Used to implement lazy copy - only spread props when mutation is needed.
 */
function needsHsxNormalization(props: Props): boolean {
  for (const key in props) {
    if (key === "children") continue;
    if (HSX_ATTRIBUTES.has(key) && props[key] !== undefined) return true;
  }
  return false;
}

/**
 * `statusSwap={{ "422": "target:#errors" }}` becomes
 * `hx-status:422="target:#errors"`. The key lands inside an attribute name, so
 * an unrecognized key is a hard error rather than something to escape and emit.
 * See STATUS_KEY for why the `4xx`/`5xx` class keys need a custom `noSwap`.
 */
function normalizeStatus(
  value: unknown,
  next: Record<string, unknown>,
  ctx: RenderContext,
): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(
      `statusSwap must be an object keyed by response code, e.g. statusSwap={{ "422": "target:#errors" }}.`,
    );
  }

  for (const [code, spec] of Object.entries(value)) {
    if (!STATUS_KEY.test(code)) {
      throw new Error(
        `Invalid statusSwap key "${code}". Use a response code (404) or a class (40x, 4xx).`,
      );
    }
    markHtmx(ctx);
    const hxAttr = `hx-status:${code}`;
    if (next[hxAttr] == null) next[hxAttr] = spec;
  }
}

/** Browsing-context keywords: a native `target`, never a CSS selector. */
const NATIVE_TARGET_RE = /^_(?:blank|self|parent|top)$/i;

/**
 * Swap styles that replace or remove the element they are applied to. On an SSE
 * panel that is a trap: the first frame detaches the element, the bus closes
 * the connection it was bound to, and the rest of the stream is lost. HSX
 * rejects the combination rather than silently truncating the stream.
 */
const SELF_REPLACING_SWAPS: ReadonlySet<string> = new Set([
  "outerHTML",
  "outerMorph",
  "outerSync",
  "delete",
]);

function assertSseSwapIsAdditive(props: Props): void {
  if (props.sseConnect === undefined) return;
  const swap = props.swap;
  if (typeof swap !== "string") return;
  const style = swap.trim().split(/\s+/)[0];
  if (SELF_REPLACING_SWAPS.has(style)) {
    throw new Error(
      `swap="${style}" cannot be combined with sseConnect: it replaces the ` +
        `element the stream is bound to, so only the first frame would arrive. ` +
        `Use an additive swap such as "beforeend", or "innerHTML".`,
    );
  }
}

/**
 * The attribute value for an HTMX alias.
 *
 * HTMX needs the literal string "true": a bare, valueless attribute is falsy to
 * it. For the tri-state attributes "false" is a real value that turns the
 * behaviour off, so it is emitted too. The rest are presence-keyed, where a
 * boolean false must drop the attribute entirely: emitting "false" would mark a
 * swap-oob element as out-of-band.
 */
const htmxValue = (output: string, value: unknown): unknown =>
  typeof value === "boolean" && (value || TRISTATE_HX_ATTRS.has(output))
    ? String(value)
    : value;

/** Base normalization: copies props only if HSX attributes are present. */
function baseNormalize(
  props: Props,
  ctx: RenderContext,
): Props {
  // Fast path: no HSX attributes, return props unchanged
  if (!needsHsxNormalization(props)) {
    return props;
  }

  if (props.params !== undefined) {
    throw new TypeError(
      "The JSX params prop was removed. Bind route parameters with route.bind(params).",
    );
  }
  assertSseSwapIsAdditive(props);

  // Slow path: copy the plain props, then add the output of each alias. This
  // visits only the keys that the element has, not each entry of the tables.
  const next: Record<string, unknown> = {};
  const aliases: Alias[] = [];
  for (const key of Object.keys(props)) {
    const value = props[key];
    const alias = value === undefined ? undefined : ALIASES.get(key);
    const isNativeTarget = key === "target" && typeof value === "string" &&
      NATIVE_TARGET_RE.test(value);
    if (alias && !isNativeTarget) aliases.push(alias);
    else next[key] = value;
  }
  aliases.sort((a, b) => a.order - b.order);

  for (const { name, output, kind } of aliases) {
    const value = props[name];
    if (kind === "status") {
      normalizeStatus(value, next, ctx);
      continue;
    }
    if (kind === "bus") markBus(ctx);
    else if (kind !== "drag") markHtmx(ctx);
    else if (value) ctx.usesDrag = true;
    const converted = kind === "verb"
      ? asUrl(value)
      : kind === "htmx"
      ? htmxValue(output, value)
      : value;
    if (next[output] == null) next[output] = converted;
  }

  return next;
}

/**
 * The form method that sends the request of a verb without JavaScript. HTML has
 * only GET and POST. For another verb, "dialog" makes the browser send nothing:
 * the default would send the fields to a URL that the author did not choose.
 */
const nativeMethod = (verb: string): string =>
  verb === "get" || verb === "post" ? verb : "dialog";

export function normalizeFormProps(
  props: Props,
  ctx: RenderContext,
): Props {
  // Reject multiple HTTP verbs on a single form
  const verbs = HTTP_VERBS.filter((verb) => props[verb] !== undefined);
  if (verbs.length > 1) {
    throw new Error(
      `<form> cannot have multiple HTTP verb attributes. ` +
        `Found: ${verbs.join(", ")}. Use only one verb per form.`,
    );
  }

  const next = baseNormalize(props, ctx);

  const verb = verbs[0];
  if (verb === undefined || next.action != null) return next;
  const method = nativeMethod(verb);
  return {
    ...next,
    action: method === "dialog" ? undefined : next[`hx-${verb}`],
    method: next.method ?? method,
  };
}

/** A button in a form submits it, so without JavaScript it needs its own URL. */
export function normalizeButtonProps(
  props: Props,
  ctx: RenderContext,
): Props {
  const next = baseNormalize(props, ctx);
  const verb = HTTP_VERBS.find((name) => props[name] !== undefined);
  if (
    verb === undefined || props.trigger !== undefined ||
    (props.type ?? "submit") !== "submit" ||
    (props.form === undefined && !ctx.ancestors.includes("form")) ||
    Object.keys(props).some((key) =>
      ["formaction", "formmethod"].includes(key.toLowerCase())
    )
  ) return next;
  const method = nativeMethod(verb);
  return {
    ...next,
    formaction: method === "dialog" ? undefined : next[`hx-${verb}`],
    formmethod: method,
  };
}

/** The rules in the page name this attribute, see `prefetch-script.ts`. */
const withPrefetch = (props: Props): Props => ({
  ...props,
  prefetch: undefined,
  "data-hsx-prefetch": props.prefetch === "tap" ? "tap" : "hover",
});

export function normalizeAnchorProps(
  given: Props,
  ctx: RenderContext,
): Props {
  const props = given.prefetch ? withPrefetch(given) : given;
  const behavior = props.behavior;
  const href = props.href;
  const hasRouteHref = href !== undefined && typeof href !== "string";

  // Check if we need anchor-specific normalization
  const needsAnchorNorm = behavior !== undefined || hasRouteHref;

  // Get base normalization (may or may not copy)
  let next: Record<string, unknown> = baseNormalize(props, ctx);

  // Anchor-specific normalization
  if (needsAnchorNorm) {
    // Need to copy if base didn't copy
    if (next === props) {
      next = { ...props };
    }

    if (behavior !== undefined) {
      delete next.behavior;
      if (behavior === "boost") {
        markHtmx(ctx);
        if (next["hx-boost"] == null) {
          next["hx-boost"] = "true";
        }
      } else if (behavior === "link") {
        next["hx-boost"] = "false";
      }
    }

    if (hasRouteHref) {
      next.href = asUrl(href);
    }
  }

  const getUrl = next["hx-get"];
  if (
    (next.href === undefined || next.href === null) &&
    typeof getUrl === "string" && getUrl.length > 0
  ) {
    return { ...next, href: getUrl };
  }

  return next;
}

const isSizeLimit = (
  value: unknown,
): value is { readonly maxBytes: number; readonly message: string } =>
  typeof value === "object" && value !== null &&
  "maxBytes" in value && typeof value.maxBytes === "number" &&
  "message" in value && typeof value.message === "string";

/**
 * The client bus sends a form with a `once()` key again after a lost answer,
 * and applies the `sizeLimit` of a file input.
 */
export function normalizeInputProps(props: Props, ctx: RenderContext): Props {
  const limit = props.sizeLimit;
  if (props.name === ONCE_FIELD || limit !== undefined) markBus(ctx);
  return baseNormalize(
    isSizeLimit(limit)
      ? {
        ...props,
        sizeLimit: undefined,
        "data-hsx-max-bytes": limit.maxBytes,
        "data-hsx-too-large": limit.message,
      }
      : props,
    ctx,
  );
}

/**
 * Generic HSX normalization for tags without special handling (button, div, etc.).
 */
export function normalizeGenericHsxProps(
  props: Props,
  ctx: RenderContext,
): Props {
  return baseNormalize(props, ctx);
}
