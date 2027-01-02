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
  type AttributeError,
  expandAliases,
  hosts,
  SEMANTIK,
} from "./semantik-attrs.ts";
import {
  asUrl,
  FLAG_BUS,
  FLAG_DRAG,
  FLAG_FOREIGN_MASK,
  FLAG_HTMX,
  FLAG_IN_FORM,
  FLAG_IN_SVG,
  FLAG_PREFETCH,
  FLAG_SCRIPT_MASK,
  HTTP_VERBS,
  invalidSseSwapStyle,
  isBoundRoute,
  isNativeTarget,
  isSizeLimit,
  type KeepElement,
  nativeMethod,
  parseStatusEntries,
  PF_ADDRESS,
  PF_ARIA,
  PF_FORM_ACT,
  PF_ID_REF,
  PF_PREFETCH,
  PF_STYLE,
  PF_TRISTATE,
  PROP_BUS,
  PROP_DRAG,
  PROP_HTMX,
  PROP_INFO,
  PROP_PARAMS,
  PROP_PLAIN,
  PROP_STATUS,
  PROP_VERB,
  type Props,
  type RenderContext,
  type RenderLate,
} from "./hsx-normalize.ts";
import { ONCE_FIELD } from "./hsx-types.ts";
import { isObject } from "./is-object.ts";
import { plainAddress } from "./plain-address.ts";
import { PREFETCH_SCRIPT } from "./prefetch-script.ts";
import { BUS_HREF, DRAG_HREF, HTMX_HREF } from "./script-hrefs.ts";

/** Tag dispatch kinds packed in `TagMeta.kind`. */
const TAG_PLAIN = 0;
const TAG_FORM = 1;
const TAG_A = 2;
const TAG_BUTTON = 3;
const TAG_INPUT = 4;
const TAG_BASE = 5;
const TAG_TEXTAREA = 6;
const TAG_BODY = 7;
const TAG_RAW = 8;
const TAG_SVG = 9;
const TAG_MATH = 10;
const TAG_FOREIGN_OBJECT = 11;

/** Semantik shortcut bitmask packed in `TagMeta.aliases`. */
const ALIAS_VARIANT = 1;
const ALIAS_SIZE = 2;
const ALIAS_TONE = 4;
const ALIAS_STATS = 8;

type TagMeta = {
  readonly open: string;
  readonly close: string;
  readonly kind: number;
  readonly aliases: number;
};

const el = (name: string, kind: number, aliases: number): TagMeta => ({
  open: `<${name}`,
  close: `</${name}>`,
  kind: kind,
  aliases: aliases,
});

const voidEl = (name: string, kind: number): TagMeta => ({
  open: `<${name}`,
  close: "",
  kind: kind,
  aliases: 0,
});

/**
 * Static metadata table for intrinsic HTML and SVG elements.
 * Replaces the runtime `ELEMENT_TAGS` cache, `VOID_ELEMENTS` set,
 * `aliasesOf()` lookups, and `switch (tag)` string dispatch.
 */
const KNOWN_TAGS: Readonly<Record<string, TagMeta>> = {
  // Void elements
  area: voidEl("area", TAG_PLAIN),
  base: voidEl("base", TAG_BASE),
  br: voidEl("br", TAG_PLAIN),
  col: voidEl("col", TAG_PLAIN),
  embed: voidEl("embed", TAG_PLAIN),
  hr: voidEl("hr", TAG_PLAIN),
  img: voidEl("img", TAG_PLAIN),
  input: voidEl("input", TAG_INPUT),
  link: voidEl("link", TAG_PLAIN),
  meta: voidEl("meta", TAG_PLAIN),
  param: voidEl("param", TAG_PLAIN),
  source: voidEl("source", TAG_PLAIN),
  track: voidEl("track", TAG_PLAIN),
  wbr: voidEl("wbr", TAG_PLAIN),

  // Special-handling & Semantik host elements
  form: el("form", TAG_FORM, 0),
  a: el("a", TAG_A, ALIAS_VARIANT),
  button: el("button", TAG_BUTTON, ALIAS_VARIANT | ALIAS_SIZE),
  textarea: el("textarea", TAG_TEXTAREA, 0),
  body: el("body", TAG_BODY, 0),
  script: el("script", TAG_RAW, 0),
  style: el("style", TAG_RAW, 0),
  svg: el("svg", TAG_SVG, 0),
  math: el("math", TAG_MATH, 0),
  foreignObject: el("foreignObject", TAG_FOREIGN_OBJECT, 0),
  dl: el("dl", TAG_PLAIN, ALIAS_STATS),
  p: el("p", TAG_PLAIN, ALIAS_TONE),
  small: el("small", TAG_PLAIN, ALIAS_TONE),
  span: el("span", TAG_PLAIN, ALIAS_TONE),
  strong: el("strong", TAG_PLAIN, ALIAS_TONE),
  output: el("output", TAG_PLAIN, ALIAS_TONE),
  data: el("data", TAG_PLAIN, ALIAS_TONE),
  div: el("div", TAG_PLAIN, ALIAS_TONE),
  meter: el("meter", TAG_PLAIN, ALIAS_TONE),
  td: el("td", TAG_PLAIN, ALIAS_TONE),

  // Document & structural HTML elements
  html: el("html", TAG_PLAIN, 0),
  head: el("head", TAG_PLAIN, 0),
  title: el("title", TAG_PLAIN, 0),
  noscript: el("noscript", TAG_PLAIN, 0),
  header: el("header", TAG_PLAIN, 0),
  main: el("main", TAG_PLAIN, 0),
  nav: el("nav", TAG_PLAIN, 0),
  search: el("search", TAG_PLAIN, 0),
  section: el("section", TAG_PLAIN, 0),
  article: el("article", TAG_PLAIN, 0),
  aside: el("aside", TAG_PLAIN, 0),
  footer: el("footer", TAG_PLAIN, 0),
  h1: el("h1", TAG_PLAIN, 0),
  h2: el("h2", TAG_PLAIN, 0),
  h3: el("h3", TAG_PLAIN, 0),
  h4: el("h4", TAG_PLAIN, 0),
  h5: el("h5", TAG_PLAIN, 0),
  h6: el("h6", TAG_PLAIN, 0),
  ul: el("ul", TAG_PLAIN, 0),
  ol: el("ol", TAG_PLAIN, 0),
  menu: el("menu", TAG_PLAIN, 0),
  li: el("li", TAG_PLAIN, 0),
  dt: el("dt", TAG_PLAIN, 0),
  dd: el("dd", TAG_PLAIN, 0),
  figure: el("figure", TAG_PLAIN, 0),
  figcaption: el("figcaption", TAG_PLAIN, 0),
  table: el("table", TAG_PLAIN, 0),
  thead: el("thead", TAG_PLAIN, 0),
  tbody: el("tbody", TAG_PLAIN, 0),
  tfoot: el("tfoot", TAG_PLAIN, 0),
  tr: el("tr", TAG_PLAIN, 0),
  th: el("th", TAG_PLAIN, 0),
  caption: el("caption", TAG_PLAIN, 0),
  colgroup: el("colgroup", TAG_PLAIN, 0),
  address: el("address", TAG_PLAIN, 0),
  time: el("time", TAG_PLAIN, 0),
  blockquote: el("blockquote", TAG_PLAIN, 0),
  q: el("q", TAG_PLAIN, 0),
  cite: el("cite", TAG_PLAIN, 0),
  label: el("label", TAG_PLAIN, 0),
  select: el("select", TAG_PLAIN, 0),
  option: el("option", TAG_PLAIN, 0),
  optgroup: el("optgroup", TAG_PLAIN, 0),
  datalist: el("datalist", TAG_PLAIN, 0),
  fieldset: el("fieldset", TAG_PLAIN, 0),
  legend: el("legend", TAG_PLAIN, 0),
  progress: el("progress", TAG_PLAIN, 0),
  dialog: el("dialog", TAG_PLAIN, 0),
  details: el("details", TAG_PLAIN, 0),
  summary: el("summary", TAG_PLAIN, 0),
  template: el("template", TAG_PLAIN, 0),
  slot: el("slot", TAG_PLAIN, 0),
  picture: el("picture", TAG_PLAIN, 0),
  video: el("video", TAG_PLAIN, 0),
  audio: el("audio", TAG_PLAIN, 0),
  canvas: el("canvas", TAG_PLAIN, 0),
  code: el("code", TAG_PLAIN, 0),
  pre: el("pre", TAG_PLAIN, 0),
  kbd: el("kbd", TAG_PLAIN, 0),
  samp: el("samp", TAG_PLAIN, 0),
  em: el("em", TAG_PLAIN, 0),
  s: el("s", TAG_PLAIN, 0),
  sup: el("sup", TAG_PLAIN, 0),
  sub: el("sub", TAG_PLAIN, 0),
  mark: el("mark", TAG_PLAIN, 0),
  abbr: el("abbr", TAG_PLAIN, 0),
  del: el("del", TAG_PLAIN, 0),
  ins: el("ins", TAG_PLAIN, 0),
  u: el("u", TAG_PLAIN, 0),
  i: el("i", TAG_PLAIN, 0),
  b: el("b", TAG_PLAIN, 0),
  var: el("var", TAG_PLAIN, 0),
  dfn: el("dfn", TAG_PLAIN, 0),
  bdi: el("bdi", TAG_PLAIN, 0),
  bdo: el("bdo", TAG_PLAIN, 0),
  iframe: el("iframe", TAG_PLAIN, 0),
  object: el("object", TAG_PLAIN, 0),
  map: el("map", TAG_PLAIN, 0),
  hgroup: el("hgroup", TAG_PLAIN, 0),
  ruby: el("ruby", TAG_PLAIN, 0),
  rt: el("rt", TAG_PLAIN, 0),
  rp: el("rp", TAG_PLAIN, 0),

  // SVG elements
  g: el("g", TAG_PLAIN, 0),
  rect: el("rect", TAG_PLAIN, 0),
  circle: el("circle", TAG_PLAIN, 0),
  ellipse: el("ellipse", TAG_PLAIN, 0),
  line: el("line", TAG_PLAIN, 0),
  polyline: el("polyline", TAG_PLAIN, 0),
  polygon: el("polygon", TAG_PLAIN, 0),
  path: el("path", TAG_PLAIN, 0),
  text: el("text", TAG_PLAIN, 0),
  tspan: el("tspan", TAG_PLAIN, 0),
  textPath: el("textPath", TAG_PLAIN, 0),
  desc: el("desc", TAG_PLAIN, 0),
  defs: el("defs", TAG_PLAIN, 0),
  symbol: el("symbol", TAG_PLAIN, 0),
  use: el("use", TAG_PLAIN, 0),
  marker: el("marker", TAG_PLAIN, 0),
  clipPath: el("clipPath", TAG_PLAIN, 0),
  mask: el("mask", TAG_PLAIN, 0),
  pattern: el("pattern", TAG_PLAIN, 0),
  linearGradient: el("linearGradient", TAG_PLAIN, 0),
  radialGradient: el("radialGradient", TAG_PLAIN, 0),
  stop: el("stop", TAG_PLAIN, 0),
  filter: el("filter", TAG_PLAIN, 0),
  feGaussianBlur: el("feGaussianBlur", TAG_PLAIN, 0),
  feOffset: el("feOffset", TAG_PLAIN, 0),
  feMerge: el("feMerge", TAG_PLAIN, 0),
  feMergeNode: el("feMergeNode", TAG_PLAIN, 0),
  feBlend: el("feBlend", TAG_PLAIN, 0),
  feColorMatrix: el("feColorMatrix", TAG_PLAIN, 0),
};

const isAlpha = (c: number): boolean =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

const isNameChar = (c: number): boolean =>
  isAlpha(c) || (c >= 48 && c <= 57) || c === 45 || c === 95 || c === 46 ||
  c === 58;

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

const fail = (message: string): never => {
  throw new TypeError(message);
};

const failError = (message: string): never => {
  throw new Error(message);
};

/** A value that `await` unwraps, such as a Promise. */
const isThenable = (value: unknown): boolean =>
  typeof value === "object" && value !== null && "then" in value &&
  typeof value.then === "function";

/** Escape HTML special characters in text content in a single pass. */
export function escapeHtml(text: string): string {
  const len = text.length;
  let last = 0;
  let out = "";
  for (let i = 0; i < len; i = i + 1) {
    const code = text.charCodeAt(i);
    let entity: string;
    if (code === 38) entity = "&amp;";
    else if (code === 60) entity = "&lt;";
    else if (code === 62) entity = "&gt;";
    else if (code === 34) entity = "&quot;";
    else if (code === 39) entity = "&#x27;";
    else continue;
    out = out + text.slice(last, i) + entity;
    last = i + 1;
  }
  return last === 0 ? text : out + text.slice(last);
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

const CSS_PROPERTY_RE = /^(-{2}[a-zA-Z0-9_-]+|[a-zA-Z][a-zA-Z-]*)$/;

function isValidStyleValue(v: unknown): v is string | number {
  if (typeof v === "string") return true;
  if (typeof v === "number") return Number.isFinite(v);
  return false;
}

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
    result = result + `${prop}:${value};`;
  }
  return result;
}

function validateAttrName(key: string): string {
  const len = key.length;
  if (len === 0) return fail(`Invalid HTML attribute name: "${key}"`);
  const c0 = key.charCodeAt(0);
  if (!isAlpha(c0) && c0 !== 95 && c0 !== 58) {
    return fail(`Invalid HTML attribute name: "${key}"`);
  }
  for (let i = 1; i < len; i = i + 1) {
    if (!isNameChar(key.charCodeAt(i))) {
      return fail(`Invalid HTML attribute name: "${key}"`);
    }
  }
  if (
    len >= 2 && (c0 === 111 || c0 === 79) &&
    (key.charCodeAt(1) === 110 || key.charCodeAt(1) === 78)
  ) {
    return fail(`Inline event-handler attributes are not supported: "${key}"`);
  }
  return key;
}

function dynamicAttrFlags(attrName: string): number {
  const c0 = attrName.charCodeAt(0);
  if (c0 === 97 && attrName.startsWith("aria-")) return PF_ARIA;
  const lower = attrName.toLowerCase();
  if (
    lower === "commandfor" || lower === "popovertarget" ||
    lower === "for" || lower === "form" || lower === "list"
  ) return PF_ID_REF;
  if (
    lower === "href" || lower === "xlink:href" || lower === "src" ||
    lower === "data" || lower === "action" || lower === "formaction"
  ) return PF_ADDRESS;
  if (lower === "data-hsx-prefetch") return PF_PREFETCH;
  if (lower === "formaction" || lower === "formmethod") return PF_FORM_ACT;
  return 0;
}

function formatAttr(attrName: string, prop: unknown, flags: number): string {
  const value = isBoundRoute(prop) ? prop.path : prop;
  if (
    value === undefined || value === null || typeof value === "function"
  ) return "";

  if (typeof value === "boolean") {
    if ((flags & PF_ARIA) !== 0) return ` ${attrName}="${value}"`;
    return value ? ` ${attrName}` : "";
  }

  if ((flags & PF_STYLE) !== 0 && isObject(value) && !Array.isArray(value)) {
    return ` style="${escapeHtml(styleObjectToCss(value))}"`;
  }

  if (typeof value === "string" || typeof value === "number") {
    const text = typeof value === "string" ? value : String(value);
    const bare = (flags & PF_ID_REF) !== 0 && text.charCodeAt(0) === 35
      ? text.slice(1)
      : text;
    const safe = (flags & PF_ADDRESS) !== 0
      ? plainAddress(attrName, bare)
      : bare;
    return ` ${attrName}="${escapeHtml(safe)}"`;
  }

  // Fallback: JSON stringify for objects (hx-vals, hx-headers, etc.)
  try {
    return ` ${attrName}="${escapeHtml(JSON.stringify(value))}"`;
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

function isManualHxKey(key: string): boolean {
  const len = key.length;
  if (len < 3) return false;
  const c0 = key.charCodeAt(0);
  if (
    (c0 === 104 || c0 === 72) &&
    (key.charCodeAt(1) === 120 || key.charCodeAt(1) === 88) &&
    key.charCodeAt(2) === 45
  ) return true;
  return len >= 8 && (c0 === 100 || c0 === 68) &&
    key.slice(0, 8).toLowerCase() === "data-hx-";
}

const isValidVariant = (v: unknown): v is string =>
  v === "primary" || v === "secondary" || v === "ghost" || v === "danger";

const isValidSize = (v: unknown): v is string => v === "sm" || v === "lg";

const isValidTone = (v: unknown): v is string =>
  v === "accent" || v === "info" || v === "success" || v === "danger" ||
  v === "neutral";

function failSemantikInvalid(
  tag: string,
  alias: string,
  value: unknown,
): never {
  const shown = typeof value === "string"
    ? JSON.stringify(value)
    : typeof value;
  return fail(`<${tag}> invalid ${alias} ${shown}`);
}

function failSemantikConflict(tag: string, alias: string, name: string): never {
  return fail(`<${tag}> ${alias} conflicts with ${name}`);
}

function attributeError(tag: string, error: AttributeError): never {
  switch (error.tag) {
    case "invalid":
      return failSemantikInvalid(tag, error.alias, error.value);
    case "conflict":
      return failSemantikConflict(tag, error.alias, error.name);
  }
}

type HsxSlot = readonly [number, string];

function addHsxSlot(
  slots: HsxSlot[] | undefined,
  firstOrder: number,
  firstAttr: string,
  order: number,
  formatted: string,
): HsxSlot[] {
  if (slots === undefined) return [[firstOrder, firstAttr], [order, formatted]];
  const _len = slots.push([order, formatted]);
  return slots;
}

/**
 * Single-pass validation, Semantik expansion, HSX normalization, and HTML
 * attribute emission. Avoids intermediate prop object clones and repeated
 * key scans on every element.
 */
function emitElementAttrs(
  tag: string,
  meta: TagMeta,
  props: Props,
  ctx: RenderContext,
  semantik: boolean,
): readonly [string, unknown] {
  const tagKind = meta.kind;
  const semantikMask = semantik && (ctx.flags & FLAG_FOREIGN_MASK) === 0
    ? meta.aliases
    : 0;
  if (
    semantikMask === ALIAS_STATS && props.stats !== undefined &&
    props.stats !== false
  ) {
    const expanded = expandAliases(props, hosts.dl);
    if (!expanded.ok) return attributeError(tag, expanded.error);
    return emitElementAttrs(tag, meta, expanded.value, ctx, false);
  }

  let attrs = "";
  let textareaValue: unknown = undefined;

  let semVariant: unknown = undefined;
  let semSize: unknown = undefined;
  let semTone: unknown = undefined;
  let conflictVariant: string | undefined = undefined;
  let conflictSize: string | undefined = undefined;
  let conflictTone: string | undefined = undefined;

  let firstHsxOrder = -1;
  let firstHsxAttr = "";
  let hsxSlots: HsxSlot[] | undefined = undefined;

  let verbMask = 0;
  let firstVerbOrder = 99;
  let firstVerbName = "";
  let firstVerbUrl = "";
  let anchorGetUrl = "";
  let hasAction = false;
  let hasMethod = false;
  let hasTrigger = false;
  let buttonType: unknown = undefined;
  let hasFormProp = false;
  let hasFormActionOrMethod = false;
  let hasAnchorBehavior = false;
  let anchorBehavior: unknown = undefined;
  let hasHref = false;
  let anchorPrefetch: unknown = undefined;
  let inputSizeLimit:
    | { readonly maxBytes: number; readonly message: string }
    | undefined = undefined;
  let hasSseConnect = false;
  let swapValue: unknown = undefined;

  for (const key of Object.keys(props)) {
    if (key === "children") continue;
    if (isManualHxKey(key)) {
      return failError(
        `Manual hx-* props are disallowed; use HSX aliases (get/post/target/...) instead. Found ${key} on <${tag}>.`,
      );
    }

    const prop = props[key];
    const info = Object.hasOwn(PROP_INFO, key) ? PROP_INFO[key] : undefined;

    if (
      tagKind !== TAG_BASE && info !== undefined &&
      info.kind === PROP_PARAMS && prop !== undefined
    ) {
      return fail(
        "The JSX params prop was removed. Bind route parameters with route.bind(params).",
      );
    }

    if (tagKind === TAG_BUTTON && key.length === 10) {
      const c0 = key.charCodeAt(0);
      if (c0 === 102 || c0 === 70) {
        const lower = key.toLowerCase();
        if (lower === "formaction" || lower === "formmethod") {
          hasFormActionOrMethod = true;
        }
      }
    }

    if (tagKind === TAG_A) {
      if (key === "behavior") {
        if (prop !== undefined) {
          hasAnchorBehavior = true;
          anchorBehavior = prop;
        }
        continue;
      }
      if (key === "prefetch" && prop) {
        anchorPrefetch = prop;
        ctx.flags = ctx.flags | FLAG_PREFETCH;
        continue;
      }
      if (key === "href") {
        if (prop === undefined) continue;
        hasHref = true;
        const url = asUrl(prop);
        attrs = attrs + ` href="${escapeHtml(plainAddress("href", url))}"`;
        continue;
      }
    }

    if (tagKind === TAG_INPUT) {
      if (key === "name" && prop === ONCE_FIELD) {
        ctx.flags = ctx.flags | FLAG_BUS;
      } else if (key === "sizeLimit") {
        if (prop !== undefined) ctx.flags = ctx.flags | FLAG_BUS;
        if (isSizeLimit(prop)) {
          inputSizeLimit = prop;
          continue;
        }
      }
    }

    if (tagKind === TAG_TEXTAREA && key === "value" && prop != null) {
      textareaValue = prop;
      continue;
    }

    if (semantikMask !== 0) {
      if (key === "variant" && (semantikMask & ALIAS_VARIANT) !== 0) {
        semVariant = prop;
        continue;
      }
      if (key === "size" && (semantikMask & ALIAS_SIZE) !== 0) {
        semSize = prop;
        continue;
      }
      if (key === "tone" && (semantikMask & ALIAS_TONE) !== 0) {
        semTone = prop;
        continue;
      }
      if (prop !== undefined && (key.length === 12 || key.length === 9)) {
        const c0 = key.charCodeAt(0);
        if (c0 === 100 || c0 === 68) {
          const lower = key.toLowerCase();
          if (lower === "data-variant") conflictVariant = key;
          else if (lower === "data-size") conflictSize = key;
          else if (lower === "data-tone") conflictTone = key;
        }
      }
    }

    if (tagKind === TAG_FORM) {
      if (key === "action" && prop != null) hasAction = true;
      else if (key === "method" && prop != null) hasMethod = true;
    } else if (tagKind === TAG_BUTTON) {
      if (key === "type" && prop !== undefined) buttonType = prop;
      else if (key === "form" && prop !== undefined) hasFormProp = true;
    }

    if (prop === undefined || prop === null || typeof prop === "function") {
      continue;
    }

    if (
      tagKind !== TAG_BASE && info !== undefined && info.kind >= PROP_VERB &&
      info.kind <= PROP_DRAG
    ) {
      if (
        key === "target" && typeof prop === "string" && isNativeTarget(prop)
      ) {
        attrs = attrs + ` target="${escapeHtml(prop)}"`;
        continue;
      }
      if (key === "trigger") hasTrigger = true;
      else if (key === "sseConnect") hasSseConnect = true;
      else if (key === "swap") swapValue = prop;

      let hsxFormatted = "";
      if (info.kind === PROP_VERB) {
        const bit = 1 << info.order;
        verbMask = verbMask | bit;
        const url = asUrl(prop);
        if (info.order < firstVerbOrder) {
          firstVerbOrder = info.order;
          firstVerbName = key;
          firstVerbUrl = url;
        }
        if (tagKind === TAG_A && info.order === 0) anchorGetUrl = url;
        ctx.flags = ctx.flags | FLAG_HTMX;
        if (!Object.hasOwn(props, info.output) || props[info.output] == null) {
          hsxFormatted = ` ${info.output}="${
            escapeHtml(plainAddress(info.output, url))
          }"`;
        }
      } else if (info.kind === PROP_HTMX) {
        ctx.flags = ctx.flags | FLAG_HTMX;
        const converted = typeof prop === "boolean" &&
            (prop || (info.flags & PF_TRISTATE) !== 0)
          ? String(prop)
          : prop;
        if (!Object.hasOwn(props, info.output) || props[info.output] == null) {
          hsxFormatted = formatAttr(info.output, converted, info.flags);
        }
      } else if (info.kind === PROP_STATUS) {
        const entries = parseStatusEntries(prop);
        for (const [code, spec] of entries) {
          ctx.flags = ctx.flags | FLAG_HTMX;
          hsxFormatted = hsxFormatted +
            formatAttr(`hx-status:${code}`, spec, 0);
        }
      } else if (info.kind === PROP_BUS) {
        ctx.flags = ctx.flags | FLAG_BUS;
        if (!Object.hasOwn(props, info.output) || props[info.output] == null) {
          hsxFormatted = formatAttr(info.output, prop, info.flags);
        }
      } else {
        // PROP_DRAG
        if (prop) ctx.flags = ctx.flags | FLAG_DRAG;
        if (!Object.hasOwn(props, info.output) || props[info.output] == null) {
          hsxFormatted = formatAttr(info.output, prop, info.flags);
        }
      }

      if (hsxFormatted !== "") {
        if (firstHsxOrder < 0) {
          firstHsxOrder = info.order;
          firstHsxAttr = hsxFormatted;
        } else {
          hsxSlots = addHsxSlot(
            hsxSlots,
            firstHsxOrder,
            firstHsxAttr,
            info.order,
            hsxFormatted,
          );
        }
      }
      continue;
    }

    const attrName = info !== undefined && info.kind === PROP_PLAIN
      ? info.output
      : validateAttrName(key);
    const attrFlags = info !== undefined && info.kind === PROP_PLAIN
      ? info.flags
      : dynamicAttrFlags(attrName);
    if ((attrFlags & PF_PREFETCH) !== 0 && typeof prop !== "boolean") {
      ctx.flags = ctx.flags | FLAG_PREFETCH;
    }
    attrs = attrs + formatAttr(attrName, prop, attrFlags);
  }

  // Post-pass validations and canonical attribute order assembly
  if (tagKind === TAG_FORM && (verbMask & (verbMask - 1)) !== 0) {
    const found = HTTP_VERBS.filter((_, index) =>
      (verbMask & (1 << index)) !== 0
    );
    return failError(
      `<form> cannot have multiple HTTP verb attributes. ` +
        `Found: ${found.join(", ")}. Use only one verb per form.`,
    );
  }

  if (hasSseConnect && typeof swapValue === "string") {
    const badStyle = invalidSseSwapStyle(swapValue);
    if (badStyle !== undefined) {
      return failError(
        `swap="${badStyle}" cannot be combined with sseConnect: it replaces the ` +
          `element the stream is bound to, so only the first frame would arrive. ` +
          `Use an additive swap such as "beforeend", or "innerHTML".`,
      );
    }
  }

  if (semVariant !== undefined) {
    if (!isValidVariant(semVariant)) {
      return failSemantikInvalid(tag, "variant", semVariant);
    }
    if (conflictVariant !== undefined) {
      return failSemantikConflict(tag, "variant", conflictVariant);
    }
    attrs = attrs + ` data-variant="${semVariant}"`;
  }
  if (semSize !== undefined) {
    if (!isValidSize(semSize)) return failSemantikInvalid(tag, "size", semSize);
    if (conflictSize !== undefined) {
      return failSemantikConflict(tag, "size", conflictSize);
    }
    attrs = attrs + ` data-size="${semSize}"`;
  }
  if (semTone !== undefined) {
    if (!isValidTone(semTone)) return failSemantikInvalid(tag, "tone", semTone);
    if (conflictTone !== undefined) {
      return failSemantikConflict(tag, "tone", conflictTone);
    }
    attrs = attrs + ` data-tone="${semTone}"`;
  }

  if (anchorPrefetch) {
    const mode = anchorPrefetch === "tap" ? "tap" : "hover";
    attrs = attrs + ` data-hsx-prefetch="${mode}"`;
  }
  if (inputSizeLimit !== undefined) {
    attrs = attrs +
      ` data-hsx-max-bytes="${inputSizeLimit.maxBytes}"` +
      ` data-hsx-too-large="${escapeHtml(inputSizeLimit.message)}"`;
  }

  if (hsxSlots !== undefined) {
    const _sorted = hsxSlots.sort((a, b) => a[0] - b[0]);
    for (const slot of hsxSlots) attrs = attrs + slot[1];
  } else if (firstHsxOrder >= 0) {
    attrs = attrs + firstHsxAttr;
  }

  if (tagKind === TAG_FORM && firstVerbOrder < 99 && !hasAction) {
    const method = nativeMethod(firstVerbName);
    if (method !== "dialog") {
      attrs = attrs +
        ` action="${escapeHtml(plainAddress("action", firstVerbUrl))}"`;
    }
    if (!hasMethod) attrs = attrs + ` method="${method}"`;
  } else if (
    tagKind === TAG_BUTTON && firstVerbOrder < 99 && !hasTrigger &&
    (buttonType ?? "submit") === "submit" &&
    (hasFormProp || (ctx.flags & FLAG_IN_FORM) !== 0) &&
    !hasFormActionOrMethod
  ) {
    const method = nativeMethod(firstVerbName);
    if (method !== "dialog") {
      attrs = attrs +
        ` formaction="${escapeHtml(plainAddress("formaction", firstVerbUrl))}"`;
    }
    attrs = attrs + ` formmethod="${method}"`;
  } else if (tagKind === TAG_A) {
    if (hasAnchorBehavior) {
      if (anchorBehavior === "boost") {
        ctx.flags = ctx.flags | FLAG_HTMX;
        attrs = attrs + ' hx-boost="true"';
      } else if (anchorBehavior === "link") {
        attrs = attrs + ' hx-boost="false"';
      }
    }
    if (!hasHref && anchorGetUrl) {
      attrs = attrs +
        ` href="${escapeHtml(plainAddress("href", anchorGetUrl))}"`;
    }
  }

  return [attrs, textareaValue];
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
  ctx.nodes = ctx.nodes + 1;
}

/**
 * Render a function component (including Fragment).
 */
function renderComponent(
  component: ComponentType,
  props: JsxProps,
  ctx: RenderContext,
): string {
  ctx.depth = ctx.depth + 1;
  const rendered = component(props);

  if (component !== Fragment && rendered instanceof Promise) {
    const name = component.name || "(anonymous component)";
    throw new Error(
      `Async components are not supported in SSR rendering. ` +
        `Component "${name}" returned a Promise. ` +
        `Use synchronous components or fetch data before rendering.`,
    );
  }

  const html = renderNode(rendered, ctx);
  ctx.depth = ctx.depth - 1;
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
    for (const item of node) result = result + renderRawText(item);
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
export function scriptTags(ctx: RenderContext): readonly string[] {
  const flags = ctx.flags;
  return [
    (ctx.injectHtmxOverride ?? (flags & FLAG_HTMX) !== 0)
      ? `<script src="${HTMX_HREF}"></script>`
      : "",
    (ctx.injectBusOverride ?? (flags & FLAG_BUS) !== 0)
      ? `<script src="${BUS_HREF}"></script>`
      : "",
    (flags & FLAG_PREFETCH) !== 0
      ? `<script type="speculationrules">${PREFETCH_SCRIPT}</script>`
      : "",
    (flags & FLAG_DRAG) !== 0 ? `<script src="${DRAG_HREF}"></script>` : "",
  ];
}

function bodyScripts(ctx: RenderContext): string {
  const flags = ctx.flags;
  const htmx = (ctx.injectHtmxOverride ?? (flags & FLAG_HTMX) !== 0)
    ? `<script src="${HTMX_HREF}"></script>`
    : "";
  const bus = (ctx.injectBusOverride ?? (flags & FLAG_BUS) !== 0)
    ? `<script src="${BUS_HREF}"></script>`
    : "";
  const prefetch = (flags & FLAG_PREFETCH) !== 0
    ? `<script type="speculationrules">${PREFETCH_SCRIPT}</script>`
    : "";
  const drag = (flags & FLAG_DRAG) !== 0
    ? `<script src="${DRAG_HREF}"></script>`
    : "";
  return `${htmx}${bus}${prefetch}${drag}`;
}

function checkedTagMeta(tag: string): TagMeta {
  if (
    typeof tag !== "string" || tag.length === 0 || !isAlpha(tag.charCodeAt(0))
  ) {
    return fail(`Invalid HTML element name: "${tag}"`);
  }
  for (let i = 1; i < tag.length; i = i + 1) {
    if (!isNameChar(tag.charCodeAt(i))) {
      return fail(`Invalid HTML element name: "${tag}"`);
    }
  }
  const lower = tag.toLowerCase();
  const kind = lower === "svg"
    ? TAG_SVG
    : lower === "math"
    ? TAG_MATH
    : lower === "foreignobject"
    ? TAG_FOREIGN_OBJECT
    : TAG_PLAIN;
  return {
    open: `<${tag}`,
    close: `</${tag}>`,
    kind: kind,
    aliases: 0,
  };
}

function renderElement(
  tag: string,
  rawProps: Props,
  ctx: RenderContext,
  semantik: boolean,
): string {
  const meta = Object.hasOwn(KNOWN_TAGS, tag)
    ? KNOWN_TAGS[tag]
    : checkedTagMeta(tag);

  // External validation/inspection callback receives a defensive copy of ancestors.
  if (ctx.onElement !== undefined) {
    ctx.onElement(tag, rawProps, [...ctx.ancestors]);
  }
  // Internal hsxPage validator never mutates ancestors; pass directly without copying.
  if (ctx.pageOnElement !== undefined) {
    ctx.pageOnElement(tag, rawProps, ctx.ancestors);
  }

  const emitted = emitElementAttrs(tag, meta, rawProps, ctx, semantik);
  const attrs = emitted[0];
  const textareaValue = emitted[1];

  // Void elements have no children or closing tag
  if (meta.close === "") {
    return `${meta.open}${attrs}>`;
  }

  const children = textareaValue !== undefined
    ? textareaValue
    : rawProps.children;

  // Raw text elements (script, style): do NOT HTML-escape content, but
  // prevent closing tags (and HTML comments in script) from breaking out.
  if (meta.kind === TAG_RAW && (ctx.flags & FLAG_FOREIGN_MASK) === 0) {
    const inner = escapeRawText(tag, renderRawText(children));
    return `${meta.open}${attrs}>${inner}${meta.close}`;
  }

  // A single text child needs its ancestors only for the text callback.
  ctx.depth = ctx.depth + 1;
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
    const prevAncestorFlags = ctx.flags & (FLAG_FOREIGN_MASK | FLAG_IN_FORM);
    if (meta.kind === TAG_FORM) {
      ctx.flags = ctx.flags | FLAG_IN_FORM;
    } else if (meta.kind === TAG_SVG) {
      ctx.flags = ctx.flags | FLAG_IN_SVG;
    } else if (meta.kind === TAG_MATH) {
      ctx.flags = ctx.flags | FLAG_FOREIGN_MASK;
    } else if (meta.kind === TAG_FOREIGN_OBJECT) {
      ctx.flags = ctx.flags - (ctx.flags & FLAG_IN_SVG);
    }
    const _pushed = ctx.ancestors.push(tag);
    inner = renderNode(children, ctx);
    const _popped = ctx.ancestors.pop();
    ctx.flags = (ctx.flags & FLAG_SCRIPT_MASK) | prevAncestorFlags;
  }
  ctx.depth = ctx.depth - 1;

  if (meta.kind === TAG_BODY) {
    return `<body${attrs}>${inner}${bodyScripts(ctx)}</body>`;
  }

  const html = `${meta.open}${attrs}>${inner}${meta.close}`;
  return ctx.keep === undefined ? html : ctx.keep(rawProps, html);
}

function renderPage(page: PageRenderable, ctx: RenderContext): string {
  page.validateRoot?.(page.tree);
  const previous = {
    pageOnElement: ctx.pageOnElement,
    injectHtmx: ctx.injectHtmxOverride,
    injectBus: ctx.injectBusOverride,
  };
  if (page.onElement !== undefined) {
    const outer = ctx.pageOnElement;
    ctx.pageOnElement = outer === undefined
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

  const html = renderNode(page.tree, ctx);
  // A streamed page can still get late parts, which need the same checks.
  if (ctx.late === undefined) page.onRendered?.();
  ctx.pageOnElement = previous.pageOnElement;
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
  enforceLimits(ctx);

  // Primitives: null, undefined, boolean render as empty
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }

  // Arrays: render each child and concatenate
  if (Array.isArray(node)) {
    let result = "";
    for (const item of node) result = result + renderNode(item, ctx);
    return result;
  }

  // Text: escape and return
  if (typeof node === "string" || typeof node === "number") {
    return renderText(typeof node === "string" ? node : String(node), ctx);
  }

  if (isPageRenderable(node)) return renderPage(node, ctx);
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
    return late ?? renderComponent(node.type, node.props, ctx);
  }

  // Native HTML elements
  return renderElement(
    node.type,
    node.props ?? {},
    ctx,
    node[SEMANTIK] ?? false,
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
    flags: 0,
    injectHtmxOverride: options.injectHtmx,
    injectBusOverride: options.injectBus,
    ancestors: [],
    onElement: options.onElement,
    pageOnElement: undefined,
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
