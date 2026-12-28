import { assertEquals, assertStringIncludes } from "@std/assert";
import { handler } from "./server.tsx";

Deno.test("invoice-desk: MCP sends three lines to the desk", async () => {
  const response = await handler(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "send_invoice",
          arguments: {
            customer: "Aster",
            lines: [
              { text: "Paper", quantity: "2", price: "1.25" },
              { text: "Ink", quantity: "3", price: "3" },
              { text: "Postage", quantity: "1", price: "0.80" },
            ],
          },
        },
      }),
    }),
  );
  assertEquals(await response.json(), {
    jsonrpc: "2.0",
    id: 1,
    result: { content: [{ type: "text", text: "Invoice sent." }] },
  });
  const desk = await handler(new Request("http://localhost/"));
  assertStringIncludes(await desk.text(), "Aster · 3 lines · $12.30");
});
