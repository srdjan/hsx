// @light-fp adapter -- package entry point
/**
 * HSX Core - Minimal entry point for tree-shaking.
 *
 * Use this when you only need the low-level API (render, route, id)
 * without hsxComponent/hsxPage for smaller bundles.
 *
 * @example
 * ```tsx
 * import { render, route, id, Fragment } from "@srdjan/hsx/core";
 *
 * const routes = { todos: route("/todos") };
 * const ids = { list: id("todo-list") };
 *
 * function Page() {
 *   return (
 *     <html>
 *       <body>
 *         <button get={routes.todos.bind()} target={ids.list}>Load</button>
 *         <ul id="todo-list"></ul>
 *       </body>
 *     </html>
 *   );
 * }
 *
 * Deno.serve(() => render(<Page />));
 * ```
 *
 * @module
 */

// Attribute names, for tools that read props through onElement
export { HSX_ATTRIBUTES } from "./hsx-normalize.ts";
export { PREFETCH_SCRIPT_HASH } from "./prefetch-script.ts";

// Core rendering
export {
  escapeHtml,
  render,
  renderHtml,
  type RenderHtmlOptions,
  unsafeHtml,
} from "./render.ts";

// JSX utilities
export { Fragment, isUnsafeHtml } from "./jsx-runtime.ts";
export type {
  ComponentType,
  JsxProps,
  PageRenderable,
  Renderable,
  UnsafeHtml,
  VNode,
} from "./jsx-runtime.ts";

// Type-safe routing and IDs
export * from "./hsx-types.ts";

// SSE streaming
export {
  createSSEResponse,
  encodeSSEFrame,
  renderSSE,
  SSE_CLOSE_EVENT,
  type SSEFrame,
  type SSEOptions,
  type SSESource,
} from "./sse.ts";

// Loading state
export { Loading, type LoadingProps } from "./loading.ts";
