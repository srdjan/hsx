/**
 * HSX JSX Runtime - Internal module for JSX transformation.
 *
 * This module provides the JSX factory functions required by TypeScript's
 * `react-jsx` transform. It is automatically used when you configure
 * `jsxImportSource: "@srdjan/hsx"` in your deno.json or tsconfig.
 *
 * You typically don't import from this module directly - use the main
 * `@srdjan/hsx` module instead.
 *
 * @module
 */

import type { HsxAliasKey } from "./hsx-normalize.ts";
import { SEMANTIK, type SemantikElements } from "./semantik-attrs.ts";
import type {
  EventName,
  HsxSwap,
  HsxTrigger,
  Id,
  Params,
  Urlish,
} from "./hsx-types.ts";

// =============================================================================
// Core JSX Types
// =============================================================================

/** Props type for JSX elements */
export type JsxProps = Readonly<Record<string, unknown>> & {
  children?: Renderable;
};

/** Props passed to a component, always include optional children */
export type ComponentProps<P> = P & { children?: Renderable };

/** A function component that renders JSX */
// deno-lint-ignore ban-types
export type ComponentType<P = {}> = (props: ComponentProps<P>) => Renderable;

/** The type of a VNode - either an HTML tag name or a component function */
export type VNodeType = string | ComponentType;

/**
 * Marks a node that the JSX runtime created. JSON cannot carry a symbol key, so
 * request data shaped like `{ type, props }` stays data. The symbol is global,
 * so nodes from two loaded copies of HSX render together.
 */
export const VNODE: unique symbol = Symbol.for("hsx.vnode");

/** Sentinel component marking pre-sanitized HTML created via `unsafeHtml()`. */
const UnsafeHtmlSentinel = (_props: JsxProps): Renderable => "";

/** Pre-sanitized HTML node emitted verbatim by the renderer. */
export type UnsafeHtml = {
  readonly [VNODE]: true;
  readonly type: typeof UnsafeHtmlSentinel;
  readonly props: { readonly html: string };
};

/** A virtual node in the JSX tree. Create one with JSX or `jsx()`. */
export interface VNode<P = JsxProps> {
  readonly [VNODE]: true;
  /** Internal marker for intrinsic elements from the standard JSX source. */
  readonly [SEMANTIK]?: true;
  type: VNodeType;
  props: ComponentProps<P>;
}

/** A full-page render request carrying the policies enforced by hsxPage. */
export type PageRenderable = {
  readonly tag: "page-renderable";
  readonly tree: VNode;
  readonly validateRoot?: (root: VNode) => void;
  readonly onElement?: (
    tag: string,
    props: Record<string, unknown>,
    ancestors: ReadonlyArray<string>,
  ) => void;
  readonly injectHtmx?: boolean;
  readonly injectBus?: boolean;
  readonly onRendered?: () => void;
};

/** Any value that can be rendered in JSX */
export type Renderable =
  | VNode
  | PageRenderable
  | UnsafeHtml
  | string
  | number
  | boolean
  | null
  | undefined
  | Renderable[];

export function createUnsafeHtml(html: string): UnsafeHtml {
  return {
    ...jsx(UnsafeHtmlSentinel, { html: html }),
    type: UnsafeHtmlSentinel,
    props: { html: html },
  };
}

export function isUnsafeHtml(value: unknown): value is UnsafeHtml {
  return isVNode(value) && value.type === UnsafeHtmlSentinel &&
    typeof value.props.html === "string";
}

export function isPageRenderable(value: unknown): value is PageRenderable {
  return typeof value === "object" && value !== null &&
    "tag" in value && value.tag === "page-renderable" &&
    "tree" in value && isVNode(value.tree);
}

// =============================================================================
// HSX-specific attributes (map to hx-* attributes)
// =============================================================================

type HsxAttrs = {
  /** Route parameters belong to Route.bind(); disconnected JSX params are invalid. */
  params?: never;
  get?: Urlish;
  post?: Urlish;
  put?: Urlish;
  patch?: Urlish;
  delete?: Urlish;
  /** HTTP QUERY request (HTMX 4.0.0): a read that carries a body. Maps to hx-query. */
  query?: Urlish;
  target?: Id<string> | string;
  swap?: HsxSwap;
  trigger?: HsxTrigger;
  vals?: Params;
  headers?: Readonly<Record<string, string>>;
  /** Element(s) to receive the htmx-request class while the request is in flight. Maps to hx-indicator. */
  indicator?: Id<string> | string;
  /** Element(s) to disable for the duration of the request. Maps to hx-disable (HTMX 4; replaces v2 hx-disabled-elt). */
  disableElt?: Id<string> | string;
  /** Request synchronization/queuing spec, e.g. "this:abort". Maps to hx-sync. */
  sync?: string;
  /** Confirmation prompt shown before issuing the request. Maps to hx-confirm. */
  confirm?: string;
  /** Select a subset of the response to swap in. Maps to hx-select. */
  select?: Id<string> | string;
  /** Select parts of the response to swap out of band. Maps to hx-select-oob. */
  selectOob?: Id<string> | string;
  /** Push the request URL into browser history (true/false or an explicit URL). Maps to hx-push-url. */
  pushUrl?: boolean | string;
  /** Replace the current history entry with the request URL. Maps to hx-replace-url. */
  replaceUrl?: boolean | string;
  /** Mark this element for out-of-band swapping (true or a swap spec). Maps to hx-swap-oob. */
  swapOob?: boolean | string;
  /** Extra element(s) whose values are included in the request. Maps to hx-include. */
  include?: Id<string> | string;
  /** Request body encoding, e.g. "multipart/form-data". Maps to hx-encoding. */
  encoding?: string;
  /** Keep this element untouched across swaps. Maps to hx-preserve. */
  preserve?: boolean;
  /** Run native form validation before the request. Maps to hx-validate. */
  validate?: boolean;
  /** Per-element request configuration in HCON or JSON. Maps to hx-config. */
  config?: string | Readonly<Record<string, unknown>>;
  /**
   * Per-status swap overrides, e.g. {"422": "target:#errors"}. Maps to
   * hx-status:CODE. Named `statusSwap`, not `status`, because `status` is a
   * plausible attribute on a custom element and claiming it would turn a
   * working page into a render error.
   */
  statusSwap?: Readonly<Record<string, string>>;
  /** Leave this element untouched when morphing. Maps to hx-morph-skip. */
  morphSkip?: boolean;
  /** Leave this element's children untouched when morphing. Maps to hx-morph-skip-children. */
  morphSkipChildren?: boolean;
  /** Stop HTMX processing this element and its subtree. Maps to hx-ignore. */
  ignore?: boolean;
  /** Mark the element HTMX snapshots for history. Maps to hx-history-elt. */
  historyElt?: boolean;

  // ---------------------------------------------------------------------------
  // Inheritance. HTMX 4 defaults implicitInheritance to false, so a value on a
  // parent only reaches descendants through the `:inherited` modifier.
  // ---------------------------------------------------------------------------
  /** Target for descendants that declare none. Maps to hx-target:inherited. */
  targetInherited?: Id<string> | string;
  /** Swap style for descendants that declare none. Maps to hx-swap:inherited. */
  swapInherited?: HsxSwap;
  /** Included element(s) for descendants. Maps to hx-include:inherited. */
  includeInherited?: Id<string> | string;
  /** Trigger spec for descendants that declare none. Maps to hx-trigger:inherited. */
  triggerInherited?: HsxTrigger;
  /** Values added to every request inside. Maps to hx-vals:inherited. */
  valsInherited?: Params;
  /** Confirmation prompt for every request inside. Maps to hx-confirm:inherited. */
  confirmInherited?: string;
  /** Headers attached to every request inside. Maps to hx-headers:inherited. */
  headersInherited?: Readonly<Record<string, string>>;
  /** Shared loading indicator for descendants. Maps to hx-indicator:inherited. */
  indicatorInherited?: Id<string> | string;
  /** Element(s) descendants disable during their request. Maps to hx-disable:inherited. */
  disableEltInherited?: Id<string> | string;
  /** Shared request synchronization for descendants. Maps to hx-sync:inherited. */
  syncInherited?: string;
  /** Response subset descendants swap in. Maps to hx-select:inherited. */
  selectInherited?: Id<string> | string;
  /** Out-of-band response subset for descendants. Maps to hx-select-oob:inherited. */
  selectOobInherited?: Id<string> | string;
  /** History push behavior for descendants. Maps to hx-push-url:inherited. */
  pushUrlInherited?: boolean | string;
  /** History replace behavior for descendants. Maps to hx-replace-url:inherited. */
  replaceUrlInherited?: boolean | string;
  /** Request configuration for descendants. Maps to hx-config:inherited. */
  configInherited?: string | Readonly<Record<string, unknown>>;
  /** Body encoding for descendants. Maps to hx-encoding:inherited. */
  encodingInherited?: string;
  /** Native form validation for descendants. Maps to hx-validate:inherited. */
  validateInherited?: boolean;
  /** Boost every link and form inside this element. Maps to hx-boost:inherited. */
  boostInherited?: boolean;

  // ---------------------------------------------------------------------------
  // Server-Sent Events. HTMX 4 dropped SSE from core, so these compile to
  // data-hsx-* and are driven by the HSX client bus, not HTMX.
  // ---------------------------------------------------------------------------
  /** SSE endpoint to connect to. Maps to data-hsx-sse-connect. */
  sseConnect?: string;
  /** SSE event name to swap in. Default "message". Maps to data-hsx-sse-swap. */
  sseSwap?: string;
  /** Allow EventSource to resume this replayable stream after a network error. */
  sseResume?: boolean;

  // ---------------------------------------------------------------------------
  // Client event bus (compile to data-hsx-*, never hx-*). See packages/hsx/bus.ts.
  // ---------------------------------------------------------------------------
  /** Publish this client-bus event when the element is activated. Maps to data-hsx-emit. */
  emit?: EventName<string, unknown> | string;
  /** Payload for the published event (JSON-encoded). Maps to data-hsx-detail. */
  emitDetail?: Params;
  /** Subscribe to this client-bus event. Maps to data-hsx-on. */
  on?: EventName<string, unknown> | string;
  /** Declarative client action(s) to run when the subscribed event fires. Maps to data-hsx-act. */
  act?: string;
  /** Override the DOM event that triggers a publish. It must bubble; `load`, `revealed`, and `every 5s` never fire. Maps to data-hsx-trigger. */
  busTrigger?: string;

  /**
   * The form values that a drag onto this element sends. The handle is a
   * `<button drag>`. With more than one target under the handle, the values of
   * an element above replace those of an element below. Maps to data-hsx-drop.
   */
  readonly drop?: Readonly<Record<string, string>>;
};

/**
 * Compile-time guard: every alias key hsx-normalize.ts consumes must have a
 * declared prop here. Adding a table entry without its prop fails
 * `deno task check` rather than silently producing an unreachable attribute.
 *
 * The reverse direction (a prop with no table entry) is covered by the
 * normalization tests, which render each alias and assert its output.
 */
type _MissingHsxAttrs = Exclude<HsxAliasKey, keyof HsxAttrs>;
const _hsxAttrsCoverage: _MissingHsxAttrs extends never ? true : never = true;
void _hsxAttrsCoverage;

// =============================================================================
// Standard HTML global attributes
// =============================================================================

/** Adds the lowercase spelling of each name, because HTML ignores the case. */
type EitherCase<Attrs> =
  & Attrs
  & {
    [Name in keyof Attrs as Lowercase<Name & string>]?: Attrs[Name];
  };

/**
 * The global attributes of the HTML standard, apart from those in GlobalAttrs.
 *
 * An attribute that takes the text "true" or "false" does not accept a boolean:
 * `false` would leave the attribute out, which has a different meaning.
 */
type StandardGlobalAttrs = EitherCase<{
  readonly accessKey?: string;
  readonly autoCapitalize?:
    | "off"
    | "none"
    | "on"
    | "sentences"
    | "words"
    | "characters";
  readonly autoCorrect?: "on" | "off";
  readonly autoFocus?: boolean;
  readonly contentEditable?: "true" | "false" | "plaintext-only";
  readonly customElementRegistry?: boolean;
  readonly draggable?: "true" | "false";
  readonly enterKeyHint?:
    | "enter"
    | "done"
    | "go"
    | "next"
    | "previous"
    | "search"
    | "send";
  readonly exportParts?: string;
  /** Arrow keys move the focus between the elements inside, in Chromium. */
  readonly focusgroup?:
    | "none"
    | `${
      | "toolbar"
      | "tablist"
      | "listbox"
      | "menu"
      | "menubar"
      | "radiogroup"}${"" | ` ${string}`}`;
  readonly headingOffset?: number;
  readonly headingReset?: boolean;
  readonly inert?: boolean;
  readonly inputMode?:
    | "none"
    | "text"
    | "tel"
    | "url"
    | "email"
    | "numeric"
    | "decimal"
    | "search";
  readonly is?: string;
  readonly itemId?: string;
  readonly itemProp?: string;
  readonly itemRef?: string;
  readonly itemScope?: boolean;
  readonly itemType?: string;
  readonly nonce?: string;
  readonly part?: string;
  readonly popover?: boolean | "auto" | "manual" | "hint";
  readonly slot?: string;
  readonly spellCheck?: "true" | "false";
  readonly translate?: "yes" | "no";
  readonly writingSuggestions?: "true" | "false";
}>;

/**
 * Attributes available on all HTML elements. The renderer accepts the HSX
 * attributes on each element, so the types do too.
 *
 * The set is closed: another name is a type error, unless it has a hyphen.
 */
interface GlobalAttrs extends HsxAttrs, StandardGlobalAttrs {
  readonly children?: unknown;
  readonly key?: string | number;

  // Core attributes
  id?: string;
  className?: string;
  class?: string;
  style?: string | Readonly<Record<string, string | number>>;
  title?: string;
  lang?: string;
  dir?: "ltr" | "rtl" | "auto";
  readonly hidden?: boolean | "until-found";
  tabIndex?: number;
  tabindex?: number;

  // Accessibility
  role?: string;

  // Data attributes (allow any data-* attribute)
  [key: `data-${string}`]: string | number | boolean | undefined;

  // ARIA attributes (allow any aria-* attribute)
  [key: `aria-${string}`]: string | number | boolean | undefined;
}

// =============================================================================
// Element-specific attributes
// =============================================================================

type FetchPriority = "high" | "low" | "auto";

/** Attributes of a control that submits a form or operates another element. */
type SubmitterAttrs = EitherCase<{
  readonly formAction?: Urlish;
  readonly formEncType?: string;
  readonly formMethod?: string;
  readonly formNoValidate?: boolean;
  readonly formTarget?: string;
  readonly popoverTarget?: string;
  readonly popoverTargetAction?: "toggle" | "show" | "hide";
}>;

type TextEntryAttrs = EitherCase<{
  readonly autoComplete?: string;
  readonly dirName?: string;
  readonly readOnly?: boolean;
}>;

interface InputAttrs extends GlobalAttrs, SubmitterAttrs, TextEntryAttrs {
  type?:
    | "text"
    | "password"
    | "email"
    | "number"
    | "tel"
    | "url"
    | "search"
    | "date"
    | "time"
    | "datetime-local"
    | "month"
    | "week"
    | "color"
    | "file"
    | "hidden"
    | "checkbox"
    | "radio"
    | "range"
    | "submit"
    | "reset"
    | "button"
    | "image";
  name?: string;
  value?: string | number;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  checked?: boolean;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  minLength?: number;
  minlength?: number;
  maxLength?: number;
  maxlength?: number;
  pattern?: string;
  multiple?: boolean;
  accept?: string;
  /**
   * For `type="file"`: the browser refuses files with more bytes in total, and
   * shows `message`. No request goes out. Check the body on the server also,
   * with `limitBody`. Maps to data-hsx-max-bytes and data-hsx-too-large.
   */
  readonly sizeLimit?: { readonly maxBytes: number; readonly message: string };
  readonly alpha?: boolean;
  readonly alt?: string;
  readonly capture?: boolean | "user" | "environment";
  readonly colorSpace?: "limited-srgb" | "display-p3";
  readonly colorspace?: "limited-srgb" | "display-p3";
  readonly height?: number | string;
  readonly src?: Urlish;
  readonly switch?: boolean;
  readonly width?: number | string;
  size?: number;
  list?: string;
  form?: string;
}

interface TextareaAttrs extends GlobalAttrs, TextEntryAttrs {
  name?: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  rows?: number;
  cols?: number;
  minLength?: number;
  minlength?: number;
  maxLength?: number;
  maxlength?: number;
  wrap?: "soft" | "hard";
  form?: string;
}

interface SelectAttrs extends GlobalAttrs {
  name?: string;
  disabled?: boolean;
  required?: boolean;
  multiple?: boolean;
  size?: number;
  readonly autoComplete?: string;
  readonly autocomplete?: string;
  form?: string;
}

interface OptionAttrs extends GlobalAttrs {
  value?: string | number;
  selected?: boolean;
  disabled?: boolean;
  label?: string;
}

interface LabelAttrs extends GlobalAttrs {
  htmlFor?: string;
  for?: string;
  form?: string;
}

interface ImgAttrs extends GlobalAttrs {
  src?: Urlish;
  alt?: string;
  width?: number | string;
  height?: number | string;
  loading?: "lazy" | "eager";
  decoding?: "sync" | "async" | "auto";
  crossOrigin?: "anonymous" | "use-credentials";
  crossorigin?: "anonymous" | "use-credentials";
  srcSet?: string;
  srcset?: string;
  sizes?: string;
  readonly fetchPriority?: FetchPriority;
  readonly fetchpriority?: FetchPriority;
  readonly isMap?: boolean;
  readonly ismap?: boolean;
  readonly useMap?: string;
  readonly usemap?: string;
  referrerPolicy?: string;
  referrerpolicy?: string;
}

interface AnchorAttrs extends GlobalAttrs {
  href?: Urlish;
  target?: string;
  rel?: string;
  download?: string | boolean;
  type?: string;
  readonly hrefLang?: string;
  readonly hreflang?: string;
  readonly ping?: string;
  referrerPolicy?: string;
  referrerpolicy?: string;
}

interface FormAttrs extends GlobalAttrs {
  action?: Urlish;
  method?: "get" | "post" | "dialog";
  encType?: string;
  enctype?: string;
  target?: string;
  noValidate?: boolean;
  novalidate?: boolean;
  acceptCharset?: string;
  readonly autoComplete?: "on" | "off";
  autocomplete?: "on" | "off";
  name?: string;
  readonly rel?: string;
}

interface ButtonAttrs extends GlobalAttrs, SubmitterAttrs {
  type?: "submit" | "reset" | "button";
  disabled?: boolean;
  name?: string;
  value?: string;
  form?: string;
  readonly command?: string;
  readonly commandFor?: string;
  readonly commandfor?: string;
}

type DragAttrs =
  | { readonly drag?: false }
  | {
    /**
     * Makes a submit button a handle. A drag of the button onto elements with
     * `drop` sends the form of the button with their values, as a click does.
     * The values replace form controls with the same names. A click and the
     * keyboard work as before. Escape stops a drag, and a drop on no target
     * sends nothing. `drag` on a button without a form does nothing.
     *
     * During a drag, the form has `data-hsx-dragging` with the value of the
     * button, each target under the handle has `data-hsx-over`, and the
     * document element has the distance in `--hsx-drag-x` and `--hsx-drag-y`.
     *
     * A page gets the drag script when it has a handle or a target. A fragment
     * gets no script. Maps to data-hsx-drag.
     */
    readonly drag: boolean;
    readonly type?: "submit";
  };

interface MetaAttrs extends GlobalAttrs {
  name?: string;
  content?: string;
  httpEquiv?: string;
  charset?: string;
  charSet?: string;
  readonly media?: string;
  property?: string;
}

interface LinkAttrs extends GlobalAttrs {
  href?: Urlish;
  rel?: string;
  type?: string;
  media?: string;
  sizes?: string;
  crossOrigin?: "anonymous" | "use-credentials";
  crossorigin?: "anonymous" | "use-credentials";
  as?: string;
  integrity?: string;
  readonly blocking?: string;
  readonly color?: string;
  readonly disabled?: boolean;
  readonly fetchPriority?: FetchPriority;
  readonly fetchpriority?: FetchPriority;
  readonly hrefLang?: string;
  readonly hreflang?: string;
  readonly imageSizes?: string;
  readonly imagesizes?: string;
  readonly imageSrcSet?: string;
  readonly imagesrcset?: string;
  readonly referrerPolicy?: string;
  readonly referrerpolicy?: string;
}

interface ScriptAttrs extends GlobalAttrs {
  src?: Urlish;
  type?: string;
  async?: boolean;
  defer?: boolean;
  crossOrigin?: "anonymous" | "use-credentials";
  crossorigin?: "anonymous" | "use-credentials";
  integrity?: string;
  noModule?: boolean;
  nomodule?: boolean;
  readonly blocking?: string;
  readonly fetchPriority?: FetchPriority;
  readonly fetchpriority?: FetchPriority;
  readonly referrerPolicy?: string;
  readonly referrerpolicy?: string;
}

interface StyleAttrs extends GlobalAttrs {
  type?: string;
  media?: string;
  readonly blocking?: string;
}

/** `headers` is the HSX attribute here: the renderer sends it as hx-headers. */
interface TableCellAttrs extends GlobalAttrs {
  colSpan?: number;
  colspan?: number;
  rowSpan?: number;
  rowspan?: number;
  readonly abbr?: string;
  scope?: "row" | "col" | "rowgroup" | "colgroup";
}

type EditAttrs = GlobalAttrs & {
  readonly cite?: string;
  readonly dateTime?: string;
  readonly datetime?: string;
};

interface IframeAttrs extends GlobalAttrs {
  src?: Urlish;
  srcDoc?: string;
  srcdoc?: string;
  name?: string;
  width?: number | string;
  height?: number | string;
  sandbox?: string;
  allow?: string;
  allowFullscreen?: boolean;
  allowfullscreen?: boolean;
  loading?: "lazy" | "eager";
  referrerPolicy?: string;
  referrerpolicy?: string;
}

/** Accepts any attribute, for elements that HSX cannot describe. */
type ExtensibleAttrs = Readonly<Record<string, unknown>>;

/** Attributes common to SVG elements. Uses ExtensibleAttrs as a base since SVG
 *  has a very large attribute surface (presentation, geometry, filter primitives,
 *  etc.) and strict typing would be impractical for an HTML-focused SSR library. */
type SvgAttrs = GlobalAttrs & {
  xmlns?: string;
  viewBox?: string;
  width?: number | string;
  height?: number | string;
  x?: number | string;
  y?: number | string;
  fill?: string;
  stroke?: string;
  "stroke-width"?: number | string;
  opacity?: number | string;
  transform?: string;
  d?: string;
  cx?: number | string;
  cy?: number | string;
  r?: number | string;
  rx?: number | string;
  ry?: number | string;
  x1?: number | string;
  y1?: number | string;
  x2?: number | string;
  y2?: number | string;
  points?: string;
  href?: Urlish;
  "text-anchor"?: "start" | "middle" | "end";
  "dominant-baseline"?: string;
  "marker-end"?: string;
  "marker-start"?: string;
  "marker-mid"?: string;
} & ExtensibleAttrs;

// =============================================================================
// JSX Namespace - Exported for TypeScript JSX support
// =============================================================================

/**
 * JSX namespace for TypeScript JSX type checking.
 * This is automatically used when you configure `jsxImportSource: "@srdjan/hsx"`.
 */
export declare namespace JSX {
  /** What a JSX element evaluates to at runtime */
  export type Element = VNode | Renderable;

  /** Tells TypeScript how to extract children from props */
  export interface ElementChildrenAttribute {
    children: unknown;
  }

  /**
   * Standard JSX checks these Semantik shortcuts.
   *
   * - On `button` and `a`, `variant` accepts `primary`, `secondary`, `ghost`, or `danger`.
   * - On `button`, `size` accepts `sm` or `lg`.
   * - On `p`, `small`, `span`, `strong`, `output`, `data`, `div`, `meter`, and `td`,
   *   `tone` accepts `accent`, `info`, `success`, `danger`, or `neutral`.
   * - On `dl`, use bare `stats`, a boolean, `split`, or `timeline`.
   */
  export interface IntrinsicElements
    extends SemantikElements<BaseIntrinsicElements> {}

  /** HTML and HSX attributes shared by both JSX sources. */
  export interface BaseIntrinsicElements {
    /** A custom element, such as `<user-card>`, can have attributes of its own. */
    [tag: `${string}-${string}`]: GlobalAttrs & ExtensibleAttrs;

    // Form elements
    form: FormAttrs;
    button: ButtonAttrs & DragAttrs;
    a:
      & AnchorAttrs
      & (
        | {
          /** `boost` loads the page through HTMX. `link` turns an inherited boost off. Maps to hx-boost. */
          behavior?: "boost" | "link";
          readonly prefetch?: false;
        }
        | {
          /**
           * Load this native link in Chromium before the click. `true` or `"hover"`
           * loads on hover (`moderate`); `"tap"` loads when a press starts (`conservative`).
           */
          readonly prefetch?: boolean | "hover" | "tap";
          readonly behavior?: "link";
          readonly download?: never;
          readonly get?: never;
          readonly post?: never;
          readonly put?: never;
          readonly patch?: never;
          readonly delete?: never;
          readonly query?: never;
        }
      );

    // Generic containers
    div: GlobalAttrs;
    span: GlobalAttrs;

    // Form inputs
    input: InputAttrs;
    textarea: TextareaAttrs;
    select: SelectAttrs;
    option: OptionAttrs;
    datalist: GlobalAttrs;
    optgroup:
      & GlobalAttrs
      & { readonly label?: string; readonly disabled?: boolean };
    label: LabelAttrs;
    fieldset:
      & GlobalAttrs
      & {
        readonly disabled?: boolean;
        readonly form?: string;
        readonly name?: string;
      };
    legend: GlobalAttrs;

    // Media
    img: ImgAttrs;
    map: GlobalAttrs & { readonly name?: string };
    area: AnchorAttrs & {
      readonly alt?: string;
      readonly coords?: string;
      readonly shape?: "circle" | "default" | "poly" | "rect";
    };
    video: GlobalAttrs & {
      src?: Urlish;
      readonly crossOrigin?: "anonymous" | "use-credentials";
      readonly crossorigin?: "anonymous" | "use-credentials";
      readonly loading?: "lazy" | "eager";
      width?: number | string;
      height?: number | string;
      autoplay?: boolean;
      controls?: boolean;
      loop?: boolean;
      muted?: boolean;
      poster?: Urlish;
      preload?: "none" | "metadata" | "auto";
      playsInline?: boolean;
      playsinline?: boolean;
    };
    audio: GlobalAttrs & {
      src?: Urlish;
      readonly crossOrigin?: "anonymous" | "use-credentials";
      readonly crossorigin?: "anonymous" | "use-credentials";
      readonly loading?: "lazy" | "eager";
      autoplay?: boolean;
      controls?: boolean;
      loop?: boolean;
      muted?: boolean;
      preload?: "none" | "metadata" | "auto";
    };
    source: GlobalAttrs & {
      src?: Urlish;
      readonly width?: number | string;
      readonly height?: number | string;
      type?: string;
      srcSet?: string;
      srcset?: string;
      sizes?: string;
      media?: string;
    };
    track: GlobalAttrs & {
      src?: Urlish;
      kind?: string;
      srclang?: string;
      label?: string;
      default?: boolean;
    };
    iframe: IframeAttrs;

    // Document metadata
    html: GlobalAttrs;
    head: GlobalAttrs;
    title: GlobalAttrs;
    base: GlobalAttrs & { readonly href?: Urlish; readonly target?: string };
    link: LinkAttrs;
    meta: MetaAttrs;
    style: StyleAttrs;
    script: ScriptAttrs;
    noscript: GlobalAttrs;

    // Sections
    body: GlobalAttrs;
    main: GlobalAttrs;
    header: GlobalAttrs;
    footer: GlobalAttrs;
    nav: GlobalAttrs;
    section: GlobalAttrs;
    article: GlobalAttrs;
    aside: GlobalAttrs;
    search: GlobalAttrs;
    h1: GlobalAttrs;
    h2: GlobalAttrs;
    h3: GlobalAttrs;
    h4: GlobalAttrs;
    h5: GlobalAttrs;
    h6: GlobalAttrs;
    hgroup: GlobalAttrs;
    address: GlobalAttrs;

    // Text content
    p: GlobalAttrs;
    hr: GlobalAttrs;
    pre: GlobalAttrs;
    blockquote: GlobalAttrs & { readonly cite?: string };
    ol: GlobalAttrs & {
      reversed?: boolean;
      start?: number;
      type?: "1" | "a" | "A" | "i" | "I";
    };
    ul: GlobalAttrs;
    li: GlobalAttrs & { readonly value?: number };
    dl: GlobalAttrs;
    dt: GlobalAttrs;
    dd: GlobalAttrs;
    figure: GlobalAttrs;
    figcaption: GlobalAttrs;

    // Inline text
    em: GlobalAttrs;
    strong: GlobalAttrs;
    small: GlobalAttrs;
    s: GlobalAttrs;
    cite: GlobalAttrs;
    q: GlobalAttrs & { readonly cite?: string };
    del: EditAttrs;
    ins: EditAttrs;
    dfn: GlobalAttrs;
    abbr: GlobalAttrs;
    code: GlobalAttrs;
    var: GlobalAttrs;
    samp: GlobalAttrs;
    kbd: GlobalAttrs;
    sub: GlobalAttrs;
    sup: GlobalAttrs;
    i: GlobalAttrs;
    b: GlobalAttrs;
    u: GlobalAttrs;
    mark: GlobalAttrs;
    ruby: GlobalAttrs;
    rt: GlobalAttrs;
    rp: GlobalAttrs;
    bdi: GlobalAttrs;
    bdo: GlobalAttrs;
    br: GlobalAttrs;
    wbr: GlobalAttrs;
    time:
      & GlobalAttrs
      & { readonly dateTime?: string; readonly datetime?: string };
    data: GlobalAttrs & { readonly value?: string };

    // Tables
    table: GlobalAttrs;
    caption: GlobalAttrs;
    thead: GlobalAttrs;
    tbody: GlobalAttrs;
    tfoot: GlobalAttrs;
    tr: GlobalAttrs;
    th: TableCellAttrs;
    td: TableCellAttrs;
    col: GlobalAttrs & { readonly span?: number };
    colgroup: GlobalAttrs & { readonly span?: number };

    // Interactive
    details: GlobalAttrs & { readonly name?: string; readonly open?: boolean };
    summary: GlobalAttrs;
    dialog: GlobalAttrs & {
      readonly open?: boolean;
      readonly closedBy?: "any" | "closerequest" | "none";
      readonly closedby?: "any" | "closerequest" | "none";
    };
    menu: GlobalAttrs;

    // Embedded content
    object: GlobalAttrs & {
      data?: Urlish;
      type?: string;
      name?: string;
      width?: number | string;
      height?: number | string;
      form?: string;
    };
    embed: GlobalAttrs & {
      src?: Urlish;
      type?: string;
      width?: number | string;
      height?: number | string;
    };
    param: GlobalAttrs & { readonly name?: string; readonly value?: string };
    picture: GlobalAttrs;
    canvas:
      & GlobalAttrs
      & { readonly width?: number | string; readonly height?: number | string };
    svg: SvgAttrs;

    // SVG elements
    g: SvgAttrs;
    rect: SvgAttrs;
    circle: SvgAttrs;
    ellipse: SvgAttrs;
    line: SvgAttrs;
    polyline: SvgAttrs;
    polygon: SvgAttrs;
    path: SvgAttrs;
    text: SvgAttrs;
    tspan: SvgAttrs;
    textPath: SvgAttrs;
    /** Accessible text description of an SVG graphic. */
    desc: SvgAttrs;
    defs: SvgAttrs;
    symbol: SvgAttrs;
    use: SvgAttrs;
    marker: SvgAttrs;
    clipPath: SvgAttrs;
    mask: SvgAttrs;
    pattern: SvgAttrs;
    linearGradient: SvgAttrs;
    radialGradient: SvgAttrs;
    stop: SvgAttrs;
    filter: SvgAttrs;
    feGaussianBlur: SvgAttrs;
    feOffset: SvgAttrs;
    feMerge: SvgAttrs;
    feMergeNode: SvgAttrs;
    feBlend: SvgAttrs;
    feColorMatrix: SvgAttrs;
    foreignObject: SvgAttrs;

    // Template
    template:
      & GlobalAttrs
      & { readonly htmlFor?: string; readonly for?: string }
      & EitherCase<{
        readonly shadowRootMode?: "open" | "closed";
        readonly shadowRootClonable?: boolean;
        readonly shadowRootCustomElementRegistry?: boolean;
        readonly shadowRootDelegatesFocus?: boolean;
        readonly shadowRootSerializable?: boolean;
        readonly shadowRootSlotAssignment?: "named" | "manual";
      }>;
    slot: GlobalAttrs & { readonly name?: string };

    // Output
    output: GlobalAttrs & {
      htmlFor?: string;
      for?: string;
      form?: string;
      name?: string;
    };
    progress: GlobalAttrs & { readonly value?: number; readonly max?: number };
    meter: GlobalAttrs & {
      value?: number;
      min?: number;
      max?: number;
      low?: number;
      high?: number;
      optimum?: number;
    };
  }
}

// =============================================================================
// JSX Factory Functions
// =============================================================================

/** Type guard: check if the JSX runtime created this value. */
export function isVNode(x: unknown): x is VNode {
  return typeof x === "object" && x !== null && VNODE in x;
}

/**
 * Create a node without Semantik expansion. The plain JSX source uses this
 * factory for `jsx`, `jsxs`, and `jsxDEV`. HSX interactions still apply.
 */
export function plainJsx(type: VNodeType, props: JsxProps): VNode {
  return { [VNODE]: true, type: type, props: props };
}

/**
 * JSX factory function for elements with a single child.
 * Called automatically by the TypeScript JSX transform.
 *
 * @param type - The element tag name or component function
 * @param props - The element props including children
 * @returns A VNode representing the element
 */
export function jsx(type: VNodeType, props: JsxProps): VNode {
  return typeof type === "string"
    ? { [VNODE]: true, [SEMANTIK]: true, type: type, props: props }
    : plainJsx(type, props);
}

/**
 * JSX factory function for elements with multiple children.
 * Called automatically by the TypeScript JSX transform.
 *
 * @param type - The element tag name or component function
 * @param props - The element props including children
 * @returns A VNode representing the element
 */
export const jsxs = jsx;

/**
 * JSX factory function for development mode.
 * Called automatically by the TypeScript JSX transform in dev mode.
 *
 * @param type - The element tag name or component function
 * @param props - The element props including children
 * @returns A VNode representing the element
 */
export const jsxDEV = jsx;

/**
 * JSX Fragment component for grouping elements without a wrapper.
 *
 * @param props - Props containing optional children
 * @returns The children without any wrapping element
 *
 * @example
 * ```tsx
 * import { Fragment } from "@srdjan/hsx";
 *
 * function List() {
 *   return (
 *     <Fragment>
 *       <li>One</li>
 *       <li>Two</li>
 *     </Fragment>
 *   );
 * }
 * ```
 */
export function Fragment(props: { children?: Renderable }): Renderable {
  return props.children ?? null;
}
