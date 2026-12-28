import { assert, assertEquals } from "@std/assert";
import { id, type Renderable } from "@srdjan/hsx";
import {
  createHsxManifest,
  type HsxPageSample,
  traceHsxSwap,
} from "@srdjan/hsx-lens";

const source = id("save");
const action = {
  id: "save",
  post: "/save",
  target: id("panel"),
  swap: "innerHTML",
} as const;
const save = <button type="button" {...action} swap="outerHTML">Save</button>;
const empty = <section id="panel" />;
const sample = (...content: Renderable[]): HsxPageSample => ({
  name: "Order",
  path: "/order",
  render: () => <main>{content}</main>,
});

const order = sample(
  save,
  <section id="panel">
    <output id="total">1</output>
    <button type="button" get="/again" target={id("total")}>Recompute</button>
  </section>,
  <section>
    <button type="button" id="refresh" get="/total" target={id("total")}>
      Refresh
    </button>
  </section>,
);

const warnings = (page: HsxPageSample, response: Renderable) => {
  const result = traceHsxSwap({ page, source, response });
  assert(result.ok);
  return result.value.warnings;
};
const failure = (page: HsxPageSample, response: Renderable = null) => {
  const result = traceHsxSwap({ page, source, response });
  assert(!result.ok);
  return result.error;
};

Deno.test("a valid page can lose the next button's target after a swap", () => {
  const manifest = createHsxManifest({ appName: "Shop", pages: [order] });
  assertEquals(manifest.warnings, []);
  const response = <section id="panel">Saved</section>;
  assertEquals(traceHsxSwap({ page: order, source, response }), {
    ok: true,
    value: {
      target: "#panel",
      swap: "outerHTML",
      warnings: [{
        tag: "missing_target",
        source: "#refresh",
        attr: "target",
        selector: "#total",
      }],
    },
  });
});

Deno.test("a replacement can restore IDs without duplicating them", () => {
  const response = (
    <section id="panel">
      <output id="total">2</output>
    </section>
  );
  assertEquals(warnings(order, response), []);
});

Deno.test("a single swap removes only the first HTML title from its response", () => {
  const response = (
    <section id="panel">
      <svg>
        <title id="icon">Icon</title>
      </svg>
      <title id="total">Saved</title>
      <title id="next">Next</title>
      <form id="check" get="/check" target="#next" indicator="#icon" />
    </section>
  );
  assertEquals(warnings(order, response), [{
    tag: "missing_target",
    source: "#refresh",
    attr: "target",
    selector: "#total",
  }]);
});

Deno.test("outerHTML can remove the source's own target", () => {
  assertEquals(warnings(sample(save, empty), <p>Saved</p>), [{
    tag: "missing_target",
    source: "#save",
    attr: "target",
    selector: "#panel",
  }]);
});

Deno.test("innerHTML keeps its target, checks new controls and omits old problems", () => {
  const page = sample(
    <form {...action} indicator="#busy" />,
    <form get="/old" target="#missing" />,
    <section id="panel">
      <span id="busy" />
    </section>,
  );
  const response = <form id="next" get="/next" target="#missing" />;
  assertEquals(warnings(page, response), [
    {
      tag: "missing_target",
      source: "#save",
      attr: "indicator",
      selector: "#busy",
    },
    {
      tag: "missing_target",
      source: "#next",
      attr: "target",
      selector: "#missing",
    },
  ]);
});

Deno.test("a new duplicate is reported once, even across the response boundary", () => {
  const page = sample(save, <i id="old" />, <i id="old" />, empty);
  const response = (
    <section id="panel">
      <i id="save" />
      <i id="save" />
      <i id="price" />
      <i id="price" />
    </section>
  );
  assertEquals(warnings(page, response), [
    { tag: "duplicate_id", selector: "#save" },
    { tag: "duplicate_id", selector: "#price" },
  ]);
});

Deno.test("both the source and the target must be unique", () => {
  assertEquals(failure(sample(empty)), {
    tag: "missing_source",
    selector: "#save",
  });
  assertEquals(failure(sample(save, save, empty)), {
    tag: "ambiguous_source",
    selector: "#save",
  });
  assertEquals(failure(sample(save)), {
    tag: "missing_target",
    selector: "#panel",
  });
  assertEquals(failure(sample(save, empty, empty)), {
    tag: "ambiguous_target",
    selector: "#panel",
  });
});

Deno.test("selection, status rules and partial updates need a browser", () => {
  const selected = <form {...action} select="#part" />;
  const status = <form {...action} statusSwap={{ 422: "swap:none" }} />;
  const oob = <form {...action} selectOob="#part" />;
  assertEquals(failure(sample(selected, empty)), {
    tag: "unsupported_swap",
    reason: "select",
  });
  assertEquals(failure(sample(status, empty)), {
    tag: "unsupported_swap",
    reason: "statusSwap",
  });
  assertEquals(failure(sample(oob, empty)), {
    tag: "unsupported_swap",
    reason: "selectOob",
  });
  assertEquals(failure(order, <section id="panel" swapOob="true" />), {
    tag: "unsupported_swap",
    reason: "swapOob",
  });
});

Deno.test("a compound selector or a morph is not an ID replacement", () => {
  const compound = <form {...action} target="#panel.active" />;
  const morph = <form {...action} swap="outerMorph" />;
  assertEquals(failure(sample(compound, empty)), {
    tag: "unsupported_swap",
    reason: "target",
  });
  assertEquals(failure(sample(morph, empty)), {
    tag: "unsupported_swap",
    reason: "swap",
  });
});

Deno.test("a failed render identifies the sample", () => {
  const BrokenPage = (): never => {
    throw "Invalid page";
  };
  const Broken = (): never => {
    throw new Error("No order");
  };
  assertEquals(failure(sample(<BrokenPage />)), {
    tag: "render_error",
    sample: "page",
    message: "Invalid page",
  });
  assertEquals(failure(order, <Broken />), {
    tag: "render_error",
    sample: "response",
    message: "No order",
  });
});

Deno.test("template contents cannot supply live IDs on either side of a swap", () => {
  const page = sample(
    <form {...action} />,
    <template id="blueprint">
      <i id="panel" />
    </template>,
    <div>
      <template id="panel" shadowrootmode="open" />
    </div>,
    empty,
  );
  const response = (
    <div>
      <template shadowrootmode="open">
        <i id="price" />
      </template>
      <template>
        <i id="price" />
      </template>
      <form get="/price" target="#price" indicator="#blueprint" />
    </div>
  );
  assertEquals(warnings(page, response), [{
    tag: "missing_target",
    source: "div > form",
    attr: "target",
    selector: "#price",
  }]);
});

Deno.test("a leading hyphen can start an ID but a class changes the selector", () => {
  const page = sample(
    <form {...action} target="#--panel" />,
    <div id="--panel" />,
  );
  const response = <form id="read" get="/" target="#-total" indicator="#a.b" />;
  assertEquals(warnings(page, response), [{
    tag: "missing_target",
    source: "#read",
    attr: "target",
    selector: "#-total",
  }]);
});

Deno.test("ignored controls keep their IDs but only active siblings need targets", () => {
  const page = sample(
    save,
    <section id="panel">
      <i id="total" />
    </section>,
    <div ignore>
      <form id="old" get="/" target="#total" />
    </div>,
    <form ignore get="/" target="#total" />,
  );
  const response = (
    <section id="panel">
      <div ignore>
        <form id="hidden" get="/" target="#total" />
      </div>
      <form get="/" target="#hidden" indicator="#old" />
      <form id="live" get="/" target="#total" />
    </section>
  );
  assertEquals(warnings(page, response), [{
    tag: "missing_target",
    source: "#live",
    attr: "target",
    selector: "#total",
  }]);
});

Deno.test("an ignored source cannot send a request", () => {
  assertEquals(failure(sample(<div ignore>{save}</div>, empty)), {
    tag: "unsupported_swap",
    reason: "method",
  });
});

Deno.test("only an ignored ancestor that survives can disable a new control", () => {
  const ignored = <div ignore id="panel" />;
  const response = <form id="panel" get="/" target="#absent" />;
  assertEquals(
    warnings(
      sample(<form {...action} />, ignored),
      <form get="/" target="#absent" />,
    ),
    [],
  );
  assertEquals(warnings(sample(save, <div ignore>{empty}</div>), response), []);
  assertEquals(warnings(sample(save, ignored), response), [{
    tag: "missing_target",
    source: "#panel",
    attr: "target",
    selector: "#absent",
  }]);
});

Deno.test("disabled swap flags and empty status rules leave an ordinary replacement", () => {
  const page = sample(<form {...action} statusSwap={{}} />, empty);
  const response = <output preserve={false} swapOob={false} />;
  assertEquals(traceHsxSwap({ page, source, response }), {
    ok: true,
    value: { target: "#panel", swap: "innerHTML", warnings: [] },
  });
});

Deno.test("preservation and out-of-band writes still matter inside ignored branches", () => {
  const preserved = (
    <div ignore>
      <span id="total" preserve />
    </div>
  );
  const oob = (
    <div ignore>
      <span id="total" swapOob />
    </div>
  );
  assertEquals(failure(order, preserved), {
    tag: "unsupported_swap",
    reason: "preserve",
  });
  assertEquals(failure(order, oob), {
    tag: "unsupported_swap",
    reason: "swapOob",
  });
});
