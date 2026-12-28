import { assertEquals } from "@std/assert";
import { id } from "@srdjan/hsx";
import { traceHsxResponse } from "@srdjan/hsx-lens";

const submit = { post: "/save", target: id("results") };
const page = {
  name: "Orders",
  path: "/orders",
  render: () => (
    <main>
      <form id="save" {...submit} indicator="#notice" />
      <form id="cancel" post="/cancel" swap="none" />
      <form id="clear" {...submit} swap="innerHTML swapEmpty:true" />
      <form id="keep" {...submit} swap="innerHTML swapEmpty:false" />
      <form id="delay" {...submit} swap="innerHTML swap:1s" />
      <section id="results">
        <output id="total">12</output>
      </section>
      <section id="count">
        <span id="busy" />
      </section>
      <aside id="notice" />
      <form id="refresh" get="/total" target="#total" indicator="#busy" />
    </main>
  ),
};
const source = id("save");

Deno.test("an unwrapped out-of-band template supplies live targets", () => {
  const response = (
    <>
      <form id="check" get="/check" target="#label" />
      <template swapOob="innerHTML:#notice">
        <output id="total">14</output>
        <title id="label">Saved</title>
        <template>
          <span id="total" />
        </template>
      </template>
    </>
  );
  assertEquals(traceHsxResponse({ page, source, response }), {
    ok: true,
    value: {
      status: 200,
      rule: null,
      mainSkipped: null,
      writes: [
        { kind: "main", target: "#results", swap: "innerHTML" },
        { kind: "oob", target: "#notice", swap: "innerHTML" },
      ],
      warnings: [],
    },
  });
});

Deno.test("one response can move a target, duplicate an ID and remove an indicator", () => {
  const response = (
    <div>
      <p id="receipt">Confirmed</p>
      <div id="count" swapOob="innerHTML">
        <output id="total">14</output>
      </div>
      <aside id="notice" swapOob>
        <span id="receipt">Saved</span>
      </aside>
    </div>
  );
  assertEquals(traceHsxResponse({ page, source, response }), {
    ok: true,
    value: {
      status: 200,
      rule: null,
      mainSkipped: null,
      writes: [
        { kind: "main", target: "#results", swap: "innerHTML" },
        { kind: "oob", target: "#count", swap: "innerHTML" },
        { kind: "oob", target: "#notice", swap: "outerHTML" },
      ],
      warnings: [
        { tag: "duplicate_id", selector: "#receipt" },
        {
          tag: "missing_target",
          source: "#refresh",
          attr: "indicator",
          selector: "#busy",
        },
      ],
    },
  });
});

for (
  const [control, status, rule, mainSkipped] of [
    ["cancel", 200, null, "swap"],
    ["save", 403, "4xx", "noSwap"],
  ] as const
) {
  Deno.test(`${mainSkipped} still updates the notice and checks its controls`, () => {
    const response = (
      <>
        <p id="retry">Discarded</p>
        <aside id="notice" swapOob>
          <form id="again" post="/again" target="#retry" />
        </aside>
      </>
    );
    const sample = { page, source: id(control), response, status };
    assertEquals(traceHsxResponse(sample), {
      ok: true,
      value: {
        status,
        rule,
        mainSkipped,
        writes: [{ kind: "oob", target: "#notice", swap: "outerHTML" }],
        warnings: [{
          tag: "missing_target",
          source: "#again",
          attr: "target",
          selector: "#retry",
        }],
      },
    });
  });
}

const notice = <aside id="notice" swapOob>Saved</aside>;
const replacedResultsAndNotice = {
  ok: true,
  value: {
    status: 200,
    rule: null,
    mainSkipped: null,
    writes: [
      { kind: "main", target: "#results", swap: "innerHTML" },
      { kind: "oob", target: "#notice", swap: "outerHTML" },
    ],
    warnings: [{
      tag: "missing_target",
      source: "#refresh",
      attr: "target",
      selector: "#total",
    }],
  },
} as const;

Deno.test("a retained out-of-band template keeps its contents inert", () => {
  const response = (
    <>
      <p>Saved</p>
      <template id="notice" swapOob="outerHTML:#notice">
        <output id="total">14</output>
      </template>
    </>
  );
  assertEquals(
    traceHsxResponse({ page, source, response }),
    replacedResultsAndNotice,
  );
});

const noticeOnly = {
  whitespace: ["  ", notice],
  "a document title": (
    <>
      <title>Saved</title>
      {notice}
    </>
  ),
};
for (const [content, response] of Object.entries(noticeOnly)) {
  Deno.test(`${content} beside the notice leaves the results alone`, () => {
    assertEquals(traceHsxResponse({ page, source, response }), {
      ok: true,
      value: {
        status: 200,
        rule: null,
        mainSkipped: "empty",
        writes: [{ kind: "oob", target: "#notice", swap: "outerHTML" }],
        warnings: [],
      },
    });
  });
}

Deno.test("swapEmpty:false keeps the results even without extra updates", () => {
  assertEquals(traceHsxResponse({ page, source: id("keep"), response: " " }), {
    ok: true,
    value: {
      status: 200,
      rule: null,
      mainSkipped: "empty",
      writes: [],
      warnings: [],
    },
  });
});

Deno.test("nonblank text beside an extra update replaces the main content", () => {
  const Message = () => "Order placed";
  const response = (
    <>
      {notice}
      <Message />
    </>
  );
  const result = traceHsxResponse({ page, source, response });
  assertEquals(result, replacedResultsAndNotice);
});

Deno.test("swapEmpty clears the main target even when only an extra remains", () => {
  const result = traceHsxResponse({
    page,
    source: id("clear"),
    response: notice,
  });
  assertEquals(result, replacedResultsAndNotice);
});

Deno.test("empty main content cannot hide an unsupported swap delay", () => {
  const result = traceHsxResponse({
    page,
    source: id("delay"),
    response: notice,
  });
  assertEquals(result, {
    ok: false,
    error: { tag: "unsupported_swap", reason: "swap" },
  });
});

Deno.test("the main write cannot create a destination for the same response", () => {
  const response = (
    <>
      <output id="total" />
      <p id="new" />
      <p swapOob="innerHTML:#new">Too late</p>
    </>
  );
  assertEquals(traceHsxResponse({ page, source, response }), {
    ok: true,
    value: {
      status: 200,
      rule: null,
      mainSkipped: null,
      writes: [{ kind: "main", target: "#results", swap: "innerHTML" }],
      warnings: [{ tag: "missing_oob_target", selector: "#new" }],
    },
  });
});

Deno.test("the response trace refuses hx-partial routing", () => {
  const response = <hx-partial target={id("notice")}>Done</hx-partial>;
  assertEquals(traceHsxResponse({ page, source, response }), {
    ok: false,
    error: { tag: "unsupported_swap", reason: "partial" },
  });
});

const conflicts = {
  "overlapping targets": (
    <>
      <p>Saved</p>
      <output id="total" swapOob />
    </>
  ),
  "nested updates": (
    <div id="count" swapOob>
      <aside id="notice" swapOob />
    </div>
  ),
};
for (const [name, response] of Object.entries(conflicts)) {
  Deno.test(`the response trace refuses ${name}`, () => {
    assertEquals(traceHsxResponse({ page, source, response }), {
      ok: false,
      error: { tag: "unsupported_swap", reason: "swapOob" },
    });
  });
}
