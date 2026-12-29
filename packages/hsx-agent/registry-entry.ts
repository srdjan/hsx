// @light-fp adapter -- package entry point
/**
 * Validated tools from agent-callable components, without the agent loop.
 *
 * Use this entry point when another program, such as an MCP client, runs the
 * model. At run time it loads no chat or widget code.
 *
 * @module
 */

export type { ToolDefinition } from "@srdjan/hsx-widgets";
export {
  type AgentRegistry,
  type AgentToolFailure,
  type AgentToolResolution,
  createAgentRegistry,
} from "./registry.ts";
export { observeResponse, observeToolResponse } from "./observation.ts";
export { toRequest, type ToRequestOptions } from "./request-build.ts";
export type {
  AgentComponent,
  AgentErrorReporter,
  AgentToolInvocation,
  AgentToolInvoker,
} from "./types.ts";
