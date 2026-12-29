// @light-fp adapter -- package entry point
/**
 * HSX Default Styles - Optional stylesheet for HSX applications.
 *
 * One stylesheet: the vendored Semantik kit with its dark theme, and the four
 * tokens that the other HSX packages read.
 *
 * @example
 * ```tsx
 * import { serveAssets } from "@srdjan/hsx/assets";
 * import { HSX_STYLES_HREF, HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";
 *
 * // Serve the stylesheet
 * serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles });
 *
 * // In JSX <head>
 * <link rel="stylesheet" href={HSX_STYLES_HREF} />
 *
 * // Optional: set the brand color
 * <style>{`:root { --brand-primary-1: #0f766e; }`}</style>
 *
 * // Optional: force dark mode for a page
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
export const HSX_STYLES_HREF: string = `${HSX_STYLES_PATH}?v=536d3ed39d95fcd6`;

/** The kit theme applies to each page. Limit it to the given root selector. */
const darkThemeFor = (root: string): string =>
  darkTheme.replaceAll(":root", root);

/** Bundled default stylesheet: Semantik, its dark theme, and package tokens */
export const hsxStyles: string = [
  kit,
  darkThemeFor(':root[data-theme="dark"]'),
  `@media (prefers-color-scheme: dark) {
${darkThemeFor(":root:not([data-theme])")}}`,
  packageTokens,
].join("\n");
