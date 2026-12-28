// @light-fp adapter -- reads and writes HTTP entity tags
const TEXT_ENCODER = new TextEncoder();

/** The quoted SHA-256 of a text, without the weak prefix. */
export const entityTag = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    TEXT_ENCODER.encode(text),
  );
  const hex = Array.from(
    new Uint8Array(digest),
    (byte) => byte.toString(16).padStart(2, "0"),
  );
  return `"${hex.join("")}"`;
};

/** Does the browser already hold the response with this tag? */
export const holdsTag = (req: Request, tag: string): boolean =>
  (req.headers.get("if-none-match") ?? "").split(",")
    .some((entry) => entry.trim().replace(/^W\//, "") === tag);
