// @light-fp adapter -- render a split statistic as a description list
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { type Tone, tones } from "./semantik-attrs.ts";

const fail = (message: string): never => {
  throw new TypeError(message);
};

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
  const used = new Set<Tone>();
  const rows = props.parts.map(({ label, value, tone }, index) => {
    const part = `SplitStats parts[${index}]`;
    if (typeof label !== "string") fail(`${part}: expected a text label`);
    if (!tones.includes(tone)) fail(`${part}: invalid tone`);
    if (used.has(tone)) fail(`${part}: duplicate tone`);
    if (!Number.isSafeInteger(value) || value < 0) {
      fail(`${part}: expected a non-negative safe integer value`);
    }
    used.add(tone);
    const count = jsx("data", { value: String(value), children: value });
    return jsx("div", {
      "data-tone": tone,
      style: { "--share": value },
      children: [
        jsx("dt", { children: label }),
        jsx("dd", { children: count }),
      ],
    });
  });
  return rows.length === 0
    ? null
    : jsx("dl", { class: "stats", "data-variant": "split", children: rows });
}
