import { assert, assertEquals } from "@std/assert";
import { id, type Renderable } from "@srdjan/hsx";
import {
  type HsxSwapError,
  traceHsxResponse,
  traceHsxSwap,
} from "@srdjan/hsx-lens";

const save = <form id="save" post="/save" target="#list" swap="innerHTML" />;
const page = (...content: Renderable[]) => ({
  name: "Orders",
  path: "/",
  render: () => <main>{content}</main>,
});
const source = id("save");
const total = <form id="refresh" get="/total" target="#total" />;
const list = (
  <section id="list">
    <output id="total" />
  </section>
);
const orders = page(save, list, <aside id="notice" />, total);
const respond = (response: Renderable, sample = orders) =>
  traceHsxResponse({ page: sample, source, response });
const declined = (
  reason: Extract<HsxSwapError, { tag: "unsupported_swap" }>["reason"],
) => ({ ok: false, error: { tag: "unsupported_swap", reason } } as const);

Deno.test("an out-of-band marker that HTMX reads in another way is declined", () => {
  for (
    const marker of [
      "morph",
      "innerHTML:.notice",
      "innerHTML:#notice:first",
      ":#notice",
    ]
  ) {
    const response = <p id="notice" swapOob={marker} />;
    assertEquals(respond(response), declined("swapOob"), marker);
  }
  assertEquals(respond(<p swapOob />), declined("swapOob"));
});

Deno.test("an out-of-band or preserved element on the page does not stop a trace", () => {
  const sample = page(save, <section id="list" swapOob preserve />);
  const swapped = traceHsxSwap({ page: sample, source, response: "Saved" });
  assert(swapped.ok);
  assert(respond("Saved", sample).ok);
});

Deno.test("a preserved element in a response is named even with an out-of-band mark", () => {
  const response = <p id="notice" preserve swapOob />;
  assertEquals(respond(response), declined("preserve"));
});

Deno.test("the response trace reports a source or a target that it cannot find", () => {
  assertEquals(respond(null, page(list)), {
    ok: false,
    error: { tag: "missing_source", selector: "#save" },
  });
  assertEquals(respond(null, page(save)), {
    ok: false,
    error: { tag: "missing_target", selector: "#list" },
  });
  const compound = <form id="save" post="/save" target="#list.open" />;
  assertEquals(respond(null, page(compound, list)), declined("target"));
  const twice = page(save, list, <i id="notice" />, <i id="notice" />);
  assertEquals(respond(<i id="notice" swapOob />, twice), {
    ok: false,
    error: { tag: "ambiguous_target", selector: "#notice" },
  });
});

Deno.test("an empty response without extra updates clears the target", () => {
  assertEquals(respond(null), {
    ok: true,
    value: {
      status: 200,
      rule: null,
      mainSkipped: null,
      writes: [{ kind: "main", target: "#list", swap: "innerHTML" }],
      warnings: [{
        tag: "missing_target",
        source: "#refresh",
        attr: "target",
        selector: "#total",
      }],
    },
  });
});

Deno.test("two updates of one target are declined", () => {
  const response = <p swapOob="beforeend:#list">Again</p>;
  assertEquals(respond(["Saved", response]), declined("swapOob"));
});

Deno.test("beforeend and afterbegin keep the contents of the target", () => {
  const response = (
    <>
      Saved
      <p swapOob="beforeend:#notice">
        <i id="new" />
      </p>
    </>
  );
  const sample = page(
    save,
    <section id="list" />,
    <aside id="notice">
      <output id="total" />
    </aside>,
    total,
  );
  const result = respond(response, sample);
  assert(result.ok);
  assertEquals(result.value.writes[1], {
    kind: "oob",
    target: "#notice",
    swap: "beforeend",
  });
  assertEquals(result.value.warnings, []);
});

Deno.test("a control that an update puts in an ignored element needs no target", () => {
  const response = (
    <p swapOob="innerHTML:#notice">
      <form get="/" target="#absent" />
    </p>
  );
  const sample = page(save, list, <aside id="notice" ignore />);
  const result = respond(["", response], sample);
  assert(result.ok);
  assertEquals(result.value.warnings, []);
});

Deno.test("an out-of-band mark inside a template that stays inert does nothing", () => {
  const response = (
    <template>
      <p id="notice" swapOob />
    </template>
  );
  const result = respond(response);
  assert(result.ok);
  assertEquals(result.value.writes.length, 1);
});

Deno.test("an element that sends no request needs no target", () => {
  const result = respond(<div id="total" target="#absent" />);
  assert(result.ok);
  assertEquals(result.value.warnings, []);
});
