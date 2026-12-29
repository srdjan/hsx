// @light-fp adapter -- browser tests
/** Check the policy in Chrome, including violations before the load event. */
import { assertEquals } from "@std/assert";
import { event, hsxPage, id, pagePolicy, route } from "@srdjan/hsx";
import {
  changes,
  defer,
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";
import type { Page } from "playwright";
import { expect } from "playwright/test";
import { withChrome, withPage, withServer } from "./test_support.ts";

const header = "content-security-policy";

Deno.test("message-wall: the policy blocks active samples and the wall ignores requests", () =>
  withServer("message-wall", (url) =>
    withChrome(async (page) => {
      // Keep the form local even if the policy no longer blocks it.
      await page.route("https://example.invalid/**", (request) =>
        request.fulfill({ body: "The form left the wall." }));
      await page.goto(url);
      await page.setViewportSize({ width: 375, height: 800 });
      const messages = page.getByRole("list", { name: "Messages" });
      const blocked = page.getByRole("list", { name: "Blocked" });
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const send = async (sample: string) => {
        const message = page.getByLabel("Message", { exact: true });
        await message.clear();
        await button(sample).click();
        await expect(message).not.toHaveValue("");
        await button("Send").click();
      };

      await send("Bold");
      await expect(messages.locator("strong")).toHaveText("Hello!");
      await send("Button");
      await messages.getByRole("button", { name: "Test inside" }).click();
      await send("Link");
      await messages.getByRole("link", { name: "Change title" }).click();
      await expect(blocked).toContainText("script-src-elem");
      await expect(page).toHaveTitle("Message wall");
      await expect(page.getByText("No request yet.")).toBeVisible();
      await button("Test outside").click();
      await expect(page.getByText("Request received.")).toBeVisible();

      await send("Image");
      await expect(messages.getByRole("img", { name: "Blue dot" }))
        .toBeVisible();
      await expect(blocked).toContainText("script-src-attr");
      await expect(page).toHaveTitle("Message wall");
      const width = () =>
        page.evaluate(() =>
          document.documentElement.scrollWidth
        );
      assertEquals(await width(), 375);
      await page.setViewportSize({ width: 1280, height: 800 });
      assertEquals(await width(), 1280);

      await send("Form");
      const off = await page.getByRole("link", { name: "Policy off" })
        .getAttribute("href");
      await button("Send elsewhere").click({ noWaitAfter: true });
      // A locator would wait for the navigation that the policy blocks.
      await expect.poll(() =>
        page.evaluate(() =>
          document.querySelector('[aria-label="Blocked"]')?.textContent
        )
      ).toContain("form-action");

      await page.goto(new URL(off!, url).href);
      await expect(page).toHaveTitle("Image ran");
      await expect(button("Send elsewhere")).toBeDisabled();
      await messages.getByRole("link", { name: "Change title" }).click();
      await expect(page).toHaveTitle("Link ran");
    }, [
      { path: "", status: "script-src" },
      { path: "", status: "form-action" },
    ])));

/** Keep the reports across navigations. */
const recordViolations = async (page: Page) => {
  const reports = new Set<string>();
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("CSP: ")) reports.add(text.slice(5));
  });
  await page.addInitScript(() =>
    document.addEventListener(
      "securitypolicyviolation",
      (event) =>
        console.info(`CSP: ${location.hostname} ${event.effectiveDirective}`),
    )
  );
  return reports;
};

Deno.test("message-wall: streaming, live updates, bus events, prefetch and a boosted link work under the default policy", async () => {
  const ready = Promise.withResolvers<void>();
  const picked = event("picked");
  const feed = changes();
  let count = 3;
  const stock: Region<number, never> = {
    target: id("stock"),
    href: route("/stock").bind(),
    source: watch(feed.on(), () => Promise.resolve(ok(count))),
    view: (value) => <output>{value} available</output>,
    failed: () => <p role="alert">No stock data.</p>,
  };
  const policy = pagePolicy();
  const Shop = hsxPage(
    ({ next }: { readonly next: boolean }) => (
      <html lang="en">
        <head>
          <title>Shop</title>
        </head>
        <body>
          <input id="draft" aria-label="Draft" preserve />
          {next ? <h1>Order</h1> : (
            <>
              {place(stock, "Loading stock", true)}
              <p on={picked} act="set-text Selected">Choose a product</p>
              {defer(() => ready.promise.then(() => ok("Mug")), {
                fallback: <p>Loading product</p>,
                view: (name) => (
                  <button type="button" emit={picked}>{name}</button>
                ),
                failed: () => null,
              })}
              <a href="/order" behavior="boost">Order</a>
              <a href="/basket" prefetch>Basket</a>
            </>
          )}
        </body>
      </html>
    ),
    { policy },
  );

  await withPage((request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/stock") return serveRegion(request, stock);
    if (pathname === "/shop") return Shop.stream({ next: false });
    return Shop.render({ next: true });
  }, async (page) => {
    const reports = await recordViolations(page);
    try {
      const response = await page.goto(new URL("/shop", page.url()).href, {
        waitUntil: "commit",
      });
      assertEquals(response?.headers()[header], policy);
      await expect(page.getByText("Loading product")).toBeVisible();
      await expect(page.getByText("3 available")).toBeVisible();
      count = 2;
      feed.notify();
      await expect(page.getByText("2 available")).toBeVisible();
    } finally {
      ready.resolve();
    }
    await page.getByRole("button", { name: "Mug" }).click();
    await expect(page.getByText("Selected")).toBeVisible();
    await page.getByLabel("Draft").fill("Blue");
    await page.getByRole("link", { name: "Order" }).click();
    await expect(page.getByRole("heading", { name: "Order" })).toBeVisible();
    await expect(page.getByLabel("Draft")).toHaveValue("Blue");
    assertEquals([...reports], []);
  });
});

// Chrome resolves *.localhost itself. The Playwright HTTP client uses system
// DNS, so connect to the gallery address and keep the example's Host header.
const openExample = async (page: Page, gallery: string, name: string) => {
  const host = `${name}.localhost:${new URL(gallery).port}`;
  const get = (path: string) =>
    page.request.get(gallery + path, {
      headers: {
        host,
        "accept-encoding": "identity",
        "sec-fetch-mode": "navigate",
        accept: "text/html",
      },
      maxRedirects: 0,
    });
  const first = await get("/");
  const url = new URL(first.headers().location ?? "/", `http://${host}`);
  const response = first.status() === 303
    ? await get(url.pathname + url.search)
    : first;
  assertEquals(response.status(), 200, name);
  const policy = pagePolicy();
  await page.route(url.href, (request) =>
    request.fulfill({
      response,
      headers: { ...response.headers(), [header]: policy },
    }), { times: 1 });
  const shown = await page.goto(url.href);
  assertEquals(shown?.headers()[header], policy, name);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};

Deno.test("gallery: load each example with the default page policy", () =>
  withServer("gallery", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      const names = await page.getByRole("navigation", { name: "Examples" })
        .getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => link.getAttribute("href")!.slice(1))
        );
      const reports = await recordViolations(page);
      for (const name of names) await openExample(page, url, name);
      assertEquals([...reports], [
        // Room Change has one inline script that acts as the MCP host.
        "room-change.localhost script-src-elem",
      ]);
    }, { path: "", status: "script-src" }), {
    flags: ["--allow-env"],
    // Include Todos Copilot. Loading its page does not call the provider.
    env: { ANTHROPIC_API_KEY: "unused" },
  }));
