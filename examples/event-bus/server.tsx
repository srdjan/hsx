// @light-fp adapter -- example app
/**
 * Event Bus Example
 *
 * Demonstrates HSX's client-side pub/sub bus - the one small authored client
 * runtime. Filter pills, a toast, and optimistic add all react in the browser
 * with NO server round-trip. A single bridge element proves the same event
 * also drives a real HTMX request via `trigger="... from:body"`.
 *
 * Run: deno task example:event-bus  (then open http://localhost:8000)
 */

import { HsxBus, hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { events } from "./events.ts";
import { ids } from "./ids.ts";
import { Stats } from "./components.tsx";

// The bus changes one attribute of a container, and CSS shows the result.
const STYLES = `
  [data-active="all"] [data-page-filter="all"],
  [data-active="active"] [data-page-filter="active"],
  [data-active="done"] [data-page-filter="done"] {
    background: var(--color-primary-1);
    color: var(--color-on-primary);
  }
  [data-filter="active"] > [data-done="true"],
  [data-filter="done"] > :not([data-done="true"]) {
    display: none;
  }
  #toasts { position: fixed; inset: auto var(--space-4) var(--space-4) auto; }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Event Bus - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
      <HsxBus debug />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>HSX client event bus</h1>
          <p>
            Filter pills, the toast, and optimistic add all run in the browser
            with no round-trip. The server-pings counter is driven by the same
            filter-changed event through HTMX's from:body bridge.
          </p>

          <div
            class="cluster"
            data-active="all"
            on={events.filterChanged}
            act="set-attr data-active=$detail.filter"
          >
            <button
              type="button"
              data-page-filter="all"
              emit={events.filterChanged}
              emitDetail={{ filter: "all" }}
            >
              All
            </button>
            <button
              type="button"
              data-page-filter="active"
              emit={events.filterChanged}
              emitDetail={{ filter: "active" }}
            >
              Active
            </button>
            <button
              type="button"
              data-page-filter="done"
              emit={events.filterChanged}
              emitDetail={{ filter: "done" }}
            >
              Done
            </button>
          </div>

          <ul
            id="todo-list"
            class="stack"
            role="list"
            data-filter="all"
            on={events.filterChanged}
            act="set-attr data-filter=$detail.filter"
          >
            <li data-done="false">Buy milk</li>
            <li data-done="true">
              <s>Walk the dog</s>
            </li>
            <li data-done="false">Write HSX docs</li>
            <li data-done="true">
              <s>Ship the event bus</s>
            </li>
          </ul>

          <input
            type="text"
            aria-label="New todo"
            placeholder="Type a todo, press Enter..."
            autocomplete="off"
            emit={events.todoAdd}
            busTrigger="change"
          />
          <ul
            id="opt-list"
            class="stack"
            role="list"
            on={events.todoAdd}
            act="clone-template #todo-row-tpl into #opt-list as append"
          >
          </ul>

          <div>
            <button
              type="button"
              emit={events.toast}
              emitDetail={{ message: "Saved!" }}
            >
              Show toast
            </button>
          </div>

          <p
            get={Stats.bind()}
            trigger="filter-changed from:body"
            target={ids.stats}
            swap="innerHTML"
          >
            <span id="stats">Server pings: 0</span>
          </p>

          <div
            id="toasts"
            class="stack"
            role="status"
            aria-live="polite"
            on={events.toast}
            act="clone-template #toast-tpl into #toasts as append"
          >
          </div>

          <template id="toast-tpl">
            <div class="callout" tone="success" data-hsx-ttl="3500">
              <p data-hsx-slot="message"></p>
            </div>
          </template>
          <template id="todo-row-tpl">
            <li data-done="false">
              <span data-hsx-slot="value"></span>
            </li>
          </template>
        </main>
      </div>
    </body>
  </html>
));

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  return serveAssets(req) ??
    serveComponents([Stats], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
