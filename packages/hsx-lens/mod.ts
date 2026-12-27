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

export {
  findAgentSchemaMismatches,
  findShadowedBindings,
  findShadowedRoutes,
  type HsxAgentInspectableComponent,
  type HsxAgentSchemaMismatch,
  type HsxRoutableComponent,
  type HsxRouteInspectableComponent,
  type HsxShadowedBinding,
  type HsxShadowedRoute,
} from "./analysis.ts";
