/**
 * What a model may read of a tool response.
 *
 * @module observation
 */

import { readAgentView, removeApprovals } from "@srdjan/hsx/components";
import type { AgentComponent } from "./types.ts";

const APPROVAL_NOTE =
  "A person must approve this change. It is not applied. Tell the person, " +
  "and do not call the tool again for this change.";

/**
 * Format a tool response for a model. The model gets no approval token of a
 * component with `preview`, and a note when a person must approve.
 */
export const observeResponse = (
  status: number,
  html: string,
  observe: (status: number, html: string) => string,
): string => {
  const safe = removeApprovals(html);
  const text = observe(status, safe);
  return safe === html ? text : `${text}\n${APPROVAL_NOTE}`;
};

/**
 * The text for a model, and the element of `agentView` for a chat client. With
 * `agentView`, an answer without this element gives only its status. A plain
 * text is an error message for the caller, so it goes out as it is.
 */
export function observeToolResponse(
  component: AgentComponent,
  response: Response,
  html: string,
  observe: (status: number, html: string) => string,
): { readonly text: string; readonly view: string | undefined } {
  const { status, headers } = response;
  const isText = headers.get("content-type")?.startsWith("text/plain");
  if (!component.agent?.view || isText) {
    return { text: observeResponse(status, html, observe), view: undefined };
  }
  const part = readAgentView(response, html);
  const view = part && removeApprovals(part);
  const text = view
    ? observe(status, view)
    : `HTTP ${status}\nThe answer has no part for an agent.`;
  const isSafe = removeApprovals(html) === html;
  return { text: isSafe ? text : `${text}\n${APPROVAL_NOTE}`, view: view };
}
