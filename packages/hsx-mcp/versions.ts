import packageManifest from "./deno.json" with { type: "json" };

/** MCP protocol revisions implemented by this package, newest first. */
export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
] as const;

/** Streamable HTTP default when MCP-Protocol-Version is absent. */
export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

/** Default serverInfo.version, sourced from the published package manifest. */
export const MCP_SERVER_VERSION = packageManifest.version;

export type ProtocolVersionResolution =
  | { readonly tag: "supported"; readonly version: string }
  | { readonly tag: "unsupported"; readonly requested: string };

export function isSupportedProtocolVersion(version: string): boolean {
  return SUPPORTED_PROTOCOL_VERSIONS.some((supported) => supported === version);
}

export function resolveProtocolVersion(
  header: string | null,
): ProtocolVersionResolution {
  const requested = header ?? DEFAULT_PROTOCOL_VERSION;
  return isSupportedProtocolVersion(requested)
    ? { tag: "supported", version: requested }
    : { tag: "unsupported", requested };
}
