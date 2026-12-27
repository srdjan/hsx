import { render } from "./render.ts";
import { isVNode, jsx } from "./jsx-runtime.ts";
import type {
  ComponentType,
  JSX,
  PageRenderable,
  Renderable,
  VNode,
} from "./jsx-runtime.ts";
import { HTMX_CONFIG_META, HtmxConfig } from "./htmx-config.ts";
import { LOADING_STYLES } from "./loading.ts";

type IntrinsicTagName = Exclude<
  keyof JSX.IntrinsicElements,
  `${string}-${string}`
>;

type TagPolicy = "semantic" | "page" | "free" | "denied";

/**
 * Exhaustive security and styling policy for every intrinsic tag declared in
 * `JSX.IntrinsicElements`. Adding a tag to `jsx-runtime.ts` without classifying
 * it here fails `deno check`.
 *
 * - `"semantic"`: allowed, must remain free of inline `style`
 * - `"page"`: core document/head/body tags (allowed; may carry inline `style`)
 * - `"free"`: non-semantic tags (allowed; may carry inline `style`)
 * - `"denied"`: explicitly rejected by `hsxPage`
 */
export const TAG_POLICY: { readonly [Tag in IntrinsicTagName]: TagPolicy } = {
  // Semantic elements that must remain free of inline style
  header: "semantic",
  main: "semantic",
  nav: "semantic",
  search: "semantic",
  section: "semantic",
  article: "semantic",
  aside: "semantic",
  footer: "semantic",
  h1: "semantic",
  h2: "semantic",
  h3: "semantic",
  h4: "semantic",
  h5: "semantic",
  h6: "semantic",
  p: "semantic",
  ul: "semantic",
  ol: "semantic",
  menu: "semantic",
  li: "semantic",
  dl: "semantic",
  dt: "semantic",
  dd: "semantic",
  figure: "semantic",
  figcaption: "semantic",
  table: "semantic",
  thead: "semantic",
  tbody: "semantic",
  tfoot: "semantic",
  tr: "semantic",
  th: "semantic",
  td: "semantic",
  caption: "semantic",
  address: "semantic",
  time: "semantic",
  blockquote: "semantic",
  q: "semantic",
  cite: "semantic",

  // Core document tags allowed at the top level / head
  html: "page",
  head: "page",
  body: "page",
  meta: "page",
  title: "page",
  link: "page",
  script: "page",
  style: "page",
  noscript: "page",

  // Non-semantic tags we still allow (may carry inline style)
  a: "free",
  div: "free",
  span: "free",
  img: "free",
  picture: "free",
  source: "free",
  video: "free",
  audio: "free",
  canvas: "free",
  svg: "free",
  g: "free",
  rect: "free",
  circle: "free",
  ellipse: "free",
  line: "free",
  polyline: "free",
  polygon: "free",
  path: "free",
  text: "free",
  tspan: "free",
  textPath: "free",
  defs: "free",
  symbol: "free",
  use: "free",
  marker: "free",
  clipPath: "free",
  mask: "free",
  pattern: "free",
  linearGradient: "free",
  radialGradient: "free",
  stop: "free",
  filter: "free",
  feGaussianBlur: "free",
  feOffset: "free",
  feMerge: "free",
  feMergeNode: "free",
  feBlend: "free",
  feColorMatrix: "free",
  foreignObject: "free",
  button: "free",
  form: "free",
  label: "free",
  input: "free",
  textarea: "free",
  select: "free",
  option: "free",
  optgroup: "free",
  meter: "free",
  output: "free",
  progress: "free",
  dialog: "free",
  details: "free",
  summary: "free",
  template: "free",
  slot: "free",
  fieldset: "free",
  legend: "free",
  code: "free",
  pre: "free",
  kbd: "free",
  samp: "free",
  strong: "free",
  em: "free",
  small: "free",
  s: "free",
  sup: "free",
  sub: "free",
  mark: "free",
  abbr: "free",
  data: "free",
  del: "free",
  ins: "free",
  u: "free",
  i: "free",
  b: "free",
  var: "free",
  dfn: "free",
  bdi: "free",
  bdo: "free",
  br: "free",
  wbr: "free",
  hr: "free",
  col: "free",
  colgroup: "free",

  // Explicitly denied intrinsic tags
  area: "denied",
  base: "denied",
  embed: "denied",
  hgroup: "denied",
  iframe: "denied",
  map: "denied",
  object: "denied",
  param: "denied",
  rp: "denied",
  rt: "denied",
  ruby: "denied",
  track: "denied",
};

const tagPolicyEntries = Object.entries(TAG_POLICY);

const SEMANTIC_TAGS = new Set(
  tagPolicyEntries
    .filter((entry) => entry[1] === "semantic")
    .map((entry) => entry[0]),
);

const ALLOWED_TAGS = new Set(
  tagPolicyEntries
    .filter((entry) => entry[1] !== "denied")
    .map((entry) => entry[0]),
);

function childrenOf(node: VNode): Renderable[] {
  const c = node.props.children;
  if (c === null || c === undefined || c === false || c === true) return [];
  return Array.isArray(c) ? c : [c];
}

const pathString = (
  ancestors: ReadonlyArray<string>,
  current: string,
): string => [...ancestors, current].join(" > ");

function assertHtmlSkeleton(root: VNode): void {
  if (root.type !== "html") {
    throw new Error("hsxPage must return a root <html> element");
  }

  const kids = childrenOf(root).filter(isVNode);
  const head = kids.find((k) => k.type === "head");
  const body = kids.find((k) => k.type === "body");

  if (!head || !body) {
    throw new Error(
      "hsxPage requires both <head> and <body> as children of <html>",
    );
  }

  const headIndex = kids.indexOf(head);
  const bodyIndex = kids.indexOf(body);
  if (headIndex > bodyIndex) {
    throw new Error("<head> must appear before <body> inside <html>");
  }
}

const isCustomElement = (tag: string): boolean => tag.includes("-");

/**
 * onElement callback for renderHtml that enforces hsxPage structural rules.
 * Called once per element during the single render pass - no double execution.
 */
function validateElement(
  tag: string,
  props: Record<string, unknown>,
  ancestors: ReadonlyArray<string>,
): void {
  // A template directly in a custom element is its shadow root, which has its
  // own structure and styles.
  const inShadowRoot = ancestors.some((name, index) =>
    name === "template" && isCustomElement(ancestors[index - 1] ?? "")
  );
  if (inShadowRoot) return;

  // Tag whitelist
  if (!ALLOWED_TAGS.has(tag) && !isCustomElement(tag)) {
    throw new Error(
      `Element <${tag}> is not allowed in hsxPage. Use semantic HTML, standard head/body tags, or HSX components. Path: ${
        pathString(ancestors, tag)
      }`,
    );
  }

  // Semantic tags cannot have inline style
  if (SEMANTIC_TAGS.has(tag) && props.style !== undefined) {
    throw new Error(
      `Semantic element <${tag}> cannot have inline style. Offending path: ${
        pathString(ancestors, tag)
      }`,
    );
  }

  // <style> must be inside <head>. <Loading/> carries its own.
  if (
    tag === "style" && !ancestors.includes("head") &&
    props.children !== LOADING_STYLES
  ) {
    throw new Error("<style> tags must live inside <head> when using hsxPage");
  }
}

/**
 * True when the page already declares its own HTMX config, either as
 * <HtmxConfig/> or as the raw meta tag it renders.
 */
function hasHtmxConfig(node: Renderable): boolean {
  if (Array.isArray(node)) return node.some(hasHtmxConfig);
  if (!isVNode(node)) return false;
  if (node.type === HtmxConfig) return true;
  if (node.type === "meta" && node.props.name === HTMX_CONFIG_META) return true;
  return hasHtmxConfig(node.props.children);
}

/**
 * Prepend a default <HtmxConfig/> to <head> unless the page supplies its own.
 *
 * HTMX 4 swaps every response status except 204 and 304, so without a config a
 * bare "Internal Server Error" body lands in the target. The default config
 * keeps 4xx and 5xx bodies out of the DOM. Pages that want the raw HTMX 4
 * behavior mount their own <HtmxConfig noSwap={[204, 304]} />.
 */
function withHtmxConfig(root: VNode): VNode {
  const kids = childrenOf(root);
  const head = kids.filter(isVNode).find((k) => k.type === "head");
  if (!head || hasHtmxConfig(head)) return root;

  const newHead = jsx("head", {
    ...head.props,
    // Appended, not prepended: HTMX reads the FIRST htmx-config meta in
    // document order, so a config this cannot detect - one a child component
    // renders - still wins over the default.
    children: [...childrenOf(head), HtmxConfig()],
  });
  return jsx(root.type, {
    ...root.props,
    children: kids.map((k) => (k === head ? newHead : k)),
  });
}

export interface HsxPageOptions {
  /**
   * When true, skips validation on subsequent renders after the first.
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

export interface HsxPage {
  /** The page component (use in JSX: <Page.Component />). */
  Component: ComponentType<Record<string, never>>;
  /** Convenience helper to render a full Response */
  render(): Response;
}

/**
 * Create a full-page HSX component with strict structural and styling rules.
 *
 * Validation happens during the render pass itself via an onElement callback,
 * so components execute exactly once - no double-rendering.
 */
export function hsxPage(
  renderFn: () => Renderable,
  options: HsxPageOptions = {},
): HsxPage {
  const {
    validateOnce = false,
    injectHtmx,
    injectBus,
    injectHtmxConfig = true,
  } = options;
  const withConfig = (tree: VNode): VNode =>
    injectHtmxConfig ? withHtmxConfig(tree) : tree;
  let validated = false;

  const Component: ComponentType<Record<string, never>> = (_props) => {
    const tree = renderFn();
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

  return {
    Component,
    render(): Response {
      return render(jsx(Component, {}));
    },
  };
}
