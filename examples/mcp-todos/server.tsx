// @light-fp adapter -- example app
/**
 * Keyless MCP Todos Example
 *
 * Exposes the todo components over both HTMX (HTTP) and MCP (`/mcp`) with zero
 * AI provider configuration or API keys required. Includes a read-only
 * `list_todos` tool alongside `add_todo`, `toggle_todo`, and `clear_done` so
 * external MCP clients can discover state, act, and observe rendered HTML.
 *
 * Local demo only: binds strictly to `127.0.0.1`. Supply `bearerToken` or
 * `authorize` before mounting `/mcp` on a publicly reachable server.
 *
 * Run: deno run --allow-net=127.0.0.1 examples/mcp-todos/server.tsx
 */

import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { type AgentToolInvoker, toRequest } from "@srdjan/hsx-agent/registry";
import { createMcpHandler } from "@srdjan/hsx-mcp";
import {
  AddTodo,
  todoComponents,
  TodoListView,
} from "../todos-copilot/components.tsx";

const ListTodos = hsxComponent("/todos", {
  methods: ["GET"],
  agentName: "list_todos",
  describe: "List all current todo items.",
  input: {
    schema: { type: "object", properties: {}, additionalProperties: false },
  },
  handler: () => ({}),
  render: () => <TodoListView />,
});

const components = [ListTodos, ...todoComponents] as const;

const invokeTool: AgentToolInvoker = (
  { args, component, sourceRequest, signal },
) => component.handle(toRequest(component, args, sourceRequest, { signal }));

// Local demo only: pass `bearerToken` or `authorize` before any public mount.
const mcp = createMcpHandler({
  components,
  invokeTool,
  serverName: "mcp-todos",
});

const STYLES = `
  [data-page-line] input { flex: 1; min-inline-size: 0; }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>MCP Todos - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>MCP Todos</h1>
          <p>
            Same components serve HTMX here and MCP at <code>/mcp</code>{" "}
            with no API key required.
          </p>
          <section class="card stack" aria-label="Todos">
            <TodoListView />
            <form
              class="cluster"
              post={AddTodo.bind()}
              swap="none"
              data-page-line
            >
              <input
                type="text"
                name="text"
                aria-label="New todo"
                placeholder="New todo..."
                autocomplete="off"
              />
              <button type="submit" variant="primary">Add</button>
            </form>
          </section>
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

  return mcp.handle(req) ??
    serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) {
  Deno.serve({ hostname: "127.0.0.1", automaticCompression: true }, handler);
}
