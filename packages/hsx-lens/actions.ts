// @light-fp adapter -- Inspect captured HTTP requests without consuming their bodies.
import { type BoundRoute, type HttpMethod, route } from "@srdjan/hsx";

type Side = "form" | "tool";
type Value = string | number | boolean | null;

/** A request saved before dispatch, its response status and observed effects. */
export type HsxActionSample<Key extends string = string> = {
  readonly request: Request;
  readonly status: number;
  readonly effects: Readonly<Record<Key, Value>>;
};

/** Compare two isolated runs with one expected outcome. */
export type HsxActionOptions<Key extends string = string> = {
  readonly expect: {
    readonly method: HttpMethod;
    readonly route: BoundRoute;
    readonly status: number;
    readonly effects: Readonly<Record<Key, Value>>;
  };
  readonly form: HsxActionSample<NoInfer<Key>>;
  readonly tool: HsxActionSample<NoInfer<Key>>;
};

/** Missing evidence or an observation that failed the check. */
export type HsxActionIssue =
  | { readonly tag: "no_effects" }
  | { readonly tag: "effect"; readonly side: Side; readonly effect: string }
  | {
    readonly tag: "method" | "route" | "status" | "unreadable_body";
    readonly side: Side;
  };

/** Input differences can help explain a failed check. Values stay private. */
export type HsxActionField = {
  readonly source: "query" | "body";
  readonly field: string;
  readonly difference: "form_only" | "tool_only" | "different";
  readonly pathParameter: boolean;
};

/** Only issues affect the verdict. The two transports may use different fields. */
export type HsxActionComparison = {
  readonly matches: boolean;
  readonly issues: readonly HsxActionIssue[];
  readonly fields: readonly HsxActionField[];
};

async function readBody(request: Request): Promise<FormData | null> {
  if (request.body === null) return new FormData();
  try {
    const data = await request.clone().formData();
    for (const value of data.values()) {
      if (typeof value !== "string") return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Check the form and tool against the same bound route and named effects.
 * Save a clone of each request before the application reads it. Only text
 * form bodies are supported. Lens never runs a handler or reports field values.
 */
export async function compareHsxActions<Key extends string>(
  options: HsxActionOptions<Key>,
): Promise<HsxActionComparison> {
  const { expect } = options;
  const effects = Object.entries(expect.effects);
  if (effects.length === 0) {
    return { matches: false, issues: [{ tag: "no_effects" }], fields: [] };
  }

  const { match } = route(expect.route.template.split(/[?#]/)[0]);
  const params = match(expect.route.path.split(/[?#]/)[0]);
  const issues: HsxActionIssue[] = [];
  const inspect = async (side: Side) => {
    const sample: HsxActionSample = options[side];
    const url = new URL(sample.request.url);
    const actual = match(url.pathname);
    if (sample.request.method !== expect.method) {
      issues.push({ tag: "method", side });
    }
    if (
      !params || !actual ||
      Object.keys(params).some((key) => actual[key] !== params[key])
    ) {
      issues.push({ tag: "route", side });
    }
    if (sample.status !== expect.status) issues.push({ tag: "status", side });
    for (const [effect, value] of effects) {
      if (
        !Object.hasOwn(sample.effects, effect) ||
        sample.effects[effect] !== value
      ) {
        issues.push({ tag: "effect", side, effect });
      }
    }
    const body = await readBody(sample.request);
    if (!body) issues.push({ tag: "unreadable_body", side });
    return { query: url.searchParams, body };
  };

  const form = await inspect("form");
  const tool = await inspect("tool");
  const fields: HsxActionField[] = [];
  for (const source of ["query", "body"] as const) {
    const left = form[source];
    const right = tool[source];
    if (!left || !right) continue;
    for (const field of new Set([...left.keys(), ...right.keys()])) {
      const a = left.getAll(field);
      const b = right.getAll(field);
      if (a.length === b.length && a.every((v, i) => v === b[i])) continue;
      fields.push({
        source,
        field,
        difference: !a.length
          ? "tool_only"
          : !b.length
          ? "form_only"
          : "different",
        pathParameter: Object.hasOwn(params ?? {}, field),
      });
    }
  }
  return { matches: issues.length === 0, issues, fields };
}
