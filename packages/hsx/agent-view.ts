// @light-fp adapter -- reads and writes an HTTP header
/**
 * The part of an answer that an agent may read, for the `agentView` option of
 * `hsxComponent`. The renderer knows where an element starts and ends, so an
 * agent needs no HTML parser.
 *
 * @module agent-view
 */

import type { KeepElement } from "./hsx-normalize.ts";

const HEADER = "hsx-agent-view";

/** The ID of the element, and its HTML after the render. */
export type AgentPart = { readonly id: string; html?: string };

/** Keep the HTML of the first element with the ID. */
export const keepIn = (part: AgentPart | undefined): KeepElement | undefined =>
  part && ((props, html) => {
    if (props.id === part.id) part.html ??= html;
    return html;
  });

/** Write the start and the end of the part, and the length of the answer. */
export const markAgentView = (
  headers: Headers,
  html: string,
  part: string,
): void => {
  const start = html.indexOf(part);
  headers.set(HEADER, `${start} ${start + part.length} ${html.length}`);
};

/**
 * The part for an agent. It is undefined if the answer has no such part, or if
 * other code changed the length of the HTML after the component.
 */
export const readAgentView = (
  response: Response,
  html: string,
): string | undefined => {
  const [start, end, length] = (response.headers.get(HEADER) ?? "")
    .split(" ").map(Number);
  return length === html.length ? html.slice(start, end) : undefined;
};
