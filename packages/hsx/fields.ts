/**
 * Native controls, request values and agent input from one declaration.
 *
 * @module
 */

import type { AgentInputSchema } from "./hsx-component.ts";
import { type BoundRoute, type Id, idName, ONCE_FIELD } from "./hsx-types.ts";
import { fail, ok, type Result } from "./result.ts";

/** A text field, optionally restricted to a set of literal values. */
export type FormField = {
  readonly required?: boolean;
  readonly description?: string;
  readonly choices?: readonly [string, ...readonly string[]];
};

type FieldValue<T> = T extends
  { readonly choices: readonly (infer V extends string)[] } ? V
  : string;

/** The submitted values. Absent optional fields have no entry. */
export type FormValues<F extends Record<string, FormField>> =
  & { readonly [K in keyof F]?: FieldValue<F[K]> }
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

type FieldIssue =
  | { readonly tag: Exclude<FormFieldError["tag"], "unknown"> }
  | { readonly tag: "invalid"; readonly message: string };

/** Feedback for one control. Render the message at the ID passed to attrs. */
export type FieldFeedback<Value extends string = string> = {
  readonly issue?: FieldIssue;
  readonly value?: Value;
  readonly attrs: (messageId: Id<string>) => {
    readonly "aria-invalid"?: "true";
    readonly "aria-describedby"?: string;
    readonly autoFocus?: true;
  };
};

export type Reviewed<F extends Record<string, FormField>> = Result<
  FormValues<F>,
  {
    readonly unexpected: boolean;
    readonly fields: {
      readonly [K in keyof F]: FieldFeedback<FieldValue<F[K]>>;
    };
  }
>;

export type ReviewOptions<
  F extends Record<string, FormField>,
  K extends keyof F,
> = {
  readonly keep?: readonly (keyof F & string)[];
  readonly check?: {
    readonly [Name in K]: (value: FieldValue<F[Name]>) => string | undefined;
  };
};

export type BaseFields<F extends Record<string, FormField>> =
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

const errorAttrs =
  (invalid: boolean, first: boolean): FieldFeedback["attrs"] => (messageId) =>
    invalid
      ? {
        ...(first ? { autoFocus: true } : {}),
        "aria-invalid": "true",
        "aria-describedby": idName(messageId),
      }
      : {};

export function buildFields(
  definition: Record<string, FormField>,
  createValues: () => Record<string, string>,
): Omit<BaseFields<Record<string, FormField>>, "link"> & {
  readonly review: (
    data: FormData | URLSearchParams,
    options: ReviewOptions<Record<string, FormField>, string> | undefined,
  ) => Reviewed<Record<string, FormField>>;
} {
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
  const read = (
    values: Record<string, string>,
    field: string,
    value: FormDataEntryValue,
  ): FormFieldError["tag"] | undefined => {
    if (!Object.hasOwn(properties, field)) return "unknown";
    if (Object.hasOwn(values, field)) return "duplicate";
    if (typeof value !== "string") return "file";
    const rule = properties[field];
    if ("minLength" in rule && !value) return "empty";
    if ("enum" in rule && !rule.enum.includes(value)) return "choice";
    values[field] = value;
    return undefined;
  };
  const parse = (
    data: FormData | URLSearchParams,
  ): Result<Record<string, string>, FormFieldError> => {
    const values = createValues();
    for (const [field, value] of data) {
      if (field === ONCE_FIELD) continue;
      const tag = read(values, field, value);
      if (tag) return fail({ field: field, tag: tag });
    }
    const field = required.find((name) => !Object.hasOwn(values, name));
    return field === undefined
      ? ok(values)
      : fail({ field: field, tag: "missing" });
  };
  const review: ReturnType<typeof buildFields>["review"] = (data, options) => {
    const values = createValues();
    const issues: Record<string, FieldIssue | undefined> = Object.fromEntries(
      names.map((name) => [name, undefined]),
    );
    let unexpected = false;
    for (const [field, value] of data) {
      if (field === ONCE_FIELD) continue;
      const tag = read(values, field, value);
      if (tag === "unknown") unexpected = true;
      else if (tag && !issues[field]) issues[field] = { tag: tag };
    }
    for (const name of required) {
      if (!issues[name] && !Object.hasOwn(values, name)) {
        issues[name] = { tag: "missing" };
      }
    }
    const check = options?.check;
    if (check) {
      for (const name of names) {
        if (
          issues[name] || !Object.hasOwn(check, name) ||
          !Object.hasOwn(values, name)
        ) continue;
        const message = check[name](values[name]);
        if (message !== undefined) {
          issues[name] = { tag: "invalid", message: message };
        }
      }
    }
    const first = names.find((name) => issues[name]);
    if (!unexpected && first === undefined) return ok(values);
    const keep = Object.fromEntries(
      (options?.keep ?? []).map((name) => [name, true]),
    );
    const fields = Object.fromEntries(names.map((name) => {
      const issue = issues[name];
      const retain = Object.hasOwn(keep, name) &&
        (!issue || issue.tag === "invalid");
      return [name, {
        issue: issue,
        value: retain ? values[name] : undefined,
        attrs: errorAttrs(!!issue, first === name),
      }] as const;
    }));
    return fail({ unexpected: unexpected, fields: fields });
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
    review: review,
  };
}
