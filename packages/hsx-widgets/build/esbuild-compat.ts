// @light-fp adapter -- build script
import { denoPlugins } from "@luca/esbuild-deno-loader";
import type { Plugin } from "esbuild";

/**
 * Adapt the loader's bundled esbuild type to the workspace esbuild version.
 * The plugin runtime contract is compatible; only the dependency-owned types
 * differ until the loader publishes against the newer esbuild release.
 */
export function denoLoaderPlugins(
  options: Parameters<typeof denoPlugins>[0],
): ReadonlyArray<Plugin> {
  return denoPlugins(options) as unknown as ReadonlyArray<Plugin>;
}
