// @light-fp adapter -- package entry point
/**
 * HSX MCP - serve your HSX application as an MCP server.
 *
 * Mounts a Model Context Protocol endpoint (Streamable HTTP) into the app's
 * existing `Deno.serve`, exposing agent-callable `hsxComponent`s as MCP tools.
 * External MCP clients (Claude Code, Claude Desktop, ...) discover the tools
 * and drive the app's real endpoints. With `agentView`, only the selected HTML
 * goes to the model and the MCP Apps view.
 *
 * SECURITY: tools mutate real application state. Do not mount the endpoint
 * on a publicly reachable server without `authorize` or `bearerToken`.
 *
 * @example
 * ```ts
 * import { createMcpHandler } from "@srdjan/hsx-mcp";
 * import { toRequest } from "@srdjan/hsx-agent/registry";
 *
 * const mcp = createMcpHandler({
 *   components: todoComponents,
 *   invokeTool: ({ args, component, sourceRequest, signal }) =>
 *     component.handle(toRequest(component, args, sourceRequest, { signal })),
 * });
 *
 * Deno.serve((req) => {
 *   const mcpResponse = mcp.handle(req);
 *   if (mcpResponse) return mcpResponse;
 *   // ... the app's own routes
 *   return new Response("Not found", { status: 404 });
 * });
 *
 * // Connect: claude mcp add --transport http my-app http://localhost:8000/mcp
 * ```
 *
 * @module
 */

export { createMcpHandler } from "./mcp-handler.ts";
export type {
  McpHandler,
  McpHandlerOptions,
  McpToolAnnotationContext,
  McpToolAnnotations,
} from "./types.ts";
