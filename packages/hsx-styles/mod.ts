// @light-fp adapter -- package entry point
/**
 * HSX Default Styles - Optional stylesheet for HSX applications.
 *
 * Provides a single bundled stylesheet built from a vendored Auras foundation
 * plus an HSX brand layer.
 *
 * @example
 * ```tsx
 * import { hsxStyles, HSX_STYLES_PATH } from "@srdjan/hsx-styles";
 *
 * // Serve the stylesheet
 * if (url.pathname === HSX_STYLES_PATH) {
 *   return new Response(hsxStyles, {
 *     headers: { "content-type": "text/css; charset=utf-8" }
 *   });
 * }
 *
 * // In JSX <head>
 * <link rel="stylesheet" href={HSX_STYLES_PATH} />
 *
 * // Optional: override Auras tokens
 * <style>{`:root { --primary: #10b981; --bg: #f0fdf4; }`}</style>
 *
 * // Optional: force dark mode for a page
 * <html data-theme="dark">
 * ```
 *
 * @module
 */

import aurasElements from "./vendor/auras-elements.css" with { type: "text" };
import hsxBrand from "./hsx-brand.css" with { type: "text" };

/** Default path for serving HSX styles */
export const HSX_STYLES_PATH: string = "/static/hsx.css";

/** Bundled default stylesheet: vendored Auras Elements + HSX brand layer */
export const hsxStyles: string = [
  aurasElements.trimEnd(),
  hsxBrand.trimEnd(),
].join("\n\n");
