// @light-fp adapter -- browser tests
/**
 * Uses a region in Chrome: the fallback, the state, changes, and access.
 */
import { assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { expect } from "playwright/test";
import { hsxPage, id, route } from "@srdjan/hsx";
import {
  fail,
  ok,
  place,
  type Region,
  serveRegion,
  watch,
} from "@srdjan/hsx/regions";
import { withPage } from "./test_support.ts";

const stockRoute = route("/stock");

/** A stock count with a change feed, and its region. */
const createStock = () => {
  const wakes = new Set<() => void>();
  let count = 3;
  const region: Region<number, never> = {
    target: id("stock"),
    href: stockRoute.bind(),
    source: watch((wake) => {
      wakes.add(wake);
      return () => wakes.delete(wake);
    }, () => Promise.resolve(ok(count))),
    view: (value) => value > 0 ? <output>{value} available</output> : null,
    failed: () => <p role="alert">No stock data.</p>,
  };
  return {
    region,
    set(next: number) {
      count = next;
      wakes.forEach((wake) => wake());
    },
    subscriptions: () => wakes.size,
  };
};

const pageWith = (region: Region<number, never>, live: boolean) =>
  hsxPage(() => (
    <html lang="en">
      <head>
        <title>Stock</title>
      </head>
      <body>
        <main>{place(region, <p>Loading</p>, live)}</main>
      </body>
    </html>
  ));

Deno.test("a live region shows its fallback, its state, and each change", async () => {
  const stock = createStock();
  const gate = Promise.withResolvers<void>();
  const Page = pageWith(stock.region, true);
  await withPage(async (request) => {
    if (!stockRoute.match(new URL(request.url).pathname)) return Page.render();
    await gate.promise;
    return serveRegion(request, stock.region);
  }, async (page) => {
    await expect(page.getByText("Loading")).toBeVisible();
    gate.resolve();
    await expect(page.locator("#stock")).toHaveText("3 available");
    await expect(page.getByText("Loading")).toHaveCount(0);
    stock.set(2);
    await expect(page.locator("#stock")).toHaveText("2 available");
    stock.set(0);
    await expect(page.locator("#stock output")).toHaveCount(0);
    assertEquals(stock.subscriptions(), 1);

    await page.goto("about:blank");
    await expect.poll(() => stock.subscriptions()).toBe(0);
  });
});

const refreshablePage = <E,>(region: Region<number, E>) =>
  hsxPage(() => (
    <html lang="en">
      <head>
        <title>Stock</title>
      </head>
      <body>
        {place(region, "Loading", true)}
        <button
          type="button"
          get={region.href}
          target={region.target}
          swap="innerHTML"
        >
          Refresh
        </button>
      </body>
    </html>
  ));

async function refreshStock(page: Page) {
  const refresh = page.getByRole("button", { name: "Refresh" });
  const request = await refresh.evaluateHandle(() => {
    const state = { done: false };
    document.addEventListener("htmx:after:request", () => {
      state.done = true;
    }, { once: true });
    return state;
  });
  await refresh.click();
  await page.waitForFunction((state) => state.done, request);
}

Deno.test("a live region keeps the newest revision across HTTP and SSE", async () => {
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const fault = Promise.withResolvers<void>();
  let current = 1;
  const region = {
    target: id("stock"),
    href: stockRoute.bind(),
    revision: (value: number) => value,
    source: async function* () {
      yield ok(current);
      await captured.promise;
      yield ok(3);
      await resume.promise;
      yield ok(4);
      yield ok(6);
      await fault.promise;
      yield fail("unavailable");
    },
    view: (value: number) => <output>Revision {value}</output>,
    failed: () => <p role="alert">No stock data.</p>,
  };
  const Page = refreshablePage(region);
  await withPage(async (request) => {
    if (!stockRoute.match(new URL(request.url).pathname)) return Page.render();
    const response = await serveRegion(request, region);
    if (!request.headers.get("accept")?.includes("text/event-stream")) {
      captured.resolve();
      await release.promise;
    }
    return response;
  }, async (page) => {
    const panel = page.locator("#stock");
    const refresh = page.getByRole("button", { name: "Refresh" });
    await expect(panel).toHaveText("Revision 1");
    const updates = await panel.evaluateHandle((el) => {
      const texts: string[] = [];
      new MutationObserver(() => texts.push(el.textContent ?? ""))
        .observe(el, { childList: true, subtree: true, characterData: true });
      const state = { texts, refreshed: false };
      document.addEventListener("htmx:after:request", () => {
        state.refreshed = true;
      }, { once: true });
      return state;
    });
    current = 2;
    await refresh.click();
    await expect(panel).toHaveText("Revision 3");
    release.resolve();
    await page.waitForFunction((state) => state.refreshed, updates);
    current = 5;
    await refresh.click();
    await expect(panel).toHaveText("Revision 5");
    resume.resolve();
    await expect(panel).toHaveText("Revision 6");
    assertEquals(await updates.evaluate((state) => state.texts), [
      "Revision 3",
      "Revision 5",
      "Revision 6",
    ]);

    fault.resolve();
    await expect(panel).toHaveText("No stock data.");
    await refreshStock(page);
    assertEquals(await panel.textContent(), "No stock data.");
    current = 6;
    await refreshStock(page);
    assertEquals(await panel.textContent(), "Revision 6");
  });
});

for (
  const [early, initial, expected] of [
    [1, "1 available", "5 available"],
    [8, "8 available", "8 available"],
  ] as const
) {
  Deno.test(`streamed revision 5 and early refresh ${early} keep the newest state`, async () => {
    const stock = createStock();
    stock.set(early);
    const region = { ...stock.region, revision: (value: number) => value };
    const release = Promise.withResolvers<void>();
    const snapshot = {
      ...region,
      source: async function* () {
        await release.promise;
        yield ok(5);
      },
    };
    const Page = refreshablePage(snapshot);
    await withPage((request) => {
      const { pathname } = new URL(request.url);
      if (stockRoute.match(pathname)) return serveRegion(request, region);
      return pathname === "/stream" ? Page.stream() : new Response("Ready");
    }, async (page) => {
      await page.goto(new URL("/stream", page.url()).href, {
        waitUntil: "commit",
      });
      const panel = page.locator("#stock");
      await expect(panel).toHaveText(initial);
      await refreshStock(page);
      release.resolve();
      await page.waitForLoadState("load");
      assertEquals(await panel.textContent(), expected);
      stock.set(9);
      await expect(panel).toHaveText("9 available");
    });
  });
}

Deno.test("a region that is not live loads one time", async () => {
  const stock = createStock();
  const Page = pageWith(stock.region, false);
  const requests: string[] = [];
  await withPage((request) => {
    const { pathname } = new URL(request.url);
    if (!stockRoute.match(pathname)) return Page.render();
    requests.push(request.headers.get("accept") ?? "");
    return serveRegion(request, stock.region);
  }, async (page) => {
    await expect(page.locator("#stock")).toHaveText("3 available");
  });
  assertEquals(requests, ["text/html"]);
  assertEquals(stock.subscriptions(), 0);
});

Deno.test("the route checks the access again after the time limit", async () => {
  const stock = createStock();
  const Page = pageWith(stock.region, true);
  let allowed = true;
  await withPage(
    (request) => {
      if (!stockRoute.match(new URL(request.url).pathname)) {
        return Page.render();
      }
      return allowed
        ? serveRegion(request, stock.region, { maxAgeMs: 200 })
        : new Response("Forbidden", { status: 403 });
    },
    async (page) => {
      await expect(page.locator("#stock")).toHaveText("3 available");
      allowed = false;
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 10_000 });
      await expect(page.locator("#stock output")).toHaveCount(0);
      assertEquals(stock.subscriptions(), 0);
    },
    { path: "/stock", status: 403 },
  );
});

Deno.test("a live region with morph keeps the node, the text, the selection, and the focus", async () => {
  const wakes = new Set<() => void>();
  let rows = ["Tea"];
  const region: Region<readonly string[], never> = {
    target: id("orders"),
    href: stockRoute.bind(),
    source: watch((wake) => {
      wakes.add(wake);
      return () => wakes.delete(wake);
    }, () => Promise.resolve(ok(rows))),
    view: (items) => (
      <ul>
        {items.map((item) => (
          <li>
            {item}
          </li>
        ))}
        <li>
          <label for="note">Note</label>
          <input id="note" name="note" value="" />
        </li>
      </ul>
    ),
    failed: () => <p role="alert">No orders.</p>,
  };
  const Page = hsxPage(() => (
    <html lang="en">
      <head>
        <title>Orders</title>
      </head>
      <body>
        <main>{place(region, <p>Loading</p>, "morph")}</main>
      </body>
    </html>
  ));
  await withPage(
    (request) =>
      stockRoute.match(new URL(request.url).pathname)
        ? serveRegion(request, region)
        : Page.render(),
    async (page) => {
      const note = page.getByLabel("Note");
      await note.fill("two sugars");
      const before = await note.elementHandle();
      await note.evaluate((input: HTMLInputElement) =>
        input.setSelectionRange(4, 10)
      );

      rows = ["Coffee", "Tea"];
      wakes.forEach((wake) => wake());
      await expect(page.getByRole("listitem")).toHaveText([
        "Coffee",
        "Tea",
        "Note",
      ]);

      assertEquals(
        await note.evaluate(
          (input: HTMLInputElement, old) => [
            input === old,
            input.value,
            input.selectionStart,
            input.selectionEnd,
            document.activeElement === input,
          ],
          before,
        ),
        [true, "two sugars", 4, 10, true],
      );
    },
  );
});
