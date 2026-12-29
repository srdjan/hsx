/**
 * MCP revision 2026-07-28. It has no handshake: each request brings its version
 * and the client capabilities, and HTTP headers repeat a part of the body.
 *
 * @module modern
 */

import {
  isRecord,
  JSONRPC_INVALID_PARAMS,
  JSONRPC_INVALID_REQUEST,
  JSONRPC_METHOD_NOT_FOUND,
  MCP_HEADER_MISMATCH,
  MCP_RESOURCE_NOT_FOUND,
  type ParsedMessage,
  rpcError,
} from "./jsonrpc.ts";
import { MODERN_VERSION } from "./versions.ts";

const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities";

/** The headers that repeat a part of the body. */
export type RepeatedHeaders = {
  readonly version: string | null;
  readonly method: string | null;
  readonly name: string | null;
};

const metaOf = (
  params: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  isRecord(params._meta) ? params._meta : {};

/** Whether the body declares this revision. */
export const isModern = (params: Readonly<Record<string, unknown>>): boolean =>
  metaOf(params)[VERSION_KEY] === MODERN_VERSION;

const nameMatches = (
  method: string,
  params: Readonly<Record<string, unknown>>,
  name: string | null,
): boolean => {
  if (method === "tools/call") return name !== null && name === params.name;
  if (method === "resources/read") return name !== null && name === params.uri;
  return true;
};

/**
 * The error of a request that must not run, or null. A proxy can decide on the
 * headers, so a difference from the body is an error in each revision.
 */
export const requestError = (
  message: Extract<ParsedMessage, { readonly tag: "request" }>,
  headers: RepeatedHeaders,
): Readonly<Record<string, unknown>> | null => {
  const params = message.params;
  const mismatch = rpcError(
    message.id,
    MCP_HEADER_MISMATCH,
    "MCP-Protocol-Version, Mcp-Method, and Mcp-Name must match the body",
  );
  if (headers.version !== MODERN_VERSION) {
    return isModern(params) ? mismatch : null;
  }
  if (typeof message.id !== "string" && !Number.isInteger(message.id)) {
    return rpcError(null, JSONRPC_INVALID_REQUEST, "Invalid request ID");
  }
  const meta = metaOf(params);
  if (
    typeof meta[VERSION_KEY] !== "string" || !isRecord(meta[CAPABILITIES_KEY])
  ) {
    return rpcError(
      message.id,
      JSONRPC_INVALID_PARAMS,
      "Invalid request metadata",
    );
  }
  return isModern(params) && headers.method === message.method &&
      nameMatches(message.method, params, headers.name)
    ? null
    : mismatch;
};

/** The HTTP answer for a reply. A tool result gets no permission to cache. */
export const modernResponse = (
  serverInfo: Readonly<Record<string, unknown>>,
  method: string,
  reply: Readonly<Record<string, unknown>>,
): {
  readonly status: number;
  readonly body: Readonly<Record<string, unknown>>;
} => {
  const error = reply.error;
  if (isRecord(error)) {
    return {
      status: error.code === JSONRPC_METHOD_NOT_FOUND ? 404 : 200,
      body: error.code === MCP_RESOURCE_NOT_FOUND
        ? { ...reply, error: { ...error, code: JSONRPC_INVALID_PARAMS } }
        : reply,
    };
  }
  const value = isRecord(reply.result) ? reply.result : {};
  const complete = {
    ...value,
    resultType: "complete",
    _meta: {
      ...metaOf(value),
      "io.modelcontextprotocol/serverInfo": serverInfo,
    },
  };
  return {
    status: 200,
    body: {
      ...reply,
      result: method === "tools/call"
        ? complete
        : { ...complete, ttlMs: 60_000, cacheScope: "private" },
    },
  };
};
