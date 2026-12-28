// @light-fp adapter -- package entry point
/**
 * HSX Lens - opt-in hypermedia contract manifest and local workbench.
 *
 * @example
 * ```tsx
 * import { createHsxLens } from "@srdjan/hsx-lens";
 *
 * const lens = createHsxLens({
 *   appName: "Todos",
 *   pages: [{ name: "Home", path: "/", render: () => <Page.Component /> }],
 *   components: todoComponents,
 * });
 *
 * Deno.serve((req) => {
 *   const lensResponse = lens.handle(req);
 *   if (lensResponse) return lensResponse;
 *   return new Response("Not found", { status: 404 });
 * });
 * ```
 *
 * @module
 */

import {
  buildHsxManifest,
  type HsxManifest,
  type HsxManifestOptions,
} from "./manifest.ts";
import {
  findSuppressedStatusSwaps as findSuppressedStatusSwapsInManifest,
  type HsxEventInspectableComponent,
  type HsxEventTrace,
  type HsxSuppressedStatusSwap,
  traceHsxEvent as traceHsxEventInManifest,
} from "./analysis.ts";

/**
 * Build a static HSX hypermedia manifest from explicit samples.
 *
 * Page samples are rendered so HSX Lens can inspect author-time HSX attributes.
 * Component handlers are not called.
 */
export const createHsxManifest = (options: HsxManifestOptions): HsxManifest =>
  buildHsxManifest(options, new Date().toISOString());

export {
  type HsxInteraction,
  type HsxLensComponent,
  type HsxLensWidget,
  type HsxManifest,
  type HsxManifestComponent,
  type HsxManifestOptions,
  type HsxManifestPage,
  type HsxManifestWidget,
  type HsxPageSample,
  type HsxTarget,
  type HsxWarning,
} from "./manifest.ts";

export {
  createHsxLens,
  type HsxLens,
  type HsxLensOptions,
} from "./workbench.tsx";

export type { Fail, Ok, Result } from "@srdjan/hsx/regions";

export {
  compareHsxActions,
  type HsxActionComparison,
  type HsxActionField,
  type HsxActionIssue,
  type HsxActionOptions,
  type HsxActionSample,
} from "./actions.ts";

export {
  type HsxResponseOptions,
  type HsxResponseTrace,
  type HsxResponseWarning,
  type HsxResponseWrite,
  type HsxStatusTrace,
  type HsxSwapError,
  type HsxSwapSample,
  type HsxSwapTrace,
  type HsxSwapWarning,
  traceHsxResponse,
  traceHsxSwap,
} from "./swap.ts";

/**
 * Find `statusSwap` entries whose exact key is listed in `noSwap` (defaulting
 * to `DEFAULT_NO_SWAP`).
 */
export const findSuppressedStatusSwaps = (
  manifest: HsxManifest,
  noSwap?: readonly (number | string)[],
): readonly HsxSuppressedStatusSwap[] =>
  findSuppressedStatusSwapsInManifest(manifest, noSwap);

/**
 * Trace a client-bus event across a manifest's interactions and optional
 * component `.events` descriptors.
 */
export const traceHsxEvent = (
  eventName: string,
  manifest: HsxManifest,
  components?: readonly HsxEventInspectableComponent[],
): HsxEventTrace => traceHsxEventInManifest(eventName, manifest, components);

export {
  findAgentSchemaMismatches,
  findShadowedBindings,
  findShadowedRoutes,
  type HsxAgentInspectableComponent,
  type HsxAgentSchemaMismatch,
  type HsxEventInspectableComponent,
  type HsxEventTrace,
  type HsxRoutableComponent,
  type HsxRouteInspectableComponent,
  type HsxShadowedBinding,
  type HsxShadowedRoute,
  type HsxSuppressedStatusSwap,
} from "./analysis.ts";
