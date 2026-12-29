// @light-fp adapter -- inspect two rendered samples through the Lens collector
import { DEFAULT_NO_SWAP } from "@srdjan/hsx";
import { renderHtml } from "@srdjan/hsx/core";
import { fail, ok, type Result } from "@srdjan/hsx/regions";
import {
  collectInteraction,
  collectTarget,
  type HsxInteraction,
  type HsxPageSample,
  type HsxTarget,
  isRecord,
} from "./manifest.ts";

/** A reference that broke or an ID that became ambiguous in this swap. */
export type HsxSwapWarning =
  | { readonly tag: "duplicate_id"; readonly selector: HsxTarget["selector"] }
  | {
    readonly tag: "missing_target";
    readonly source: string;
    readonly attr: "target" | "indicator";
    readonly selector: HsxTarget["selector"];
  };

/** The source's declared replacement and the problems it introduces. */
export type HsxSwapTrace = {
  readonly target: HsxTarget["selector"];
  readonly swap: "innerHTML" | "outerHTML";
  readonly warnings: readonly HsxSwapWarning[];
};

/** One destination in response order. The main write comes first, if present. */
export type HsxResponseWrite = {
  readonly kind: "main" | "oob";
  readonly target: HsxTarget["selector"];
  readonly swap: "innerHTML" | "outerHTML" | "beforeend" | "afterbegin";
};

/** A broken reference or a destination missing before an out-of-band write. */
export type HsxResponseWarning = HsxSwapWarning | {
  readonly tag: "missing_oob_target";
  readonly selector: HsxTarget["selector"];
};

/** The selected status rule, actual writes and new problems on the final page. */
export type HsxResponseTrace = {
  readonly status: number;
  readonly rule: string | null;
  readonly mainSkipped: "noSwap" | "swap" | "empty" | null;
  readonly writes: readonly HsxResponseWrite[];
  readonly warnings: readonly HsxResponseWarning[];
};

/** The matching HTTP status pattern, or null for the control's own settings. */
export type HsxStatusTrace =
  & {
    readonly status: number;
    readonly rule: string | null;
  }
  & (HsxSwapTrace | {
    readonly swap: "none";
    readonly reason: "noSwap" | "swap";
    readonly warnings: readonly [];
  });

/** The samples do not describe a single, unambiguous replacement. */
export type HsxSwapError =
  | {
    readonly tag:
      | "missing_source"
      | "ambiguous_source"
      | "missing_target"
      | "ambiguous_target";
    readonly selector: HsxTarget["selector"];
  }
  | {
    readonly tag: "unsupported_swap";
    readonly reason:
      | "method"
      | "target"
      | "swap"
      | "select"
      | "selectOob"
      | "statusSwap"
      | "swapOob"
      | "preserve";
  }
  | {
    readonly tag: "render_error";
    readonly sample: "page" | "response";
    readonly message: string;
  };

type Selector = HsxTarget["selector"];

type Item = {
  readonly selector: Selector | undefined;
  /** Null: the element cannot send a request. */
  readonly action: HsxInteraction | null;
  readonly rules: ReadonlyMap<string, string> | null;
};

/** A rendered element, before the rules for templates and ignored branches. */
type Rendered = Item & {
  readonly tag: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly children: Rendered[];
};

/** An element that a selector can find. */
type Live = Item & {
  readonly parent: Live | undefined;
  readonly ignored: boolean;
};

type Extra = {
  readonly write: HsxResponseWrite;
  readonly nodes: readonly Rendered[];
};

type Part = Extra & { readonly root: Live };

const unsupported = (
  reason: Extract<HsxSwapError, { tag: "unsupported_swap" }>["reason"],
): Result<never, HsxSwapError> => fail({ tag: "unsupported_swap", reason });

// Dots and colons in an HTML ID need CSS escaping in a selector.
const simple = (value: string | undefined): value is Selector =>
  value !== undefined &&
  /^#(?:-?[a-zA-Z_\u0080-\u{10ffff}]|--)[a-zA-Z0-9_\u0080-\u{10ffff}-]*$/u.test(
    value,
  );

const styles = ["innerHTML", "outerHTML", "beforeend", "afterbegin"] as const;
const styleOf = (name: string) => styles.find((style) => style === name);

/** Read the plain values. Null: a getter could change the rules in a render. */
const readRules = (declared: unknown): ReadonlyMap<string, string> | null => {
  const rules = new Map<string, string>();
  if (!isRecord(declared)) return rules;
  const entries = Object.entries(Object.getOwnPropertyDescriptors(declared));
  for (const [key, { enumerable, value }] of entries) {
    if (!enumerable) continue;
    if (typeof value !== "string") return null;
    rules.set(key, value);
  }
  return rules;
};

const read = (
  page: HsxPageSample,
  sample: "page" | "response",
): Result<
  { readonly nodes: readonly Rendered[]; readonly hasText: boolean },
  HsxSwapError
> => {
  const nodes: Rendered[] = [];
  // The list of children at each depth of the open elements.
  const open = [nodes];
  let hasText = false;
  try {
    renderHtml(page.render(), {
      onText(text, ancestors) {
        if (!ancestors.length && text.trim()) hasText = true;
      },
      onElement(tag, props, ancestors) {
        const depth = ancestors.length;
        const path = [...ancestors, tag].join(" > ");
        const interaction = collectInteraction(page, tag, props, path, 0);
        const node: Rendered = {
          tag,
          props,
          selector: collectTarget(page, tag, props, path)?.selector,
          action: interaction?.method ? interaction : null,
          // Later siblings can change the declaration.
          rules: readRules(props.statusSwap),
          children: [],
        };
        open[depth + 1] = node.children;
        const shadow = tag === "template" &&
          (props.shadowrootmode || props.shadowRootMode);
        if (!shadow) open[depth].push(node);
      },
    });
    return ok({ nodes, hasText });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fail({ tag: "render_error", sample, message });
  }
};

/** List the elements in document order. The contents of a template are inert. */
const live = (nodes: readonly Rendered[], parent?: Live): readonly Live[] =>
  nodes.flatMap((node) => {
    const { selector, rules } = node;
    const ignored = !!(parent?.ignored || node.props.ignore);
    const action = ignored ? null : node.action;
    const element: Live = { parent, ignored, selector, action, rules };
    const children = node.tag === "template" ? [] : node.children;
    return [element, ...live(children, element)];
  });

const extraWrite = (
  marker: string | true,
  selector: Selector | undefined,
): HsxResponseWrite | null => {
  const [name, target = selector, rest] = String(marker || true).split(":");
  const swap = name === "true" ? "outerHTML" : styleOf(name);
  if (!swap || rest !== undefined || !simple(target)) return null;
  return { kind: "oob", target, swap };
};

/** Split a response as HTMX does: the title, the extras and the main content. */
const readResponse = (
  page: HsxPageSample,
  response: ReturnType<HsxPageSample["render"]>,
  oob: boolean,
) => {
  const sample = read({ ...page, render: () => response }, "response");
  if (!sample.ok) return sample;
  const extras: Extra[] = [];
  let sawTitle = false;
  let partial = false;
  let declined: "swapOob" | "preserve" | undefined;
  const visit = (
    nodes: readonly Rendered[],
    accepts: boolean,
    html: boolean,
  ): Rendered[] =>
    nodes.flatMap((node): Rendered[] => {
      const { tag, props: { hx, preserve, swapOob } } = node;
      const template = tag === "template";
      const title = html && tag === "title";
      // HTMX lifts the first HTML title before it unwraps templates.
      if (title && !sawTitle) {
        sawTitle = true;
        return [];
      }
      const routed = oob &&
        (/^hx-/i.test(tag) || (template && hx !== undefined));
      const marked = !routed &&
        (swapOob === true || typeof swapOob === "string");
      const write = accepts && marked
        ? extraWrite(swapOob, node.selector)
        : null;
      if (routed) partial = true;
      else if (preserve) declined = "preserve";
      else if (marked && !write) declined = "swapOob";

      // Only an outer replacement inserts the marked wrapper.
      const unwrap = write !== null && write.swap !== "outerHTML";
      const children = title || (template && !unwrap) ? [] : visit(
        node.children,
        accepts && !write,
        html && !template && tag !== "svg",
      );
      const rest = unwrap ? children : [{ ...node, children }];
      if (!write) return rest;
      extras.push({ write, nodes: rest });
      return [];
    });
  const main = visit(sample.value.nodes, oob, true);
  if (declined) return unsupported(declined);
  return ok({ main, extras, partial, hasText: sample.value.hasText });
};

const byId = (elements: readonly Live[]) =>
  Map.groupBy(elements, (element) => element.selector);

const unique = (
  elements: ReturnType<typeof byId>,
  selector: Selector,
  role: "source" | "target",
): Result<Live, HsxSwapError> => {
  const matches = elements.get(selector) ?? [];
  if (matches.length === 1) return ok(matches[0]);
  const problem = matches.length ? "ambiguous" : "missing";
  return fail({ tag: `${problem}_${role}`, selector });
};

const inside = (element: Live | undefined, root: Live): boolean =>
  element !== undefined && (element === root || inside(element.parent, root));

/** Compare the page before and after all writes. The targets are disjoint. */
const changes = (
  { elements, before }: Control,
  parts: readonly Part[],
): readonly HsxSwapWarning[] => {
  const kept = elements.filter((element) =>
    !parts.some(({ root, write: { swap } }) =>
      swap === "outerHTML"
        ? inside(element, root)
        : swap === "innerHTML" && inside(element.parent, root)
    )
  );
  const final = [
    ...kept,
    ...parts.flatMap(({ root, write, nodes }) =>
      live(nodes, write.swap === "outerHTML" ? root.parent : root)
    ),
  ];
  const after = byId(final);
  const duplicates = [...after].flatMap(([selector, { length }]) =>
    selector && length > 1 && (before.get(selector)?.length ?? 0) < 2
      ? [{ tag: "duplicate_id" as const, selector }]
      : []
  );
  const broken = final.flatMap((element) =>
    (["target", "indicator"] as const).flatMap((attr) => {
      const { action, selector: id } = element;
      const selector = action?.[attr];
      if (!action || !simple(selector) || after.has(selector)) return [];
      // A control that stays reports only a target that these writes removed.
      if (!before.has(selector) && elements.includes(element)) return [];
      const source = id ?? action.elementPath;
      return [{ tag: "missing_target" as const, source, attr, selector }];
    })
  );
  return [...duplicates, ...broken];
};

/** A page, the control that sent the request and a sample response fragment. */
export type HsxSwapSample = {
  readonly page: HsxPageSample;
  readonly source: HsxTarget["selector"];
  readonly response: ReturnType<HsxPageSample["render"]>;
};

type InvalidStatus = {
  readonly tag: "invalid_status";
  readonly status: number;
};

// HTMX 4 checks noSwap before the control's rule at each specificity.
const statusRule = (
  status: number | undefined,
  rules: ReadonlyMap<string, string>,
  noSwap: readonly (number | string)[],
) => {
  if (status === undefined) return rules.size ? null : { rule: null };
  const blocked = noSwap.map(String);
  const code = String(status);
  const rule = [code, code.slice(0, 2) + "x", code[0] + "xx"].find((key) =>
    blocked.includes(key) || rules.get(key)
  );
  if (rule === undefined) return { rule: null };
  if (blocked.includes(rule)) return { rule, skipped: "noSwap" as const };
  let target: string | undefined;
  let swap: string | undefined;
  for (const field of (rules.get(rule) ?? "").trim().split(/\s+/)) {
    if (field.startsWith("target:") && simple(field.slice(7))) {
      target = field.slice(7);
    } else if (/^swap:(innerHTML|outerHTML|none)$/.test(field)) {
      swap = field.slice(5);
    } else return null;
  }
  return { rule, target, swap };
};

/** Supply the page policy if it differs from DEFAULT_NO_SWAP. Status defaults to 200. */
export type HsxResponseOptions = HsxSwapSample & {
  readonly status?: number;
  readonly noSwap?: readonly (number | string)[];
};

type Control = {
  readonly elements: readonly Live[];
  readonly before: ReturnType<typeof byId>;
  readonly target: string | undefined;
  readonly swap: string | undefined;
  readonly rule: string | null;
  /** The reason that the main target stays as it is. */
  readonly skipped: "noSwap" | "swap" | null;
};

const control = (
  { page, source, status, noSwap = DEFAULT_NO_SWAP }: Omit<
    HsxResponseOptions,
    "response"
  >,
): Result<Control, HsxSwapError | InvalidStatus> => {
  if (status !== undefined && !/^[1-5]\d\d$/.test(String(status))) {
    return fail({ tag: "invalid_status", status });
  }
  const initial = read(page, "page");
  if (!initial.ok) return initial;
  const elements = live(initial.value.nodes);
  const before = byId(elements);
  const found = unique(before, source, "source");
  if (!found.ok) return found;
  const { action, rules } = found.value;
  if (!action) return unsupported("method");
  if (action.select !== undefined) return unsupported("select");
  if (action.attrs?.selectOob !== undefined) return unsupported("selectOob");
  const choice = rules && statusRule(status, rules, noSwap);
  if (!choice) return unsupported("statusSwap");
  const own = status !== undefined && action.target === "this"
    ? source
    : action.target;
  const { rule, target = own, swap = action.swap } = choice;
  const skipped = choice.skipped ?? (swap === "none" ? "swap" : null);
  return ok({ elements, before, target, swap, rule, skipped });
};

/**
 * Check a response against a control's status rules and the page's noSwap list.
 * Supply the page's policy if it differs from DEFAULT_NO_SWAP. A matched rule
 * may set a plain ID target and an innerHTML, outerHTML or none swap.
 */
export function traceHsxSwap(
  options: HsxSwapSample & {
    readonly status: number;
    readonly noSwap?: readonly (number | string)[];
  },
): Result<
  HsxStatusTrace,
  HsxSwapError | { readonly tag: "invalid_status"; readonly status: number }
>;
/**
 * Check one explicit innerHTML or outerHTML replacement without calling a handler.
 * Use a light DOM sample with direct ID selectors. This checks HSX declarations,
 * not browser parsing, inherited attributes, response headers or raw HTML.
 */
export function traceHsxSwap(
  options: HsxSwapSample & { readonly status?: never; readonly noSwap?: never },
): Result<HsxSwapTrace, HsxSwapError>;
export function traceHsxSwap(
  { page, source, response, status, noSwap }: HsxResponseOptions,
): Result<HsxSwapTrace | HsxStatusTrace, HsxSwapError | InvalidStatus> {
  const initial = control({ page, source, status, noSwap });
  if (!initial.ok) return initial;
  const { before, rule, skipped, swap, target } = initial.value;
  if (status !== undefined && skipped) {
    const unused = readResponse(page, response, false);
    if (!unused.ok) return unused;
    return ok({ status, rule, swap: "none", reason: skipped, warnings: [] });
  }
  if (!simple(target)) return unsupported("target");
  if (swap !== "innerHTML" && swap !== "outerHTML") return unsupported("swap");
  const root = unique(before, target, "target");
  if (!root.ok) return root;
  const fragment = readResponse(page, response, false);
  if (!fragment.ok) return fragment;
  const write = { kind: "main", target, swap } as const;
  const part = { write, root: root.value, nodes: fragment.value.main };
  const warnings = changes(initial.value, [part]);
  const value: HsxSwapTrace = { target, swap, warnings };
  return ok(status === undefined ? value : { ...value, status, rule });
}

/**
 * Check the main and out-of-band writes together, in one render per sample.
 * Use disjoint, direct ID targets in light DOM. Omitted target and swap use
 * the control itself and innerHTML. Supply complete HSX nodes, without raw
 * HTML, inherited settings, response headers or custom browser configuration.
 */
export function traceHsxResponse(
  { page, source, response, status = 200, noSwap }: HsxResponseOptions,
): Result<
  HsxResponseTrace,
  | HsxSwapError
  | { readonly tag: "invalid_status"; readonly status: number }
  | { readonly tag: "unsupported_swap"; readonly reason: "partial" }
> {
  const initial = control({ page, source, status, noSwap });
  if (!initial.ok) return initial;
  const { before, rule, skipped, target = source, swap: spec = "innerHTML" } =
    initial.value;
  const fragment = readResponse(page, response, true);
  if (!fragment.ok) return fragment;
  const { main, extras, partial, hasText } = fragment.value;
  if (partial) return fail({ tag: "unsupported_swap", reason: "partial" });

  // HTMX finds the targets of the extras before it writes anything.
  const warnings: HsxResponseWarning[] = [];
  const parts: Part[] = [];
  for (const { write, nodes } of extras) {
    const root = unique(before, write.target, "target");
    if (root.ok) parts.push({ write, nodes, root: root.value });
    else if (root.error.tag !== "missing_target") return root;
    else warnings.push({ tag: "missing_oob_target", selector: write.target });
  }
  let mainSkipped: HsxResponseTrace["mainSkipped"] = skipped;
  if (!mainSkipped) {
    if (!simple(target)) return unsupported("target");
    // By default, an empty response clears the target only without extras.
    const [name, modifier = `swapEmpty:${!parts.length}`, ...rest] = spec
      .trim().split(/\s+/);
    const swap = styleOf(name);
    if (
      !swap || rest.length || !/^swapEmpty:(true|false)$/.test(modifier)
    ) return unsupported("swap");
    const root = unique(before, target, "target");
    if (!root.ok) return root;
    if (
      main.length || hasText || modifier === "swapEmpty:true"
    ) {
      const write = { kind: "main", target, swap } as const;
      parts.unshift({ write, nodes: main, root: root.value });
    } else mainSkipped = "empty";
  }

  // An overlapping write could act on a detached target, so decline it instead
  // of predicting the wrong page.
  const overlaps = parts.some((part) =>
    parts.some((other) => part !== other && inside(other.root, part.root))
  );
  if (overlaps) return unsupported("swapOob");
  return ok({
    status,
    rule,
    mainSkipped,
    writes: parts.map(({ write }) => write),
    warnings: [...warnings, ...changes(initial.value, parts)],
  });
}
