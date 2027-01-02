/**
 * Native controls, request values and agent input from one declaration.
 *
 * @module
 */

import type { AgentInputSchema } from "./hsx-component.ts";
import { type BoundRoute, type Id, idName, ONCE_FIELD } from "./hsx-types.ts";
import { fail, ok, type Result } from "./result.ts";

type Flat<F extends Definition> = {
  [K in keyof F as F[K] extends FormRows ? never : K]: F[K];
};

/** A text field, optionally restricted to a set of literal values. */
export type FormField = {
  readonly required?: boolean;
  readonly description?: string;
  readonly choices?: readonly [string, ...readonly string[]];
};

type FieldValue<T> = T extends
  { readonly choices: readonly (infer V extends string)[] } ? V
  : string;

/** Rows that a person adds and removes. `key` names a row, so no column can. */
export type FormRows = {
  readonly rows: Readonly<Record<string, FormField>> & { readonly key?: never };
  readonly max: number;
};

/** The fields of a form, and its groups of rows. */
export type Definition = Readonly<Record<string, FormField | FormRows>>;

type Cell<T> = T extends FormRows
  ? readonly ({ readonly key: string } & FormValues<T["rows"]>)[]
  : FieldValue<T>;

/** The submitted values. Absent optional fields have no entry. */
export type FormValues<F extends Definition> =
  & { readonly [K in keyof F]?: Cell<F[K]> }
  & {
    readonly [
      K in keyof F as F[K] extends { readonly required: true } | FormRows ? K
        : never
    ]: Cell<F[K]>;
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

type FieldResult<T> = T extends FormRows ? readonly {
    readonly key: string;
    readonly fields: Feedback<T["rows"]>;
  }[]
  : FieldFeedback<FieldValue<T>>;

type Feedback<F extends Definition> = {
  readonly [K in keyof F]: FieldResult<F[K]>;
};

export type Reviewed<F extends Definition> = Result<
  FormValues<F>,
  {
    readonly unexpected: boolean;
    readonly fields: Feedback<F>;
  }
>;

export type ReviewOptions<
  F extends Definition,
  K extends keyof F,
> = {
  readonly keep?: readonly (keyof F & string)[];
  readonly check?: {
    readonly [Name in K]: F[Name] extends FormRows ? {
        readonly [C in keyof F[Name]["rows"]]?: (
          value: FieldValue<F[Name]["rows"][C]>,
          row: Partial<FormValues<F[Name]["rows"]>>,
        ) => string | undefined;
      }
      : (
        value: FieldValue<F[Name]>,
        others: Partial<FormValues<Flat<F>>>,
      ) => string | undefined;
  };
};

type Control<N> = { readonly name: N; readonly required: boolean };

type Attributes<T, N> = T extends FormRows
  ? (key: string) => { readonly [C in keyof T["rows"]]: Control<string> }
  : Control<N>;

export type BaseFields<F extends Definition> =
  & AgentInputSchema
  & {
    readonly attrs: {
      readonly [K in keyof F]: Attributes<F[K], K>;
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
            K in keyof FormValues<Flat<F>> as K extends
              keyof typeof Object.prototype
              ? F[K] extends { readonly required: true } ? K : never
              : K
          ]: FormValues<Flat<F>>[K];
        }
        // Reject invalid names and values in every branch of a union.
        & Record<
          V extends unknown ? {
              [K in keyof V]-?: V[K] extends
                FormValues<Flat<F>>[K & keyof Flat<F>] ? never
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

type Entry = readonly [string, FormDataEntryValue];
type Entries = Iterable<Entry>;
type Check = (value: string, others: Values) => string | undefined;
type Checks = Readonly<
  Record<string, Check | Readonly<Record<string, Check>>>
>;
type Values = Readonly<Record<string, string>>;

const flatFields = (
  definition: Record<string, FormField>,
  createValues: <T>() => Record<string, T>,
) => {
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
    if ("enum" in rule && !rule.enum.includes(value)) {
      // An empty value, such as "All" in a select, selects nothing.
      return value ? "choice" : undefined;
    }
    values[field] = value;
    return undefined;
  };
  const parse = (
    data: Entries,
  ): Result<Record<string, string>, FormFieldError> => {
    const values = createValues<string>();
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
  const inspect = (
    data: Entries,
    keep: readonly string[],
    check: Checks,
  ) => {
    const values = createValues<string>();
    const issues = createValues<FieldIssue | undefined>();
    let unexpected = false;
    let hasIssue = false;
    for (const [field, value] of data) {
      if (field === ONCE_FIELD) continue;
      const tag = read(values, field, value);
      if (tag === "unknown") unexpected = true;
      else if (tag && !issues[field]) {
        issues[field] = { tag: tag };
        hasIssue = true;
      }
    }
    for (const name of required) {
      if (!issues[name] && !Object.hasOwn(values, name)) {
        issues[name] = { tag: "missing" };
        hasIssue = true;
      }
    }
    const valid = hasIssue ? createValues<string>() : values;
    if (hasIssue) {
      for (const name of names) {
        if (!issues[name] && Object.hasOwn(values, name)) {
          valid[name] = values[name];
        }
      }
    }
    for (const name of Object.keys(valid)) {
      const rule = Object.hasOwn(check, name) ? check[name] : undefined;
      if (typeof rule !== "function") continue;
      const message = rule(valid[name], valid);
      if (message !== undefined) {
        issues[name] = { tag: "invalid", message: message };
        hasIssue = true;
      }
    }
    const buildFields = (): Record<string, Omit<FieldFeedback, "attrs">> =>
      Object.fromEntries(names.map((name) => {
        const issue = issues[name];
        const retain = keep.includes(name) &&
          (!issue || issue.tag === "invalid");
        return [name, {
          issue: issue,
          value: retain ? values[name] : undefined,
        }] as const;
      }));
    return {
      values: values,
      unexpected: unexpected,
      hasIssue: hasIssue,
      buildFields: buildFields,
    };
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
    inspect: inspect,
  };
};

/** A key becomes a part of names and IDs in the page. */
const isRowKey = (key: string): boolean => {
  if (key.length === 0 || key.length > 64) return false;
  for (const char of key) {
    const c = char.charCodeAt(0);
    const valid = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) || c === 45 || c === 95;
    if (!valid) return false;
  }
  return true;
};

/** The untyped fields. `formFields` adds `link` and gives the public type. */
type BuiltFields = {
  readonly attrs: Readonly<
    Record<
      string,
      | Control<string>
      | ((key: string) => Readonly<Record<string, Control<string>>>)
    >
  >;
  readonly schema: {
    readonly type: string;
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required: readonly string[];
    readonly additionalProperties: boolean;
  };
  readonly parse: (data: Entries) => Result<unknown, FormFieldError>;
  readonly review: (
    data: Entries,
    options:
      | { readonly keep?: readonly string[]; readonly check?: Checks }
      | undefined,
  ) => Result<
    unknown,
    { readonly unexpected: boolean; readonly fields: unknown }
  >;
};

/**
 * Each row is a small form of its own, so its columns work as flat fields. The
 * name of a control in a row is "lines.k3.quantity".
 */
export const buildFields = (
  definition: Definition,
  createValues: <T>() => Record<string, T>,
): BuiltFields => {
  const names = Object.keys(definition);
  const flat = flatFields(
    Object.fromEntries(names.flatMap((name) => {
      const field = definition[name];
      return "rows" in field ? [] : [[name, field]];
    })),
    createValues,
  );
  const groups = names.flatMap((name) => {
    const field = definition[name];
    if (!("rows" in field)) return [];
    const fields = flatFields(field.rows, createValues);
    return [{ name: name, max: field.max, fields: fields }];
  });
  const groupOf = (name: string) => groups.find((one) => one.name === name);

  /** A name that fits no row stays in the rest, and the flat fields refuse it. */
  const split = (data: Entries) => {
    const rest: Entry[] = [];
    const cells = createValues<Entry[]>();
    const keys: Record<string, string[]> = Object.fromEntries(
      groups.map((group) => [group.name, []]),
    );
    for (const [name, value] of data) {
      const parts = name.split(".");
      const first = parts[0];
      const key = parts[1];
      const group = parts.length === 3 ? groupOf(first) : undefined;
      const row = `${first}.${key}`;
      if (
        group && !cells[row] && keys[first].length < group.max && isRowKey(key)
      ) {
        cells[row] = [];
        keys[first][keys[first].length] = key;
      }
      if (group && cells[row]) {
        cells[row][cells[row].length] = [parts[2], value];
      } else rest[rest.length] = [name, value];
    }
    const rowsOf = (group: string) =>
      keys[group].map((key) => ({ key: key, cells: cells[`${group}.${key}`] }));
    return { rest: rest, rowsOf: rowsOf };
  };

  const parse = (data: Entries): Result<unknown, FormFieldError> => {
    const { rest, rowsOf } = split(data);
    const sent = flat.parse(rest);
    if (!sent.ok) return sent;
    const values: Record<string, unknown> = sent.value;
    for (const { name, fields } of groups) {
      const parsed: Values[] = [];
      for (const { key, cells } of rowsOf(name)) {
        const row = fields.parse(cells);
        if (!row.ok) {
          const field = `${name}.${key}.${row.error.field}`;
          return fail({ field: field, tag: row.error.tag });
        }
        row.value.key = key;
        parsed[parsed.length] = row.value;
      }
      values[name] = parsed;
    }
    return ok(values);
  };

  const review = (
    data: Entries,
    options:
      | { readonly keep?: readonly string[]; readonly check?: Checks }
      | undefined,
  ): Result<unknown, { unexpected: boolean; fields: unknown }> => {
    const { rest, rowsOf } = split(data);
    const keep = options?.keep ?? [];
    const check = options?.check ?? {};
    const sent = flat.inspect(rest, keep, check);
    const values: Record<string, unknown> = sent.values;
    let unexpected = sent.unexpected;
    let invalid = sent.hasIssue;
    const reviewedGroups: Record<
      string,
      readonly {
        readonly key: string;
        readonly reviewed: ReturnType<typeof flat.inspect>;
      }[]
    > = createValues();

    for (const group of groups) {
      const columns = Object.keys(group.fields.attrs);
      const kept = keep.includes(group.name) ? columns : [];
      const rule = Object.hasOwn(check, group.name)
        ? check[group.name]
        : undefined;
      const checks = typeof rule === "object" ? rule : {};
      const rowValues: Values[] = [];
      const rowResults: {
        readonly key: string;
        readonly reviewed: ReturnType<typeof flat.inspect>;
      }[] = [];
      for (const row of rowsOf(group.name)) {
        const reviewed = group.fields.inspect(row.cells, kept, checks);
        reviewed.values.key = row.key;
        if (reviewed.unexpected) unexpected = true;
        if (reviewed.hasIssue) invalid = true;
        rowValues[rowValues.length] = reviewed.values;
        rowResults[rowResults.length] = { key: row.key, reviewed: reviewed };
      }
      values[group.name] = rowValues;
      reviewedGroups[group.name] = rowResults;
    }

    if (!unexpected && !invalid) return ok(values);

    const feedback = createValues<unknown>();
    const flatFieldsResult = sent.buildFields();
    let focused = false;
    /** Only the first invalid control of the form gets the focus. */
    const withAttrs = (
      fields: Readonly<Record<string, Omit<FieldFeedback, "attrs">>>,
      name: string,
    ): FieldFeedback => {
      const { issue, value } = fields[name];
      const attrs = errorAttrs(!!issue, !focused);
      if (issue) focused = true;
      return { issue: issue, value: value, attrs: attrs };
    };
    for (const name of names) {
      const group = groupOf(name);
      if (!group) {
        feedback[name] = withAttrs(flatFieldsResult, name);
        continue;
      }
      const columns = Object.keys(group.fields.attrs);
      feedback[name] = reviewedGroups[name].map((entry) => {
        const rowFields = entry.reviewed.buildFields();
        const fields = Object.fromEntries(
          columns.map((column) =>
            [column, withAttrs(rowFields, column)] as const
          ),
        );
        return { key: entry.key, fields: fields };
      });
    }
    return fail({ unexpected: unexpected, fields: feedback });
  };

  const attrs = Object.fromEntries(names.map((name) => {
    const group = groupOf(name);
    if (!group) return [name, flat.attrs[name]];
    const columns = Object.entries(group.fields.attrs);
    const rowAttrs = (key: string) =>
      Object.fromEntries(columns.map(([column, control]) => [
        column,
        { ...control, name: `${name}.${key}.${column}` },
      ]));
    return [name, rowAttrs];
  }));
  const properties = Object.fromEntries(names.map((name) => {
    const group = groupOf(name);
    if (!group) return [name, flat.schema.properties[name]];
    return [name, {
      type: "array",
      // `toRequest` of hsx-agent encodes only this kind of list as rows.
      $comment: "hsx:rows",
      maxItems: group.max,
      items: { ...group.fields.schema, minProperties: 1 },
    }];
  }));
  return {
    attrs: attrs,
    schema: { ...flat.schema, properties: properties },
    parse: parse,
    review: review,
  };
};
