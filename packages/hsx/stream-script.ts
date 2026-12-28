/**
 * The inline script of a streamed page. It starts HTMX and the client bus
 * before the page ends, and again for each late part.
 *
 * A late part is a `<template for="NAME">` and then an empty `<hsx-p>`. A
 * browser with native support puts the template into its place. In each other
 * browser, the script does this.
 */
export const STREAM_SCRIPT = `(() => {
  const d = document;
  const start = () => {
    window.htmx?.initialize();
    d.dispatchEvent(new Event("hsx:part"));
  };
  const move = (end) => {
    const part = end.previousElementSibling;
    end.remove();
    if (part?.localName !== "template" || !part.hasAttribute("for")) return;
    part.remove();
    const nodes = d.createTreeWalker(d.body, 192);
    const find = (text) => {
      while (nodes.nextNode()) {
        const n = nodes.currentNode;
        if ((n.nodeType === 7 ? "?" + n.target + " " + n.data : n.data).trim() === text) return n;
      }
    };
    const from = find('?start name="' + part.getAttribute("for") + '"');
    const to = from && find("?end");
    if (!to) {
      d.dispatchEvent(new CustomEvent("hsx:displaced", { detail: part }));
      return;
    }
    while (from.nextSibling !== to) from.nextSibling.remove();
    from.replaceWith(part.content);
    to.remove();
  };
  const run = () => {
    const ends = d.querySelectorAll("body > hsx-p");
    if (ends.length === 0) return;
    ends.forEach(move);
    start();
  };
  start();
  run();
  if (d.readyState !== "loading") return;
  const seen = new MutationObserver(run);
  seen.observe(d.body, { childList: true });
  d.addEventListener("DOMContentLoaded", () => {
    run();
    seen.disconnect();
  }, { once: true });
})()`;

/**
 * The hash of the script for a Content Security Policy:
 * `script-src 'self' '${STREAM_SCRIPT_HASH}'`.
 */
export const STREAM_SCRIPT_HASH =
  "sha256-ZBGhwZEAIYBaQL7WRoR6IdlJ6kW/xfusMLyzk/ZNKXo=";
