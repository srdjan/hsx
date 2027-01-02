import { isVNode, jsx } from "./jsx-runtime.ts";
import type { JSX, Renderable, VNode } from "./jsx-runtime.ts";
import { HTMX_CONFIG_META, HtmxConfig } from "./htmx-config.ts";
import { isObject } from "./is-object.ts";

type IntrinsicTagName = Exclude<
  keyof JSX.IntrinsicElements,
  `${string}-${string}`
>;

export type TagPolicy = "semantic" | "page" | "free" | "denied";

/**
 * Exhaustive security and styling policy for every intrinsic tag declared in
 * `JSX.IntrinsicElements`. Adding a tag to `jsx-runtime.ts` without classifying
 * it here fails `deno check`.
 *
 * - `"semantic"`: allowed; an inline `style` may set only custom properties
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
  desc: "free",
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
  datalist: "free",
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

const tagPolicyTable: { readonly [tag: string]: TagPolicy | undefined } =
  TAG_POLICY;

const policyOf = (tag: string): TagPolicy | undefined =>
  Object.hasOwn(TAG_POLICY, tag) ? tagPolicyTable[tag] : undefined;

const childrenOf = (node: VNode): readonly Renderable[] => {
  const c = node.props.children;
  if (c === null || c === undefined || typeof c === "boolean") {
    return [];
  }
  return Array.isArray(c) ? c : [c];
};

const pathString = (
  ancestors: readonly string[],
  current: string,
): string => [...ancestors, current].join(" > ");

const isCustomElement = (tag: string): boolean => tag.includes("-");

/** Validate the root `<html><head>...<body>...` skeleton; return an error message or `null`. */
export const checkHtmlSkeleton = (root: VNode): string | null => {
  if (root.type !== "html") {
    return "hsxPage must return a root <html> element";
  }

  const kids = childrenOf(root).filter(isVNode);
  const head = kids.find((k) => k.type === "head");
  const body = kids.find((k) => k.type === "body");

  if (!head || !body) {
    return "hsxPage requires both <head> and <body> as children of <html>";
  }

  if (kids.indexOf(head) > kids.indexOf(body)) {
    return "<head> must appear before <body> inside <html>";
  }

  return null;
};

/** True if a style gives values to CSS, such as `--span: 10`, and sets no look itself. */
const setsOnlyCustomProperties = (style: unknown): boolean => {
  if (typeof style === "string") {
    return style.split(";").map((declaration) => declaration.trim())
      .every((declaration) => !declaration || declaration.startsWith("--"));
  }
  return isObject(style) &&
    Object.keys(style).every((name) => name.startsWith("--"));
};

const DEFAULT_HTMX_CONFIG_CONTENT =
  '{"noSwap":[204,304,"4xx","5xx"],"prefix":""}';

const isInShadowRoot = (ancestors: readonly string[]): boolean => {
  let prev = "";
  for (const name of ancestors) {
    if (name === "template" && isCustomElement(prev)) return true;
    prev = name;
  }
  return false;
};

/** Validate one rendered HTML element against `hsxPage` rules; return an error message or `null`. */
export const checkElement = (
  tag: string,
  props: { readonly [key: string]: unknown },
  ancestors: readonly string[],
  allowedBodyStyle: string,
): string | null => {
  if (isInShadowRoot(ancestors)) return null;

  const policy = policyOf(tag);
  if ((policy === undefined || policy === "denied") && !isCustomElement(tag)) {
    return `Element <${tag}> is not allowed in hsxPage. Use semantic HTML, standard head/body tags, or HSX components. Path: ${
      pathString(ancestors, tag)
    }`;
  }

  if (
    policy === "semantic" && props.style !== undefined &&
    !setsOnlyCustomProperties(props.style)
  ) {
    return `Semantic element <${tag}> cannot have inline style, except custom properties such as "--gap". Offending path: ${
      pathString(ancestors, tag)
    }`;
  }

  if (
    tag === "style" && !ancestors.includes("head") &&
    props.children !== allowedBodyStyle
  ) {
    return "<style> tags must live inside <head> when using hsxPage";
  }

  return null;
};

const hasHtmxConfig = (node: Renderable): boolean => {
  if (Array.isArray(node)) return node.some(hasHtmxConfig);
  if (!isVNode(node)) return false;
  if (node.type === HtmxConfig) return true;
  if (node.type === "meta" && node.props.name === HTMX_CONFIG_META) return true;
  return hasHtmxConfig(node.props.children);
};

/**
 * Append a default `<HtmxConfig/>` to `<head>` unless the page supplies its own.
 */
export const withHtmxConfig = (root: VNode): VNode => {
  const kids = childrenOf(root);
  const head = kids.filter(isVNode).find((k) => k.type === "head");
  if (!head || hasHtmxConfig(head)) return root;

  const newHead = jsx("head", {
    ...head.props,
    children: [
      ...childrenOf(head),
      jsx("meta", {
        name: HTMX_CONFIG_META,
        content: DEFAULT_HTMX_CONFIG_CONTENT,
      }),
    ],
  });
  return jsx(root.type, {
    ...root.props,
    children: kids.map((k) => (k === head ? newHead : k)),
  });
};
