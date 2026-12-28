// @light-fp adapter -- inspect two rendered samples through the Lens collector
import { DEFAULT_NO_SWAP } from "@srdjan/hsx";
import { renderHtml } from "@srdjan/hsx/core";
import type { Result } from "@srdjan/hsx/regions";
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

type Element = {
  readonly depth: number;
  readonly ignoredAt: number;
  readonly selector: HsxTarget["selector"] | undefined;
  readonly interaction: HsxInteraction | null;
  readonly rules: PropertyDescriptorMap | undefined;
};

const unsupported = (
  reason: Extract<HsxSwapError, { tag: "unsupported_swap" }>["reason"],
): Result<never, HsxSwapError> => ({
  ok: false,
  error: { tag: "unsupported_swap", reason },
});

const supported = (value: string): value is HsxResponseWrite["swap"] =>
  value === "outerHTML" || value === "innerHTML" ||
  value === "beforeend" || value === "afterbegin";

const extraWrite = (
  marker: string | true,
  selector: HsxTarget["selector"] | undefined,
): HsxResponseWrite | null => {
  const [style, target = selector, rest] = String(marker).split(":");
  const swap = style === "true" || style === "" ? "outerHTML" : style;
  if (
    (!style && marker) || rest !== undefined || !simple(target) ||
    !supported(swap)
  ) return null;
  return { kind: "oob", target, swap };
};

type Branch = { elements: Element[]; ignoredAt: number };
type Extras = {
  parts: (Branch & { write: HsxResponseWrite; depth: number })[];
  hasText: boolean;
  partial?: boolean;
};

const inspect = (
  page: HsxPageSample,
  sample: "page" | "response",
  insideIgnored = false,
  extras?: Extras,
): Result<readonly Element[], HsxSwapError> => {
  const main: Branch = {
    elements: [],
    ignoredAt: insideIgnored ? -1 : Infinity,
  };
  let part: Extras["parts"][number] | undefined;
  let sawTitle = false;
  let effect: "swapOob" | "preserve" | undefined;
  try {
    renderHtml(page.render(), {
      onText: extras && ((text, ancestors) => {
        if (!ancestors.length && text.trim()) extras.hasText = true;
      }),
      onElement(tag, props, ancestors) {
        const depth = ancestors.length;
        if (part && depth <= part.depth) part = undefined;
        const template = ancestors.lastIndexOf("template");
        if (template !== -1) {
          // Only the stripped wrapper of this write exposes its contents.
          if (part?.depth !== template || part.write.swap === "outerHTML") {
            return;
          }
        } else if (sample === "response" && !ancestors.includes("svg")) {
          // HTMX lifts the first HTML title before it unwraps templates.
          if (!sawTitle && tag === "title") {
            sawTitle = true;
            return;
          }
          if (ancestors.includes("title")) return;
        }
        if (
          extras &&
          (/^hx-/i.test(tag) || (tag === "template" && props.hx !== undefined))
        ) {
          extras.partial = true;
          return;
        }
        if (
          tag === "template" && (props.shadowrootmode || props.shadowRootMode)
        ) return;
        const path = [...ancestors, tag].join(" > ");
        const selector = collectTarget(page, tag, props, path)?.selector;
        if (sample === "response") {
          if (props.preserve) effect = "preserve";
          if (props.swapOob === true || typeof props.swapOob === "string") {
            const write = extras && !part &&
              extraWrite(props.swapOob, selector);
            if (!extras || !write) {
              effect = props.preserve ? "preserve" : "swapOob";
              return;
            }
            part = { write, depth, elements: [], ignoredAt: Infinity };
            extras.parts.push(part);
            // Only an outer replacement inserts the marked wrapper.
            if (write.swap !== "outerHTML") return;
          }
        }
        // Each destination has its own ignored branches, even inside a wrapper.
        const branch = part ?? main;
        if (depth <= branch.ignoredAt) {
          branch.ignoredAt = props.ignore ? depth : Infinity;
        }
        const { elements, ignoredAt } = branch;
        const interaction = depth >= ignoredAt ? null : collectInteraction(
          page,
          tag,
          props,
          path,
          elements.length + 1,
        );
        // Capture the declaration before rendering reads getters or later siblings run.
        const rules = interaction?.attrs?.statusSwap;
        elements.push({
          depth,
          ignoredAt,
          selector,
          interaction,
          rules: isRecord(rules)
            ? Object.getOwnPropertyDescriptors(rules)
            : undefined,
        });
      },
    });
    if (effect) return unsupported(effect);
    return { ok: true, value: main.elements };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: { tag: "render_error", sample, message } };
  }
};

// Dots and colons in an HTML ID need CSS escaping in a selector.
const simple = (value: string | undefined): value is HsxTarget["selector"] =>
  value !== undefined &&
  /^#(?:-?[a-zA-Z_\u0080-\u{10ffff}]|--)[a-zA-Z0-9_\u0080-\u{10ffff}-]*$/u.test(
    value,
  );

const byId = (elements: readonly Element[]) =>
  Map.groupBy(elements, (element) => element.selector);

const changes = (
  before: ReturnType<typeof byId>,
  kept: readonly Element[],
  inserted: readonly Element[],
): HsxSwapWarning[] => {
  const after = byId([...kept, ...inserted]);
  const warnings: HsxSwapWarning[] = [];
  for (const [selector, elements] of after) {
    if (
      selector && elements.length > 1 && (before.get(selector)?.length ?? 0) < 2
    ) {
      warnings.push({ tag: "duplicate_id", selector });
    }
  }
  const check = ({ selector: id, interaction }: Element, added: boolean) => {
    if (!interaction?.method) return;
    for (const attr of ["target", "indicator"] as const) {
      const selector = interaction[attr];
      if (
        simple(selector) && !after.has(selector) &&
        (added || before.has(selector))
      ) {
        warnings.push({
          tag: "missing_target",
          source: id ?? interaction.elementPath,
          attr,
          selector,
        });
      }
    }
  };
  for (const element of kept) check(element, false);
  for (const element of inserted) check(element, true);
  return warnings;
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
  status: number,
  rules: ReadonlyMap<string, string>,
  noSwap: readonly (number | string)[],
) => {
  const code = String(status);
  for (const rule of [code, code.slice(0, 2) + "x", code[0] + "xx"]) {
    if (noSwap.some((entry) => String(entry) === rule)) {
      return { rule, blocked: true };
    }
    const spec = rules.get(rule);
    if (!spec) continue;
    let target: string | undefined;
    let swap: string | undefined;
    for (const field of spec.trim().split(/\s+/)) {
      if (field.startsWith("target:") && simple(field.slice(7))) {
        target = field.slice(7);
      } else if (/^swap:(innerHTML|outerHTML|none)$/.test(field)) {
        swap = field.slice(5);
      } else return null;
    }
    return { rule, target, swap };
  }
  return { rule: null };
};

/** Supply the page policy if it differs from DEFAULT_NO_SWAP. Status defaults to 200. */
export type HsxResponseOptions = HsxSwapSample & {
  readonly status?: number;
  readonly noSwap?: readonly (number | string)[];
};

type Control = {
  readonly elements: readonly Element[];
  readonly before: ReturnType<typeof byId>;
  readonly target: string | undefined;
  readonly swap: string | undefined;
  readonly rule: string | null;
  readonly blocked: boolean;
};

const control = (
  { page, source, status, noSwap = DEFAULT_NO_SWAP }: Omit<
    HsxResponseOptions,
    "response"
  >,
): Result<Control, HsxSwapError | InvalidStatus> => {
  if (
    status !== undefined &&
    (!Number.isInteger(status) || status < 100 || status > 599)
  ) {
    return { ok: false, error: { tag: "invalid_status", status } };
  }
  const initial = inspect(page, "page");
  if (!initial.ok) return initial;
  const before = byId(initial.value);
  const sources = before.get(source);
  if (!sources) {
    return { ok: false, error: { tag: "missing_source", selector: source } };
  }
  if (sources.length > 1) {
    return { ok: false, error: { tag: "ambiguous_source", selector: source } };
  }
  const action = sources[0].interaction;
  if (!action?.method) return unsupported("method");
  if (action.select !== undefined) return unsupported("select");
  if (action.attrs?.selectOob !== undefined) return unsupported("selectOob");
  // A getter can change another rule while HSX renders the source.
  const rules = new Map<string, string>();
  for (const [key, entry] of Object.entries(sources[0].rules ?? {})) {
    if (!entry.enumerable) continue;
    const spec: unknown = entry.value;
    if (status === undefined || typeof spec !== "string") {
      return unsupported("statusSwap");
    }
    rules.set(key, spec);
  }
  const override = status === undefined
    ? { rule: null }
    : statusRule(status, rules, noSwap);
  if (!override) return unsupported("statusSwap");
  const { rule, blocked } = override;
  const swap = override.swap ?? action.swap;
  const target = override.target ??
    (status !== undefined && action.target === "this" ? source : action.target);
  return {
    ok: true,
    value: {
      elements: initial.value,
      before,
      target,
      swap,
      rule,
      blocked: !!blocked,
    },
  };
};

type Destination = { root: Element; ignored: boolean };

const destination = (
  before: Control["before"],
  selector: HsxTarget["selector"],
  swap: HsxResponseWrite["swap"],
): Result<Destination, HsxSwapError> => {
  const targets = before.get(selector);
  if (!targets) {
    return { ok: false, error: { tag: "missing_target", selector } };
  }
  if (targets.length > 1) {
    return { ok: false, error: { tag: "ambiguous_target", selector } };
  }
  const root = targets[0];
  const ignored = root.ignoredAt < root.depth ||
    (root.ignoredAt === root.depth && swap !== "outerHTML");
  return { ok: true, value: { root, ignored } };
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
  const { before, rule, swap, target, blocked, elements } = initial.value;
  if (status !== undefined && (blocked || swap === "none")) {
    const fragment = inspect({ ...page, render: () => response }, "response");
    if (!fragment.ok) return fragment;
    return {
      ok: true,
      value: {
        status,
        rule,
        swap: "none",
        reason: blocked ? "noSwap" : "swap",
        warnings: [],
      },
    };
  }
  if (!simple(target)) return unsupported("target");
  if (swap !== "innerHTML" && swap !== "outerHTML") return unsupported("swap");
  const match = destination(before, target, swap);
  if (!match.ok) return match;
  const { root, ignored } = match.value;
  const fragment = inspect(
    { ...page, render: () => response },
    "response",
    ignored,
  );
  if (!fragment.ok) return fragment;

  // The renderer visits a subtree in order until the next sibling or ancestor.
  const start = elements.indexOf(root);
  const end = elements.findIndex((element, index) =>
    index > start && element.depth <= root.depth
  );
  const kept = [
    ...elements.slice(0, swap === "innerHTML" ? start + 1 : start),
    ...elements.slice(end < 0 ? elements.length : end),
  ];
  const warnings = changes(before, kept, fragment.value);
  const value = { target, swap, warnings } satisfies HsxSwapTrace;
  return {
    ok: true,
    value: status === undefined ? value : { ...value, status, rule },
  };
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
  const {
    elements,
    before,
    rule,
    blocked,
    target = source,
    swap: spec = "innerHTML",
  } = initial.value;
  const extras: Extras = { parts: [], hasText: false };
  const fragment = inspect(
    { ...page, render: () => response },
    "response",
    false,
    extras,
  );
  if (!fragment.ok) return fragment;
  if (extras.partial) {
    return { ok: false, error: { tag: "unsupported_swap", reason: "partial" } };
  }

  // HTMX extracts the extras and finds their targets before it writes anything.
  const warnings: HsxResponseWarning[] = [];
  const parts: (Destination & {
    write: HsxResponseWrite;
    elements: readonly Element[];
  })[] = [];
  for (const part of extras.parts) {
    const { target, swap } = part.write;
    const match = destination(before, target, swap);
    if (!match.ok) {
      if (match.error.tag !== "missing_target") return match;
      warnings.push({ tag: "missing_oob_target", selector: target });
      continue;
    }
    parts.push({ ...match.value, write: part.write, elements: part.elements });
  }
  let mainSkipped: HsxResponseTrace["mainSkipped"] = null;
  if (blocked) mainSkipped = "noSwap";
  else if (spec === "none") mainSkipped = "swap";
  else {
    if (!simple(target)) return unsupported("target");
    const [swap, modifier, extra] = spec.trim().split(/\s+/);
    if (
      !supported(swap) || extra ||
      (modifier && modifier !== "swapEmpty:true" &&
        modifier !== "swapEmpty:false")
    ) return unsupported("swap");
    const match = destination(before, target, swap);
    if (!match.ok) return match;
    const empty = !fragment.value.length && !extras.hasText;
    const swapEmpty = modifier ? modifier === "swapEmpty:true" : !parts.length;
    if (empty && !swapEmpty) {
      mainSkipped = "empty";
    } else {
      parts.unshift({
        ...match.value,
        write: { kind: "main", target, swap },
        elements: fragment.value,
      });
    }
  }

  const destinations = new Map<Element, HsxResponseWrite>();
  const inserted: Element[] = [];
  for (const part of parts) {
    const { root, ignored } = part;
    if (destinations.has(root)) return unsupported("swapOob");
    destinations.set(root, part.write);
    for (const element of part.elements) {
      inserted.push(ignored ? { ...element, interaction: null } : element);
    }
  }

  // Preorder keeps each subtree contiguous. An overlapping write could act on
  // a detached target, so decline it instead of predicting the wrong page.
  const kept: Element[] = [];
  let depth = Infinity;
  let remove = false;
  for (const element of elements) {
    if (element.depth <= depth) {
      depth = Infinity;
      remove = false;
    }
    const write = destinations.get(element);
    if (write) {
      if (depth !== Infinity) return unsupported("swapOob");
      depth = element.depth;
      remove = write.swap === "innerHTML" || write.swap === "outerHTML";
      if (write.swap !== "outerHTML") kept.push(element);
    } else if (!remove) kept.push(element);
  }
  const writes = [...destinations.values()];
  return {
    ok: true,
    value: {
      status,
      rule,
      mainSkipped,
      writes,
      warnings: [...warnings, ...changes(before, kept, inserted)],
    },
  };
}
