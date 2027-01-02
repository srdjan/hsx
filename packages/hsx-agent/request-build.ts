// @light-fp adapter -- builds an HTTP request
/**
 * toRequest - synthesize a Request from AI tool-call arguments.
 *
 * The agent calls a tool with an object of arguments. This splits those
 * arguments into path parameters (named in the route) and body fields, then
 * builds a Request the component's own `handle()` can serve - the same code
 * path a human's HTMX request would take. Path params go in the URL; the rest
 * become a urlencoded body (so `req.formData()` works) for mutations, or query
 * params for the read verbs. HTMX decides that split with
 * `/GET|DELETE/.test(method)`, and this mirrors it so an agent's request looks
 * to the handler exactly like the browser's.
 *
 * @module request-build
 */

import type { AgentComponent } from "./types.ts";

/**
 * Methods that carry their fields in the URL rather than a body. HTMX sends
 * DELETE this way (`usesQueryParams = /GET|DELETE/` in `vendor/htmx/htmx.js`),
 * so a DELETE handler reads `url.searchParams`, never `req.formData()`. QUERY
 * is absent on purpose: it is a read that carries a body.
 */
const QUERY_PARAM_METHODS: ReadonlySet<string> = new Set(["GET", "DELETE"]);

function paramNamesOf(path: string): Set<string> | undefined {
  if (!path.includes(":")) return undefined;
  const names = new Set<string>();
  for (const segment of path.split("/")) {
    if (segment.startsWith(":")) names.add(segment.slice(1));
  }
  return names.size > 0 ? names : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Coerce a tool-call argument value to a form/query string value. */
function toFieldValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

/** Options for synthesizing a tool-call Request. */
export type ToRequestOptions = {
  readonly signal?: AbortSignal;
};

/**
 * Build a Request that drives `component.handle()` from tool-call `args`.
 * For rows from `formFields()`, the array index supplies the row key.
 *
 * The source request contributes only its URL origin. Credentials, cookies,
 * and `sourceRequest.signal` are never copied into the synthesized request.
 */
export function toRequest(
  component: AgentComponent,
  args: Record<string, unknown>,
  sourceRequest: Request,
  options?: ToRequestOptions,
): Request {
  const pathNames = paramNamesOf(component.path);
  const pathParams: Record<string, string | number> = {};
  const bodyFields: Array<[name: string, value: string]> = [];
  const properties = component.agent?.schema.properties;
  for (const [key, value] of Object.entries(args)) {
    if (pathNames !== undefined && pathNames.has(key)) {
      if (typeof value !== "string" && typeof value !== "number") {
        throw new TypeError(
          `Path parameter "${key}" must be a string or number`,
        );
      }
      pathParams[key] = value;
    } else {
      const field = isRecord(properties) ? properties[key] : undefined;
      const isRows = isRecord(field) && field.$comment === "hsx:rows";
      // A form sends a list as one field per item, and a row as one per column.
      for (const [index, item] of [value].flat().entries()) {
        if (isRows && isRecord(item)) {
          for (const [column, cell] of Object.entries(item)) {
            bodyFields.push([`${key}.${index}.${column}`, toFieldValue(cell)]);
          }
        } else bodyFields.push([key, toFieldValue(item)]);
      }
    }
  }

  const method = component.agent?.method ?? component.methods[0] ?? "GET";
  const url = new URL(component.bind(pathParams).path, sourceRequest.url);
  const signalInit = options?.signal ? { signal: options.signal } : {};

  if (QUERY_PARAM_METHODS.has(method)) {
    for (const [key, value] of bodyFields) {
      url.searchParams.append(key, value);
    }
    return new Request(url, { method, ...signalInit });
  }

  const body = new URLSearchParams(bodyFields);
  return new Request(url, {
    method,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    ...signalInit,
  });
}
