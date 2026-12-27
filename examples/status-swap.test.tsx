// @light-fp adapter -- browser tests
/**
 * Real-browser contract test for HTMX 4 statusSwap vs HtmxConfig.noSwap
 * precedence using hsxPage() and the packaged /static/htmx.js runtime.
 */
import type { Page } from "playwright";
import { expect } from "playwright/test";
import { hsxPage, HtmxConfig, id, type Renderable } from "@srdjan/hsx";
import { withPage } from "./test_support.ts";

/** Opens the page. Its POST to /validate answers with the expected 422. */
function withStatusPage(
  pageDef: ReturnType<typeof hsxPage>,
  onValidate: () => Response,
  body: (page: Page) => Promise<void>,
): Promise<void> {
  return withPage(
    (request) =>
      new URL(request.url).pathname === "/validate" && request.method === "POST"
        ? onValidate()
        : pageDef.render(),
    body,
    { path: "/validate", status: 422 },
  );
}

async function clickAndWaitForValidate(
  page: Page,
  selector: string,
): Promise<void> {
  const done = page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        document.addEventListener("htmx:after:request", () => resolve(), {
          once: true,
        });
      }),
  );
  await page.click(selector);
  await done;
}

function makeTestPage(options: {
  readonly headExtra?: Renderable;
  readonly body: Renderable;
}): ReturnType<typeof hsxPage> {
  return hsxPage(() => (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <title>Status Swap Precedence</title>
        {options.headExtra}
      </head>
      <body>
        <main>{options.body}</main>
      </body>
    </html>
  ));
}

Deno.test("HTMX 4 statusSwap precedence against HSX default noSwap", async () => {
  const exactTarget = id("exact-errors");
  const tensTarget = id("tens-errors");
  const hundredsTarget = id("hundreds-errors");
  const conflictExact = id("conflict-exact");
  const conflictTens = id("conflict-tens");
  const noneTarget = id("none-errors");

  const pageDef = makeTestPage({
    body: (
      <div>
        <button
          id="btn-422"
          type="button"
          post="/validate"
          statusSwap={{ "422": `target:${exactTarget} swap:innerHTML` }}
        >
          Exact 422
        </button>
        <div id="exact-errors">initial</div>

        <button
          id="btn-42x"
          type="button"
          post="/validate"
          statusSwap={{ "42x": `target:${tensTarget} swap:innerHTML` }}
        >
          Tens 42x
        </button>
        <div id="tens-errors">initial</div>

        <button
          id="btn-4xx"
          type="button"
          post="/validate"
          statusSwap={{ "4xx": `target:${hundredsTarget} swap:innerHTML` }}
        >
          Hundreds 4xx
        </button>
        <div id="hundreds-errors">initial</div>

        <button
          id="btn-conflict"
          type="button"
          post="/validate"
          statusSwap={{
            "422": `target:${conflictExact} swap:innerHTML`,
            "42x": `target:${conflictTens} swap:innerHTML`,
          }}
        >
          422 beats 42x
        </button>
        <div id="conflict-exact">initial</div>
        <div id="conflict-tens">initial</div>

        <button
          id="btn-none-oob"
          type="button"
          post="/validate"
          swap="none"
          statusSwap={{ "422": `target:${noneTarget}` }}
        >
          Swap none with OOB
        </button>
        <div id="none-errors">initial</div>
        <div id="oob-banner">before</div>
      </div>
    ),
  });

  await withStatusPage(
    pageDef,
    () =>
      new Response(
        '<p class="err">Validation failed</p><div id="oob-banner" hx-swap-oob="true">OOB error</div>',
        {
          status: 422,
          headers: { "content-type": "text/html; charset=utf-8" },
        },
      ),
    async (page) => {
      // 422 overrides default noSwap [204, 304, "4xx", "5xx"]
      await clickAndWaitForValidate(page, "#btn-422");
      await expect(page.locator("#exact-errors")).toContainText(
        "Validation failed",
      );

      // 42x overrides default noSwap
      await clickAndWaitForValidate(page, "#btn-42x");
      await expect(page.locator("#tens-errors")).toContainText(
        "Validation failed",
      );

      // 4xx is suppressed by default noSwap
      await clickAndWaitForValidate(page, "#btn-4xx");
      await expect(page.locator("#hundreds-errors")).toHaveText("initial");

      // Exact 422 wins over 42x
      await clickAndWaitForValidate(page, "#btn-conflict");
      await expect(page.locator("#conflict-exact")).toContainText(
        "Validation failed",
      );
      await expect(page.locator("#conflict-tens")).toHaveText("initial");

      // swap="none" + target-only override keeps main target unchanged while OOB still updates
      await clickAndWaitForValidate(page, "#btn-none-oob");
      await expect(page.locator("#none-errors")).toHaveText("initial");
      await expect(page.locator("#oob-banner")).toHaveText("OOB error");
    },
  );
});

Deno.test("HTMX 4 statusSwap 4xx fires when HtmxConfig narrows noSwap to [204, 304]", async () => {
  const errors = id("errors");
  const pageDef = makeTestPage({
    headExtra: <HtmxConfig noSwap={[204, 304]} />,
    body: (
      <div>
        <button
          id="btn-4xx"
          type="button"
          post="/validate"
          statusSwap={{ "4xx": `target:${errors} swap:innerHTML` }}
        >
          Hundreds 4xx
        </button>
        <div id="errors">initial</div>
      </div>
    ),
  });

  await withStatusPage(
    pageDef,
    () =>
      new Response('<p class="err">Validation failed</p>', {
        status: 422,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    async (page) => {
      await clickAndWaitForValidate(page, "#btn-4xx");
      await expect(page.locator("#errors")).toContainText("Validation failed");
    },
  );
});
