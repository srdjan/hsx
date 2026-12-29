/**
 * MCP protocol dispatch - the methods hsx-mcp answers, free of HTTP concerns.
 *
 * Modern clients can use server/discover. Legacy clients can use initialize
 * and ping. Both can list and call tools and read the optional manifest.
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
import { isModern } from "./modern.ts";
import {
  LEGACY_VERSIONS,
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
  readonly serverInfo: { readonly name: string; readonly version: string };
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
    serverInfo: {
      name: options.serverName ?? "hsx-mcp",
      version: options.serverVersion ?? MCP_SERVER_VERSION,
    },
    instructions: options.instructions,
    manifest: options.manifest,
  };
}

// =============================================================================
// Dispatch
// =============================================================================

const MANIFEST_URI = "hsx://manifest";

const describeServer = (ctx: ProtocolContext): Record<string, unknown> => {
  const capabilities = ctx.manifest
    ? { tools: {}, resources: {} }
    : { tools: {} };
  return ctx.instructions
    ? { capabilities: capabilities, instructions: ctx.instructions }
    : { capabilities: capabilities };
};

/** Answer one JSON-RPC request with a JSON-RPC response envelope. */
export async function dispatch(
  ctx: ProtocolContext,
  id: JsonRpcId,
  method: string,
  params: Record<string, unknown>,
  sourceRequest: Request,
): Promise<Record<string, unknown>> {
  const modern = isModern(params);
  if (!modern && method === "ping") return rpcOk(id, {});
  if (!modern && method === "initialize") {
    const known = LEGACY_VERSIONS.find((version) =>
      version === params.protocolVersion
    );
    return rpcOk(id, {
      ...describeServer(ctx),
      protocolVersion: known ?? LEGACY_VERSIONS[0],
      serverInfo: ctx.serverInfo,
    });
  }
  if (method === "server/discover") {
    return rpcOk(id, {
      ...describeServer(ctx),
      supportedVersions: SUPPORTED_PROTOCOL_VERSIONS,
    });
  }
  switch (method) {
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
