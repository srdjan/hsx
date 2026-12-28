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
  type FormField,
  type Reviewed,
  type ReviewOptions,
} from "./fields.ts";
import type { BoundRoute } from "./hsx-types.ts";

// HSX Component and Page
export {
  type AgentDescriptor,
  type AgentInputSchema,
  type EventsDescriptor,
  type HsxComponent,
  hsxComponent,
  type HsxComponentOptions,
  type HsxErrorReporter,
  HsxHttpError,
  type HsxPreview,
  type HttpMethod,
  type ServableComponent,
  serveComponents,
} from "./hsx-component.ts";
export type {
  FieldFeedback,
  FormField,
  FormFieldError,
  FormValues,
} from "./fields.ts";
export type { Fail, Ok, Result } from "./result.ts";
export { limitBody } from "./request-body.ts";
export { APPROVAL_FIELD, removeApprovals } from "./approval.ts";
export { type Once, once } from "./once.ts";
export {
  type HsxPage,
  hsxPage,
  type HsxPageOptions,
  type HsxPageRenderOptions,
  type ParameterizedHsxPage,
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
export type FormFields<F extends Record<string, FormField>> = BaseFields<F> & {
  /**
   * Collect the first issue per field. Use `parse` for the first issue overall.
   * Each rule in `check` receives one valid submitted value and returns an
   * error message or `undefined`. On failure, only fields listed in `keep`
   * retain their values. Missing, malformed and repeated values are omitted.
   */
  readonly review: <K extends keyof F>(
    data: FormData | URLSearchParams,
    options?: ReviewOptions<F, K>,
  ) => Reviewed<F>;
};

/**
 * Define one string per field. Required fields must be nonempty.
 * The parser preserves whitespace, ignores the key of `once()`, and rejects
 * extra names, duplicates and files.
 */
export function formFields<const F extends Record<string, FormField>>(
  definition:
    & F
    & {
      [K in keyof F]: Record<Exclude<keyof F[K], keyof FormField>, never>;
    },
): FormFields<F>;
export function formFields(
  definition: Record<string, FormField>,
): FormFields<Record<string, FormField>> {
  // An omitted field such as "constructor" must read as undefined.
  const fields = buildFields(definition, () => Object.create(null));
  const names = Object.keys(fields.attrs);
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
  return {
    ...fields,
    link,
    review: (data, options) => fields.review(data, options),
  };
}
