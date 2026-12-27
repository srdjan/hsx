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
  parseTurnId,
  type RenderedTurnEvent,
} from "@srdjan/hsx-genui";
import { createHsxManifest } from "@srdjan/hsx-lens";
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
    components: [UpdateItem, PrivateView] as const,
    invokeTool,
  };
}

/** One agent turn in which the model calls `update_item` with the given args. */
function agentTurn(
  { components, invokeTool }: ReturnType<typeof createFixture>,
  args: Record<string, unknown>,
): Promise<RenderedTurnEvent[]> {
  let step = 0;
  const provider: AIProvider = {
    async *stream() {
      if (step++ === 0) {
        yield {
          tag: "tool_call",
          call: { id: "c1", name: "update_item", arguments: args },
        };
      } else {
        yield { tag: "text", content: "Done." };
      }
      yield { tag: "done" };
    },
  };
  const agent = createAppAgent({ components, provider, invokeTool });
  assertEquals(agent.tools.map((t) => t.name), ["update_item"]);
  const turnId = parseTurnId("turn-contract-1");
  assert(turnId !== undefined);
  return Array.fromAsync(agent.handleTurn({
    turnId,
    message: "update it",
    history: [],
    sourceRequest: new Request("http://127.0.0.1/copilot/send"),
  }));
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
  const fixture = createFixture();
  const { calls, UpdateItem, components, invokeTool } = fixture;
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
  const events = await agentTurn(fixture, { id: "A&B/7", note: "hi" });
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
  const badEvents = await agentTurn(fixture, { id: "A&B/7", note: "bad" });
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
  assertEquals(calls.length, 3);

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

  await agentTurn(fixture, { id: 123, note: "hi" });
  assertEquals(calls.length, 3);
});

Deno.test("one swapOob component keeps identical OOB markup across HTTP, agent, MCP, and Lens", async () => {
  const UpdateNote = hsxComponent("/notes/:id", {
    methods: ["POST"],
    agentName: "update_note",
    describe: "Update a note with out-of-band swap markup.",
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
      return { text: `${params.id}:${note}` };
    },
    render: ({ text }) => <output id="note" swapOob="true">{text}</output>,
  });

  const components = [UpdateNote] as const;
  const invokeTool: AgentToolInvoker = ({ args, component, sourceRequest }) =>
    component.handle(toRequest(component, args, sourceRequest));
  const expectedFragment =
    '<output id="note" hx-swap-oob="true">A&amp;B/7:hi</output>';
  const expectedObservation = `HTTP 200\n${expectedFragment}`;

  // 1. HTTP consumer via serveComponents
  const httpRes = await serveComponents(
    components,
    new Request(`http://127.0.0.1${UpdateNote.bind({ id: "A&B/7" }).path}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ note: "hi" }),
    }),
  );
  assert(httpRes !== null);
  assertEquals(httpRes.status, 200);
  assertEquals(await httpRes.text(), expectedFragment);

  // 2. App Agent consumer via createAppAgent
  let step = 0;
  const provider: AIProvider = {
    async *stream() {
      if (step++ === 0) {
        yield {
          tag: "tool_call",
          call: {
            id: "c1",
            name: "update_note",
            arguments: { id: "A&B/7", note: "hi" },
          },
        };
      } else {
        yield { tag: "text", content: "Done." };
      }
      yield { tag: "done" };
    },
  };
  const agent = createAppAgent({ components, provider, invokeTool });
  const turnId = parseTurnId("turn-contract-oob-1");
  assert(turnId !== undefined);
  const events = await Array.fromAsync(agent.handleTurn({
    turnId,
    message: "update the note",
    history: [],
    sourceRequest: new Request("http://127.0.0.1/copilot/send"),
  }));
  const toolFrame = events.find(
    (e) => e.tag === "frame" && e.frame.data.includes("agent-result"),
  );
  assert(toolFrame?.tag === "frame");
  const escapedFragment = expectedFragment.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
  assert(
    new RegExp(
      `<div id="agent-tool-[^"]+" class="agent-result" hx-swap-oob="beforeend:#[^"]+">${escapedFragment}</div>`,
    ).test(toolFrame.frame.data),
    `Expected wrapped OOB tool frame, got: ${toolFrame.frame.data}`,
  );
  const okTranscript = events.find(
    (e) => e.tag === "transcript" && e.message.role === "tool_result",
  );
  assert(
    okTranscript?.tag === "transcript" &&
      okTranscript.message.role === "tool_result",
  );
  assertEquals(okTranscript.message.content, expectedObservation);
  assertEquals(okTranscript.message.isError, false);

  // 3. MCP consumer via createMcpHandler
  const mcp = createMcpHandler({ components, invokeTool });
  const mcpOk = await mcpPost(mcp, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "update_note", arguments: { id: "A&B/7", note: "hi" } },
  });
  assertEquals(mcpOk.status, 200);
  const mcpContent = (
    mcpOk.json.result as {
      content: ReadonlyArray<{ type: string; text: string }>;
    }
  ).content;
  assertEquals(mcpContent[0].text, expectedObservation);

  // 4. Lens manifest extraction via createHsxManifest
  const manifest = createHsxManifest({
    appName: "Contract Test",
    pages: [
      {
        name: "Note",
        path: "/notes/seed",
        render: () => <UpdateNote.Component text="seed" />,
      },
    ],
    components,
  });
  assertEquals(manifest.components.map((c) => c.agent?.name), ["update_note"]);
  const oobInteraction = manifest.interactions.find(
    (i) => i.tag === "output" && i.swapOob === "true",
  );
  assert(
    oobInteraction !== undefined,
    `Expected swapOob="true" interaction in manifest, got: ${
      JSON.stringify(manifest.interactions)
    }`,
  );
});
