// @light-fp adapter -- package entry point
/**
 * HSX Agent - make your HSX application agent-operable.
 *
 * Every `hsxComponent` that declares `describe` + `input` becomes an AI tool
 * from the same definition that serves humans over HTMX. An app agent drives
 * those real endpoints in a multi-turn loop and streams the resulting HTML -
 * the exact fragments a user would see - back to the browser over SSE.
 *
 * @example
 * ```ts
 * import { createAppAgent, toRequest } from "@srdjan/hsx-agent";
 * import { claudeProvider } from "@srdjan/hsx-genui/claude";
 *
 * const agent = createAppAgent({
 *   components: [AddTodo, ToggleTodo, ClearDone],
 *   provider: claudeProvider({ model: "claude-sonnet-4-6" }),
 *   invokeTool: ({ args, component, sourceRequest, signal }) =>
 *     component.handle(toRequest(component, args, sourceRequest, { signal })),
 * });
 *
 * // In an SSE route handler:
 * return agent.handleTurn({ turnId, message, history, sourceRequest: req });
 * ```
 *
 * @module
 */

import {
  type AppAgent,
  type AppAgentOptions,
  buildAppAgent,
} from "./app-agent.ts";

/** Create an agent that operates the application through its components. */
export const createAppAgent = (options: AppAgentOptions): AppAgent =>
  buildAppAgent({
    ...options,
    reportError: options.reportError ?? ((cause) => console.error(cause)),
  });

export type { AppAgent, AppAgentOptions };
export * from "./registry-entry.ts";
