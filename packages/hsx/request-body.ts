// @light-fp adapter -- bounds HTTP request bodies
/**
 * Request body limit for HTTP boundaries.
 *
 * @module request-body
 */

import { HsxHttpError } from "./hsx-component.ts";

/**
 * Return a request whose body fails with `HsxHttpError(413)` after `maxBytes`.
 *
 * The limit applies to the bytes that are read, not to `Content-Length`. Read
 * the body from the returned request.
 */
export function limitBody(request: Request, maxBytes: number): Request {
  if (request.body === null) return request;
  let total = 0;
  const body = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxBytes) {
          controller.error(
            new HsxHttpError(413, "Request body is too large."),
          );
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return new Request(request, { body });
}
