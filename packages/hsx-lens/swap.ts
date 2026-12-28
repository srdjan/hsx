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

const inspect = (
  page: HsxPageSample,
  sample: "page" | "response",
  insideIgnored = false,
): Result<readonly Element[], HsxSwapError> => {
  const elements: Element[] = [];
  let ignoredAt = insideIgnored ? -1 : Infinity;
  let effect: "swapOob" | "preserve" | undefined;
  try {
    renderHtml(page.render(), {
      onElement(tag, props, ancestors) {
        if (ancestors.includes("template")) return;
        if (
          tag === "template" && (props.shadowrootmode || props.shadowRootMode)
        ) return;
        const depth = ancestors.length;
        // An ignored branch still supplies IDs. Its sibling starts a new scope.
        if (depth <= ignoredAt) ignoredAt = props.ignore ? depth : Infinity;
        if (sample === "response") {
          if (props.swapOob === true || typeof props.swapOob === "string") {
            effect = "swapOob";
          }
          if (props.preserve) effect = "preserve";
        }
        const path = [...ancestors, tag].join(" > ");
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
          selector: collectTarget(page, tag, props, path)?.selector,
          interaction,
          rules: isRecord(rules)
            ? Object.getOwnPropertyDescriptors(rules)
            : undefined,
        });
      },
    });
    if (effect) return unsupported(effect);
    return { ok: true, value: elements };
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
  { page, source, response, status, noSwap = DEFAULT_NO_SWAP }:
    & HsxSwapSample
    & {
      readonly status?: number;
      readonly noSwap?: readonly (number | string)[];
    },
): Result<HsxSwapTrace | HsxStatusTrace, HsxSwapError | InvalidStatus> {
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
  const target = override.target ??
    (status !== undefined && action.target === "this" ? source : action.target);
  if (!simple(target)) return unsupported("target");
  if (swap !== "innerHTML" && swap !== "outerHTML") return unsupported("swap");
  const targets = before.get(target);
  if (!targets) {
    return { ok: false, error: { tag: "missing_target", selector: target } };
  }
  if (targets.length > 1) {
    return { ok: false, error: { tag: "ambiguous_target", selector: target } };
  }
  const root = targets[0];
  const insideIgnored = root.ignoredAt < root.depth ||
    (root.ignoredAt === root.depth && swap === "innerHTML");
  const fragment = inspect(
    { ...page, render: () => response },
    "response",
    insideIgnored,
  );
  if (!fragment.ok) return fragment;

  // The renderer visits a subtree in order until the next sibling or ancestor.
  const start = initial.value.indexOf(root);
  const end = initial.value.findIndex((element, index) =>
    index > start && element.depth <= root.depth
  );
  const kept = [
    ...initial.value.slice(0, swap === "innerHTML" ? start + 1 : start),
    ...initial.value.slice(end < 0 ? initial.value.length : end),
  ];
  const warnings = changes(before, kept, fragment.value);
  const value = { target, swap, warnings } satisfies HsxSwapTrace;
  return {
    ok: true,
    value: status === undefined ? value : { ...value, status, rule },
  };
}
