// @light-fp adapter -- render Semantik HTML attributes on marked JSX nodes
import type { Props } from "./hsx-normalize.ts";
import { fail, ok, type Result } from "./result.ts";

/** Only current standard intrinsic nodes opt in across copies of HSX. */
export const SEMANTIK: unique symbol = Symbol.for("hsx.semantik");

export const tones = [
  "accent",
  "info",
  "success",
  "danger",
  "neutral",
] as const;
export type Tone = typeof tones[number];

/** The values of each shortcut. The kit must know each one. */
export const values = {
  variant: ["primary", "secondary", "ghost", "danger"],
  size: ["sm", "lg"],
  tone: tones,
  stats: [true, false, "split", "timeline"],
} as const;
type Alias = keyof typeof values;

const tone = ["tone"] as const;
/** The shortcuts of each HTML element. */
export const hosts = {
  button: ["variant", "size"],
  a: ["variant"],
  dl: ["stats"],
  p: tone,
  small: tone,
  span: tone,
  strong: tone,
  output: tone,
  data: tone,
  div: tone,
  meter: tone,
  td: tone,
} as const;

export type SemantikElements<Base> = {
  [Tag in keyof Base]: Tag extends keyof typeof hosts ?
      & Base[Tag]
      & {
        readonly [Name in typeof hosts[Tag][number]]?:
          typeof values[Name][number];
      }
    : Base[Tag];
};

export const aliasesOf = (tag: string): readonly Alias[] | undefined =>
  Object.hasOwn(hosts, tag) ? hosts[tag as keyof typeof hosts] : undefined;

export function usesAlias(props: Props, aliases: readonly Alias[]): boolean {
  for (const name of aliases) {
    const value = props[name];
    if (value !== undefined && (name !== "stats" || value !== false)) {
      return true;
    }
  }
  return false;
}

export type AttributeError =
  | { readonly tag: "invalid"; readonly alias: Alias; readonly value: unknown }
  | { readonly tag: "conflict"; readonly alias: string; readonly name: string };

export function expandAliases(
  props: Props,
  aliases: readonly Alias[],
): Result<Props, AttributeError> {
  const next = { ...props };
  const keys = Object.keys(next).filter((key) => next[key] !== undefined);
  for (const alias of aliases) {
    const value = next[alias];
    if (value === undefined) continue;
    if (!values[alias].some((allowed) => allowed === value)) {
      return fail({ tag: "invalid", alias, value });
    }
    next[alias] = undefined;
    if (alias === "stats") {
      const [first, second] = keys.filter((key) =>
        key === "className" || key.toLowerCase() === "class"
      );
      if (second !== undefined) {
        return fail({ tag: "conflict", alias: first, name: second });
      }
      const source = first === undefined ? "" : next[first];
      const classes = typeof source === "boolean" ? "" : String(source ?? "");
      const classKey = first === "className" ? first : "class";
      if (next.class === undefined) delete next.class;
      if (first !== undefined && first !== classKey) delete next[first];
      next[classKey] = !classes
        ? "stats"
        : classes.split(/[\t\n\f\r ]+/).includes("stats")
        ? classes
        : `${classes} stats`;
      if (value === true) continue;
    }
    const destination = alias === "stats" ? "data-variant" : `data-${alias}`;
    const name = keys.find((key) => key.toLowerCase() === destination);
    if (name !== undefined) return fail({ tag: "conflict", alias, name });
    delete next[destination];
    next[destination] = value;
  }
  return ok(next);
}
