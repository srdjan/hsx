// @light-fp adapter -- reads HTTP forms and signs approvals
/**
 * The `preview` option of `hsxComponent`: a person approves a change before it
 * occurs. This module decides if the change can run, and makes the form that
 * asks for the approval. `hsx-component.ts` makes the HTTP answer.
 *
 * @module preview
 */

import {
  APPROVAL_FIELD,
  approvalFor,
  checkApproval,
  htmlHash,
  newApprovalKey,
} from "./approval.ts";
import { type AgentPart, keepIn } from "./agent-view.ts";
import { type HsxErrorReporter, HsxHttpError } from "./hsx-component.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { renderDocument, renderHtml, unsafeHtml } from "./render.ts";
import { reportFailure } from "./report-failure.ts";
import { limitBody } from "./request-body.ts";

/**
 * The parts of the `preview` option of {@link hsxComponent}.
 *
 * @typeParam Params - Path parameters extracted from the route
 * @typeParam Plan - The change that `plan` computes and `handler` applies
 */
export type HsxPreview<Params, Plan> = {
  /**
   * Read the data and compute the change. Write nothing: HSX calls `plan` for
   * each request, also for one that it does not approve.
   */
  readonly plan: (req: Request, params: Params) => Plan | Promise<Plan>;
  /**
   * Show the change, with a submit button. HSX puts this into a form. Give no
   * control a `name`. Show the old values, so that a second approval of an
   * applied change fails. A time or a random ID prevents each approval.
   */
  readonly view: (plan: Plan) => Renderable;
  /** The note above a preview that replaces an approved one. */
  readonly changed?: Renderable;
  /**
   * The page with the form, for a browser that sends the form itself. HSX sets
   * the status and `Cache-Control: no-store`. Without `page`, that browser
   * gets the form alone.
   */
  readonly page?: (form: Renderable) => Response | Promise<Response>;
  /**
   * An HMAC SHA-256 key with the usages `sign` and `verify`. Give all servers
   * of one application the same key. The default is a new key for each process.
   */
  readonly key?: CryptoKey;
};

/** The form that asks for the approval. The status 409 is for a changed plan. */
export type ApprovalForm = {
  readonly tag: "ask";
  readonly status: 202 | 409;
  readonly form: Renderable;
};

/** `run`: a person approved this plan, or the component has no preview. */
export type Gate<Plan> =
  | { readonly tag: "run"; readonly req: Request; readonly plan: Plan }
  | ApprovalForm;

const BODY_BYTES = 65_536;
const FORM_TYPE = "application/x-www-form-urlencoded";

let processKey: Promise<CryptoKey> | undefined;

/** The approval, the other fields, and new requests with only these fields. */
const readForm = async (req: Request) => {
  // A file cannot go into the form, so a multipart body has no preview.
  const type = req.headers.get("content-type") ?? "";
  if (req.body !== null && !type.toLowerCase().startsWith(FORM_TYPE)) {
    throw new HsxHttpError(415, "Send the fields as a URL-encoded form.");
  }
  const sent = new URLSearchParams(await limitBody(req, BODY_BYTES).text());
  const token = sent.get(APPROVAL_FIELD);
  sent.delete(APPROVAL_FIELD);
  // A browser sends CRLF for a line break, and HTMX sends LF.
  const fields = [...sent].map(([name, value]) =>
    [name, value.replace(/\r\n?/g, "\n")] as const
  );
  const headers = new Headers(req.headers);
  headers.set("content-type", FORM_TYPE);
  headers.delete("content-length");
  const request = (): Request =>
    new Request(req.url, {
      method: req.method,
      headers,
      body: sent.toString(),
      signal: req.signal,
    });
  return { token, fields, request };
};

/** Give the approved plan, or the form that asks a person for the approval. */
export const previewGate = async <Params, Plan>(
  preview: HsxPreview<Params, Plan>,
  req: Request,
  params: Params,
  report: HsxErrorReporter,
  part: AgentPart | undefined,
): Promise<Gate<Plan>> => {
  const { token, fields, request } = await readForm(req);
  // Start generating the process key in parallel with plan() on cold start.
  const keyPromise = preview.key === undefined
    ? (processKey ??= newApprovalKey())
    : undefined;
  // The plan and the handler each read the fields, without the approval.
  const plan = await preview.plan(request(), params);
  const html = renderDocument(preview.view(plan), {}, undefined, keepIn(part));

  const { pathname, search } = new URL(req.url);
  const action = pathname + search;
  const key = preview.key ?? await keyPromise!;
  const subject = JSON.stringify([req.method, action, fields]);
  const now = Date.now();
  const digest = htmlHash(html);
  const approval = await checkApproval(key, subject, html, token, now, digest);
  if (approval === "approved") return { tag: "run", req: request(), plan };

  const changed = approval === "changed";
  if (
    changed &&
    renderHtml(preview.view(await preview.plan(request(), params))) !== html
  ) {
    reportFailure(
      report,
      new Error(
        `One request to ${pathname} gave two previews that differ. If the ` +
          "data did not change, no approval can match: remove each time and " +
          "random value from the preview.",
      ),
    );
  }
  const hidden = (name: string, value: string) =>
    jsx("input", { type: "hidden", name, value });
  const form = jsx("form", {
    method: "post",
    action,
    post: action,
    target: "this",
    swap: "outerHTML",
    statusSwap: { "409": "swap:outerHTML" },
    // A person must read the new preview before the next approval.
    ...(changed ? { tabindex: -1, autofocus: true } : {}),
    children: [
      ...fields.map(([name, value]) => hidden(name, value)),
      hidden(
        APPROVAL_FIELD,
        await approvalFor(key, subject, html, now, digest),
      ),
      changed
        ? preview.changed ??
          jsx("p", { role: "alert", children: "The preview changed." })
        : null,
      unsafeHtml(html),
    ],
  });
  return { tag: "ask", status: changed ? 409 : 202, form };
};
