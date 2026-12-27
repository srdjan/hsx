// @light-fp adapter -- cross-package contract tests
/**
 * Verifies HSX's central promise across packages: one hsxComponent serves
 * HTTP (serveComponents), the in-app agent (createAppAgent), and MCP
 * (createMcpHandler) with identical representations and boundary enforcement.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { hsxComponent, HsxHttpError, serveComponents } from "@srdjan/hsx";
import {
  type AgentToolInvoker,
  createAppAgent,
  toRequest,
} from "@srdjan/hsx-agent";
import {
  type AIProvider,
  type Message,
  parseTurnId,
  type RenderedTurnEvent,
} from "@srdjan/hsx-genui";
import { createMcpHandler } from "@srdjan/hsx-mcp";

function createFixture() {
  const calls: Array<{ readonly id: string; readonly note: string }> = [];

  const UpdateItem = hsxComponent("/items/:id", {
    methods: ["POST"],
    agentName: "update_item",
    describe: "Update an item note by id.",
    headers: { "x-hsx-contract": "ok" },
    input: {
      schema: {
        type: "object",
        properties: {
          id: { type: "string" },
          note: { type: "string" },
        },
        required: ["id", "note"],
        additionalProperties: false,
      },
    },
    async handler(req, params) {
      const form = await req.formData();
      const note = String(form.get("note") ?? "");
      if (note === "bad") {
        throw new HsxHttpError(422, "Invalid note", {
          body: '<p class="err">Invalid note</p>',
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      calls.push({ id: params.id, note });
      return { text: `${params.id}:${note}` };
    },
    render: ({ text }) => <output>{text}</output>,
  });

  const PrivateView = hsxComponent("/private", {
    methods: ["GET"],
    handler: () => ({}),
    render: () => <p>private</p>,
  });

  const invokeTool: AgentToolInvoker = ({ args, component, sourceRequest }) =>
    component.handle(toRequest(component, args, sourceRequest));

  return {
    calls,
    UpdateItem,
    PrivateView,
    components: [UpdateItem, PrivateView] as const,
    invokeTool,
  };
}

function scriptedProvider(
  call: {
    readonly id: string;
    readonly name: string;
    readonly args: Record<string, unknown>;
  },
): { readonly provider: AIProvider; readonly seen: Message[][] } {
  const seen: Message[][] = [];
  let step = 0;
  const provider: AIProvider = {
    async *stream(messages) {
      seen.push([...messages]);
      if (step++ === 0) {
        yield {
          tag: "tool_call",
          call: { id: call.id, name: call.name, arguments: call.args },
        };
        yield { tag: "done" };
        return;
      }
      yield { tag: "text", content: "Done." };
      yield { tag: "done" };
    },
  };
  return { provider, seen };
}

async function mcpPost(
  mcp: ReturnType<typeof createMcpHandler>,
  payload: Record<string, unknown>,
): Promise<
  { readonly status: number; readonly json: Record<string, unknown> }
> {
  const response = await mcp.handle(
    new Request("http://127.0.0.1/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify(payload),
    }),
  );
  assert(response !== null);
  return { status: response.status, json: await response.json() };
}

Deno.test("one hsxComponent produces identical HTML and error contracts across HTTP, App Agent, and MCP", async () => {
  const { calls, UpdateItem, components, invokeTool } = createFixture();
  const expectedHtml = "<output>A&amp;B/7:hi</output>";
  const expectedObservation = `HTTP 200\n${expectedHtml}`;
  const expected422Html = '<p class="err">Invalid note</p>';
  const expected422Observation = `HTTP 422\n${expected422Html}`;

  // 1. HTTP consumer via serveComponents
  const httpBody = new URLSearchParams({ note: "hi" });
  const httpRes = await serveComponents(
    components,
    new Request(`http://127.0.0.1${UpdateItem.bind({ id: "A&B/7" }).path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: httpBody,
    }),
  );
  assert(httpRes !== null);
  assertEquals(httpRes.status, 200);
  assertEquals(httpRes.headers.get("x-hsx-contract"), "ok");
  assertEquals(await httpRes.text(), expectedHtml);

  const http422 = await serveComponents(
    components,
    new Request(`http://127.0.0.1${UpdateItem.bind({ id: "A&B/7" }).path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ note: "bad" }),
    }),
  );
  assert(http422 !== null);
  assertEquals(http422.status, 422);
  assertEquals(await http422.text(), expected422Html);

  // 2. App Agent consumer via createAppAgent
  const okScript = scriptedProvider({
    id: "c1",
    name: "update_item",
    args: { id: "A&B/7", note: "hi" },
  });
  const agent = createAppAgent({
    components,
    provider: okScript.provider,
    invokeTool,
  });
  assertEquals(agent.tools.map((t) => t.name), ["update_item"]);

  const turnId = parseTurnId("turn-contract-1");
  assert(turnId !== undefined);
  const events: RenderedTurnEvent[] = [];
  for await (
    const event of agent.handleTurn({
      turnId,
      message: "update it",
      history: [],
      sourceRequest: new Request("http://127.0.0.1/copilot/send"),
    })
  ) {
    events.push(event);
  }
  const toolFrame = events.find(
    (e) => e.tag === "frame" && e.frame.data.includes("agent-result"),
  );
  assert(toolFrame?.tag === "frame");
  assertStringIncludes(toolFrame.frame.data, expectedHtml);
  const okTranscript = events.find(
    (e) => e.tag === "transcript" && e.message.role === "tool_result",
  );
  assert(
    okTranscript?.tag === "transcript" &&
      okTranscript.message.role === "tool_result",
  );
  assertEquals(okTranscript.message.content, expectedObservation);
  assertEquals(okTranscript.message.isError, false);

  // App Agent 422 error propagation
  const badScript = scriptedProvider({
    id: "c2",
    name: "update_item",
    args: { id: "A&B/7", note: "bad" },
  });
  const badAgent = createAppAgent({
    components,
    provider: badScript.provider,
    invokeTool,
  });
  const badEvents: RenderedTurnEvent[] = [];
  for await (
    const event of badAgent.handleTurn({
      turnId,
      message: "bad update",
      history: [],
      sourceRequest: new Request("http://127.0.0.1/copilot/send"),
    })
  ) {
    badEvents.push(event);
  }
  const badTranscript = badEvents.find(
    (e) => e.tag === "transcript" && e.message.role === "tool_result",
  );
  assert(
    badTranscript?.tag === "transcript" &&
      badTranscript.message.role === "tool_result",
  );
  assertEquals(badTranscript.message.content, expected422Observation);
  assertEquals(badTranscript.message.isError, true);

  // 3. MCP consumer via createMcpHandler
  const mcp = createMcpHandler({ components, invokeTool });
  assertEquals(mcp.tools.map((t) => t.name), ["update_item"]);

  const list = await mcpPost(mcp, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  assertEquals(list.status, 200);
  const listedTools = (list.json.result as { tools: Array<{ name: string }> })
    .tools;
  assertEquals(listedTools.map((t) => t.name), ["update_item"]);

  const mcpOk = await mcpPost(mcp, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "update_item", arguments: { id: "A&B/7", note: "hi" } },
  });
  assertEquals(mcpOk.status, 200);
  assertEquals(mcpOk.json.result, {
    content: [{ type: "text", text: expectedObservation }],
  });

  const mcp422 = await mcpPost(mcp, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "update_item", arguments: { id: "A&B/7", note: "bad" } },
  });
  assertEquals(mcp422.status, 200);
  assertEquals(mcp422.json.result, {
    content: [{ type: "text", text: expected422Observation }],
    isError: true,
  });

  // Invalid arguments rejected before mutation across both agent and MCP
  const callsBeforeInvalid = calls.length;
  assertEquals(callsBeforeInvalid, 3);

  const mcpInvalid = await mcpPost(mcp, {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "update_item", arguments: { id: 123, note: "hi" } },
  });
  assertEquals(mcpInvalid.status, 200);
  assertEquals(
    (mcpInvalid.json.result as { isError?: boolean }).isError,
    true,
  );

  const invalidScript = scriptedProvider({
    id: "c3",
    name: "update_item",
    args: { id: 123, note: "hi" },
  });
  const invalidAgent = createAppAgent({
    components,
    provider: invalidScript.provider,
    invokeTool,
  });
  for await (
    const _event of invalidAgent.handleTurn({
      turnId,
      message: "invalid args",
      history: [],
      sourceRequest: new Request("http://127.0.0.1/copilot/send"),
    })
  ) { /* drain */ }

  assertEquals(calls.length, callsBeforeInvalid);
});
