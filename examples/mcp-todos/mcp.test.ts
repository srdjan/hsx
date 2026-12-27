// @light-fp adapter -- example integration test
/**
 * Verifies the standalone keyless MCP todo example starts without environment
 * access and serves identical HTML across HTTP and MCP (list, add, toggle, clear).
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";

async function listeningUrl(
  reader: ReadableStreamDefaultReader<string>,
  seen = "",
): Promise<string> {
  const url = seen.match(/Listening on (http:\/\/[\d.:]+)\//)?.[1];
  if (url) return url;
  const chunk = await reader.read();
  assert(!chunk.done, `The server did not start:\n${seen}`);
  return listeningUrl(reader, seen + chunk.value);
}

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

Deno.test("mcp-todos starts with no env access and serves identical HTML across HTTP and MCP", async () => {
  const server = new Deno.Command(Deno.execPath(), {
    args: [
      "run",
      "--allow-net=127.0.0.1",
      "--deny-env",
      "examples/mcp-todos/server.tsx",
    ],
    cwd: new URL("../..", import.meta.url),
    env: { DENO_SERVE_ADDRESS: "tcp:127.0.0.1:0", NO_COLOR: "1" },
    stdin: "null",
    stdout: "null",
    stderr: "piped",
  }).spawn();

  try {
    const reader = server.stderr.pipeThrough(new TextDecoderStream())
      .getReader();
    const baseUrl = await listeningUrl(reader);
    await reader.cancel();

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

    const mcpRead1 = await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_todos", arguments: {} },
    });
    assertEquals(mcpRead1.result, {
      content: [{ type: "text", text: `HTTP 200\n${httpHtml}` }],
    });

    // Repeated read leaves state unchanged
    const mcpRead2 = await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "list_todos", arguments: {} },
    });
    assertEquals(mcpRead2.result, mcpRead1.result);

    // Toggle and clear via MCP, observe through list_todos
    await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "toggle_todo", arguments: { id: "1" } },
    });
    const afterToggle = await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "list_todos", arguments: {} },
    });
    const toggledText = (
      afterToggle.result as { content: Array<{ text: string }> }
    ).content[0].text;
    assertStringIncludes(toggledText, 'data-done="true"');

    await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "clear_done", arguments: {} },
    });
    const afterClear = await mcpCall(baseUrl, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "list_todos", arguments: {} },
    });
    const clearedText = (
      afterClear.result as { content: Array<{ text: string }> }
    ).content[0].text;
    assertStringIncludes(clearedText, "No todos yet");
  } finally {
    try {
      server.kill();
    } catch { /* process already exited */ }
    await server.status;
  }
});
