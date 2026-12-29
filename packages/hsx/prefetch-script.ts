/**
 * The fixed Speculation Rules JSON that `render()` adds before `</body>` when a
 * page has `<a prefetch>`. Chromium prefetches `"hover"` links after 200 ms of
 * hover (`moderate`) and `"tap"` links when a press starts (`conservative`).
 */
export const PREFETCH_SCRIPT =
  '{"prefetch":[{"where":{"selector_matches":"a[data-hsx-prefetch=\\"hover\\"]"},"eagerness":"moderate"},{"where":{"selector_matches":"a[data-hsx-prefetch=\\"tap\\"]"},"eagerness":"conservative"}]}';

/**
 * The hash of the rules for a Content Security Policy:
 * `script-src 'self' '${PREFETCH_SCRIPT_HASH}'`.
 */
export const PREFETCH_SCRIPT_HASH =
  "sha256-DlzwEbRJk5etgUMKk6vCO1uD3h2FqtBjSIZIWNekZWY=";
