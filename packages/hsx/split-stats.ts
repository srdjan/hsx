// @light-fp adapter -- render a split statistic as a description list
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { fail, ok, type Result } from "./result.ts";
import { type Tone, tones } from "./semantik-attrs.ts";

function list(
  { parts }: Parameters<typeof SplitStats>[0],
): Result<Renderable, string> {
  if (!parts.length) return ok(null);
  const used = new Set<Tone>();
  const rows: Renderable[] = [];
  for (const [index, { label, value, tone }] of parts.entries()) {
    const part = `SplitStats parts[${index}]`;
    if (typeof label !== "string") {
      return fail(`${part}: expected a text label`);
    }
    if (!tones.includes(tone)) return fail(`${part}: invalid tone`);
    if (used.has(tone)) return fail(`${part}: duplicate tone`);
    if (!Number.isSafeInteger(value) || value < 0) {
      return fail(`${part}: expected a non-negative safe integer value`);
    }
    used.add(tone);
    const count = jsx("data", { value: String(value), children: value });
    rows.push(jsx("div", {
      "data-tone": tone,
      style: { "--share": value },
      children: [
        jsx("dt", { children: label }),
        jsx("dd", { children: count }),
      ],
    }));
  }
  return ok(
    jsx("dl", { class: "stats", "data-variant": "split", children: rows }),
  );
}

/**
 * Show counts in the same unit. Each value must be a non-negative safe integer.
 * Give each part a distinct tone from `accent`, `info`, `success`, `danger`, or
 * `neutral`.
 */
export function SplitStats(props: {
  readonly parts: readonly {
    readonly label: string;
    readonly value: number;
    readonly tone: Tone;
  }[];
}): Renderable {
  const result = list(props);
  if (!result.ok) throw new TypeError(result.error);
  return result.value;
}
