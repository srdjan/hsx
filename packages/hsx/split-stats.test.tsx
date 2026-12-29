import { assertEquals, assertThrows } from "@std/assert";
import { renderHtml, SplitStats } from "./mod.ts";

const tea = { label: "Tea", value: 7, tone: "accent" } as const;
const coffee = { label: "Coffee", value: 3, tone: "success" } as const;

Deno.test("SplitStats keeps the share, data value and count together", () => {
  assertEquals(
    renderHtml(<SplitStats parts={[tea, coffee]} />),
    '<dl class="stats" data-variant="split"><div data-tone="accent" style="--share:7;"><dt>Tea</dt><dd><data value="7">7</data></dd></div><div data-tone="success" style="--share:3;"><dt>Coffee</dt><dd><data value="3">3</data></dd></div></dl>',
  );
  assertEquals(
    renderHtml(
      <SplitStats
        parts={[{ ...tea, label: "Tea & milk", value: 8 }, coffee]}
      />,
    ),
    '<dl class="stats" data-variant="split"><div data-tone="accent" style="--share:8;"><dt>Tea &amp; milk</dt><dd><data value="8">8</data></dd></div><div data-tone="success" style="--share:3;"><dt>Coffee</dt><dd><data value="3">3</data></dd></div></dl>',
  );
});

Deno.test("SplitStats keeps all zeros and omits an empty list", () => {
  assertEquals(
    renderHtml(
      <SplitStats parts={[{ ...tea, value: 0 }, { ...coffee, value: 0 }]} />,
    ),
    '<dl class="stats" data-variant="split"><div data-tone="accent" style="--share:0;"><dt>Tea</dt><dd><data value="0">0</data></dd></div><div data-tone="success" style="--share:0;"><dt>Coffee</dt><dd><data value="0">0</data></dd></div></dl>',
  );
  assertEquals(renderHtml(<SplitStats parts={[]} />), "");
});

Deno.test("SplitStats identifies the part with a repeated or unknown tone", () => {
  assertThrows(
    () =>
      renderHtml(<SplitStats parts={[tea, { ...coffee, tone: "accent" }]} />),
    TypeError,
    "SplitStats parts[1]: duplicate tone",
  );
  assertThrows(
    // @ts-expect-error dynamic callers can pass an unknown tone
    () => renderHtml(<SplitStats parts={[{ ...tea, tone: "custom" }]} />),
    TypeError,
    "SplitStats parts[0]: invalid tone",
  );
});

const withCount = (value: number) => () =>
  renderHtml(<SplitStats parts={[tea, { ...coffee, value }]} />);

Deno.test("SplitStats requires non-negative safe integer counts", () => {
  const message =
    "SplitStats parts[1]: expected a non-negative safe integer value";
  assertThrows(withCount(-1), TypeError, message);
  assertThrows(withCount(1.5), TypeError, message);
  assertThrows(withCount(NaN), TypeError, message);
  assertThrows(withCount(Infinity), TypeError, message);
  assertThrows(withCount(9007199254740992), TypeError, message);
});
