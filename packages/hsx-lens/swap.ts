// @light-fp adapter -- inspect two rendered samples through the Lens collector
import { type Renderable, renderHtml } from "@srdjan/hsx/core";
import type { Result } from "@srdjan/hsx/regions";
import {
  collectInteraction,
  collectTarget,
  type HsxInteraction,
  type HsxPageSample,
  type HsxTarget,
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
        elements.push({
          depth,
          ignoredAt,
          selector: collectTarget(page, tag, props, path)?.selector,
          interaction: depth >= ignoredAt ? null : collectInteraction(
            page,
            tag,
            props,
            path,
            elements.length + 1,
          ),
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

/**
 * Check one explicit innerHTML or outerHTML replacement without calling a handler.
 * Use a light DOM sample with direct ID selectors. This checks HSX declarations,
 * not browser parsing, inherited attributes, response headers or raw HTML.
 */
export const traceHsxSwap = (
  { page, source, response }: {
    readonly page: HsxPageSample;
    readonly source: HsxTarget["selector"];
    readonly response: Renderable;
  },
): Result<HsxSwapTrace, HsxSwapError> => {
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
  if (Object.keys(action.attrs?.statusSwap ?? {}).length) {
    return unsupported("statusSwap");
  }
  const { target, swap } = action;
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
  return { ok: true, value: { target, swap, warnings } };
};
