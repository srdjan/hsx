// @light-fp adapter -- serves MCP over HTTP
/**
 * createMcpHandler - mount an MCP endpoint into an existing Deno.serve.
 *
 * One Streamable HTTP endpoint accepts POST and returns JSON. It uses no
 * sessions. Modern clients send metadata with each request. Legacy clients
 * can call tools before initialize. GET returns 405.
 * Use `authorize` or `bearerToken` for transport access. The required tool
 * invoker controls access to each tool.
 *
 * SECURITY: tools mutate real application state. Do not mount the endpoint
 * on a publicly reachable server without `authorize` or `bearerToken`.
 *
 * @module mcp-handler
 */

import { HsxHttpError, limitBody } from "@srdjan/hsx/components";
import {
  isRecord,
  JSONRPC_INTERNAL_ERROR,
  JSONRPC_INVALID_REQUEST,
  JSONRPC_PARSE_ERROR,
  MCP_UNSUPPORTED_VERSION,
  parseMessage,
  rpcError,
} from "./jsonrpc.ts";
import { modernResponse, requestError } from "./modern.ts";
import { createProtocolContext, dispatch, reportFailure } from "./protocol.ts";
import type { McpHandler, McpHandlerOptions } from "./types.ts";
import {
  MODERN_VERSION,
  resolveProtocolVersion,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "./versions.ts";

/** A name that is not plain ASCII comes as `=?base64?...?=`. */
function decodeName(value: string | null): string | null {
  const encoded = /^=\?base64\?(.*)\?=$/.exec(value ?? "")?.[1];
  if (encoded === undefined) return value;
  try {
    const bytes = Uint8Array.fromBase64(encoded, {
      lastChunkHandling: "strict",
    });
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
      .decode(bytes);
  } catch {
    return null;
  }
}

function normalizeBasePath(path: string): string {
  const withLead = path.startsWith("/") ? path : `/${path}`;
  return withLead.length > 1 && withLead.endsWith("/")
    ? withLead.slice(0, -1)
    : withLead;
}

function json(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/** Constant-time string comparison (length mismatch short-circuits; that leak is benign). */
function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function makeAuthorizer(
  options: McpHandlerOptions,
): (req: Request) => boolean | Promise<boolean> {
  const hasBearerToken = Object.hasOwn(options, "bearerToken");
  if (options.authorize && hasBearerToken) {
    throw new Error("Provide either `authorize` or `bearerToken`, not both.");
  }
  if (options.authorize) return options.authorize;
  const token = options.bearerToken;
  if (!hasBearerToken) return () => true;
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("bearerToken must be a non-empty string.");
  }
  return (req) => {
    const header = req.headers.get("authorization") ?? "";
    const prefix = "Bearer ";
    return header.startsWith(prefix) &&
      timingSafeEqual(header.slice(prefix.length), token);
  };
}

/** Host names that a browser never resolves through an attacker's DNS. */
const LOOPBACK_HOST_RE =
  /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

/**
 * DNS-rebinding guard. A browser sends Origin with every POST, so it must be
 * allow-listed or equal the request origin. The request origin comes from the
 * Host header, which a rebound name controls, so equality counts only for a
 * loopback host or when the endpoint has its own authorization. MCP CLIs send
 * no Origin header and pass through.
 */
function originAllowed(
  req: Request,
  allowed: ReadonlySet<string>,
  hasAuthorization: boolean,
): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  if (allowed.has(origin)) return true;
  try {
    const target = new URL(req.url);
    return new URL(origin).origin === target.origin &&
      (hasAuthorization || LOOPBACK_HOST_RE.test(target.hostname));
  } catch {
    return false;
  }
}

/**
 * Create an MCP handler exposing agent-callable components as MCP tools.
 *
 * Mounts like the lens: `handle()` returns null when the request is not for
 * `basePath`, so it drops into an existing Deno.serve routing chain.
 */
export function createMcpHandler(options: McpHandlerOptions): McpHandler {
  const authorize = makeAuthorizer(options);
  const basePath = normalizeBasePath(options.basePath ?? "/mcp");
  const allowedOrigins = new Set(options.allowedOrigins ?? []);
  const hasAuthorization = options.authorize !== undefined ||
    options.bearerToken !== undefined;
  const maxBodyBytes = options.maxBodyBytes ?? 1_048_576;
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1) {
    throw new TypeError("maxBodyBytes must be a positive safe integer.");
  }
  const reportError = options.reportError ??
    ((cause: unknown) => console.error(cause));
  const ctx = createProtocolContext({ ...options, reportError });

  async function respond(req: Request, origin: string): Promise<Response> {
    let authorized: boolean;
    try {
      authorized = await authorize(req);
    } catch (cause) {
      reportFailure(reportError, cause);
      return json(
        rpcError(null, JSONRPC_INTERNAL_ERROR, "Internal error"),
        500,
      );
    }
    if (!authorized) {
      return new Response("Unauthorized", {
        status: 401,
        headers: { "www-authenticate": "Bearer" },
      });
    }
    if (!originAllowed(req, allowedOrigins, hasAuthorization)) {
      return new Response("Forbidden", { status: 403 });
    }
    if (req.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { allow: "POST" },
      });
    }

    const protocolVersion = resolveProtocolVersion(
      req.headers.get("mcp-protocol-version"),
    );
    let body: unknown;
    try {
      body = await limitBody(req, maxBodyBytes).json();
    } catch (cause) {
      if (protocolVersion.tag === "supported") {
        if (cause instanceof HsxHttpError) {
          return json(
            rpcError(null, JSONRPC_INVALID_REQUEST, cause.message),
            cause.status,
          );
        }
        return json(rpcError(null, JSONRPC_PARSE_ERROR, "Parse error"), 400);
      }
    }

    if (protocolVersion.tag === "unsupported") {
      const id = isRecord(body) ? body.id : null;
      return json(
        rpcError(
          typeof id === "string" || typeof id === "number" ? id : null,
          MCP_UNSUPPORTED_VERSION,
          "Unsupported MCP protocol version",
          {
            requested: protocolVersion.requested,
            supported: SUPPORTED_PROTOCOL_VERSIONS,
          },
        ),
        400,
      );
    }

    const message = parseMessage(body);
    switch (message.tag) {
      case "notification":
        // Per Streamable HTTP: bodies without an id get 202, no content.
        return new Response(null, { status: 202 });
      case "batch":
        return json(
          rpcError(
            null,
            JSONRPC_INVALID_REQUEST,
            "JSON-RPC batching is not supported",
          ),
          400,
        );
      case "invalid":
        return json(rpcError(null, message.code, message.message), 400);
      case "request": {
        const error = requestError(message, {
          version: req.headers.get("mcp-protocol-version"),
          method: req.headers.get("mcp-method"),
          name: decodeName(req.headers.get("mcp-name")),
        });
        if (error) return json(error, 400);
        const { id, method, params } = message;
        const reply = await dispatch(ctx, id, method, params, req, origin);
        if (protocolVersion.version !== MODERN_VERSION) return json(reply, 200);
        const response = modernResponse(ctx.serverInfo, method, reply);
        return json(response.body, response.status);
      }
    }
  }

  return {
    tools: ctx.tools,

    handle(req: Request): Promise<Response> | null {
      const { pathname, origin } = new URL(req.url);
      if (pathname !== basePath && pathname !== `${basePath}/`) return null;
      return respond(req, origin);
    },
  };
}
