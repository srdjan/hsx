// @light-fp adapter -- package entry point
/**
 * HSX Routes - Pure, renderer-free route templates and branded element IDs.
 *
 * Use this subpath in hexagonal domain or application layers that must stay
 * independent of the SSR renderer, JSX runtime, and HTTP handlers.
 *
 * @example
 * ```ts
 * import { id, route } from "@srdjan/hsx/routes";
 *
 * export const routes = {
 *   post: route("/posts/:slug"),
 * };
 * export const ids = {
 *   content: id("content-area"),
 * };
 * ```
 *
 * @module
 */

export {
  type BoundRoute,
  type BuildParamsFromPath,
  type Id,
  id,
  idName,
  type MatchedParamsFromPath,
  type Route,
  route,
  type Urlish,
} from "./hsx-types.ts";
