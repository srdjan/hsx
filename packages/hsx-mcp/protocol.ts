/**
 * MCP protocol dispatch - the methods hsx-mcp answers, free of HTTP concerns.
 *
 * Implements the request/response subset an MCP client needs to discover and
 * call tools: initialize, ping, tools/list, tools/call, and (when a manifest
 * is configured) resources/list + resources/read. Everything else is gated
 * behind capabilities this server does not declare, so a conforming client
 * never asks for it; unknown methods get -32601.
 *
 * Tool calls cross an application-owned invoker that authorizes and executes
 * validated arguments. The rendered HTML comes back as the tool result, so
 * the agent observes the same hypermedia a human sees.
 *
 * @module protocol
 */

import {
  type AgentComponent,
  type AgentErrorReporter,
  type AgentRegistry,
  type AgentToolInvoker,
  createAgentRegistry,
  observeResponse,
  type ToolDefinition,
} from "@srdjan/hsx-agent/registry";
import {
  isRecord,
  JSONRPC_INVALID_PARAMS,
  JSONRPC_METHOD_NOT_FOUND,
  type JsonRpcId,
  MCP_RESOURCE_NOT_FOUND,
  rpcError,
  rpcOk,
} from "./jsonrpc.ts";
import {
  isSupportedProtocolVersion,
  MCP_SERVER_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "./versions.ts";
import type { McpToolAnnotationContext, McpToolAnnotations } from "./types.ts";

// =============================================================================
// Context
// =============================================================================

/** Inputs the dispatcher needs; resolved once at handler creation. */
export type ProtocolOptions = {
  readonly components: ReadonlyArray<AgentComponent>;
  readonly invokeTool: AgentToolInvoker;
  readonly reportError: AgentErrorReporter;
  readonly observationCap?: number;
  readonly observe?: (status: number, html: string) => string;
  readonly toolAnnotations?: (
    tool: McpToolAnnotationContext,
  ) => McpToolAnnotations | undefined;
  readonly serverName?: string;
  readonly serverVersion?: string;
  readonly instructions?: string;
  readonly manifest?: Readonly<Record<string, unknown>>;
};

/** Resolved dispatch context. */
export type ProtocolContext = {
  readonly tools: ReadonlyArray<ToolDefinition>;
  readonly listedTools: readonly Record<string, unknown>[];
  readonly registry: AgentRegistry;
  readonly invokeTool: AgentToolInvoker;
  readonly reportError: AgentErrorReporter;
  readonly observationCap: number;
  readonly observe?: (status: number, html: string) => string;
  readonly serverName: string;
  readonly serverVersion: string;
  readonly instructions?: string;
  readonly manifest?: Readonly<Record<string, unknown>>;
};

const ANNOTATION_KEYS = [
  "title",
  "readOnlyHint",
  "destructiveHint",
  "idempotentHint",
  "openWorldHint",
] as const;

function pickAnnotations(
  raw: McpToolAnnotations | undefined,
): McpToolAnnotations | undefined {
  if (!raw) return undefined;
  const defined = Object.fromEntries(
    ANNOTATION_KEYS
      .filter((key) => raw[key] !== undefined)
      .map((key) => [key, raw[key]]),
  );
  return Object.keys(defined).length > 0 ? defined : undefined;
}

function buildListedTools(
  components: readonly AgentComponent[],
  tools: readonly ToolDefinition[],
  toolAnnotations:
    | ((tool: McpToolAnnotationContext) => McpToolAnnotations | undefined)
    | undefined,
): readonly Record<string, unknown>[] {
  return Object.freeze(
    tools.map((tool) => {
      const base = {
        name: tool.name,
        description: tool.description,
        inputSchema: tool.parameters,
      };
      const component = toolAnnotations
        ? components.find((candidate) => candidate.agent?.name === tool.name)
        : undefined;
      const annotations = component?.agent && toolAnnotations
        ? pickAnnotations(
          toolAnnotations({
            name: tool.name,
            method: component.agent.method,
            path: component.path,
          }),
        )
        : undefined;
      return Object.freeze(
        annotations
          ? { ...base, annotations: Object.freeze(annotations) }
          : base,
      );
    }),
  );
}

/** Resolve options into a dispatch context (derives tools, applies defaults). */
export function createProtocolContext(
  options: ProtocolOptions,
): ProtocolContext {
  const registry = createAgentRegistry(options.components);
  const listedTools = buildListedTools(
    options.components,
    registry.tools,
    options.toolAnnotations,
  );
  return {
    tools: registry.tools,
    listedTools: listedTools,
    registry: registry,
    invokeTool: options.invokeTool,
    reportError: options.reportError,
    observationCap: options.observationCap ?? 4096,
    observe: options.observe,
    serverName: options.serverName ?? "hsx-mcp",
    serverVersion: options.serverVersion ?? MCP_SERVER_VERSION,
    instructions: options.instructions,
    manifest: options.manifest,
  };
}

// =============================================================================
// Dispatch
// =============================================================================

const MANIFEST_URI = "hsx://manifest";

/** Answer one JSON-RPC request with a JSON-RPC response envelope. */
export async function dispatch(
  ctx: ProtocolContext,
  id: JsonRpcId,
  method: string,
  params: Record<string, unknown>,
  sourceRequest: Request,
): Promise<Record<string, unknown>> {
  switch (method) {
    case "initialize":
      return rpcOk(id, initializeResult(ctx, params));
    case "ping":
      return rpcOk(id, {});
    case "tools/list":
      return rpcOk(id, { tools: ctx.listedTools });
    case "tools/call":
      return await callTool(ctx, id, params, sourceRequest);
    case "resources/list":
      return rpcOk(id, { resources: listResources(ctx) });
    case "resources/read":
      return readResource(ctx, id, params);
    default:
      return rpcError(
        id,
        JSONRPC_METHOD_NOT_FOUND,
        `Method not found: ${method}`,
      );
  }
}

function initializeResult(
  ctx: ProtocolContext,
  params: Record<string, unknown>,
): Record<string, unknown> {
  const requested = typeof params.protocolVersion === "string"
    ? params.protocolVersion
    : "";
  const protocolVersion = isSupportedProtocolVersion(requested)
    ? requested
    : SUPPORTED_PROTOCOL_VERSIONS[0];

  const capabilities: Record<string, unknown> = { tools: {} };
  if (ctx.manifest) capabilities.resources = {};

  const result: Record<string, unknown> = {
    protocolVersion: protocolVersion,
    capabilities: capabilities,
    serverInfo: { name: ctx.serverName, version: ctx.serverVersion },
  };
  if (ctx.instructions) result.instructions = ctx.instructions;
  return result;
}

/** The text the model sees: status line plus the (capped) rendered HTML. Mirrors app-agent. */
function projectObservation(status: number, html: string, cap: number): string {
  // A cut inside a surrogate pair would leave half of an emoji.
  const end = (html.codePointAt(cap - 1) ?? 0) > 0xffff ? cap - 1 : cap;
  const trimmed = html.length > cap
    ? `${html.slice(0, end)}\n...[truncated]`
    : html;
  return `HTTP ${status}\n${trimmed}`;
}

async function callTool(
  ctx: ProtocolContext,
  id: JsonRpcId,
  params: Record<string, unknown>,
  sourceRequest: Request,
): Promise<Record<string, unknown>> {
  const name = params.name;
  if (typeof name !== "string") {
    return rpcError(
      id,
      JSONRPC_INVALID_PARAMS,
      "tools/call requires a string `name`",
    );
  }
  const args = params.arguments;
  if (args !== undefined && !isRecord(args)) {
    return rpcError(
      id,
      JSONRPC_INVALID_PARAMS,
      "tools/call `arguments` must be an object",
    );
  }
  const resolution = ctx.registry.resolve(name, args ?? {});
  if (resolution.tag === "unknown_tool") {
    return rpcError(id, JSONRPC_INVALID_PARAMS, "Unknown tool");
  }
  if (resolution.tag === "invalid_arguments") {
    return rpcOk(id, {
      content: [{ type: "text", text: "Tool arguments are invalid." }],
      isError: true,
    });
  }

  try {
    const response = await ctx.invokeTool({
      args: resolution.args,
      component: resolution.component,
      sourceRequest,
      signal: sourceRequest.signal,
    });
    const html = await response.text();
    const result: Record<string, unknown> = {
      content: [{
        type: "text",
        text: observeResponse(
          response.status,
          html,
          ctx.observe ??
            ((status, safe) =>
              projectObservation(status, safe, ctx.observationCap)),
        ),
      }],
    };
    // Execution failures the model should observe and recover from carry
    // isError rather than a JSON-RPC error (the call itself was well-formed).
    if (response.status >= 400) result.isError = true;
    return rpcOk(id, result);
  } catch (error) {
    reportFailure(ctx.reportError, error);
    return rpcOk(id, {
      content: [{ type: "text", text: "Tool call failed." }],
      isError: true,
    });
  }
}

/** A reporter that throws or rejects cannot change the public behavior. */
export function reportFailure(
  reporter: AgentErrorReporter,
  cause: unknown,
): void {
  void Promise.try(() => reporter(cause)).catch(() => {});
}

function listResources(ctx: ProtocolContext): Array<Record<string, unknown>> {
  if (!ctx.manifest) return [];
  return [{
    uri: MANIFEST_URI,
    name: "HSX hypermedia manifest",
    description:
      "Pages, components, agent tools, interactions, and targets of this app.",
    mimeType: "application/json",
  }];
}

function readResource(
  ctx: ProtocolContext,
  id: JsonRpcId,
  params: Record<string, unknown>,
): Record<string, unknown> {
  const uri = params.uri;
  if (typeof uri !== "string") {
    return rpcError(
      id,
      JSONRPC_INVALID_PARAMS,
      "resources/read requires a string `uri`",
    );
  }
  if (!ctx.manifest || uri !== MANIFEST_URI) {
    return rpcError(id, MCP_RESOURCE_NOT_FOUND, "Resource not found", { uri });
  }
  return rpcOk(id, {
    contents: [{
      uri: MANIFEST_URI,
      mimeType: "application/json",
      text: JSON.stringify(ctx.manifest),
    }],
  });
}
