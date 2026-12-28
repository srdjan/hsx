import { assertEquals } from "@std/assert";
import { id } from "@srdjan/hsx";
import { traceHsxSwap } from "@srdjan/hsx-lens";

const edit = {
  source: id("editor"),
  page: {
    name: "Copy desk",
    path: "/",
    render: () => (
      <main>
        <form
          id="editor"
          post="/save"
          target="this"
          swap="outerHTML"
          statusSwap={{
            409: "swap:outerHTML",
            422: "target:#feedback swap:innerHTML",
            429: "",
            "42x": "target:#feedback",
            "4xx": "swap:none",
            "5xx": "select:#notice",
          }}
        >
          <output id="feedback" />
        </form>
        <button type="button" id="check" get="/check" target="#feedback">
          Check
        </button>
      </main>
    ),
  },
  response: <p>Check the headline</p>,
};

Deno.test("422 updates the feedback even when 4xx normally skips the swap", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 422 }), {
    ok: true,
    value: {
      status: 422,
      rule: "422",
      target: "#feedback",
      swap: "innerHTML",
      warnings: [],
    },
  });
});

Deno.test("409 replaces the form and exposes the next broken interaction", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 409 }), {
    ok: true,
    value: {
      status: 409,
      rule: "409",
      target: "#editor",
      swap: "outerHTML",
      warnings: [{
        tag: "missing_target",
        source: "#check",
        attr: "target",
        selector: "#feedback",
      }],
    },
  });
});

Deno.test("an empty rule falls through to the narrower wildcard and keeps the swap", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 429, noSwap: [] }), {
    ok: true,
    value: {
      status: 429,
      rule: "42x",
      target: "#feedback",
      swap: "outerHTML",
      warnings: [{
        tag: "missing_target",
        source: "#check",
        attr: "target",
        selector: "#feedback",
      }],
    },
  });
});

Deno.test("no matching rule keeps the control's own target and swap", () => {
  const response = (
    <section>
      <output id="feedback" />
    </section>
  );
  assertEquals(traceHsxSwap({ ...edit, status: 201, response }), {
    ok: true,
    value: {
      status: 201,
      rule: null,
      target: "#editor",
      swap: "outerHTML",
      warnings: [],
    },
  });
});

Deno.test("noSwap wins ties at each level, but a narrower rule wins first", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 422, noSwap: [422] }), {
    ok: true,
    value: {
      status: 422,
      rule: "422",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
  assertEquals(traceHsxSwap({ ...edit, status: 429, noSwap: ["42x"] }), {
    ok: true,
    value: {
      status: 429,
      rule: "42x",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
  assertEquals(traceHsxSwap({ ...edit, status: 403 }), {
    ok: true,
    value: {
      status: 403,
      rule: "4xx",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
});

Deno.test("a custom noSwap list can expose an explicit swap:none", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 403, noSwap: [204, 304] }), {
    ok: true,
    value: {
      status: 403,
      rule: "4xx",
      swap: "none",
      reason: "swap",
      warnings: [],
    },
  });
});

Deno.test("a suppressed main swap cannot rule out an out-of-band update", () => {
  const response = <output id="feedback" swapOob="true" />;
  assertEquals(traceHsxSwap({ ...edit, status: 204, response: null }), {
    ok: true,
    value: {
      status: 204,
      rule: "204",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
  assertEquals(traceHsxSwap({ ...edit, status: 403, response }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "swapOob" },
  });
});

Deno.test("an unsupported status rule matters only when selected", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 500 }), {
    ok: true,
    value: {
      status: 500,
      rule: "5xx",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
  assertEquals(traceHsxSwap({ ...edit, status: 500, noSwap: [] }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "statusSwap" },
  });
});

const editor = (statusSwap?: Record<string, string>) => ({
  name: "Editor",
  path: "/",
  render: () => (
    <main>
      <form
        id="editor"
        post="/save"
        target="#primary"
        swap="innerHTML"
        statusSwap={statusSwap}
      />
      <div id="primary" />
    </main>
  ),
});

Deno.test("Lens declines target:this overrides and swap modifiers", () => {
  const page = editor({
    409: "target:this swap:outerHTML",
    422: "swap:innerHTML settle:1s",
  });
  assertEquals(traceHsxSwap({ ...edit, page, status: 409 }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "statusSwap" },
  });
  assertEquals(traceHsxSwap({ ...edit, page, status: 422 }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "statusSwap" },
  });
});

Deno.test("a control without rules keeps its ID target or uses the page policy", () => {
  const page = editor();
  assertEquals(traceHsxSwap({ ...edit, page, status: 100 }), {
    ok: true,
    value: {
      status: 100,
      rule: null,
      target: "#primary",
      swap: "innerHTML",
      warnings: [],
    },
  });
  assertEquals(traceHsxSwap({ ...edit, page, status: 599 }), {
    ok: true,
    value: {
      status: 599,
      rule: "5xx",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
});

Deno.test("a rule absent from the rendered attributes cannot override noSwap", () => {
  const statusSwap = Object.defineProperty({}, "422", {
    get() {
      throw new Error("Hidden rule");
    },
  });
  const page = editor(statusSwap);
  assertEquals(traceHsxSwap({ ...edit, page, status: 422 }), {
    ok: true,
    value: {
      status: 422,
      rule: "4xx",
      swap: "none",
      reason: "noSwap",
      warnings: [],
    },
  });
});

Deno.test("Lens declines getters that can change their own or another status rule", () => {
  const rules = {
    get 422() {
      Object.defineProperty(rules, "422", { value: "swap:none" });
      return "swap:innerHTML";
    },
  };
  const page = editor(rules);
  assertEquals(traceHsxSwap({ ...edit, page, status: 422 }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "statusSwap" },
  });
  const adjacent = {
    get 409() {
      Object.defineProperty(adjacent, "422", { value: "swap:innerHTML" });
      return "swap:outerHTML";
    },
    422: "swap:none",
  };
  assertEquals(traceHsxSwap({ ...edit, page: editor(adjacent), status: 422 }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "statusSwap" },
  });
});

Deno.test("a later sibling cannot change an already rendered status rule", () => {
  const rules = { 422: "swap:outerHTML" };
  const Change = () => {
    Object.defineProperty(rules, "422", { value: "swap:none" });
    return null;
  };
  const page = editor(rules);
  const response = <div id="primary" />;
  assertEquals(
    traceHsxSwap({
      status: 422,
      source: edit.source,
      page: {
        ...page,
        render: () => (
          <>
            {page.render()}
            <Change />
          </>
        ),
      },
      response,
    }),
    {
      ok: true,
      value: {
        status: 422,
        rule: "422",
        target: "#primary",
        swap: "outerHTML",
        warnings: [],
      },
    },
  );
});

Deno.test("an invalid HTTP status cannot select a rule", () => {
  assertEquals(traceHsxSwap({ ...edit, status: 600 }), {
    ok: false,
    error: { tag: "invalid_status", status: 600 },
  });
  assertEquals(traceHsxSwap({ ...edit, status: 422.5 }), {
    ok: false,
    error: { tag: "invalid_status", status: 422.5 },
  });
});
