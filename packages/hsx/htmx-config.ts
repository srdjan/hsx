/**
 * HtmxConfig - the `<meta name="htmx-config">` tag HTMX 4 reads at startup.
 *
 * Like HsxBus, this renders ONLY a meta tag, never the script. Body injection
 * stays the single owner of `<script src="/static/htmx.js">`.
 *
 * hsxPage adds a default HtmxConfig to `<head>` when the page carries none, so
 * most pages never mention it. Mount it yourself, once in `<head>`, to change
 * the defaults.
 *
 * @example
 * ```tsx
 * <head>
 *   <title>App</title>
 *   <HtmxConfig transitions history={false} />
 * </head>
 * ```
 *
 * @module
 */

import { jsx, type Renderable } from "./jsx-runtime.ts";

/** Response statuses HSX pages do not swap by default. */
export const DEFAULT_NO_SWAP: ReadonlyArray<number | string> = [
  204,
  304,
  "4xx",
  "5xx",
];

/** The `name` of the meta tag HTMX reads. */
export const HTMX_CONFIG_META = "htmx-config";

export interface HtmxConfigProps {
  /**
   * Statuses that must not swap. HTMX 4 swaps every status except 204 and 304,
   * so a bare "Internal Server Error" body would land in the target. HSX
   * defaults to [204, 304, "4xx", "5xx"], which keeps error bodies out of the
   * DOM. Pass [204, 304] to opt into the HTMX 4 default.
   *
   * HTMX tests this list before an element's `hx-status:` attribute at each
   * pattern, so a class listed here also disables the matching `statusSwap`
   * key. Under the default, `statusSwap={{ "4xx": ... }}` never fires; use the
   * exact code (`422`) or the tens class (`42x`), or shorten this list.
   */
  noSwap?: ReadonlyArray<number | string>;
  /** Use the View Transitions API for swap animations. Default false. */
  transitions?: boolean;
  /** Browser history handling. Default true. */
  history?: boolean | "reload";
  /** Default swap style when none is given. Default "innerHTML". */
  defaultSwap?: string;
  /** Request timeout in ms. Default 60000. */
  defaultTimeout?: number;
  /** Log every HTMX event to the console. Default false. */
  logAll?: boolean;
  /** Extension registration names allowed to load. Default: all. */
  extensions?: string;
}

/**
 * Build the config object, omitting anything left at the HTMX 4 default so the
 * emitted meta stays as small as the page's actual intent.
 */
function configOf(props: HtmxConfigProps): Record<string, unknown> {
  const cfg: Record<string, unknown> = {
    noSwap: props.noSwap ?? DEFAULT_NO_SWAP,
    // HTMX also reads data-hx-*, which an HTML sanitizer usually keeps.
    prefix: "",
  };
  if (props.transitions) cfg.transitions = true;
  if (props.history !== undefined && props.history !== true) {
    cfg.history = props.history;
  }
  if (props.defaultSwap !== undefined) cfg.defaultSwap = props.defaultSwap;
  if (props.defaultTimeout !== undefined) {
    cfg.defaultTimeout = props.defaultTimeout;
  }
  if (props.logAll) cfg.logAll = true;
  if (props.extensions !== undefined) cfg.extensions = props.extensions;
  return cfg;
}

export function HtmxConfig(props: HtmxConfigProps = {}): Renderable {
  return jsx("meta", {
    name: HTMX_CONFIG_META,
    content: JSON.stringify(configOf(props)),
  });
}
