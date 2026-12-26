/**
 * Shared types for @srdjan/hsx-mcp.
 *
 * @module types
 */

import type {
  AgentComponent,
  AgentErrorReporter,
  AgentToolInvoker,
} from "@srdjan/hsx-agent";
import type { ToolDefinition } from "@srdjan/hsx-widgets";

/** Options for creating an MCP handler. */
export type McpHandlerOptions = {
  /** Components to expose. Only those with an `.agent` descriptor become MCP tools. */
  readonly components: ReadonlyArray<AgentComponent>;
  /** Non-bypassable application-owned authorization and execution boundary. */
  readonly invokeTool: AgentToolInvoker;
  /** Private failure sink. Defaults to no reporting. */
  readonly reportError?: AgentErrorReporter;
  /** Mount path for the single MCP endpoint. Default: "/mcp". */
  readonly basePath?: string;
  /** serverInfo.name in the initialize result. Default: "hsx-mcp". */
  readonly serverName?: string;
  /** serverInfo.version in initialize. Defaults to this package's manifest version. */
  readonly serverVersion?: string;
  /** Optional `instructions` string returned from initialize. */
  readonly instructions?: string;
  /** Largest accepted request body in bytes. Default: 1 MiB. */
  readonly maxBodyBytes?: number;
  /** Max characters of result HTML returned per tool call. Default: 4096. */
  readonly observationCap?: number;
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
  handle(req: Request): Promise<Response> | null;
};
