/**
 * Shared types for @srdjan/hsx-mcp.
 *
 * @module types
 */

import type { HttpMethod } from "@srdjan/hsx";
import type {
  AgentComponent,
  AgentErrorReporter,
  AgentToolInvoker,
  ToolDefinition,
} from "@srdjan/hsx-agent/registry";

/** Optional MCP tool behavior hints returned for `tools/list`. */
export type McpToolAnnotations = {
  readonly title?: string;
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint?: boolean;
};

/** Tool metadata passed to `McpHandlerOptions.toolAnnotations`. */
export type McpToolAnnotationContext = {
  readonly name: string;
  readonly method: HttpMethod;
  readonly path: string;
};

/** Options for creating an MCP handler. */
export type McpHandlerOptions = {
  /** Components to expose. Only those with an `.agent` descriptor become MCP tools. */
  readonly components: ReadonlyArray<AgentComponent>;
  /** Non-bypassable application-owned authorization and execution boundary. */
  readonly invokeTool: AgentToolInvoker;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: AgentErrorReporter;
  /** Mount path for the single MCP endpoint. Default: "/mcp". */
  readonly basePath?: string;
  /** Server name in modern results and legacy initialize. Default: "hsx-mcp". */
  readonly serverName?: string;
  /** Server version. Defaults to this package's manifest version. */
  readonly serverVersion?: string;
  /** Optional instructions for server/discover and legacy initialize. */
  readonly instructions?: string;
  /** Largest accepted request body in bytes. Default: 1 MiB. */
  readonly maxBodyBytes?: number;
  /** Max characters of HTML in the default model text. Default: 4096. */
  readonly observationCap?: number;
  /** Format the model text. With `agentView`, this gets only the selected HTML. */
  readonly observe?: (status: number, html: string) => string;
  /** Public CSS for the shared MCP Apps document. Never include user data. */
  readonly viewStyles?: string;
  /**
   * Optional per-tool annotations attached in `tools/list`. Default: omitted
   * (zero annotations emitted across all HTTP methods).
   *
   * SECURITY: MCP clients (e.g. Claude Code) may auto-retry or parallelize
   * tools marked `idempotentHint` or `readOnlyHint`. Only set hints that your
   * handler genuinely upholds for every valid input.
   */
  readonly toolAnnotations?: (
    tool: McpToolAnnotationContext,
  ) => McpToolAnnotations | undefined;
  /**
   * Opt-in request authorization. Runs before any protocol handling.
   *
   * SECURITY: tools mutate real application state. Mounting the endpoint on
   * a publicly reachable server without `authorize` (or `bearerToken`) is
   * unsafe. Mutually exclusive with `bearerToken`.
   */
  readonly authorize?: (req: Request) => boolean | Promise<boolean>;
  /**
   * Convenience authorization: require `Authorization: Bearer <token>`
   * (constant-time compare). Mutually exclusive with `authorize`.
   */
  readonly bearerToken?: string;
  /**
   * Extra allowed values for the Origin header (DNS-rebinding guard).
   * Requests without an Origin header always pass. A same-host origin passes on
   * a loopback host, or on any host when `authorize` or `bearerToken` is set.
   */
  readonly allowedOrigins?: ReadonlyArray<string>;
  /**
   * JSON-serializable manifest exposed as MCP resource `hsx://manifest`
   * (pass `createHsxManifest()` output from @srdjan/hsx-lens).
   */
  readonly manifest?: Readonly<Record<string, unknown>>;
};

/** The MCP handler interface - mounts into Deno.serve like the lens does. */
export type McpHandler = {
  /** Tool definitions derived from the shared agent registry. */
  readonly tools: ReadonlyArray<ToolDefinition>;
  /** Returns null when the request is not for basePath; otherwise a Response. */
  readonly handle: (req: Request) => Promise<Response> | null;
};
