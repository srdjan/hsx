/**
 * The addresses of the scripts that HSX adds to a page. The version is the start
 * of the content hash. The renderer must not import the script texts, so a test
 * in `hsx-page.test.ts` compares the versions and prints the correct ones.
 */
export const HTMX_HREF = "/static/htmx.js?v=4822eec59b432ddb";
export const BUS_HREF = "/static/hsx-bus.js?v=024eab3b92960092";
