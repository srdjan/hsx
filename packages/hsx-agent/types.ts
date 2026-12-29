/**
 * Shared types for @srdjan/hsx-agent.
 *
 * @module types
 */

import type { AgentDescriptor, HttpMethod } from "@srdjan/hsx";

/**
 * The structural subset of an HsxComponent that the agent runner needs.
 *
 * Any concrete `hsxComponent(...)` satisfies this: `bind` uses method syntax
 * (bivariant), so its concrete parameter type is assignable here without
 * resorting to `any`. The agent only ever reads `agent`, `path`, `methods`,
 * `bind`, and `handle`.
 */
export type AgentComponent = {
  readonly path: string;
  readonly methods: readonly HttpMethod[];
  readonly agent?: AgentDescriptor;
  bind(params: Record<string, string | number>): { readonly path: string };
  readonly handle: (req: Request) => Promise<Response>;
};

/** An authorized request to invoke one validated agent tool. */
export type AgentToolInvocation = {
  readonly args: Readonly<Record<string, unknown>>;
  readonly component: AgentComponent;
  readonly sourceRequest: Request;
  readonly signal?: AbortSignal;
};

/** Application-owned authorization and execution boundary for agent tools. */
export type AgentToolInvoker = (
  invocation: AgentToolInvocation,
) => Promise<Response>;

/** Optional private sink for raw operational failures. */
export type AgentErrorReporter = (
  cause: unknown,
) => void | Promise<void>;
