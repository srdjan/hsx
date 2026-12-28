// @light-fp adapter -- browser tests for Trace Explorer
import type { Page, Request, Route } from "playwright";
import { expect } from "playwright/test";
import { withChrome, withServer } from "../test_support.ts";

const explorer = (run: (page: Page, url: string) => Promise<void>) =>
  withServer("trace-explorer", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      await run(page, url);
    }));

// Hold a real response until the next user action has finished.
async function delayResponse(
  page: Page,
  path: string,
  send: () => Promise<void>,
) {
  let route!: Route;
  await page.route(path, (match) => {
    route = match;
  }, { times: 1 });
  await send();
  await expect.poll(() => route).toBeDefined();
  const response = await route.fetch();
  // A request aborted after its headers arrive can leave Response.finished pending.
  let settled = false;
  const finish = (request: Request) => {
    settled ||= request === route.request();
  };
  page.on("requestfinished", finish);
  page.on("requestfailed", finish);
  return async () => {
    try {
      await route.fulfill({ response });
      await expect.poll(() => settled).toBe(true);
    } finally {
      page.off("requestfinished", finish);
      page.off("requestfailed", finish);
    }
    await page.evaluate(() =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done()))
      )
    );
  };
}

Deno.test("trace-explorer: Escape cancels a pending trace selection", () =>
  explorer(async (page, url) => {
    const trace = page.getByRole("button", { name: "tr-10000" });
    const release = await delayResponse(
      page,
      "**/traces/tr-10000",
      () => trace.click(),
    );
    await page.keyboard.press("Escape");
    await expect(trace).toBeFocused();
    await release();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page).toHaveURL(`${url}/`);
  }));

Deno.test("trace-explorer: a late detail cannot replace the next trace", () =>
  explorer(async (page, url) => {
    const release = await delayResponse(
      page,
      "**/traces/tr-10000",
      () => page.getByRole("button", { name: "tr-10000" }).click(),
    );
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "tr-09999" }).click();
    await expect(page).toHaveURL(`${url}/?trace=tr-09999`);
    await release();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(
      "tr-09999: POST /token (200, 117 ms)",
    );
    await expect(page).toHaveURL(`${url}/?trace=tr-09999`);
  }));

Deno.test("trace-explorer: a late refresh cannot replace filtered results", () =>
  explorer(async (page, url) => {
    const release = await delayResponse(
      page,
      "**/traces",
      () => page.getByRole("button", { name: "Load newer traces" }).click(),
    );
    await page.getByLabel("Search").fill("ledger");
    await expect(page).toHaveURL(`${url}/?q=ledger`);
    await release();
    await expect(page.getByRole("table").getByRole("row").nth(1))
      .toContainText("504");
    await expect(page.getByText(/^9\d\d matching traces$/)).toBeVisible();
    await expect(page).toHaveURL(`${url}/?q=ledger`);
  }));

Deno.test("trace-explorer: refreshing cannot cancel a pending search", () =>
  explorer(async (page, url) => {
    const refresh = page.getByRole("button", { name: "Load newer traces" });
    await expect(refresh).toBeVisible();
    const release = await delayResponse(
      page,
      "**/traces?*",
      () => page.getByLabel("Search").fill("ledger"),
    );
    await refresh.click();
    await release();
    await expect(page).toHaveURL(`${url}/?q=ledger`);
    await expect(page.getByText(/^9\d\d matching traces$/)).toBeVisible();
  }));

Deno.test("trace-explorer: search accepts at most 80 characters", () =>
  explorer(async (page) => {
    const search = page.getByLabel("Search");
    const limit =
      "01234567890123456789012345678901234567890123456789012345678901234567890123456789";
    await search.fill(limit);
    await search.press("x");
    await expect(search).toHaveValue(limit);
  }));
