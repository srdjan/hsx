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
  type HttpMethod,
  type ServableComponent,
  serveComponents,
} from "./hsx-component.ts";
export { limitBody } from "./request-body.ts";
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
