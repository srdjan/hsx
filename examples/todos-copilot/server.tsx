// @light-fp adapter -- example app
/**
 * Todos Copilot Example
 *
 * A todo list with an AI copilot sidebar. The same hsxComponents serve both
 * the human (HTMX forms) and the agent (AI tool-calls). Ask the copilot to
 * add or toggle todos and watch the real list update live, driven by the
 * app's own endpoints - no parallel API.
 *
 * The same components are also exposed as an MCP server at /mcp, so external
 * MCP clients can operate the app:
 *   claude mcp add --transport http todos http://localhost:8000/mcp
 *
 * Run: ANTHROPIC_API_KEY=... deno task example:todos-copilot
 */

import { hsxPage, serveComponents } from "@srdjan/hsx";
import type { Renderable } from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { createAppAgent, toRequest } from "@srdjan/hsx-agent";
import type { AgentToolInvoker } from "@srdjan/hsx-agent";
import {
  createGenUIRoutes,
  createInMemoryConversationRepository,
  GenUIConversationField,
} from "@srdjan/hsx-genui";
import { claudeProvider } from "@srdjan/hsx-genui/claude";
import { createMcpHandler } from "@srdjan/hsx-mcp";
import {
  AddTodo,
  addTodoFields,
  todoComponents,
  TodoListView,
} from "./components.tsx";

// =============================================================================
// Styles
// =============================================================================

const STYLES = `
  [data-page-columns] { --grid-min: 18rem; align-items: start; }
  [data-page-line] input { flex: 1; min-inline-size: 0; }
  [data-page-chat] { max-block-size: 24rem; overflow-y: auto; }
  [data-page-chat] .genui-turn { display: grid; gap: var(--space-3); }
  [data-page-chat] .genui-user-message {
    justify-self: end;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--surface-radius);
    background: var(--color-bg-sunken);
  }
  [data-page-chat] .agent-error { color: var(--color-error); }
  [data-page-chat] .agent-result:empty { display: none; }
`;

// =============================================================================
// Page
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Todos Copilot - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Todos Copilot</h1>
          <div class="grid" data-page-columns>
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
                  {...addTodoFields.attrs.text}
                  aria-label="New todo"
                  placeholder="New todo..."
                  autocomplete="off"
                />
                <button type="submit" data-variant="primary">Add</button>
              </form>
            </section>
            <CopilotPanel />
          </div>
        </main>
      </div>
    </body>
  </html>
), {
  // The SSE panel arrives with the copilot's first reply, not in this render,
  // so auto-detection cannot see it. Force the bus runtime in up front.
  injectBus: true,
});

// =============================================================================
// Chat panel (embedded in the page; backend wired by createGenUIRoutes)
// =============================================================================

function CopilotPanel(): Renderable {
  return (
    <section class="card stack" aria-labelledby="copilot-title">
      <h2 id="copilot-title">Copilot</h2>
      <p>Try: "add milk and eggs, then mark the first one done"</p>
      <div
        id="genui-messages"
        class="stack"
        role="log"
        aria-label="Chat"
        data-page-chat
      >
      </div>
      <form
        class="cluster"
        post="/copilot/send"
        target="#genui-messages"
        swap="beforeend"
        data-page-line
      >
        <GenUIConversationField />
        <input
          type="text"
          name="message"
          aria-label="Message"
          placeholder="Ask the copilot..."
          autocomplete="off"
        />
        <button type="submit" data-variant="primary">Send</button>
      </form>
    </section>
  );
}

// =============================================================================
// Agent + chat plumbing
// =============================================================================

const invokeTool: AgentToolInvoker = (
  { args, component, sourceRequest, signal },
) => component.handle(toRequest(component, args, sourceRequest, { signal }));

const agent = createAppAgent({
  components: todoComponents,
  provider: claudeProvider({ baseUrl: Deno.env.get("ANTHROPIC_BASE_URL") }),
  invokeTool,
});
const repository = createInMemoryConversationRepository();
const { send, stream } = createGenUIRoutes({
  handler: agent,
  repository,
  basePath: "/copilot",
});

// The same components, exposed to external MCP clients. Local demo only:
// pass `bearerToken` or `authorize` before mounting this anywhere public.
const mcp = createMcpHandler({
  components: todoComponents,
  invokeTool,
  serverName: "todos-copilot",
});

// =============================================================================
// Server
// =============================================================================

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  if (send.match(pathname)) return send.handle(req);
  if (stream.match(pathname)) return stream.handle(req);

  const mcpResponse = mcp.handle(req);
  if (mcpResponse) return mcpResponse;

  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents(todoComponents, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) {
  Deno.serve({ hostname: "127.0.0.1", automaticCompression: true }, handler);
}
