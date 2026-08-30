import { assertEquals } from "@std/assert";
import { createMcpHandler } from "./mod.ts";

Deno.test("package entrypoint exports the MCP handler", () => {
  assertEquals(typeof createMcpHandler, "function");
});
