/**
 * Unit tests for GenUI widget catalog.
 *
 * Run with: deno test --allow-read --allow-net packages/hsx-widgets/catalog.test.ts
 */

import {
  assert,
  assertEquals,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import { hsxStyles } from "@srdjan/hsx-styles";
import { jsx } from "hsx/jsx-runtime";

import { fail, ok } from "@srdjan/hsx/regions";
import type { GenUIWidget } from "./genui-widget.ts";
import { createCatalog, type ToolDefinition } from "./catalog.ts";
import { createDesignGuidelines, formatForAI } from "./design-guidelines.ts";

// =============================================================================
// Test Widget
// =============================================================================

type GreetingProps = { readonly name: string; readonly greeting: string };

const greetingWidget: GenUIWidget<GreetingProps> = {
  tag: "hsx-greeting",
  description: "Displays a personalized greeting message",
  schema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Person's name" },
      greeting: { type: "string", description: "Greeting text" },
    },
    required: ["name", "greeting"],
  },
  category: "display",
  examples: [
    { prompt: "Greet Alice", props: { name: "Alice", greeting: "Hello" } },
  ],
  props: {
    validate(raw: unknown) {
      if (typeof raw !== "object" || raw === null) {
        return fail({ tag: "validation_error", message: "Expected object" });
      }
      const obj = raw as Record<string, unknown>;
      if (typeof obj.name !== "string") {
        return fail({
          tag: "validation_error",
          message: "Name required",
          field: "name",
        });
      }
      if (typeof obj.greeting !== "string") {
        return fail({
          tag: "validation_error",
          message: "Greeting required",
          field: "greeting",
        });
      }
      return ok({ name: obj.name, greeting: obj.greeting });
    },
  },
  styles: ".greeting { font-weight: 500; }",
  render(props: GreetingProps) {
    return jsx("div", {
      class: "greeting",
      children: `${props.greeting}, ${props.name}!`,
    });
  },
};

// =============================================================================
// Catalog Tests
// =============================================================================

Deno.test("createCatalog registers widgets by tag", () => {
  const catalog = createCatalog([greetingWidget]);
  assertEquals(catalog.widgets.size, 1);
  assertEquals(catalog.widgets.has("hsx-greeting"), true);
});

Deno.test("createCatalog rejects duplicate tags", () => {
  assertThrows(
    () => createCatalog([greetingWidget, greetingWidget]),
    Error,
    "Duplicate widget tag: hsx-greeting",
  );
});

Deno.test("toTools generates tool definitions from widgets", () => {
  const catalog = createCatalog([greetingWidget]);
  const tools = catalog.toTools();

  assertEquals(tools.length, 1);

  const greetingTool = tools.find(
    (t: ToolDefinition) => t.name === "hsx-greeting",
  );
  assertEquals(greetingTool !== undefined, true);
  assertStringIncludes(
    greetingTool!.description,
    "personalized greeting",
  );
  assertEquals(
    (greetingTool!.parameters as Record<string, unknown>).type,
    "object",
  );
});

Deno.test("toTools includes examples in description", () => {
  const catalog = createCatalog([greetingWidget]);
  const tools = catalog.toTools();
  const tool = tools.find((t: ToolDefinition) => t.name === "hsx-greeting")!;
  assertStringIncludes(tool.description, "Greet Alice");
});

Deno.test("toTools returns no tools for an empty catalog", () => {
  assertEquals(createCatalog([]).toTools(), []);
});

Deno.test("catalog.render produces HTML for valid props", () => {
  const catalog = createCatalog([greetingWidget]);
  const result = catalog.render("hsx-greeting", {
    name: "Alice",
    greeting: "Hello",
  });

  assertEquals(result.ok, true);
  if (result.ok) {
    assertStringIncludes(result.value, "Hello, Alice!");
    assertStringIncludes(result.value, 'data-widget="hsx-greeting"');
    assertStringIncludes(result.value, ".greeting { font-weight: 500; }");
  }
});

Deno.test("catalog.render returns error for unknown widget", () => {
  const catalog = createCatalog([greetingWidget]);
  const result = catalog.render("hsx-nonexistent", {});

  assertEquals(result.ok, false);
  if (!result.ok) {
    assertEquals(result.error.tag, "unknown_widget");
  }
});

Deno.test("catalog.render returns error for invalid props", () => {
  const catalog = createCatalog([greetingWidget]);
  const result = catalog.render("hsx-greeting", { name: 42 });

  assertEquals(result.ok, false);
  if (!result.ok) {
    assertEquals(result.error.tag, "validation_error");
  }
});

Deno.test("catalog.render returns error when a validator throws", () => {
  const throwing: GenUIWidget<GreetingProps> = {
    ...greetingWidget,
    props: {
      validate: () => {
        throw new Error("validator broke");
      },
    },
  };
  const result = createCatalog([throwing]).render("hsx-greeting", {});

  assertEquals(result, {
    ok: false,
    error: { tag: "render_error", message: "validator broke" },
  });
});

Deno.test("catalog.guidelines includes widget descriptions", () => {
  const catalog = createCatalog([greetingWidget], {
    designSystem: "Use indigo accent colors.",
  });
  const guidelines = catalog.guidelines();

  assertStringIncludes(guidelines, "hsx-greeting");
  assertStringIncludes(guidelines, "personalized greeting");
  assertStringIncludes(guidelines, "indigo accent");
});

// =============================================================================
// Design Guidelines Tests
// =============================================================================

Deno.test("createDesignGuidelines uses defaults", () => {
  const guidelines = createDesignGuidelines();
  assertStringIncludes(guidelines.typography, "Sentence case");
  assertStringIncludes(guidelines.constraints, "Streaming-safe");
});

Deno.test("the default guidelines name only tokens that hsx-styles sets", () => {
  const tokens = formatForAI(createDesignGuidelines()).match(/--[a-z][\w-]*/g);
  assert(tokens);
  for (const token of tokens) {
    assert(hsxStyles.includes(`${token}:`), `hsx-styles does not set ${token}`);
  }
});

Deno.test("createDesignGuidelines accepts overrides", () => {
  const guidelines = createDesignGuidelines({
    colors: "Custom color system",
  });
  assertEquals(guidelines.colors, "Custom color system");
  // Other fields use defaults
  assertStringIncludes(guidelines.typography, "Sentence case");
});

Deno.test("formatForAI produces structured string", () => {
  const guidelines = createDesignGuidelines();
  const formatted = formatForAI(guidelines);
  assertStringIncludes(formatted, "# Design System Guidelines");
  assertStringIncludes(formatted, "## Colors");
  assertStringIncludes(formatted, "## Typography");
  assertStringIncludes(formatted, "## Constraints");
});
