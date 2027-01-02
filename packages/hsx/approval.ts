// @light-fp adapter -- signs HTTP approval tokens
/**
 * Approval tokens for the `preview` option of `hsxComponent`.
 *
 * A token proves that one exact preview went to a browser. It is an HMAC over
 * the request, an expiry, and the hash of the preview HTML. The server keeps
 * no state.
 *
 * @module approval
 */

import { sha256Hex } from "./entity-tag.ts";

/** The name of the hidden field that holds the approval token. */
export const APPROVAL_FIELD = "hsx-approval";

const LIFETIME_MS = 10 * 60_000;
const TOKEN = /hsxa\.[0-9a-z]+\.[0-9a-f]+\.[0-9a-f]+/g;
const HMAC: HmacKeyGenParams = { name: "HMAC", hash: "SHA-256" };
const TEXT_ENCODER = new TextEncoder();

/**
 * Remove each approval token from a text. Use it on each text that a model
 * reads, so that only a person can approve.
 */
export const removeApprovals = (text: string): string =>
  text.replace(TOKEN, "");

/** A new key for the approvals of one process. */
export const newApprovalKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey(HMAC, false, ["sign", "verify"]);

const signed = (
  request: string,
  expires: string,
  hash: string,
): Uint8Array<ArrayBuffer> =>
  TEXT_ENCODER.encode(JSON.stringify([request, expires, hash]));

const toHex = (bytes: ArrayBuffer): string => {
  const view = new Uint8Array(bytes);
  let out = "";
  for (let i = 0; i < view.length; i++) {
    out += view[i].toString(16).padStart(2, "0");
  }
  return out;
};

const hexNibble = (code: number): number =>
  code <= 57 ? code - 48 : (code | 32) - 87;

const fromHex = (hex: string): Uint8Array<ArrayBuffer> => {
  const len = hex.length >> 1;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const j = i << 1;
    bytes[i] = (hexNibble(hex.charCodeAt(j)) << 4) |
      hexNibble(hex.charCodeAt(j + 1));
  }
  return bytes;
};

/** SHA-256 hex of preview HTML. */
export const htmlHash = sha256Hex;

/** The token for this request and this preview HTML (or its precomputed hash). */
export const approvalFor = async (
  key: CryptoKey,
  request: string,
  html: string,
  now: number,
  precomputedHash?: string,
): Promise<string> => {
  const expires = (now + LIFETIME_MS).toString(36);
  const hash = precomputedHash ?? htmlHash(html);
  const signature = await crypto.subtle.sign(
    HMAC,
    key,
    signed(request, expires, hash),
  );
  return `hsxa.${expires}.${hash}.${toHex(signature)}`;
};

/**
 * `approved`: the token is for this request and this HTML. `changed`: it is
 * for this request and other HTML. `absent`: no token, or one that is old,
 * forged, or for another request.
 */
export type Approval = "approved" | "changed" | "absent";

/** Compare a token with the present request and preview HTML. */
export const checkApproval = async (
  key: CryptoKey,
  request: string,
  html: string,
  token: string | null,
  now: number,
  precomputedHash?: string,
): Promise<Approval> => {
  // A strict shape: a longer signature must not pass as its first 64 digits.
  const [, expires = "", hash = "", signature = ""] =
    /^hsxa\.([0-9a-z]+)\.([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(token ?? "") ??
      [];
  const fresh = parseInt(expires, 36) > now;
  const genuine = fresh && await crypto.subtle.verify(
    HMAC,
    key,
    fromHex(signature),
    signed(request, expires, hash),
  );
  if (!genuine) return "absent";
  return hash === (precomputedHash ?? htmlHash(html)) ? "approved" : "changed";
};
