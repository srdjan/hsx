/** @jsxImportSource @srdjan/hsx/plain */
// Deno checks the scoped package source. Bun uses the file pragma above.
import type { JSX } from "@srdjan/hsx/jsx-runtime";
import { assertEquals } from "@std/assert";
import { route } from "./hsx-types.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";
import { renderHtml } from "./render.ts";

Deno.test("a button keeps its JSX source across component boundaries", () => {
  const legacy = { variant: "danger" };
  const Plain = (): JSX.Element => <button {...legacy}>Delete</button>;
  const Standard = () =>
    jsx("button", { variant: "danger", children: "Delete" });
  const StandardWrap = ({ children }: { children?: Renderable }) =>
    jsx("div", { children });
  const PlainWrap = ({ children }: { children?: Renderable }) => (
    <div>{children}</div>
  );
  assertEquals(
    renderHtml(
      <StandardWrap>
        <Plain />
      </StandardWrap>,
    ),
    '<div><button variant="danger">Delete</button></div>',
  );
  assertEquals(
    renderHtml(
      <PlainWrap>
        <Standard />
      </PlainWrap>,
    ),
    '<div><button data-variant="danger">Delete</button></div>',
  );
});

// @ts-expect-error plain buttons have no variant alias
void <button type="button" variant="danger" />;

Deno.test("plain and standard siblings keep their own tone rules", () => {
  assertEquals(
    renderHtml(
      <>
        <span {...{ tone: "warning" }} />
        {jsx("span", { tone: "info" })}
      </>,
    ),
    '<span tone="warning"></span><span data-tone="info"></span>',
  );
});

Deno.test("plain fragments preserve interactions, escaping and custom attributes", () => {
  assertEquals(
    renderHtml(
      <>
        <a get={route("/x").bind()}>{"<&"}</a>
        <x-action variant="danger" />
        <button type="button" data-variant="brand" />
      </>,
    ),
    '<a hx-get="/x" href="/x">&lt;&amp;</a><x-action variant="danger"></x-action><button type="button" data-variant="brand"></button>',
  );
});
