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
 *   invokeTool: ({ args, component, sourceRequest }) =>
 *     component.handle(toRequest(component, args, sourceRequest)),
 * });
 *
 * // In an SSE route handler:
 * return agent.handleTurn({ turnId, message, history, sourceRequest: req });
 * ```
 *
 * @module
 */

export {
  type AppAgent,
  type AppAgentOptions,
  createAppAgent,
} from "./app-agent.ts";
export {
  type AgentRegistry,
  type AgentToolFailure,
  type AgentToolResolution,
  createAgentRegistry,
} from "./registry.ts";
export { toRequest } from "./request-build.ts";
export type {
  AgentComponent,
  AgentErrorReporter,
  AgentToolInvocation,
  AgentToolInvoker,
} from "./types.ts";
