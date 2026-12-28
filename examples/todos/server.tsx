// @light-fp adapter -- example app
/**
 * Todos Example
 *
 * Demonstrates hsxComponent pattern with hsxPage for the main layout.
 * Components are defined in components.tsx.
 */
import { hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";
import {
  TodoApp,
  TodoClear,
  TodoDelete,
  TodoList,
  todos,
  TodoToggle,
} from "./components.tsx";

// =============================================================================
// Page
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Todos - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_PATH} />
      <style>
        {`
        [data-page-add] input {
          flex: 1;
          inline-size: auto;
          min-inline-size: 0;
        }
        [data-page-row] {
          justify-content: space-between;
        }
        li[data-page-row] {
          flex-wrap: nowrap;
        }
      `}
      </style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>todos</h1>
          <TodoApp items={todos} filter="all" />
        </main>
      </div>
    </body>
  </html>
));

// =============================================================================
// Server
// =============================================================================

const components = [TodoList, TodoToggle, TodoDelete, TodoClear];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }

  if (pathname === "/") {
    return Page.render();
  }

  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
