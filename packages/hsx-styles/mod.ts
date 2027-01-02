// @light-fp adapter -- package entry point
/**
 * HSX Default Styles - Optional stylesheet for HSX applications.
 *
 * One stylesheet: the vendored Semantik kit with its dark theme, and the four
 * tokens that the other HSX packages read.
 *
 * @example
 * ```tsx
 * import { createAssetHandler } from "@srdjan/hsx/assets";
 * import { HSX_STYLES_HREF, HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";
 *
 * // Create once at startup, then call per request
 * const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });
 * serveAssets(req);
 *
 * // In JSX <head>
 * <link rel="stylesheet" href={HSX_STYLES_HREF} />
 *
 * // Optional: set the brand color of both themes
 * <style>{`:root { --brand: #0f766e; }`}</style>
 *
 * // Optional: force dark mode for a page, or for a part of it
 * <html data-theme="dark">
 * ```
 *
 * @module
 */

import kit from "./vendor/semantik.css" with { type: "text" };
import darkTheme from "./vendor/semantik-dark.css" with { type: "text" };
import packageTokens from "./package-tokens.css" with { type: "text" };

/** Default path for serving HSX styles */
export const HSX_STYLES_PATH: string = "/static/hsx.css";

/** Use this versioned address in the stylesheet link. */
export const HSX_STYLES_HREF: string = `${HSX_STYLES_PATH}?v=8eb0123e806cd975`;

/** Bundled default stylesheet: Semantik, its dark theme, and package tokens */
export const hsxStyles: string = [
  kit,
  // The kit makes a page without `data-theme` dark. HSX lets it follow the device.
  darkTheme.replaceAll(
    "[data-theme=auto]",
    ":is([data-theme=auto],:root:not([data-theme]))",
  ),
  packageTokens,
].join("\n");
