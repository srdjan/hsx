import { assertEquals, assertThrows } from "@std/assert";
import { id, renderHtml, route, ServerTabs } from "./mod.ts";

const overview = {
  key: "overview",
  label: "Overview",
  url: "/overview",
  render: () => "Overview panel",
} as const;
const details = {
  key: "details",
  label: "Details",
  url: route("/details").bind(),
  render: () => "Details panel",
} as const;
const tabs = {
  label: "Dashboard",
  current: "details",
  items: [overview, details],
} as const;

Deno.test("ServerTabs calls render only on the current item as its receiver", () => {
  const inactive = () => {
    throw new Error("Unavailable panel");
  };
  const active = { ...details, render: Object.prototype.toString };
  assertEquals(
    renderHtml(
      <ServerTabs
        {...tabs}
        items={[{ ...overview, render: inactive }, active]}
        panel={{
          class: "stack",
          "aria-label": "Question",
          "data-page-panel": true,
        }}
      />,
    ),
    '<div class="tabs"><nav aria-label="Dashboard"><a href="/overview">Overview</a><a href="/details" aria-current="page">Details</a></nav><section class="stack" aria-label="Question" data-page-panel>[object Object]</section></div>',
  );
});

Deno.test("ServerTabs replaces the wrapper and preserves or derives link IDs", () => {
  assertEquals(
    renderHtml(
      <ServerTabs
        {...tabs}
        replace={id("tabs")}
        items={[{ ...overview, id: "tab-overview" }, details]}
      />,
      { injectHtmx: false },
    ),
    '<div id="tabs" class="tabs"><nav aria-label="Dashboard"><a id="tab-overview" href="/overview" hx-get="/overview" hx-target="#tabs" hx-swap="outerHTML">Overview</a><a id="tabs-details" href="/details" aria-current="page" hx-get="/details" hx-target="#tabs" hx-swap="outerHTML">Details</a></nav><section>Details panel</section></div>',
  );
});

Deno.test("ServerTabs escapes only the replacement selector for a dotted ID", () => {
  assertEquals(
    renderHtml(
      <ServerTabs
        {...tabs}
        replace={id("tabs.list")}
        items={[{ ...details, id: "detail-link" }]}
      />,
      { injectHtmx: false },
    ),
    '<div id="tabs.list" class="tabs"><nav aria-label="Dashboard"><a id="detail-link" href="/details" aria-current="page" hx-get="/details" hx-target="#tabs\\00002elist" hx-swap="outerHTML">Details</a></nav><section>Details panel</section></div>',
  );
});

for (
  const [kind, url] of [["string", ""], ["route", route("").bind()]] as const
) {
  Deno.test(`ServerTabs keeps a native link for an empty ${kind} during replacement`, () => {
    assertEquals(
      renderHtml(
        <ServerTabs
          {...tabs}
          replace={id("tabs")}
          items={[{ ...details, url }]}
        />,
        { injectHtmx: false },
      ),
      '<div id="tabs" class="tabs"><nav aria-label="Dashboard"><a id="tabs-details" href="" aria-current="page" hx-get="" hx-target="#tabs" hx-swap="outerHTML">Details</a></nav><section>Details panel</section></div>',
    );
  });
}

Deno.test("ServerTabs reserves panel children for the selected view", () => {
  assertEquals(
    renderHtml(
      // @ts-expect-error a dynamic caller cannot replace the selected view
      <ServerTabs {...tabs} panel={{ children: "Other" }} />,
    ),
    '<div class="tabs"><nav aria-label="Dashboard"><a href="/overview">Overview</a><a href="/details" aria-current="page">Details</a></nav><section>Details panel</section></div>',
  );
});

Deno.test("ServerTabs requires a navigation label and one matching key", () => {
  assertThrows(
    () => renderHtml(<ServerTabs {...tabs} label=" " />),
    TypeError,
    "ServerTabs: expected a navigation label",
  );
  assertThrows(
    // @ts-expect-error the current key must be one of the item keys
    () => renderHtml(<ServerTabs {...tabs} current="missing" />),
    TypeError,
    "ServerTabs: missing current key",
  );
  const items = [{ ...overview, key: String("home") }];
  assertThrows(
    () => renderHtml(<ServerTabs {...tabs} items={items} />),
    TypeError,
    "ServerTabs: missing current key",
  );
  assertThrows(
    () => renderHtml(<ServerTabs {...tabs} items={[]} />),
    TypeError,
    "ServerTabs: missing current key",
  );
  assertThrows(
    () =>
      renderHtml(
        <ServerTabs {...tabs} items={[overview, overview, details]} />,
      ),
    TypeError,
    "ServerTabs items[1]: duplicate key",
  );
});

for (const wrapper of ["", "user name"]) {
  Deno.test(`ServerTabs rejects wrapper id "${wrapper}" with explicit link IDs`, () => {
    assertThrows(
      () =>
        renderHtml(
          <ServerTabs
            {...tabs}
            replace={id(wrapper)}
            items={[{ ...details, id: "detail-link" }]}
          />,
        ),
      TypeError,
      "ServerTabs: invalid wrapper id",
    );
  });
}

const replaceWith = (linkId: string) => () =>
  renderHtml(
    <ServerTabs
      {...tabs}
      replace={id("tabs")}
      items={[{ ...overview, id: linkId }, details]}
    />,
  );

Deno.test("ServerTabs requires distinct usable IDs for replacement links", () => {
  assertThrows(
    replaceWith(""),
    TypeError,
    "ServerTabs items[0]: invalid link id",
  );
  assertThrows(
    replaceWith("a b"),
    TypeError,
    "ServerTabs items[0]: invalid link id",
  );
  assertThrows(
    replaceWith("tabs"),
    TypeError,
    "ServerTabs items[0]: duplicate link id",
  );
  assertThrows(
    replaceWith("tabs-details"),
    TypeError,
    "ServerTabs items[1]: duplicate link id",
  );
  assertThrows(
    () =>
      renderHtml(
        <ServerTabs
          {...tabs}
          replace={id("tabs")}
          items={[{ ...overview, key: "a b" }, details]}
        />,
      ),
    TypeError,
    "ServerTabs items[0]: invalid link id",
  );
});
