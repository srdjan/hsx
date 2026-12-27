// @light-fp adapter -- example integration test
/**
 * Verifies the standalone keyless MCP todo example starts without environment
 * access and serves identical HTML across HTTP and MCP (list, add, toggle, clear).
 */
import { assertEquals, assertStringIncludes } from "@std/assert";
import { withServer } from "../test_support.ts";

async function mcpCall(
  baseUrl: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify(payload),
  });
  assertEquals(res.status, 200);
  return await res.json();
}

/** Calls one tool and returns its MCP result. */
async function callTool(
  baseUrl: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const reply = await mcpCall(baseUrl, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  return reply.result as {
    readonly content: ReadonlyArray<
      { readonly type: string; readonly text: string }
    >;
  };
}

Deno.test("mcp-todos starts with no env access and serves identical HTML across HTTP and MCP", () =>
  withServer("mcp-todos", async (baseUrl) => {
    // Home page renders without any AI provider configured
    const home = await fetch(`${baseUrl}/`);
    assertEquals(home.status, 200);
    const homeHtml = await home.text();
    assertStringIncludes(homeHtml, "<!DOCTYPE html>");
    assertStringIncludes(homeHtml, "MCP Todos");

    // MCP tools/list exposes all 4 tools including read tool list_todos
    const listTools = await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    });
    const tools = (
      listTools.result as { tools: Array<{ name: string }> }
    ).tools;
    assertEquals(
      tools.map((t) => t.name),
      ["list_todos", "add_todo", "toggle_todo", "clear_done"],
    );

    // Add via HTTP form endpoint
    const addRes = await fetch(`${baseUrl}/todos`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ text: "Milk" }),
    });
    assertEquals(addRes.status, 200);
    await addRes.text();

    // Read via HTTP GET /todos and via MCP list_todos — identical HTML
    const httpGet = await fetch(`${baseUrl}/todos`);
    assertEquals(httpGet.status, 200);
    const httpHtml = await httpGet.text();
    assertStringIncludes(httpHtml, "Milk");
    assertStringIncludes(httpHtml, "/todos/1/toggle");

    const firstRead = await callTool(baseUrl, "list_todos");
    assertEquals(firstRead, {
      content: [{ type: "text", text: `HTTP 200\n${httpHtml}` }],
    });

    // Repeated read leaves state unchanged
    assertEquals(await callTool(baseUrl, "list_todos"), firstRead);

    // Toggle and clear via MCP, observe through list_todos
    await callTool(baseUrl, "toggle_todo", { id: "1" });
    const toggled = await callTool(baseUrl, "list_todos");
    assertStringIncludes(toggled.content[0].text, 'data-done="true"');

    await callTool(baseUrl, "clear_done");
    const cleared = await callTool(baseUrl, "list_todos");
    assertStringIncludes(cleared.content[0].text, "No todos yet");
  }, { flags: ["--deny-env"] }));
