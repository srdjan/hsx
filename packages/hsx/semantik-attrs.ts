// @light-fp adapter -- render Semantik HTML attributes on marked JSX nodes
import type { Props } from "./hsx-normalize.ts";
import { fail, ok, type Result } from "./result.ts";

/** Only current standard intrinsic nodes opt in across copies of HSX. */
export const SEMANTIK: unique symbol = Symbol.for("hsx.semantik");

const variants = ["primary", "secondary", "ghost", "danger"] as const;
export type ButtonVariant = typeof variants[number];

export type AttributeError =
  | { readonly tag: "invalid"; readonly value: unknown }
  | { readonly tag: "conflict"; readonly name: string };

export function expandVariant(props: Props): Result<Props, AttributeError> {
  const { variant, ...rest } = props;
  if (!variants.some((value) => value === variant)) {
    return fail({ tag: "invalid", value: variant });
  }
  const name = Object.keys(rest).find((key) =>
    key.toLowerCase() === "data-variant" && rest[key] !== undefined
  );
  if (name !== undefined) return fail({ tag: "conflict", name });
  return ok({ ...rest, "data-variant": variant });
}
