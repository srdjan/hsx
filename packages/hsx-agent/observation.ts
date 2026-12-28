/**
 * What a model may read of a tool response.
 *
 * @module observation
 */

import { removeApprovals } from "@srdjan/hsx/components";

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
