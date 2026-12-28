/**
 * Native controls, request values and agent input from one declaration.
 *
 * @module
 */

import type { AgentInputSchema } from "./hsx-component.ts";
import type { BoundRoute } from "./hsx-types.ts";
import { fail, ok, type Result } from "./result.ts";

/** A text field, optionally restricted to a set of literal values. */
export type FormField = {
  readonly required?: boolean;
  readonly description?: string;
  readonly choices?: readonly [string, ...readonly string[]];
};

/** The submitted values. Absent optional fields have no entry. */
export type FormValues<F extends Record<string, FormField>> =
  & {
    readonly [K in keyof F]?: F[K] extends
      { readonly choices: readonly (infer T)[] } ? T
      : string;
  }
  & {
    readonly [
      K in keyof F as F[K] extends { readonly required: true } ? K : never
    ]: string;
  };

/** The first invalid field in a submission. */
export type FormFieldError = {
  readonly field: string;
  readonly tag:
    | "unknown"
    | "duplicate"
    | "file"
    | "missing"
    | "empty"
    | "choice";
};

/** Spread the attributes onto controls. Pass this object as component input. */
export type FormFields<F extends Record<string, FormField>> =
  & AgentInputSchema
  & {
    readonly attrs: {
      readonly [K in keyof F]: { readonly name: K; readonly required: boolean };
    };
    readonly parse: (
      data: FormData | URLSearchParams,
    ) => Result<FormValues<F>, FormFieldError>;
    /** Replace the query on a bound route. Keep its template and fragment. */
    readonly link: <
      Path extends string,
      const V extends object,
    >(
      bound: BoundRoute<Path>,
      values:
        & V
        & {
          // An omitted optional name such as "constructor" can be inherited.
          [
            K in keyof FormValues<F> as K extends keyof typeof Object.prototype
              ? F[K] extends { readonly required: true } ? K : never
              : K
          ]: FormValues<F>[K];
        }
        // Reject invalid names and values in every branch of a union.
        & Record<
          V extends unknown ? {
              [K in keyof V]-?: V[K] extends FormValues<F>[K & keyof F] ? never
                : K;
            }[keyof V]
            : never,
          never
        >,
    ) => BoundRoute<Path> & { readonly query: string };
  };

export function buildFields(
  definition: Record<string, FormField>,
  createValues: () => Record<string, string>,
): Omit<FormFields<Record<string, FormField>>, "link"> {
  const names = Object.keys(definition);
  const required = names.filter((name) => definition[name].required);
  const attrs = Object.fromEntries(
    names.map((name) => [
      name,
      { name: name, required: definition[name].required ?? false },
    ]),
  );
  const properties = Object.fromEntries(
    names.map((name) => {
      const field = definition[name];
      const choices = field.choices?.filter((v, i, all) =>
        all.indexOf(v) === i
      );
      const description = field.description === undefined
        ? {}
        : { description: field.description };
      const text = field.required
        ? { ...description, type: "string", minLength: 1 }
        : { ...description, type: "string" };
      return [name, choices ? { ...text, enum: choices } : text] as const;
    }),
  );
  const parse = (
    data: FormData | URLSearchParams,
  ): Result<Record<string, string>, FormFieldError> => {
    const values = createValues();
    for (const [field, value] of data) {
      if (!Object.hasOwn(properties, field)) {
        return fail({ field: field, tag: "unknown" });
      }
      if (Object.hasOwn(values, field)) {
        return fail({ field: field, tag: "duplicate" });
      }
      if (typeof value !== "string") return fail({ field: field, tag: "file" });
      const rule = properties[field];
      if ("minLength" in rule && !value) {
        return fail({ field: field, tag: "empty" });
      }
      if ("enum" in rule && !rule.enum.includes(value)) {
        return fail({ field: field, tag: "choice" });
      }
      values[field] = value;
    }
    const field = required.find((name) => !Object.hasOwn(values, name));
    return field === undefined
      ? ok(values)
      : fail({ field: field, tag: "missing" });
  };
  return {
    attrs: attrs,
    schema: {
      type: "object",
      properties: properties,
      required: required,
      additionalProperties: false,
    },
    parse: parse,
  };
}
