import packageManifest from "./deno.json" with { type: "json" };

/** Only these revisions use the initialize handshake. */
export const LEGACY_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
] as const;

export const MODERN_VERSION = "2026-07-28";
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = [
  MODERN_VERSION,
  ...LEGACY_VERSIONS,
];

/** Streamable HTTP default when MCP-Protocol-Version is absent. */
export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

/** Default serverInfo.version, sourced from the published package manifest. */
export const MCP_SERVER_VERSION = packageManifest.version;

export type ProtocolVersionResolution =
  | { readonly tag: "supported"; readonly version: string }
  | { readonly tag: "unsupported"; readonly requested: string };

export function resolveProtocolVersion(
  header: string | null,
): ProtocolVersionResolution {
  const requested = header ?? DEFAULT_PROTOCOL_VERSION;
  return SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
    ? { tag: "supported", version: requested }
    : { tag: "unsupported", requested };
}
