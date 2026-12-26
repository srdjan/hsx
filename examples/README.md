# HSX Examples

Use these to see common patterns. All tasks run with `deno task example:<name>`.

- `todos` - classic CRUD todo list using `hsxPage` + `hsxComponent`
- `active-search` - live search with delayed triggers
- `lazy-loading` - load-on-reveal and load-on-page patterns
- `tabs-modal` - tabs and modal overlays with fragment endpoints
- `form-validation` - inline validation and submit validation endpoints
- `polling` - live stats/feed/status polling
- `event-bus` - client-side pub/sub bus: filters, toast, optimistic add
- `auras-showcase` - first-impression Auras demo with a live HSX scene
  playground and compact semantic reference
- `hsx-components` - minimal co-located route/handler/render demo
- `hsx-page` - semantic full-page guardrails showcase
- `low-level-api` - direct `render` / `renderHtml` with `route()`
- `hsx-widget` - widget SSR route and iframe embed shell (HSX Widgets)
- `ats` - Light DOM custom elements styled by host CSS, HTMX polling
- `todos-copilot` - AI copilot + MCP server driving the same `hsxComponent`s on
  `127.0.0.1` (the server needs `ANTHROPIC_API_KEY` to start; only the copilot
  uses it, so any non-empty value is sufficient for `/mcp`)

## Pick The Right Example

- Building a full page? Start with `hsx-page` or `todos`.
- Need componentized endpoints? See `hsx-components`, `tabs-modal`, or
  `form-validation`.
- Looking for progressive loading? Check `lazy-loading`, `active-search`, or
  `polling`.
- Want a first-pass feel for both the Auras styling model and HSX fragment
  swaps? Start with `auras-showcase`.
- Want full control routing? Use `low-level-api`.
- Need embeddable widgets? Use `hsx-widget` and read `docs/WIDGETS.md`.
- Making your app agent-operable or serving it over MCP? Start with
  `todos-copilot`.

## Widget Example Setup

The HSX Widgets demo also serves built client bundles from `dist/hsx`. Build
them once before running:

```bash
deno task build:hsx-widgets
deno task example:hsx-widget
```
