# HSX Overview

HSX is a small, opinionated JSX/TSX renderer for **server-side rendering only**.
It treats HTMX-style interactions as if they were a natural part of HTML, then
compiles them to `hx-*` attributes on the server.

## Goals

- **Ergonomic authoring**: JSX should feel like HTML from a future where HTMX
  semantics (`get`, `post`, `target`, `swap`, `trigger`, `vals`, `headers`) are
  part of the spec.
- **SSR-only rendering**: The browser receives HTML and HTMX attributes. Pages
  that use SSE or application events also load the optional HSX client bus.
- **Typed routes & IDs**: Routes and target element references should be
  type-safe.
- **Co-located components**: Route + handler + render live together with shared
  types.
- **Guarded pages**: Full-page layouts can opt into structural/styling
  guardrails.
- **Escape hatch**: Low-level `render` / `renderHtml` APIs remain available when
  you need full control.
- **HTMX as implementation detail**: You never write `hx-` manually or add the
  HTMX `<script>` tag yourself.

## Architecture

HSX consists of several modules that work together:

```
JSX Code → jsx-runtime → VNode Tree → render → HTML String
                                         ↓
                              hsx-normalize (HSX → hx-*)
                                         ↓
                              HTMX script injection
```

### Module Responsibilities

**jsx-runtime.ts**

- Minimal JSX factory functions (`jsx`, `jsxs`, `jsxDEV`)
- Creates VNode tree from JSX
- Defines core types: `VNode`, `Renderable`, `PageRenderable`, `ComponentType`

**render.ts**

- Walks VNode tree recursively
- Calls normalization for HSX elements
- Handles HTML escaping for XSS prevention
- Injects HTMX script when needed
- Provides DoS protection via depth/node limits

**hsx-normalize.ts**

- Maps HSX attributes to `hx-*` attributes
- Resolves `route(path).bind(...)` values to URLs
- Handles element-specific normalization (form, button, a, etc.)
- Lazy copy optimization (only copies props when needed)

**hsx-types.ts**

- `Route<Path>` and `BoundRoute<Path>` - Typed route templates and final URLs
- `Id<Name>` - Branded element IDs
- `HsxSwap`, `HsxTrigger` - HTMX type unions

**hsx-component.ts**

- `hsxComponent()` factory for co-locating route + handler + render
- `match()` for pathname matching and param extraction
- `handle()` to run the handler and render a Response (fragment or full page)

**hsx-page.ts**

- `hsxPage()` wrapper for full `<html>` pages
- Validates semantic structure (head/body order) and styling constraints
- Convenience `render()` helper for serving the page
- Returns a `PageRenderable` through `Page.Component`, so direct composition and
  `Page.render()` enforce the same validation and script-injection policies

**Low-level usage**

- Keep using `render()` / `renderHtml()` directly for bespoke routing or
  experimental flows
- See `examples/low-level-api/` for a minimal reference

**jsx-runtime.ts JSX namespace**

- TypeScript JSX declarations
- Augments intrinsic elements with HSX attributes

## Render Pipeline

1. **JSX Parsing**: TypeScript/Deno compiles JSX to `jsx()` calls
2. **VNode Creation**: `jsx-runtime` creates a tree of VNodes
3. **Tree Walking**: `render.ts` recursively processes each node
4. **Normalization**: HSX attributes converted to `hx-*` for each element
5. **HTML Generation**: Nodes rendered to HTML strings with escaping
6. **Script Injection**: HTMX script added before `</body>` if needed
7. **Response**: HTML string wrapped in Response (or returned directly)

## Security Model

HSX follows these security principles:

- **HTML Escaping**: All text content and attribute values are escaped
- **Raw Text Elements**: `<script>` and `<style>` children are NOT escaped (by
  design)
- **No Manual hx-***: Manual `hx-*` attributes throw at render time
- **DoS Protection**: Optional `maxDepth` and `maxNodes` limits

## Type Safety

HSX provides compile-time safety for:

- **Routes**: Path parameters are extracted and validated
- **IDs**: Branded types ensure consistent targeting
- **Attributes**: HSX attribute values are type-checked. An unknown attribute
  name is accepted, so a misspelled name does not cause an error
- **HSX Components**: `handler` return values must match `render` props

## HSX Widgets Package

The `@srdjan/hsx-widgets` package extends HSX with a widget protocol that
bridges the gap between SSR and embeddable components.

### Widget Architecture

```
Widget<P> definition
  ├─ SSR path:   widgetToHsxComponent() → HsxComponent → HSX render pipeline
  └─ Embed path: createEmbedHandler() → iframe HTML shell → client bundle
```

### Module Responsibilities

**widget.ts**

- `Widget<P>` type: tag, props validation, styles, render, optional load
- Result types (`ok`/`fail`) for validation and loading errors

**ssr-adapter.ts**

- `widgetToHsxComponent()` bridges a Widget into the HSX component pipeline
- Handles props validation, data loading, scoped style injection
- Supports Declarative Shadow DOM (`shadow: "open"` or `"closed"`)
- Supports style hoisting for `hsxPage` integration

**styles.ts**

- `collectWidgetStyles()` deduplicates and collects CSS from multiple widgets
- `WidgetStyles` component renders a `<style>` tag for `hsxPage` `<head>`

**embed/embed-handler.ts**

- `createEmbedHandler()` serves `/embed/:tag` HTML shells with CSP headers
- Each shell loads a compiled client bundle for the specific widget

**embed/snippet.ts**

- Host page snippet that replaces `data-hsx-uri` placeholders with iframes
- Listens for resize messages from embedded widgets

**build/tasks.ts**

- Dual-compile build pipeline using esbuild
- Produces per-widget client bundles and the host snippet

## HSX Lens Package

The `@srdjan/hsx-lens` package adds an opt-in development workbench over an
existing HSX app. It renders explicit page samples, observes raw HSX attributes
through `renderHtml(..., { onElement })`, and creates a manifest of pages,
components, widgets, targets, interactions, warnings, and agent tool metadata.

### Lens Architecture

```
Page sample render()
  └─ renderHtml(..., onElement) → targets + HSX interactions

HsxComponent[] + Widget[]
  └─ metadata projection → routes + tools + widget entries

createHsxLens()
  ├─ GET /__hsx               → local HTML workbench
  └─ GET /__hsx/manifest.json → JSON manifest
```

The Lens package does not call component handlers. Dynamic states must be passed
as explicit page samples.

## Performance Considerations

- **Lazy Copy**: Props are only copied when HSX attributes are present
- **Single Pass**: HTML escaping uses regex for efficiency
- **No Mandatory Runtime**: HTMX aside, a page ships JavaScript only when it
  uses the client bus
- **Stateless**: Each render is independent (no caching between requests)
