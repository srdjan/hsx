/** The browser or HTMX runs these as code after `javascript:` or `js:`. */
const ADDRESSES: readonly string[] = [
  "href",
  "xlink:href",
  "src",
  "data",
  "action",
  "formaction",
  "hx-get",
  "hx-post",
  "hx-put",
  "hx-patch",
  "hx-delete",
  "hx-query",
];

/** A browser ignores control characters around and in a scheme. */
const isCode = (text: string): boolean =>
  ["javascript", "js"].includes(
    Array.from(text.slice(0, text.indexOf(":")))
      .filter((character) => character > " ").join("").toLowerCase(),
  );

/** The value of an attribute, in which no text of a person becomes code. */
export const plainAddress = (name: string, text: string): string => {
  // A scheme ends with a colon, and most values have none.
  if (!text.includes(":")) return text;
  if (name.startsWith("hx-confirm")) return isCode(text) ? ` ${text}` : text;
  return ADDRESSES.includes(name.toLowerCase()) && isCode(text)
    ? `unsafe:${text}`
    : text;
};
