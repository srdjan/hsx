/**
 * The addresses of the scripts that HSX adds to a page. The version is the start
 * of the content hash. The renderer must not import the script texts, so a test
 * in `hsx-page.test.ts` compares the versions and prints the correct ones.
 */
export const HTMX_HREF = "/static/htmx.js?v=56c2b192a8adcedd";
export const BUS_HREF = "/static/hsx-bus.js?v=024eab3b92960092";
export const DRAG_HREF = "/static/hsx-drag.js?v=bb2aa63b4e7e7363";
