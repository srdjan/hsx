// @light-fp adapter -- package entry point
/**
 * HSX Components - Higher-level abstractions for co-located route/handler/render.
 *
 * Use this when you only need hsxComponent/hsxPage without the low-level API.
 *
 * @example
 * ```tsx
 * import { hsxComponent, hsxPage } from "@srdjan/hsx/components";
 *
 * const TodoList = hsxComponent("/todos", {
 *   handler: () => ({ todos: [] }),
 *   render: ({ todos }) => <ul>{todos.map(t => <li>{t}</li>)}</ul>,
 * });
 *
 * const Page = hsxPage(() => (
 *   <html>
 *     <head><title>App</title></head>
 *     <body><TodoList.Component /></body>
 *   </html>
 * ));
 * ```
 *
 * @module
 */

import {
  type BaseFields,
  buildFields,
  type Definition,
  type FormField,
  type FormRows,
  type Reviewed,
  type ReviewOptions,
} from "./fields.ts";
import type { BoundRoute } from "./hsx-types.ts";
import type { AgentInputSchema } from "./hsx-component.ts";

// HSX Component and Page
export {
  type AgentDescriptor,
  type AgentInputSchema,
  type ErrorPage,
  type EventsDescriptor,
  type HsxComponent,
  hsxComponent,
  type HsxComponentOptions,
  type HsxErrorReporter,
  HsxHttpError,
  type HttpMethod,
  localRoute,
  pageOf,
  type ServableComponent,
  serveComponents,
} from "./hsx-component.ts";
export type {
  FieldFeedback,
  FormField,
  FormFieldError,
  FormRows,
  FormValues,
} from "./fields.ts";
export type { Fail, Ok, Result } from "./result.ts";
export { limitBody } from "./request-body.ts";
export type { HsxPreview } from "./preview.ts";
export { APPROVAL_FIELD, removeApprovals } from "./approval.ts";
export { readAgentView } from "./agent-view.ts";
export { type Once, once } from "./once.ts";
export {
  type HsxPage,
  hsxPage,
  type HsxPageOptions,
  type HsxPageRenderOptions,
  pagePolicy,
  type ParameterizedHsxPage,
  type PolicyDirective,
} from "./hsx-page.ts";

// Client event bus configuration
export { HsxBus, type HsxBusProps } from "./bus.ts";
export {
  DEFAULT_NO_SWAP,
  HTMX_CONFIG_META,
  HtmxConfig,
  type HtmxConfigProps,
} from "./htmx-config.ts";

/** Spread the attributes onto controls. Pass this object as component input. */
export type FormFields<F extends Definition> = BaseFields<F> & {
  /**
   * Collect the first issue per field. Use `parse` for the first issue overall.
   * Each rule in `check` receives one valid submitted value and returns an
   * error message or `undefined`. For a rule over two fields, its second
   * argument has each value that passes the field rules. On failure, only fields
   * listed in `keep` retain their values. Missing, malformed and repeated values
   * are omitted. For rows, `keep` has the name of the group, `check` has its
   * columns, and the second argument has the values of the row.
   * Only the first invalid control of the form gets the focus.
   */
  readonly review: <K extends keyof F>(
    data: FormData | URLSearchParams,
    options?: ReviewOptions<F, K>,
  ) => Reviewed<F>;
};

/**
 * Define one string per field, or rows with `{ rows, max }`. The attributes of
 * a row are `attrs.lines(key)`. A key has 1 to 64 letters, digits, "-", or "_",
 * and the name of a group has no dot. Rows keep the order of the form.
 * Required fields must be nonempty.
 * The parser preserves whitespace, ignores the key of `once()`, and rejects
 * extra names, duplicates and files.
 */
export function formFields<const F extends Definition>(
  definition:
    & F
    & {
      [K in keyof F]: F[K] extends FormRows
        ? Record<Exclude<keyof F[K], keyof FormRows>, never> & {
          rows: {
            [C in keyof F[K]["rows"]]: Record<
              Exclude<keyof F[K]["rows"][C], keyof FormField>,
              never
            >;
          };
        }
        : Record<Exclude<keyof F[K], keyof FormField>, never>;
    },
): FormFields<F>;
export function formFields(
  definition: Definition,
): AgentInputSchema & { readonly link: unknown } {
  // An omitted field such as "constructor" must read as undefined.
  const fields = buildFields(definition, () => Object.create(null));
  const names = Object.keys(definition);
  const link = <Path extends string>(
    bound: BoundRoute<Path>,
    values: Readonly<Record<string, string | undefined>>,
  ) => {
    const params = new URLSearchParams();
    for (const name of names) {
      const value = Object.hasOwn(values, name) ? values[name] : undefined;
      if (value !== undefined) params.set(name, value);
    }
    const query = params.toString();
    const hash = bound.path.indexOf("#");
    const path = bound.path.split(/[?#]/, 1)[0] + (query ? `?${query}` : "") +
      (hash < 0 ? "" : bound.path.slice(hash));
    return { ...bound, path, query };
  };
  return { ...fields, link };
}
