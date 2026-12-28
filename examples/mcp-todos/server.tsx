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
import { serveAssets } from "@srdjan/hsx/assets";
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
:root { color-scheme: light dark; }
body { font-family: system-ui, -apple-system, sans-serif; margin: 0; }
main { max-width: 36rem; margin: 0 auto; padding: 1.5rem; }
#todo-list { list-style: none; margin: 1rem 0; padding: 0; display: grid; gap: 0.5rem; }
#todo-list li { display: flex; align-items: center; gap: 0.625rem; padding: 0.5rem 0.625rem; border: 1px solid #d1d5db; border-radius: 0.5rem; }
#todo-list li[data-done="true"] .text { text-decoration: line-through; opacity: 0.6; }
.add-form { display: flex; gap: 0.5rem; }
.add-input { flex: 1; padding: 0.5rem 0.7rem; }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>MCP Todos - HSX Example</title>
      <style>{STYLES}</style>
    </head>
    <body>
      <main>
        <header>
          <h1>MCP Todos</h1>
        </header>
        <p>
          Same components serve HTMX here and MCP at <code>/mcp</code>{" "}
          with no API key required.
        </p>
        <TodoListView />
        <form class="add-form" post={AddTodo.bind()} swap="none">
          <input
            class="add-input"
            type="text"
            name="text"
            placeholder="New todo..."
            autocomplete="off"
          />
          <button type="submit">Add</button>
        </form>
      </main>
    </body>
  </html>
));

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
