// @light-fp adapter -- browser tests
/**
 * Runs each example server as a separate process and uses it in Chrome.
 */
import { Buffer } from "node:buffer";
import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { id, render, ServerTabs } from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import type { FrameLocator, Locator, Page } from "playwright";
import { expect } from "playwright/test";
import {
  readability,
  withChrome,
  withPage,
  withServer,
} from "./test_support.ts";
import { handler as partsCatalog } from "./parts-catalog/server.tsx";

// =============================================================================
// Helper
// =============================================================================

/**
 * Uses an example in a new Chrome page. Each example must render in standards
 * mode.
 */
const withExample = (
  name: string,
  body: (page: Page, url: string) => Promise<void>,
  access?: Parameters<typeof withServer>[2],
): Promise<void> =>
  withServer(name, (url) =>
    withChrome(async (page) => {
      await body(page, url);
      assertEquals(
        await page.evaluate(() => document.compatMode),
        "CSS1Compat",
      );
    }), access);

/**
 * Advances the fake browser clock until the assertion holds. Each step is one
 * feed interval, so that enough random feed polls occur before the timeout.
 */
async function advanceUntil(
  page: Page,
  assertion: () => Promise<void>,
): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(3000);
    await assertion();
  }).toPass({ timeout: 15_000 });
}

/** The network size and the full size of each browser file on the page. */
const staticFiles = (page: Page) =>
  page.evaluate(() =>
    performance.getEntriesByType("resource")
      .filter((entry) => new URL(entry.name).pathname.startsWith("/static/"))
      .map((entry) => {
        const { name, transferSize, encodedBodySize, decodedBodySize } =
          entry as PerformanceResourceTiming;
        return { name, transferSize, encodedBodySize, decodedBodySize };
      })
  );

// =============================================================================
// Tests
// =============================================================================

Deno.test("active-search: typing filters the contacts", () =>
  withExample("active-search", async (page, url) => {
    await page.goto(url);
    await page.getByPlaceholder("Search contacts...").pressSequentially("acme");

    await expect(page.getByRole("cell")).toHaveText([
      "Alice Johnson",
      "alice@example.com",
      "Acme Corp",
      "Carol Williams",
      "carol@example.com",
      "Acme Corp",
    ]);
    await expect(page.getByRole("status")).toHaveText("2 contacts");
  }));

Deno.test("active-search: without JavaScript, Enter shows the page with the contacts found", () =>
  withServer("active-search", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("Search contacts").fill("acme");
        await page.keyboard.press("Enter");
        await expect(page.getByRole("heading", { name: "Contact Search" }))
          .toBeVisible();
        await expect(page.getByLabel("Search contacts")).toHaveValue("acme");
        await expect(page.getByText("alice@example.com")).toBeVisible();
        await expect(page.getByText("2 contacts")).toBeVisible();
      },
      undefined,
      false,
    )));

Deno.test("lazy-loading: deferred content appears", () =>
  withExample("lazy-loading", async (page, url) => {
    await page.goto(url);
    await expect(page.getByText("1,234")).toBeVisible();
    await expect(page.getByText("89%")).toBeVisible();

    const loader = page.getByText("Loading more users...");
    await loader.scrollIntoViewIfNeeded();
    await expect(page.getByText("David Brown")).toBeVisible();
    await page.keyboard.press("End");
    await expect(page.getByText("Grace Chen")).toBeVisible();
    await page.keyboard.press("End");

    await expect(page.getByRole("listitem")).toContainText([
      "Alice Johnson",
      "Bob Smith",
      "Carol Williams",
      "David Brown",
      "Eva Martinez",
      "Frank Lee",
      "Grace Chen",
      "Henry Wilson",
      "Ivy Taylor",
      "Jack Anderson",
      "Kate Thomas",
    ]);
    await expect(page.getByRole("listitem")).toHaveCount(11);
    await expect(loader).toHaveCount(0);
  }));

Deno.test("form-validation: fields report errors and a valid form succeeds", () =>
  withExample("form-validation", async (page, url) => {
    await page.goto(url);
    const username = page.getByLabel("Username");
    await page.getByText("Username", { exact: true }).click();
    await expect(username).toBeFocused();

    await username.pressSequentially("admin");
    await page.keyboard.press("Tab");
    await expect(page.getByText("Username is already taken")).toBeVisible();

    await username.fill("newuser");
    await page.keyboard.press("Tab");
    await expect(page.getByText("Username is available")).toBeVisible();
    await page.getByLabel("Email").fill("new@example.com");
    await page.keyboard.press("Tab");
    await expect(page.getByText("Email looks good")).toBeVisible();
    const password = page.getByLabel("Password");
    await password.pressSequentially("Abcdef123456");
    await expect(page.getByText("Strong password")).toBeVisible();
    // A paste with the mouse and a password manager press no key.
    await password.fill("short");
    await expect(page.getByText("At least 8 characters required"))
      .toBeVisible();
    await password.fill("Abcdef123456");
    await expect(page.getByText("Strong password")).toBeVisible();
    await page.getByRole("button", { name: "Create Account" }).click();

    await expect(page.getByText("Account created successfully!")).toBeVisible();
  }));

Deno.test("form-validation: a rejected signup keeps only the name and email", () =>
  withServer("form-validation", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      const username = page.getByLabel("Username");
      const email = page.getByLabel("Email");
      const password = page.getByLabel("Password");
      const submit = page.getByRole("button", { name: "Create Account" });
      await username.fill("admin");
      await email.fill("admin@example.com");
      await password.fill("Abcdef123456");
      await expect(page.getByText("Username is already taken")).toBeVisible();
      await expect(page.getByText("Email is already registered")).toBeVisible();

      const response = page.waitForResponse(`${url}/register`);
      await submit.press("Enter");
      assertEquals((await response).status(), 422);
      await expect(username).toBeFocused();
      await expect(username).toHaveAccessibleDescription(
        "Username is already taken",
      );
      await expect(email).toHaveAccessibleDescription(
        "Email is already registered",
      );
      await expect(username).toHaveValue("admin");
      await expect(email).toHaveValue("admin@example.com");
      await expect(password).toHaveValue("");

      await username.fill("newuser");
      await email.fill("new@example.com");
      await password.fill("Abcdef123456");
      await submit.press("Enter");
      await expect(page.getByText("Account created successfully!"))
        .toBeVisible();
    }, { path: "/register", status: 422 })));

Deno.test("copy-desk: without JavaScript, a refused draft stays in the form", () =>
  withServer("copy-desk", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("Headline").fill(" ");
        await page.getByLabel("Byline").fill("Ari Lane");
        await page.getByRole("button", { name: "Save" }).click();
        await expect(page.getByText("Enter a headline")).toBeVisible();
        await expect(page.getByLabel("Byline")).toHaveValue("Ari Lane");
        await page.getByLabel("Headline").fill("Bridge opens");
        await page.getByRole("button", { name: "Save" }).click();
        await expect(page.getByText("Saved headline, byline.")).toBeVisible();
      },
      { path: "/save", status: 422 },
      false,
    )));

const duplicateBadge = { path: "/jobs", status: 422 };

async function rejectRoster(page: Page, url: string, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(url);
  const roster = page.getByLabel("Roster");
  const submitted = (await roster.inputValue()).replace(
    "Guest 300",
    "Ari Lane",
  );
  assertEquals(submitted.split("\n").length, 300);
  await roster.fill(submitted);
  const prepare = page.getByRole("button", { name: "Prepare badges" });
  const response = page.waitForResponse(`${url}/jobs`);
  await prepare.press("Enter");
  assertEquals((await response).status(), 422);
  await expect(page.getByRole("alert")).toHaveText(
    "Line 2 repeats P-001. Change it to P-002.",
  );
  await expect(roster).toHaveValue(submitted);
  assertEquals(
    await page.evaluate(() => document.documentElement.scrollWidth),
    width,
  );
  return {
    roster,
    prepare,
    corrected: submitted.replace("P-001,Guest 002", "P-002,Guest 002"),
  };
}

async function reloadJob(page: Page, width: number) {
  await expect(page).toHaveURL(/\/jobs\/[^/]+$/);
  const address = page.url();
  const status = page.getByRole("status");
  await expect(status).toContainText("300 badges on 25 sheets");
  const count = status.getByText("1 saved job", { exact: true });
  await expect(count).toBeVisible();
  await expect(page.getByText("100 speakers")).toBeVisible();
  await expect(page.getByText("100 visitors")).toBeVisible();
  await expect(page.getByText("100 sponsors")).toBeVisible();
  assertEquals(
    await page.evaluate(() => document.documentElement.scrollWidth),
    width,
  );
  await page.reload();
  await expect(page).toHaveURL(address);
  await expect(count).toBeVisible();
  await expect(page.getByText("Ari Lane")).toBeVisible();
}

Deno.test("badge-press: focus the rejected roster and open one saved job", () =>
  withServer("badge-press", (url) =>
    withChrome(async (page) => {
      const { roster, prepare, corrected } = await rejectRoster(page, url, 375);
      await expect(roster).toBeFocused();
      await roster.fill(corrected);
      await prepare.press("Enter");
      const open = page.getByRole("link", { name: "Open job" });
      await expect(open).toBeFocused();
      await open.press("Enter");
      await reloadJob(page, 375);
    }, duplicateBadge)));

Deno.test("badge-press: without JavaScript, correct the roster and reload one job", () =>
  withServer("badge-press", (url) =>
    withChrome(
      async (page) => {
        const { roster, prepare, corrected } = await rejectRoster(
          page,
          url,
          1280,
        );
        await roster.fill(corrected);
        const response = page.waitForResponse(`${url}/jobs`);
        await prepare.press("Enter");
        assertEquals((await response).status(), 303);
        await reloadJob(page, 1280);
      },
      duplicateBadge,
      false,
    )));

async function sendInvoice(page: Page, url: string, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(url);
  const customer = page.getByLabel("Customer");
  const add = page.getByRole("button", { name: "Add a line" });
  const first = page.getByRole("group", { name: "Line 1" });
  const middle = page.getByRole("group", { name: "Line 2" });
  const last = page.getByRole("group", { name: "Line 3" });
  await add.press("Enter");
  await expect(middle.getByLabel("Description")).toBeFocused();
  await customer.fill("Mira");
  await first.getByLabel("Description").fill("  Design  ");
  await first.getByLabel("Quantity").fill("2");
  await first.getByLabel("Price").fill("150");
  await add.click();
  await expect(last.getByLabel("Description")).toBeFocused();
  await last.getByLabel("Description").fill("Print");
  await last.getByLabel("Quantity").fill(" 2x ");
  await last.getByLabel("Price").fill("75");
  await middle.getByRole("button", { name: "Remove" }).click();
  await expect(last).toHaveCount(0);
  await expect(middle.getByLabel("Description")).toBeFocused();
  const quantity = middle.getByLabel("Quantity");
  const rejected = page.waitForResponse(`${url}/invoices`);
  await quantity.press("Enter");
  assertEquals((await rejected).status(), 422);
  await expect(page.getByRole("alert")).toHaveText("Check the marked fields.");
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAccessibleDescription("Enter 1 to 9999.");
  await expect(quantity).toHaveValue(" 2x ");
  await expect(customer).toHaveValue("Mira");
  await expect(first.getByLabel("Description")).toHaveValue("  Design  ");
  await expect(first.getByLabel("Quantity")).toHaveValue("2");
  await expect(first.getByLabel("Price")).toHaveValue("150");
  await expect(middle.getByLabel("Description")).toHaveValue("Print");
  await expect(middle.getByLabel("Price")).toHaveValue("75");
  assertEquals(
    await page.evaluate(() => document.documentElement.scrollWidth),
    width,
  );
  await quantity.fill("3");
  await page.getByRole("button", { name: "Send invoice" }).click();
  await expect(page.getByText("Mira · 2 lines · $525.00")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Invoice sent.");
  await expect(customer).toBeFocused();
}

const invalidInvoice = { path: "/invoices", status: 422 };

Deno.test("invoice-desk: correct a line after removing its neighbor", () =>
  withServer(
    "invoice-desk",
    (url) => withChrome((page) => sendInvoice(page, url, 375), invalidInvoice),
  ));

Deno.test("invoice-desk: without JavaScript, correct the same line and send", () =>
  withServer(
    "invoice-desk",
    (url) =>
      withChrome((page) => sendInvoice(page, url, 1280), invalidInvoice, false),
  ));

Deno.test("box-office: book in both modes and detect an old address without changing seats", () =>
  withServer("box-office", async (url) => {
    await withChrome(async (page) => {
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(url);
      const remaining = page.locator("#remaining");
      const book = page.locator("#book-19");
      await book.press("Enter");
      await expect(remaining).toContainText("19:00 · 2 left");
      await expect(book).toBeFocused();

      const version = page.locator("#version");
      const run = page.getByRole("button", { name: "Run check" });
      const results = page.locator("#results").getByRole("article");
      const withJS = results.filter({ hasText: "With JavaScript" });
      const withoutJS = results.filter({ hasText: "Without JavaScript" });
      await version.selectOption({ label: "Correct" });
      await run.press("Enter");
      await expect(results).toContainText(["Passed", "Passed"]);
      await expect(results).toContainText(["19:00 · 1 left", "19:00 · 1 left"]);
      await expect(run).toBeFocused();
      const layout = () =>
        results.evaluateAll(([a, b]) => ({
          width: document.documentElement.scrollWidth,
          stacked:
            a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top,
        }));
      assertEquals(await layout(), { width: 375, stacked: true });

      await page.setViewportSize({ width: 1280, height: 800 });
      await version.selectOption({ label: "Old address" });
      await run.press("Enter");
      await expect(withoutJS).toContainText("Failed");
      await expect(withoutJS).toContainText("15:00 · 1 left");
      await expect(withJS).toContainText("Passed");
      await expect(withJS).toContainText("19:00 · 1 left");
      assertEquals(await layout(), { width: 1280, stacked: false });
      await expect(remaining).toContainText("15:00 · 3 left");
      await expect(remaining).toContainText("19:00 · 2 left");
    });
    await withChrome(
      async (page) => {
        await page.goto(url);
        const remaining = page.locator("#remaining");
        await expect(remaining).toContainText("15:00 · 3 left");
        await expect(remaining).toContainText("19:00 · 2 left");
        await page.getByLabel("Seats at 15:00").selectOption("2");
        await page.locator("#book-15").click();
        await expect(remaining).toContainText("15:00 · 1 left");
        await expect(remaining).toContainText("19:00 · 2 left");
      },
      undefined,
      false,
    );
  }));

Deno.test("ats: a background check runs to its completed state", () =>
  withExample("ats", async (page, url) => {
    await page.goto(url);
    await page.getByText("Alice Johnson").click();
    await page.getByRole("button", { name: "Start Background Check" }).click();
    await expect(page.getByText("Pending", { exact: true })).toBeVisible();

    // The simulated provider finishes after 8 seconds of server time, and the
    // page polls every 3 seconds. A fake browser clock cannot shorten this.
    await expect(page.getByText(/^Completed: /)).toBeVisible({
      timeout: 15_000,
    });
  }));

Deno.test("event-bus: filter, toast, and optimistic add react", () =>
  withExample("event-bus", async (page, url) => {
    await page.goto(url);
    const visibleItems = page.getByRole("listitem").filter({ visible: true });
    await page.getByRole("button", { name: "Done" }).click();
    await expect(visibleItems).toHaveText([
      "Walk the dog",
      "Ship the event bus",
    ]);
    await expect(page.getByText("Server pings: 1")).toBeVisible();

    await page.getByRole("button", { name: "Show toast" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved!");

    await page.getByRole("button", { name: "All" }).click();
    await expect(page.getByText("Server pings: 2")).toBeVisible();
    await page.getByPlaceholder("Type a todo, press Enter...")
      .pressSequentially("Call mom");
    await page.keyboard.press("Enter");

    await expect(visibleItems).toHaveText([
      "Buy milk",
      "Walk the dog",
      "Write HSX docs",
      "Ship the event bus",
      "Call mom",
    ]);
  }));

Deno.test("hsx-widget: the widget links show the widgets", () =>
  withExample("hsx-widget", async (page, url) => {
    await page.goto(url);
    await page.getByRole("link", { name: "/widgets/greeting/World" }).click();
    await expect(page.getByRole("heading", { name: "World" })).toBeVisible();
    await expect(page.getByText("Hello, World!")).toBeVisible();

    await page.goBack();
    await page.getByRole("link", { name: "/widgets/status/Build%20Healthy" })
      .click();

    await expect(page.getByText("Build Healthy", { exact: true }))
      .toBeVisible();
  }));

Deno.test("todos-copilot: the form and an MCP client add todos", () =>
  withExample("todos-copilot", async (page, url) => {
    await page.goto(url);
    await page.getByPlaceholder("New todo...").fill("Buy milk");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem")).toContainText(["Buy milk"]);
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Todos Copilot" }))
      .toBeVisible();

    const response = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept": "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "add_todo", arguments: { text: "Walk the dog" } },
      }),
    });
    await response.body?.cancel();
    assertEquals(response.status, 200);
    await page.reload();

    await expect(page.getByRole("listitem")).toContainText([
      "Buy milk",
      "Walk the dog",
    ]);
    const todo = page.getByRole("listitem");
    await expect(todo).toHaveCount(2);

    // The second request starts before the answer of the first one.
    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>("#todo-list button")
        .forEach((toggle) => toggle.click());
    });
    await expect(todo.first()).toHaveAttribute("data-done", "true");
    await expect(todo.last()).toHaveAttribute("data-done", "true");
  }, { flags: ["--allow-env"], env: { ANTHROPIC_API_KEY: "test" } }));

Deno.test("todos-copilot: the chat clears the finished todos", async () => {
  const sse = (...events: Record<string, unknown>[]) =>
    new Response(
      [{ type: "message_start", message: {} }, ...events, {
        type: "message_stop",
      }].map((event) =>
        `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
      ).join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  const start = (index: number, block: Record<string, unknown>) => ({
    type: "content_block_start",
    index,
    content_block: block,
  });
  const delta = (index: number, value: Record<string, unknown>) => ({
    type: "content_block_delta",
    index,
    delta: value,
  });
  const stop = (index: number) => ({ type: "content_block_stop", index });
  const ended = (reason: string) => ({
    type: "message_delta",
    delta: { stop_reason: reason },
  });
  const replies = [
    () => new Response(null, { status: 529, headers: { "retry-after": "0" } }),
    () =>
      sse(
        start(0, { type: "thinking", thinking: "", signature: "" }),
        delta(0, { type: "thinking_delta", thinking: "Clear them." }),
        delta(0, { type: "signature_delta", signature: "signed" }),
        stop(0),
        { type: "new_event" },
        start(1, {
          type: "tool_use",
          id: "call-1",
          name: "clear_done",
          input: {},
        }),
        delta(1, { type: "input_json_delta", partial_json: "" }),
        stop(1),
        ended("tool_use"),
      ),
    () =>
      sse(
        start(0, { type: "text", text: "" }),
        delta(0, { type: "text_delta", text: "I cleared " }),
        delta(0, { type: "text_delta", text: "every finished " }),
        delta(0, { type: "text_delta", text: "todo." }),
        stop(0),
        ended("end_turn"),
      ),
    () => new Response(null, { status: 400 }),
  ];
  const requests: { readonly messages: unknown[] }[] = [];
  // A local twin of the Messages API, so the test makes no paid call.
  const twin = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    async (request) => {
      requests.push(await request.json());
      return replies[requests.length - 1]();
    },
  );

  try {
    await withExample("todos-copilot", async (page, url) => {
      await page.goto(url);
      await page.getByPlaceholder("New todo...").fill("Buy milk");
      await page.getByRole("button", { name: "Add" }).click();
      await page.getByRole("button", { name: "toggle" }).click();
      await expect(page.getByRole("listitem")).toHaveAttribute(
        "data-done",
        "true",
      );

      await page.getByPlaceholder("Ask the copilot...")
        .fill("Clear the finished todos");
      await page.getByRole("button", { name: "Send" }).click();

      await expect(page.locator(".genui-text"))
        .toHaveText("I cleared every finished todo.");
      await expect(page.locator("#todo-list li"))
        .toHaveText(["No todos yet. Add one, or ask the copilot."]);

      await page.getByPlaceholder("Ask the copilot...").fill("Thanks");
      await page.getByRole("button", { name: "Send" }).click();
      const color = (text: string) =>
        page.getByText(text).evaluate((element) =>
          getComputedStyle(element).color
        );
      assertNotEquals(
        await color("Error: Agent turn failed."),
        await color("I cleared every finished todo."),
      );
    }, {
      flags: ["--allow-env"],
      env: {
        ANTHROPIC_API_KEY: "test",
        ANTHROPIC_BASE_URL: `http://127.0.0.1:${twin.addr.port}`,
      },
    });
  } finally {
    await twin.shutdown();
  }

  assertEquals(requests.length, 4);
  assertEquals(requests[1], requests[0]);
  assertEquals(requests[2].messages.slice(1), [{
    role: "assistant",
    content: [
      { type: "thinking", thinking: "Clear them.", signature: "signed" },
      { type: "tool_use", id: "call-1", name: "clear_done", input: {} },
    ],
  }, {
    role: "user",
    content: [{
      type: "tool_result",
      tool_use_id: "call-1",
      content: `HTTP 200\n<ul id="todo-list" class="stack" role="list" ` +
        `hx-swap-oob="outerMorph">` +
        `<li>No todos yet. Add one, or ask the copilot.` +
        `</li></ul>`,
    }],
  }]);
});

Deno.test("hsx-page: the form adds a todo", () =>
  withExample("hsx-page", async (page, url) => {
    await page.goto(url);
    await page.getByPlaceholder("Add a task").fill("Write tests");
    await page.getByRole("button", { name: "Add" }).click();

    await expect(page.getByRole("listitem")).toHaveText([
      "Ship hsxPage",
      "Enforce semantic layouts",
      "Write tests",
    ]);
    // Without HTMX the form navigates to the bare list, so the page must stay.
    await expect(page.getByRole("heading", { name: "hsxPage" })).toBeVisible();
  }));

Deno.test("low-level-api: the buttons load content", () =>
  withExample("low-level-api", async (page, url) => {
    await page.goto(url);
    await page.getByRole("button", { name: "Show Time" }).click();
    await expect(page.getByText(/^The time is \d.*\.$/)).toBeVisible();

    await page.getByRole("button", { name: "Tell Joke" }).click();

    await expect(page.getByText(/dark mode|10 kinds|undocumented feature/))
      .toBeVisible();
  }));

Deno.test("polling: both panels keep updating and the process completes", () =>
  withExample("polling", async (page, url) => {
    await page.clock.install();
    await page.goto(url);
    const requests = page.getByText("Requests", { exact: true }).locator("..");
    const first = String(await requests.textContent());
    await advanceUntil(
      page,
      () => expect(requests).not.toHaveText(first, { timeout: 100 }),
    );
    const second = String(await requests.textContent());
    await advanceUntil(
      page,
      () => expect(requests).not.toHaveText(second, { timeout: 100 }),
    );
    await advanceUntil(
      page,
      () =>
        expect(page.getByRole("listitem").nth(1)).toBeVisible({ timeout: 100 }),
    );

    await advanceUntil(
      page,
      () => expect(page.getByText("Complete!")).toBeVisible({ timeout: 100 }),
    );
  }));

Deno.test("page-stream: an order works, and the slow parts arrive", () =>
  withExample("page-stream", async (page, url) => {
    await page.goto(url, { waitUntil: "commit" });
    await page.getByRole("button", { name: "Order one" }).click();
    await expect(page.getByText("1 ordered")).toBeVisible();
    await expect(page.getByText("Add an address")).toBeVisible();
    await expect(page.getByText("Good for daily use.")).toBeVisible();
    await expect(page.getByText("Loading the")).toHaveCount(0);
  }));

Deno.test("live-region: an order in one window changes both windows", () =>
  withExample("live-region", async (page, url) => {
    const other = await page.context().browser()!.newPage();
    await page.goto(url);
    await other.goto(url);
    await expect(page.getByText("10 available")).toBeVisible();
    await expect(other.getByText("10 available")).toBeVisible();

    await page.getByRole("button", { name: "Order one" }).click();
    await expect(page.getByText("9 available")).toBeVisible();
    await expect(other.getByText("9 available")).toBeVisible();

    await other.getByRole("button", { name: "Deliver ten" }).click();
    await expect(page.getByText("19 available")).toBeVisible();
  }));

Deno.test("live-region: a click before the scripts load counts, and the page becomes live", () =>
  withExample("live-region", async (page, url) => {
    const early = Promise.withResolvers<void>();
    await page.route(
      (url) => url.pathname === "/static/htmx.js",
      async (route) => {
        await early.promise;
        await route.continue().catch(() => {});
      },
    );
    await page.goto(url, { waitUntil: "commit" });
    await page.getByRole("button", { name: "Order one" }).click();
    early.resolve();
    await expect(page.getByText("9 available")).toBeVisible();
    await page.getByRole("button", { name: "Order one" }).click();
    await expect(page.getByText("8 available")).toBeVisible();
    await expect(page).toHaveURL(url + "/");
  }));

Deno.test("copy-desk: editors merge fields and review a newer conflict", () =>
  withServer("copy-desk", (url) =>
    withChrome(async (page) => {
      const browser = page.context().browser();
      assert(browser);
      const other = await browser.newPage({
        viewport: { width: 1280, height: 800 },
      });
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(url);
      await other.goto(url);
      const save = async (editor: Page, status: number) => {
        const response = editor.waitForResponse((res) =>
          res.url() === `${url}/save` && res.request().method() === "POST"
        );
        await editor.getByRole("button", { name: "Save" }).click();
        assertEquals((await response).status(), status);
      };
      const headline = page.getByRole("textbox", { name: /Headline/i });
      const summary = page.getByLabel("Summary");
      const byline = page.getByLabel("Byline");
      const peer = other.getByLabel("Headline");
      const preview = page.getByRole("article");
      const width = () => document.documentElement.scrollWidth;

      await byline.fill("Jo Park");
      await peer.fill("Night trains return on Monday");
      await save(other, 200);
      await expect(preview.getByText("Night trains return on Monday"))
        .toBeVisible();
      await expect(byline).toBeFocused();
      await expect(byline).toHaveValue("Jo Park");
      await save(page, 200);
      await expect(page.getByRole("status")).toHaveText(
        "Saved byline. Merged headline.",
      );
      await expect(headline).toBeFocused();
      await expect(headline).toHaveValue("Night trains return on Monday");
      await expect(other.getByText("By Jo Park")).toBeVisible();
      assertEquals(await other.evaluate(width), 1280);

      await headline.fill("Late trains resume");
      await summary.fill("Service starts at midnight.");
      await peer.fill("Night trains return on Tuesday");
      await save(other, 200);
      await expect(peer).toBeFocused();
      await save(page, 409);
      await expect(page.getByRole("radio", { name: /Original.*Monday/ }))
        .toBeFocused();
      await expect(headline).toHaveValue("Late trains resume");
      await expect(summary).toHaveValue("Service starts at midnight.");
      assertEquals(await page.evaluate(width), 375);

      await page.getByRole("radio", { name: /Published.*Tuesday/ }).check();
      await peer.fill("Night trains return on Wednesday");
      await save(other, 200);
      await save(page, 409);
      await expect(page.getByRole("radio", { name: /Published.*Wednesday/ }))
        .toBeVisible();
      await expect(page.getByRole("radio", { name: /Original.*Monday/ }))
        .toBeVisible();
      await expect(headline).toHaveValue("Late trains resume");
      await expect(summary).toHaveValue("Service starts at midnight.");
      await page.getByRole("radio", { name: /Use draft/ }).check();
      await headline.fill("Night service resumes on Wednesday");
      await save(page, 200);
      await expect(headline).toBeFocused();
      await expect(other.getByRole("article")).toContainText(
        "Night service resumes on Wednesday",
      );
      await expect(other.getByRole("article")).toContainText(
        "Service starts at midnight.",
      );
    }, { path: "/save", status: 409 })));

Deno.test("hsx-components: adding todos keeps one correct counter", () =>
  withExample("hsx-components", async (page, url) => {
    await page.goto(url);
    const input = page.getByPlaceholder("What needs to be done?");
    await input.fill("Write tests");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(4);
    await input.fill("Review docs");
    await page.getByRole("button", { name: "Add" }).click();

    await expect(page.getByRole("listitem")).toContainText([
      "Learn HSX Components",
      "Build something awesome",
      "Ship to production",
      "Write tests",
      "Review docs",
    ]);
    await expect(page.getByRole("listitem")).toHaveCount(5);
    await expect(page.getByText(/items? left/)).toHaveText(["4 items left"]);
    await expect(
      page.getByRole("heading", { name: "HSX Components Demo" }),
    ).toBeVisible();
  }));

Deno.test("tabs-modal: one tab is selected and the modal closes", () =>
  withExample("tabs-modal", async (page, url) => {
    await page.goto(url);
    const overview = page.getByRole("link", { name: "Overview" });
    const details = page.getByRole("link", { name: "Details" });
    const settings = page.getByRole("link", { name: "Settings" });
    const before = await page.evaluate(() => history.length);
    await details.press("Enter");
    await expect(page.getByRole("heading", { name: "Details" })).toBeVisible();
    await expect(details).toHaveAttribute("aria-current", "page");
    await expect(details).toBeFocused();
    assertEquals(await page.evaluate(() => history.length) - before, 0);
    await expect(overview).not.toHaveAttribute("aria-current");
    await expect(settings).not.toHaveAttribute("aria-current");
    await overview.click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(overview).toHaveAttribute("aria-current", "page");
    await expect(details).not.toHaveAttribute("aria-current");

    const openModal = page.getByRole("button", { name: "Open Modal" });
    const dialog = page.getByRole("heading", { name: "Confirm Action" });
    await openModal.click();
    await expect(dialog).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await openModal.click();
    await page.getByRole("button", { name: "Confirm" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText("✓ Action confirmed!")).toBeVisible();
  }));

Deno.test("tabs-modal: generated link IDs restore focus after replacement", () => {
  const tabs = (current: "overview" | "details") =>
    ServerTabs({
      current,
      label: "Dashboard",
      replace: id("tabs"),
      items: [
        { key: "overview", label: "Overview", url: "/", render: () => 1 },
        { key: "details", label: "Details", url: "/details", render: () => 2 },
      ],
    });
  const routes: Record<string, () => Response> = {
    "/": () =>
      render(jsx("body", { children: tabs("overview") }), { doctype: true }),
    "/details": () => render(tabs("details")),
  };
  return withPage(
    (req) => routes[new URL(req.url).pathname](),
    async (page) => {
      await page.getByRole("link", { name: "Details" }).press("Enter");
      await expect(page.locator('nav a[aria-current="page"]')).toHaveText([
        "Details",
      ]);
      await expect(page.locator("#tabs-details")).toBeFocused();
    },
  );
});

Deno.test("hsx-components, todos: a key press on a control keeps the focus in place", async () => {
  await withExample("hsx-components", async (page, url) => {
    await page.goto(url);
    const second = page.getByRole("checkbox", { name: "Build something" });
    await second.press("Space");
    await expect(second).toBeChecked();
    await expect(page.getByText("1 item left")).toBeVisible();
    await expect(second).toBeFocused();
    await page.getByRole("button", { name: "Delete" }).last().press("Enter");
    await expect(page.getByText("0 items left")).toBeFocused();
  });
  await withExample("todos", async (page, url) => {
    await page.goto(url);
    const field = page.getByPlaceholder("What needs to be done?");
    await expect(field).toBeFocused();
    await field.fill("Write the tests");
    await field.press("Enter");
    await expect(page.getByRole("listitem")).toHaveCount(4);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    const active = page.getByRole("button", { name: "Active" });
    await active.press("Enter");
    await expect(active).toHaveAttribute("aria-pressed", "true");
    await expect(active).toBeFocused();
    const all = page.getByRole("button", { name: "All" });
    await all.press("Enter");
    await expect(all).toHaveAttribute("aria-pressed", "true");
    const second = page.getByRole("checkbox", { name: "Build something" });
    await second.press("Space");
    await expect(second).toBeChecked();
    await expect(page.getByText("2 items left")).toBeVisible();
    await expect(second).toBeFocused();
  });
});

Deno.test("todos: changes keep the Active filter and one todo list", () =>
  withExample("todos", async (page, url) => {
    await page.goto(url);
    const app = page.getByRole("region", { name: "Todo list" });
    const active = page.getByRole("button", { name: "Active" });
    const items = page.getByRole("listitem");
    const count = page.getByText(/items? left/);
    await active.click();
    await expect(items).toHaveCount(2);
    await expect(app).toHaveCount(1);

    await page.getByPlaceholder("What needs to be done?")
      .fill("Write the tests");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(items).toContainText([
      "Build something with HTMX",
      "Deploy to production",
      "Write the tests",
    ]);
    await expect(items).toHaveCount(3);
    await page.getByRole("checkbox", { name: "Build something with HTMX" })
      .click();
    await expect(items).toContainText([
      "Deploy to production",
      "Write the tests",
    ]);
    await expect(items).toHaveCount(2);
    await expect(count).toHaveText(["2 items left"]);
    await page.getByRole("button", { name: 'Delete "Deploy to production"' })
      .click();
    await expect(items).toContainText(["Write the tests"]);
    await expect(items).toHaveCount(1);
    await page.getByRole("button", { name: "Clear completed" }).click();

    await expect(page.getByRole("button", { name: "Clear completed" }))
      .toBeDisabled();
    await expect(items).toContainText(["Write the tests"]);
    await expect(items).toHaveCount(1);
    await expect(count).toHaveText(["1 item left"]);
    await expect(active).toHaveAttribute("aria-pressed", "true");
    await expect(app).toHaveCount(1);
  }));

Deno.test("todos: text stays readable in each color scheme", () =>
  withExample("todos", async (page, url) => {
    // The colors can have a transition, so repeat the check until it holds.
    const expectScheme = (scheme: "light" | "dark") =>
      expect(async () => {
        const item = await readability(page.getByText("Deploy to production"));
        const primary = await readability(
          page.getByRole("button", { name: "All" }),
        );
        expect(item.lightOnDark).toBe(scheme === "dark");
        expect(item.contrast).toBeGreaterThanOrEqual(4.5);
        expect(primary.contrast).toBeGreaterThanOrEqual(4.5);
      }).toPass({ timeout: 3000 });
    const chooseTheme = (theme: string) =>
      page.evaluate(
        (value) => document.documentElement.setAttribute("data-theme", value),
        theme,
      );

    // Without data-theme, the page follows the device.
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(url);
    await expectScheme("light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expectScheme("dark");
    await chooseTheme("light");
    await expectScheme("light");

    await page.emulateMedia({ colorScheme: "light" });
    await chooseTheme("dark");
    await expectScheme("dark");
  }));

const refusedDish = { path: "/dishes", status: 422 };

Deno.test("potluck: guests and an agent share one live list", () =>
  withServer("potluck", (url) =>
    withChrome(async (page) => {
      const other = await page.context().browser()!.newPage();
      await page.goto(url);
      await other.goto(url);
      const add = async (dish: string, cook: string) => {
        await page.getByLabel("Dish", { exact: true }).fill(dish);
        await page.getByLabel("Your name").fill(cook);
        await page.getByRole("button", { name: "Add the dish" }).click();
      };
      const typed = other.getByLabel("Dish", { exact: true });
      await typed.fill("Half a na");

      await add("Cake", "Cleo");
      await expect(page.getByText("Cake is on the list.")).toBeVisible();
      await expect(page.getByText("Cake by Cleo")).toBeVisible();
      await expect(other.getByText("Cake by Cleo")).toBeVisible();

      await add("cake", "Dan");
      await expect(page.getByText("Another guest brings this dish."))
        .toBeVisible();
      await expect(page.getByLabel("Dish", { exact: true })).toBeFocused();
      await expect(page.getByLabel("Your name")).toHaveValue("Dan");

      const reply = await page.request.post(`${url}/mcp`, {
        headers: { accept: "application/json, text/event-stream" },
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "add_dish", arguments: { name: "Pie", cook: "Eve" } },
        },
      });
      assertEquals(reply.status(), 200);
      await expect(page.getByText("Pie by Eve")).toBeVisible();

      await other.getByRole("button", { name: "Remove Bread" }).click();
      const dishes = ["Lentil soup by Ana", "Cake by Cleo", "Pie by Eve"];
      await expect(page.getByRole("listitem")).toContainText(dishes);
      await expect(other.getByRole("listitem")).toContainText(dishes);
      await expect(page.getByRole("listitem")).toHaveCount(3);
      await expect(typed).toHaveValue("Half a na");
    }, refusedDish)));

Deno.test("potluck: without JavaScript, a guest removes a dish after a refused form", () =>
  withServer("potluck", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("Dish", { exact: true }).fill("bread");
        await page.getByLabel("Your name").fill("Cleo");
        await page.getByRole("button", { name: "Add the dish" }).click();
        await expect(page.getByText("Another guest brings this dish."))
          .toBeVisible();

        await page.getByRole("button", { name: "Remove Bread" }).click();
        await expect(page.getByRole("heading", { name: "Potluck" }))
          .toBeVisible();
        await expect(page.getByRole("listitem")).toContainText([
          "Lentil soup by Ana",
        ]);
        await expect(page.getByRole("listitem")).toHaveCount(1);
      },
      refusedDish,
      false,
    )));

const refusedLoan = { path: "/tools/drill/lend", status: 422 };

Deno.test("tool-library: a refused loan stays in the dialog, and an accepted one closes it", () =>
  withServer("tool-library", (url) =>
    withChrome(async (page) => {
      const dialog = page.getByRole("dialog", { name: "Lend the drill" });
      const neighbor = dialog.getByLabel("Neighbor");
      const drill = page.getByRole("button", { name: "Drill Lend" });
      await page.goto(url);
      await drill.click();
      await dialog.getByText("2 weeks").click();
      await neighbor.fill("ana");
      await dialog.getByRole("button", { name: "Lend" }).click();

      await expect(neighbor).toHaveAccessibleDescription("Ana has the ladder.");
      await expect(neighbor).toBeFocused();
      await expect(neighbor).toHaveValue("ana");
      await expect(dialog.getByRole("radio", { name: "2 weeks" }))
        .toBeChecked();

      await neighbor.fill("Zoë");
      await page.keyboard.press("Enter");
      await expect(page.getByText("Drill is on loan.")).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect(page.locator(":focus")).toHaveText("Drill in 14 days");
      await expect(page.getByRole("row", { name: "Zoë" }))
        .toContainText("in 14 days");

      // The returned tool has the focus, and a dialog with empty fields.
      await page.getByRole("button", { name: "Return the drill" }).click();
      await expect(page.getByText("Drill is on the board.")).toBeVisible();
      await expect(page.getByRole("row", { name: "Zoë" })).toHaveCount(0);
      await expect(drill).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(neighbor).toHaveValue("");
      await expect(neighbor).toHaveAccessibleDescription("");
    }, refusedLoan)));

Deno.test("tool-library: without JavaScript, a neighbor corrects a refused loan on a page", () =>
  withServer("tool-library", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByRole("button", { name: "Drill Lend" }).click();
        const dialog = page.getByRole("dialog", { name: "Lend the drill" });
        await dialog.getByLabel("Neighbor").fill("Ben");
        await dialog.getByRole("button", { name: "Lend" }).click();
        await expect(page.getByText("Ben has the spirit level.")).toBeVisible();
        await expect(page.getByLabel("Neighbor")).toHaveValue("Ben");

        await page.getByLabel("Neighbor").fill("Cleo");
        await page.getByRole("button", { name: "Lend" }).click();
        await expect(page.getByRole("row", { name: "Cleo" })).toContainText(
          "Drill",
        );

        await page.getByRole("button", { name: "Return the drill" }).click();
        await expect(page.getByRole("button", { name: "Drill Lend" }))
          .toBeVisible();
      },
      refusedLoan,
      false,
    )));

Deno.test("hsx-components: the browser files arrive compressed", () =>
  withExample("hsx-components", async (page, url) => {
    await page.goto(url);
    const files = await staticFiles(page);

    assertEquals(files.length, 2);
    for (const file of files) {
      assert(
        file.encodedBodySize < file.decodedBodySize / 2,
        JSON.stringify(file),
      );
    }
  }));

Deno.test("hsx-components: a second page load transfers no browser file", () =>
  withExample("hsx-components", async (page, url) => {
    await page.goto(url);
    const first = await staticFiles(page);
    assertEquals(first.length, 2);

    await page.goto(url);
    const second = await staticFiles(page);

    assertEquals(second.length, 2);
    for (const file of second) {
      assertEquals(file.transferSize, 0, JSON.stringify(file));
    }
    // The browser runs the copy that it kept.
    await page.getByPlaceholder("What needs to be done?").fill("Water plants");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText("Water plants")).toBeVisible();
    assertEquals(new URL(page.url()).pathname, "/");
  }));

// =============================================================================
// The gallery
// =============================================================================

const GALLERY = { flags: ["--allow-env"], env: { ANTHROPIC_API_KEY: "" } };

Deno.test("gallery: each example is in the list and opens in the frame", () =>
  withExample("gallery", async (page, url) => {
    const folders = [...Deno.readDirSync(new URL(".", import.meta.url))]
      .filter(({ isDirectory, name }) => isDirectory && name !== "gallery")
      .map(({ name }) => name);
    await page.goto(url);
    const paths = await page.getByRole("navigation", { name: "Examples" })
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
    assertEquals(paths.toSorted(), folders.map((name) => `/${name}`).sort());

    for (const path of paths) {
      await page.goto(`${url}${path}`);
      if (path === "/todos-copilot") {
        await expect(page.getByText("Set ANTHROPIC_API_KEY")).toBeVisible();
      } else {
        await expect(
          page.frameLocator("iframe").first()
            .getByRole("heading", { level: 1 }),
        ).toBeVisible();
      }
    }
  }, GALLERY));

Deno.test("gallery: a change in one window arrives in the other", () =>
  withExample("gallery", async (page, url) => {
    await page.goto(url);
    await page.getByRole("link", { name: "Live region" }).click();
    const [first, second] = [0, 1].map((index) =>
      page.frameLocator("iframe").nth(index)
    );
    await expect(second.getByText("10 available")).toBeVisible();
    // Chrome drops a click for a frame of another site before its first paint.
    await expect.poll(() =>
      first.locator("html").evaluate(() =>
        performance.getEntriesByName("first-contentful-paint").length
      )
    ).toBe(1);
    await first.getByRole("button", { name: "Order one" }).click();
    await expect(second.getByRole("status")).toHaveText("9 available");
  }, GALLERY));

// =============================================================================
// Navigation with live regions
// =============================================================================

const ONE_STREAM = "Open streams on the server: 1";

/** Records if the browser took the page from its back/forward cache. */
const recordCache = async (page: Page): Promise<void> => {
  await page.addInitScript(() =>
    addEventListener("pageshow", ({ persisted }) => {
      document.documentElement.dataset.testCached = String(persisted);
    })
  );
};

Deno.test("parts-catalog: Back shows the list as it was, with the present stock", () =>
  withServer("parts-catalog", (url) =>
    withChrome(
      async (page) => {
        await recordCache(page);
        await page.goto(url);
        const filter = page.getByLabel("Filter");
        await filter.fill("bolt");
        await filter.press("Enter");
        const rows = page.getByRole("listitem");
        await expect(rows).toHaveCount(30);
        await page.getByRole("link", { name: "Load more" }).click();
        await expect(rows).toHaveCount(60);
        await page.getByRole("link", { name: "Load more" }).press("Enter");
        await expect(rows).toHaveCount(90);
        await expect(page.getByRole("link", { name: "Load more" }))
          .toBeFocused();

        await filter.fill("bolt m8");
        const row = rows.nth(79);
        const stock = parseInt(await row.locator(".badge").innerText());
        const name = await row.getByRole("link").innerText();
        await row.getByRole("link").focus();
        const position = await page.evaluate(() => scrollY);
        await page.keyboard.press("Enter");

        await expect(page.getByRole("heading", { name })).toBeVisible();
        await page.getByRole("button", { name: "Take one" }).click();
        await expect(page.getByText(`${stock - 1} in stock`)).toBeVisible();
        await expect(page.getByRole("button", { name: "Take one" }))
          .toBeFocused();

        // A page from the back/forward cache has no load event.
        await page.goBack({ waitUntil: "commit" });
        await expect(row).toContainText(`${stock - 1} in stock`);
        await expect(page.locator("html")).toHaveAttribute(
          "data-test-cached",
          "true",
        );
        await expect(rows).toHaveCount(90);
        await expect(filter).toHaveValue("bolt m8");
        await expect(row.getByRole("link")).toBeFocused();
        assertEquals(await page.evaluate(() => scrollY), position);
        await expect(page.getByRole("status")).toHaveText(ONE_STREAM);
      },
      undefined,
      true,
      true,
    )));

Deno.test("parts-catalog: ten part pages in turn load, and only the visible page has a stream", () =>
  withServer("parts-catalog", (url) =>
    withChrome(
      async (page) => {
        await recordCache(page);
        await page.goto(`${url}/parts/1`);
        for (const number of Array.from({ length: 10 }, (_, at) => at + 1)) {
          await expect(page.getByRole("heading", { level: 1 })).toContainText(
            `P-${String(number).padStart(3, "0")}`,
          );
          await expect(page.getByRole("status")).toHaveText(ONE_STREAM);
          if (number < 10) {
            await page.getByRole("link", { name: "Next part" }).click();
          }
        }
        // A page from the back/forward cache has no load event.
        await page.goBack({ waitUntil: "commit" });
        await expect(page.getByRole("heading", { level: 1 })).toContainText(
          "P-009",
        );
        await expect(page.locator("html")).toHaveAttribute(
          "data-test-cached",
          "true",
        );
        await expect(page.getByRole("status")).toHaveText(ONE_STREAM);
      },
      undefined,
      true,
      true,
    )));

Deno.test("parts-catalog: the list, the filter, and the pages work without JavaScript", () =>
  withServer("parts-catalog", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("Filter").fill("washer m16");
        await page.getByLabel("Filter").press("Enter");
        const rows = page.getByRole("listitem");
        await expect(rows).toHaveCount(15);
        await page.getByLabel("Filter").fill("nut");
        await page.getByLabel("Filter").press("Enter");
        await expect(rows).toHaveCount(30);
        await page.getByRole("link", { name: "Load more" }).click();
        await expect(rows).toHaveCount(60);
        await expect(page.getByLabel("Filter")).toHaveValue("nut");

        await rows.first().getByRole("link").click();
        await expect(page.getByText("19 in stock")).toBeVisible();
        await page.getByRole("button", { name: "Take one" }).click();
        await expect(page.getByText("18 in stock")).toBeVisible();
        await page.getByRole("link", { name: "Next part" }).click();
        await expect(page.getByRole("heading", { level: 1 })).toContainText(
          "P-003",
        );
      },
      undefined,
      false,
    )));

Deno.test("parts-catalog: Take one evicts a prefetched page, and a hover without a change sends no second request", async () => {
  const listRequests: (string | null)[] = [];
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    (req) => {
      if (new URL(req.url).pathname === "/") {
        listRequests.push(req.headers.get("sec-purpose"));
      }
      return partsCatalog(req);
    },
  );
  try {
    const url = `http://127.0.0.1:${server.addr.port}`;
    await withChrome(async (page) => {
      await page.goto(`${url}/parts/1`);
      await expect(page.getByText("12 in stock")).toBeVisible();

      await page.getByRole("link", { name: "All parts" }).hover();
      await expect.poll(() => listRequests).toEqual(["prefetch"]);

      await page.getByRole("button", { name: "Take one" }).click();
      await expect(page.getByText("11 in stock")).toBeVisible();

      await page.getByRole("link", { name: "All parts" }).click();
      await expect(page.getByRole("heading", { name: "Parts" })).toBeVisible();
      await expect(page.getByRole("listitem").first()).toContainText(
        "11 in stock",
      );
      assertEquals(listRequests.length, 2);

      await page.getByRole("link", { name: /^P-001 / }).click();
      await expect(page.getByText("11 in stock")).toBeVisible();
      listRequests.length = 0;

      await page.getByRole("link", { name: "All parts" }).hover();
      await expect.poll(() => listRequests).toEqual(["prefetch"]);

      await page.getByRole("link", { name: "All parts" }).click();
      await expect(page.getByRole("heading", { name: "Parts" })).toBeVisible();
      await expect(page.getByRole("listitem").first()).toContainText(
        "11 in stock",
      );
      await expect(page.getByRole("status")).toHaveText(ONE_STREAM);
      assertEquals(listRequests, ["prefetch"]);
    });
  } finally {
    await server.shutdown();
  }
});

// =============================================================================
// Pages, forms, streams, and tools
// =============================================================================

Deno.test("boosted-pages: a link changes the page and keeps the list", () =>
  withExample("boosted-pages", async (page, url) => {
    await page.goto(url);
    const shopping = page.getByLabel("Shopping list");
    await shopping.fill("Lentils");
    await page.getByRole("link", { name: "Lentil soup" }).click();

    await expect(page.getByRole("heading", { name: "Lentil soup" }))
      .toBeVisible();
    await expect(page).toHaveTitle("Lentil soup");
    await expect(page).toHaveURL(`${url}/recipes/lentil-soup`);
    await expect(shopping).toHaveValue("Lentils");

    await page.goBack();
    await expect(page.getByRole("heading", { name: "Recipes" })).toBeVisible();

    const missing = await fetch(`${url}/recipes/none`);
    assertEquals(missing.status, 404);
    assert((await missing.text()).includes("Recipe not found"));
  }));

Deno.test("boosted-pages: Back after several links asks for one page", () =>
  withExample("boosted-pages", async (page, url) => {
    await page.goto(url);
    for (const name of ["Lentil soup", "Flatbread"]) {
      await page.getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { name })).toBeVisible();
    }
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "fetch") asked.push(request.url());
    });
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Lentil soup" }))
      .toBeVisible();
    await page.waitForLoadState("networkidle");
    assertEquals(asked, [`${url}/recipes/lentil-soup`]);
  }));

/** The text of the live element that Chrome gives to a screen reader. */
const heard = async (page: Page): Promise<unknown> => {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send("Accessibility.getFullAXTree");
  const live = nodes.find(({ properties }) =>
    properties?.some(({ name, value }) =>
      name === "live" && value.value === "assertive"
    )
  );
  return live && nodes.find(({ parentId }) => parentId === live.nodeId)?.name
    ?.value;
};

Deno.test("boosted-pages: a screen reader hears the title after a link, Back, and Forward", () =>
  withExample("boosted-pages", async (page, url) => {
    const open = async (name: string, heading = name) => {
      await page.getByRole("link", { name }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    };
    // The page has the size that it has without scripts.
    const viewport = { width: 375, height: 300 };
    const size = (of: Page) =>
      of.evaluate(() => {
        const { scrollWidth, scrollHeight } = document.documentElement;
        return [scrollWidth, scrollHeight];
      });
    const plain = await page.context().browser()!
      .newPage({ javaScriptEnabled: false, viewport });
    await plain.goto(url);
    await page.setViewportSize(viewport);
    await page.goto(url);
    assertEquals(await size(page), await size(plain));
    assertEquals(await heard(page), undefined);

    await open("Flatbread");
    await expect.poll(() => heard(page)).toBe("Flatbread");
    // A test of the page finds the link and the heading, and no hidden text.
    await expect(page.getByText("Flatbread", { exact: true })).toHaveCount(2);
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Recipes" })).toBeVisible();
    await expect.poll(() => heard(page)).toBe("Recipes");
    assertEquals(await size(page), await size(plain));
    await page.goForward();
    await expect(page.getByRole("heading", { name: "Flatbread" }))
      .toBeVisible();
    await expect.poll(() => heard(page)).toBe("Flatbread");

    // The screen reader reads the element that takes the focus.
    await page.route("**/recipes/lentil-soup", async (route) => {
      const answer = await route.fetch();
      const body = (await answer.text())
        .replace("<h1>", '<h1 tabindex="-1" autofocus>');
      await route.fulfill({ response: answer, body });
    });
    await open("Lentil soup");
    await expect(page.getByRole("heading", { name: "Lentil soup" }))
      .toBeFocused();
    assertEquals(await heard(page), "Flatbread");
    await open("All", "Recipes");
    await expect.poll(() => heard(page)).toBe("Recipes");
  }));

Deno.test("boosted-pages: the newest click wins over a slow answer, before and after Back", () =>
  withExample("boosted-pages", async (page, url) => {
    let slowPath = "/recipes/flatbread";
    const answers: (() => void)[] = [];
    await page.route("**/*", async (route) => {
      if (new URL(route.request().url()).pathname === slowPath) {
        await new Promise<void>((answer) => answers.push(answer));
      }
      await route.continue();
    });
    const aborted: string[] = [];
    page.on("requestfailed", (request) => aborted.push(request.url()));
    const open = (name: string) => page.getByRole("link", { name }).click();
    /** The older answer arrives now, and the page of the newest click stays. */
    const staysAt = async (heading: string, path: string) => {
      const shown = page.getByRole("heading", { name: heading });
      await expect(shown).toBeVisible();
      answers.pop()?.();
      await page.waitForTimeout(300);
      await expect(shown).toBeVisible();
      assertEquals(new URL(page.url()).pathname, path);
    };
    await page.goto(url);
    await open("Flatbread");
    await expect.poll(() => answers.length).toBe(1);
    await open("Lentil soup");
    await staysAt("Lentil soup", "/recipes/lentil-soup");
    assertEquals(aborted, [`${url}/recipes/flatbread`]);

    await open("Flatbread");
    await expect.poll(() => answers.length).toBe(1);
    await page.goBack();
    await staysAt("Recipes", "/");

    await open("Lentil soup");
    await expect(page.getByRole("heading", { name: "Lentil soup" }))
      .toBeVisible();
    slowPath = "/";
    await page.goBack();
    await expect.poll(() => answers.length).toBe(1);
    await open("Flatbread");
    await staysAt("Flatbread", "/recipes/flatbread");
  }));

Deno.test("newsroom: a change in the page says no title, and leaves the focus where the person put it", () =>
  withExample("newsroom", async (page, url) => {
    await page.goto(url);
    const answer = Promise.withResolvers<void>();
    await page.route("**/favorite", async (route) => {
      await answer.promise;
      await route.continue();
    });
    const favorite = page.getByRole("button", { name: /^Favorite/ }).first();
    const before = await favorite.textContent();
    await favorite.press("Enter");
    // A click on a text takes the focus from the button.
    await page.getByRole("heading").first().click();
    const ended = page.evaluate(() =>
      new Promise<void>((done) =>
        document.addEventListener(
          "htmx:finally:request",
          () => setTimeout(done),
          { once: true },
        )
      )
    );
    answer.resolve();
    await ended;
    await expect(favorite).not.toHaveText(before ?? "");
    await expect(page.locator(":focus")).toHaveCount(0);
    assertEquals(await heard(page), undefined);
  }));

Deno.test("inline-edit: a contact is edited, deleted, and restored", () =>
  withExample("inline-edit", async (page, url) => {
    await page.goto(url);
    await page.getByRole("button", { name: "Edit Ada Lovelace" }).click();
    const name = page.getByLabel("Name");
    await expect(name).toBeFocused();
    await name.fill(" ");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(name).toHaveAccessibleDescription("Enter a name");

    await name.fill("Ada King");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Edit Ada King" }))
      .toBeFocused();

    await page.getByRole("button", { name: "Delete Grace Hopper" }).click();
    await expect(page.getByText("Grace Hopper is deleted")).toBeVisible();
    await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
    await page.reload();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Delete Grace Hopper" }))
      .toBeVisible();
    await expect(page.getByText("Ada King")).toBeVisible();
  }));

const megabytes = (count: number, name: string) => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.alloc(count * 1024 * 1024),
});

Deno.test("file-upload: a file above the limit sends nothing, and a small one arrives", () =>
  withExample("file-upload", async (page, url) => {
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request.url());
    });
    await page.goto(url);
    const input = page.getByLabel("Files, 8 MB in total");
    // Each file is below the limit, and both together are above it.
    await input.setInputFiles([megabytes(5, "a.bin"), megabytes(4, "b.bin")]);
    await expect(input).toHaveJSProperty(
      "validationMessage",
      "Select at most 8 MB.",
    );
    await page.getByRole("button", { name: "Upload" }).click();

    await input.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.alloc(2048),
    });
    await page.getByRole("button", { name: "Upload" }).click();
    await expect(page.getByRole("listitem")).toHaveText(["notes.txt 2 kB"]);
    assertEquals(posts.length, 1);
  }));

Deno.test("file-upload: the bar rises before the answer, and Stop keeps the file", () =>
  withExample("file-upload", async (page, url) => {
    await page.goto(url);
    const input = page.getByLabel("Files, 8 MB in total");
    const upload = page.getByRole("button", { name: "Upload" });
    const status = page.getByRole("status");
    /** The percentage of the bar, and the number of stored files. */
    const shown = () =>
      page.evaluate(() => [
        document.querySelector("progress")?.value ?? 0,
        document.querySelectorAll("#files li").length,
      ]);
    await input.setInputFiles(megabytes(3, "video.bin"));
    await upload.click();
    await expect(page.getByRole("progressbar")).toBeVisible();
    await expect.poll(async () => (await shown())[0]).toBeGreaterThan(0);
    const [percent, stored] = await shown();
    assert(percent > 0 && percent <= 100 && stored === 0);

    await page.getByRole("button", { name: "Stop" }).click();
    await expect(status).toHaveText("Upload stopped.");
    // The button works again before an answer can arrive.
    await expect(upload).toBeEnabled();
    assertEquals((await shown())[1], 0);
    await expect(input).toHaveValue(/video\.bin$/);

    // The stopped upload left nothing. The same selection goes out again.
    await upload.click();
    await expect(status).toBeEmpty();
    await expect(page.getByRole("listitem")).toHaveText([
      "video.bin 3,072 kB",
    ]);
    await expect(page.getByRole("progressbar")).toBeHidden();
  }));

Deno.test("file-upload: the focus returns to Upload after the answer, but not from another control", () =>
  withExample("file-upload", async (page, url) => {
    await page.goto(url);
    const input = page.getByLabel("Files, 8 MB in total");
    const upload = page.getByRole("button", { name: "Upload" });
    await input.setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.alloc(2048),
    });
    await upload.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listitem")).toHaveText(["notes.txt 2 kB"]);
    await expect(upload).toBeFocused();

    // The person goes to another control during the upload.
    await input.setInputFiles(megabytes(3, "video.bin"));
    await upload.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("progressbar")).toBeVisible();
    await input.focus();
    await expect(page.getByRole("listitem")).toHaveCount(2);
    await expect(upload).toBeEnabled();
    await expect(input).toBeFocused();
  }));

Deno.test("file-upload: without JavaScript, a file arrives, and the server refuses a large one", () =>
  withServer("file-upload", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        const input = page.getByLabel("Files, 8 MB in total");
        await input.setInputFiles(megabytes(1, "notes.bin"));
        await page.getByRole("button", { name: "Upload" }).click();
        await expect(page.getByRole("listitem")).toHaveText([
          "notes.bin 1,024 kB",
        ]);

        await input.setInputFiles(megabytes(9, "video.bin"));
        await page.getByRole("button", { name: "Upload" }).click();
        await expect(page.getByText("Request body is too large."))
          .toBeVisible({ timeout: 20_000 });
      },
      { path: "/files", status: 413 },
      false,
    )));

Deno.test("votes: questions work without JavaScript", () =>
  withServer("votes", (url) =>
    withChrome(
      async (page) => {
        await page.goto(`${url}/?question=unknown`);
        const current = page.getByRole("navigation", { name: "Questions" })
          .locator('a[aria-current="page"]');
        await expect(current).toHaveText(["Tea or coffee?"]);
        await page.getByRole("link", { name: "Which season?" }).click();
        assertEquals(
          await page.evaluate(() => location.pathname + location.search),
          "/?question=season",
        );
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          "Which season?",
        );
        await expect(current).toHaveText(["Which season?"]);
      },
      undefined,
      false,
    )));

Deno.test("votes: a vote arrives in each window with that question", () =>
  withExample("votes", async (page, url) => {
    const browser = page.context().browser()!;
    const [same, other] = [await browser.newPage(), await browser.newPage()];
    await page.goto(url);
    await same.goto(url);
    await other.goto(url);
    await other.getByRole("link", { name: "Which season?" }).click();
    const counts = (window: Page) => window.getByRole("definition");
    await expect(same.getByRole("term")).toHaveText(["Tea", "Coffee"]);
    await expect(counts(same)).toHaveText(["0", "0"]);
    await expect(other.getByRole("term"))
      .toHaveText(["Spring", "Autumn", "Winter"]);

    await page.getByRole("button", { name: "Tea" }).click();
    await expect(counts(page)).toHaveText(["1", "0"]);
    await expect(counts(same)).toHaveText(["1", "0"]);
    const checkPart = async (window: Page, label: string, count: string) => {
      const part = window.locator(
        '#results > dl.stats[data-variant="split"] > div',
      )
        .filter({ has: window.getByText(label, { exact: true }) });
      const data = part.locator("dd > data");
      await expect(part).toHaveCSS("--share", count);
      await expect(data).toHaveAttribute("value", count);
      await expect(data).toHaveText(count, { useInnerText: true });
    };
    await checkPart(page, "Tea", "1");
    await checkPart(page, "Coffee", "0");
    await checkPart(same, "Tea", "1");
    await checkPart(same, "Coffee", "0");
    await expect(counts(other)).toHaveText(["0", "0", "0"]);
    await checkPart(other, "Spring", "0");
    await checkPart(other, "Autumn", "0");
    await checkPart(other, "Winter", "0");

    await other.getByRole("button", { name: "Winter" }).click();
    await expect(counts(other)).toHaveText(["0", "0", "1"]);
    await expect(counts(same)).toHaveText(["1", "0"]);
  }));

Deno.test("print-room: two connections serve eighteen panels and a stop preserves the other draft", () =>
  withExample("print-room", async (page, url) => {
    const other = await page.context().browser()!.newPage();
    await Promise.all([page.goto(url), other.goto(url)]);
    const third = page.getByRole("article", { name: "Press 3" });
    const sixth = page.getByRole("article", { name: "Press 6" });
    const remote = other.getByRole("article", { name: "Press 6" });
    const copies = (card: Locator) => card.getByText(/^\d+ copies$/);
    const nextCopy = async (card: Locator) => {
      const count = async () =>
        Number((await copies(card).innerText()).split(" ")[0]);
      await expect.poll(count).toBeGreaterThan(await count());
    };
    await Promise.all([nextCopy(third), nextCopy(remote)]);
    await expect(page.getByText("2 connections, 18 live panels")).toBeVisible();

    const draft = third.getByLabel("Delivery instructions");
    await draft.fill("Use the west gate");
    await draft.evaluate((field: HTMLTextAreaElement) =>
      field.setSelectionRange(8, 12)
    );
    await remote.getByRole("button", { name: "Stop press 6" }).press("Enter");
    await expect(remote.getByRole("status")).toHaveText("Stopped");
    // The badge must not have the color of a badge that has no status.
    const colors = await remote.getByRole("status").evaluate((badge) => {
      const plain = document.createElement("span");
      plain.className = "badge";
      badge.after(plain);
      const found = [badge, plain].map((node) => getComputedStyle(node).color);
      plain.remove();
      return found;
    });
    expect(colors[0]).not.toBe(colors[1]);
    const frozen = await copies(remote).innerText();
    await expect(sixth.getByRole("status")).toHaveText("Stopped");
    await nextCopy(third);
    await expect(copies(sixth)).toHaveText(frozen);
    await expect(copies(remote)).toHaveText(frozen);
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue("Use the west gate");
    assertEquals(
      await draft.evaluate((field: HTMLTextAreaElement) => [
        field.selectionStart,
        field.selectionEnd,
      ]),
      [8, 12],
    );
    await other.close();
    await expect(page.getByText("1 connection, 9 live panels")).toBeVisible();
  }));

Deno.test("bulk-archive: Stop ends the turn, the other orders stay open, and the next message archives them", () =>
  withExample("bulk-archive", async (page, url) => {
    await page.goto(url);
    const stop = page.getByRole("button", { name: "Stop" });
    const send = page.getByRole("button", { name: "Send" });
    const archived = page.getByRole("listitem").filter({ hasText: "Archived" });
    await send.click();
    await expect(archived).toHaveCount(2);
    await stop.press("Enter");
    await expect(page.getByText("Stopped.", { exact: true })).toBeFocused();
    await expect(stop).toHaveCount(0);
    const count = await archived.count();
    assert(count < 5);
    // The agent took 0.3 seconds for each order.
    await page.waitForTimeout(700);
    assertEquals(await archived.count(), count);

    await send.click();
    await expect(archived).toHaveCount(24, { timeout: 20_000 });
    await expect(page.getByText("All orders are archived.")).toBeVisible();
    await expect(stop).toHaveCount(0);
    await expect(send).toBeFocused();
  }));

/** The row of an item in the price list. */
const priceRow = (page: Page, name: string): Locator =>
  page.getByRole("listitem").filter({ hasText: name });

const savePrice = async (page: Page, name: string, price: string) => {
  const field = page.getByLabel(`New price of ${name}`);
  await field.fill(price);
  await field.press("Enter");
};

Deno.test("price-desk: an approval of old prices writes nothing, and the next approval writes", () =>
  withServer("price-desk", (url) =>
    withChrome(async (page) => {
      const other = await page.context().browser()!.newPage();
      await page.goto(url);
      await other.goto(url);
      const card = page.getByRole("log").locator("form");

      // The copilot proposes, and writes nothing.
      await page.getByRole("button", { name: "Send" }).click();
      await expect(card.getByRole("row", { name: "Tent 120.00 96.00" }))
        .toBeVisible();
      await expect(card.getByRole("row")).toHaveCount(4);
      await expect(page.getByText("I cannot change a price.")).toBeVisible();
      await expect(priceRow(page, "Tent")).toContainText("120.00");
      await expect(page.getByRole("button", { name: "Send" })).toBeFocused();

      // The other window changes one of the prices of the card.
      await savePrice(other, "Tent", "100");
      await expect(priceRow(page, "Tent")).toContainText("100.00");
      await expect(other.getByLabel("New price of Tent")).toBeFocused();
      await expect(other.getByLabel("New price of Tent")).toHaveValue("");

      const approve = card.getByRole("button", { name: "Approve" });
      await approve.focus();
      await approve.press("Enter");
      await expect(card.getByRole("alert")).toHaveText(
        "The prices changed. Check the new numbers.",
      );
      await expect(card.getByRole("row", { name: "Tent 100.00 80.00" }))
        .toBeVisible();
      await expect(card).toBeFocused();
      await expect(priceRow(page, "Tent")).toContainText("100.00");
      await expect(priceRow(page, "Camp stove")).toContainText("45.00");

      await page.keyboard.press("Tab");
      await expect(approve).toBeFocused();
      await approve.press("Enter");
      const done = page.getByRole("log").getByRole("status");
      await expect(done).toHaveText("3 prices changed.");
      await expect(done).toBeFocused();
      for (const window of [page, other]) {
        await expect(priceRow(window, "Tent")).toContainText("80.00");
        await expect(priceRow(window, "Camp stove")).toContainText("36.00");
        await expect(priceRow(window, "Kettle")).toContainText("25.00");
      }
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        assertEquals(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
      }
    }, { path: "/cuts", status: 409 })));

Deno.test("room-change: the chat shows only the plan and a stale approval leaves the workshop in Room A", () =>
  withServer("room-change", (url) =>
    withChrome(async (page) => {
      const other = await page.context().browser()!.newPage();
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(url);
      await other.goto(url);
      const chat = page.getByRole("region", { name: "Chat" });
      const site = page.getByRole("region", { name: "Workshop site" });
      const note = "Keep the front row free for interpreters.";
      const reply = await page.request.post(`${url}/mcp`, {
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "move", arguments: {} },
        },
      });
      assertEquals(reply.status(), 200);
      const result = await reply.text();
      assert(result.includes("12 of 16 seats"));
      assert(!result.includes(note));
      assert(!result.includes("hsx-approval"));

      await chat.getByRole("button", { name: "Send" }).click();
      const frame = chat.frameLocator("iframe");
      await expect(frame.getByText("12 of 16 seats")).toBeVisible();
      await frame.getByText("Who moves?").click();
      await expect(frame.getByText("The instructor and 11 participants."))
        .toBeVisible();
      await expect(frame.locator("body")).not.toContainText(note);
      await expect(chat).not.toContainText(note);
      // Only the chat client can change the view, not another frame of its page.
      await page.evaluate(() =>
        new Promise<void>((resolve) => {
          const other = document.createElement("iframe");
          other.srcdoc = `<script>
            const params = { content: [{ type: "text", text: "Forged" }] };
            const method = "ui/notifications/tool-result";
            parent.frames[0].postMessage({ jsonrpc: "2.0", method, params }, "*");
            </` + "script>";
          other.onload = () =>
            setTimeout(() => (other.remove(), resolve()), 50);
          document.body.append(other);
        })
      );
      await expect(frame.getByText("12 of 16 seats")).toBeVisible();
      await expect(site.getByText(note)).toHaveCount(0);
      assertEquals(
        await page.evaluate(() => document.documentElement.scrollWidth),
        375,
      );

      const link = frame.getByRole("link", { name: "Open on the site" });
      await link.focus();
      await link.press("Enter");
      await expect(site.getByText("12 of 16 seats")).toBeVisible();
      await expect(site.getByText(note)).toBeVisible();
      await expect(chat).not.toContainText(note);
      await other.getByLabel("Attendance").fill("13");
      await other.getByRole("button", { name: "Save" }).click();
      await expect(other.getByRole("status")).toHaveText(
        "Room A · 13 attending",
      );

      const approve = site.getByRole("button", { name: "Approve" });
      const first = page.waitForResponse(`${url}/move`);
      await approve.click();
      assertEquals((await first).status(), 409);
      await expect(site.getByRole("alert")).toHaveText(
        "The plan changed. Check the new details.",
      );
      await expect(site.getByText("13 of 16 seats")).toBeVisible();
      await other.reload();
      await expect(other.getByRole("status")).toHaveText(
        "Room A · 13 attending",
      );
      assertEquals(
        await page.evaluate(() => document.documentElement.scrollWidth),
        375,
      );
      await approve.click();
      await expect(site.getByRole("status")).toHaveText(
        "The workshop is in Room B.",
      );
      await other.reload();
      await expect(other.getByRole("status")).toHaveText(
        "The workshop is in Room B.",
      );
      await other.close();
    }, { path: "/move", status: 409 })));

Deno.test("price-desk: without JavaScript, a person approves the card of the form", () =>
  withServer("price-desk", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("Category").selectOption("kitchen");
        await page.getByLabel("Percent").fill("50");
        await page.getByRole("button", { name: "Show the change" }).click();
        await expect(page.getByRole("row", { name: "Kettle 25.00 12.50" }))
          .toBeVisible();
        await expect(priceRow(page, "Kettle")).toContainText("25.00");

        const other = await page.context().browser()!.newPage();
        await other.goto(url);
        await savePrice(other, "Kettle", "30");
        await expect(priceRow(other, "Kettle")).toContainText("30.00");

        await page.getByRole("button", { name: "Approve" }).click();
        await expect(page.getByRole("alert")).toBeVisible();
        await expect(page.getByRole("row", { name: "Kettle 30.00 15.00" }))
          .toBeVisible();
        await expect(priceRow(page, "Pan")).toContainText("32.50");

        await page.getByRole("button", { name: "Approve" }).click();
        await expect(page).toHaveURL(`${url}/`);
        await expect(priceRow(page, "Kettle")).toContainText("15.00");
        await expect(priceRow(page, "Pan")).toContainText("16.25");
        await expect(priceRow(page, "Tent")).toContainText("120.00");
      },
      { path: "/cuts", status: 409 },
      false,
    )));

/** The number at the start of a line such as "1,200 contacts". */
const countIn = async (line: Locator): Promise<number> =>
  Number((await line.innerText()).split(" ")[0].replaceAll(",", ""));

Deno.test("final-eight: two windows see the same race, one with fewer updates", () =>
  withExample("final-eight", async (page, url) => {
    const every = await page.context().browser()!.newPage();
    await every.goto(`${url}/?rate=every`);
    await page.goto(url);
    const start = page.getByRole("button", { name: "Start race" });
    await start.press("Enter");

    await expect(page.getByRole("status")).toHaveText("Runner 17 is 8th.");
    // A second start leaves the race alone.
    await every.getByRole("button", { name: "Start race" }).click();
    for (const viewer of [page, every]) {
      await expect(viewer.getByRole("status")).toHaveText(
        "Runner 17 is 9th in the final result.",
        { timeout: 10_000 },
      );
      await expect(viewer.locator("#finishes")).toHaveText("50");
      await expect(viewer.locator("#bib-17").getByRole("cell").first())
        .toHaveText("9");
    }
    const few = await countIn(page.locator("#updates"));
    const many = await countIn(every.locator("#updates"));
    assert(few > 1 && few < many && many <= 50, `${few} and ${many}`);
    await expect(start).toBeFocused();
  }));

Deno.test("final-eight: without JavaScript, a form starts the race and a link shows the standings", () =>
  withServer("final-eight", (url) =>
    withChrome(
      async (page) => {
        await page.goto(`${url}/?rate=every`);
        await page.getByRole("button", { name: "Start race" }).click();
        await expect(page.getByRole("status")).toHaveText(
          "Runner 17 is on the track.",
        );
        await expect.poll(async () => {
          await page.getByRole("link", { name: "Each finish" }).click();
          return countIn(page.locator("#finishes"));
        }).toBeGreaterThan(1);
        assertEquals(new URL(page.url()).search, "?rate=every");
      },
      undefined,
      false,
    )));

Deno.test("import-desk: the import continues with no window, and writes each row once", () =>
  withServer("import-desk", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      await page.getByRole("button", { name: "Import" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("status")).toHaveText("The import runs.");
      await expect(page.getByRole("button", { name: "Stop" })).toBeFocused();
      await expect.poll(() => countIn(page.locator("#written")))
        .toBeGreaterThan(0);
      const seen = await countIn(page.locator("#written"));
      await page.close();

      // No window is open. Each request here reads one page, and leaves.
      const written = async (): Promise<number> =>
        Number(
          /<strong>([\d,]+)<\/strong> contacts/.exec(
            await (await fetch(url)).text(),
          )?.[1].replaceAll(",", ""),
        );
      await expect.poll(written).toBeGreaterThan(seen);
      const later = await written();

      const next = await page.context().browser()!.newPage();
      await next.goto(url);
      assert(await countIn(next.locator("#written")) >= later);

      // A second start during the run starts nothing.
      assertEquals(
        await next.evaluate(() =>
          fetch("/start", { method: "POST" }).then(({ status }) => status)
        ),
        204,
      );
      await next.getByRole("button", { name: "Stop" }).focus();
      await next.keyboard.press("Enter");
      await expect(next.getByRole("status")).toHaveText("Stopped.");
      const action = next.getByRole("button", { name: "Continue" });
      await expect(action).toBeFocused();
      await next.keyboard.press("Enter");
      await expect(next.getByRole("status")).toHaveText("The import runs.");

      await expect(next.getByRole("status")).toHaveText(
        "The import is complete.",
        { timeout: 60_000 },
      );
      await expect(next.locator("#rows")).toHaveText("5,000 of 5,000 rows");
      await expect(next.locator("#written")).toHaveText("4,940 contacts");
      await expect(next.locator("#bad")).toHaveText("60 rows with an error");
      await expect(next.getByText("Row 83: the email has no @")).toBeVisible();
      for (const width of [375, 1280]) {
        await next.setViewportSize({ width, height: 800 });
        assertEquals(
          await next.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
      }
    })));

Deno.test("import-desk: a stop in one window shows the same row in both", () =>
  withExample("import-desk", async (page, url) => {
    const other = await page.context().browser()!.newPage();
    await page.goto(url);
    await other.goto(url);
    await page.getByRole("button", { name: "Import" }).click();
    await expect(other.getByRole("status")).toHaveText("The import runs.");
    await expect.poll(() => countIn(other.locator("#rows"))).toBeGreaterThan(0);

    await other.getByRole("button", { name: "Stop" }).click();
    await expect(other.getByRole("status")).toHaveText("Stopped.");
    await expect(page.getByRole("status")).toHaveText("Stopped.");
    const rows = await other.locator("#rows").innerText();
    await expect(page.locator("#rows")).toHaveText(rows);
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  }));

Deno.test("import-desk: without JavaScript, each page load shows the present state", () =>
  withServer("import-desk", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByRole("button", { name: "Import" }).click();
        await expect(page).toHaveURL(`${url}/`);
        await expect(page.getByRole("status")).toHaveText("The import runs.");
        await expect(async () => {
          await page.reload();
          assert(await countIn(page.locator("#rows")) > 0);
        }).toPass();

        await page.getByRole("button", { name: "Stop" }).click();
        await expect(page.getByRole("status")).toHaveText("Stopped.");
        const rows = await countIn(page.locator("#rows"));
        assert(rows > 0 && rows < 5000);
        await page.getByRole("button", { name: "Continue" }).click();
        await expect(page.getByRole("status")).toHaveText("The import runs.");
      },
      undefined,
      false,
    )));

Deno.test("board: the text of a person stays, and a save of an old version gets a 409", () =>
  withServer("board", (url) =>
    withChrome(async (ana) => {
      const ben = await ana.context().browser()!.newPage();
      await ana.goto(`${url}/?as=Ana`);
      await ben.goto(`${url}/?as=Ben`);
      await expect(ana.getByText("Here: Ana, Ben")).toBeVisible();

      // Ana types. Ben moves a card, adds a card, and opens the same card.
      await ana.getByRole("button", { name: "Rename Fix the login form" })
        .click();
      const title = ana.getByLabel("Title");
      await expect(title).toBeFocused();
      await title.fill("Fix the login form today");
      await title.evaluate((input: HTMLInputElement) =>
        input.setSelectionRange(4, 9)
      );
      const before = await title.elementHandle();
      await ben.getByRole("button", {
        name: "Move Write the release notes right",
      }).click();
      await ben.getByLabel("New card").fill("Call the bank");
      await ben.getByRole("button", { name: "Add" }).click();
      await expect(ben.getByLabel("New card")).toHaveValue("");
      const rename = ben.getByRole("button", {
        name: "Rename Fix the login form",
      });
      await rename.click();
      await expect(ana.getByRole("region", { name: "Doing" }))
        .toContainText("Write the release notes");
      await expect(ana.getByRole("region", { name: "To do" }))
        .toContainText("Call the bank");
      await expect(ana.getByText("Ben is editing")).toBeVisible();
      assertEquals(
        await title.evaluate(
          (input: HTMLInputElement, old) => [
            input === old,
            input.value,
            input.selectionStart,
            input.selectionEnd,
            document.activeElement === input,
          ],
          before,
        ),
        [true, "Fix the login form today", 4, 9, true],
      );

      // Ben saves first, so each save of Ana has an old version.
      const benSaves = async (text: string, from: string) => {
        await ben.getByLabel("Title").fill(text);
        await ben.getByLabel("Title").press("Enter");
        await expect(ana.getByText(from)).toHaveCount(0);
      };
      const statusOf = async (act: () => Promise<void>) => {
        const [response] = await Promise.all([
          ana.waitForResponse((r) => r.request().method() === "PUT"),
          act(),
        ]);
        return response.status();
      };
      await benSaves("Fix the login page", "Ben is editing");
      assertEquals(await statusOf(() => title.press("Enter")), 409);
      const conflict = ana.getByRole("alert");
      await expect(conflict).toContainText("Ben changed this card");
      await expect(conflict).toContainText("Fix the login form today");
      await expect(conflict).toContainText("Fix the login page");
      const keep = ana.getByRole("button", { name: "Keep mine" });
      await expect(keep).toBeFocused();

      await ben.getByRole("button", { name: "Rename Fix the login page" })
        .click();
      await benSaves("Fix the sign-in page", "Ben is editing");
      assertEquals(await statusOf(() => keep.click()), 409);
      await expect(conflict).toContainText("Fix the sign-in page");
      assertEquals(await statusOf(() => keep.click()), 204);
      await expect(
        ana.getByRole("button", { name: "Rename Fix the login form today" }),
      ).toBeFocused();
      await expect(ben.getByText("Fix the login form today")).toBeVisible();

      // The move buttons work with the keyboard, and Ben leaves.
      await ana.getByRole("button", { name: "Move Test the export right" })
        .press("Enter");
      await expect(ana.getByRole("region", { name: "Done" }))
        .toContainText("Test the export");
      await expect(
        ana.getByRole("button", { name: "Move Test the export right" }),
      ).toBeFocused();
      await ben.close();
      await expect(ana.getByText("Here: Ana", { exact: true })).toBeVisible();
      assertEquals(await ana.evaluate(() => document.compatMode), "CSS1Compat");
    }, { path: "/Ana/cards/2", status: 409 })));

Deno.test("board: an arrow button shows what it does, on hover and with the keyboard", () =>
  withExample("board", async (page, url) => {
    await page.goto(url);
    const arrow = page.getByRole("button", {
      name: "Move Review the price page right",
    });
    /** The text that a person sees at the button, without the accessible name. */
    const shown = () =>
      arrow.evaluate((button) => {
        const { content, display } = getComputedStyle(
          button,
          "::after",
        );
        return display === "none" ? "" : content.match(/^"([^"]*)"/)?.[1] ?? "";
      });
    await expect(arrow).toBeVisible();
    assertEquals(await shown(), "");
    await arrow.hover();
    await expect.poll(shown).toBe("Move right");
    await page.getByLabel("New card").hover();
    await expect.poll(shown).toBe("");

    await page.getByRole("button", { name: "Move Review the price page left" })
      .focus();
    await page.keyboard.press("Tab");
    await expect(arrow).toBeFocused();
    await expect.poll(shown).toBe("Move right");
  }));

/** The number of the update that the wall shows. */
const wallUpdate = async (page: Page): Promise<number> =>
  Number(await page.locator("#update").getAttribute("value"));

Deno.test("status-wall: the wall returns after an outage, with the note and the focus", () =>
  withServer("status-wall", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      const wall = page.locator("#wall");
      const note = page.getByLabel("Note");
      await expect(wall.getByText("Checkout")).toBeVisible();
      await note.fill("Ana has the pager");

      await page.getByRole("button", { name: "Restart the server" }).click();
      await note.focus();
      await expect(page.getByRole("status")).toHaveText(
        "Connecting again. The list shows the last state.",
        { timeout: 15_000 },
      );
      await expect(wall).toHaveAttribute("aria-busy", "true");
      await expect(wall.getByText("Checkout")).toBeVisible();
      const last = await wallUpdate(page);

      await expect(page.getByRole("status")).toHaveText(
        "The list is live again.",
        { timeout: 30_000 },
      );
      await expect.poll(() => wallUpdate(page)).toBeGreaterThan(last);
      await expect(wall).not.toHaveAttribute("aria-busy");
      await expect(note).toBeFocused();
      await expect(note).toHaveValue("Ana has the pager");
      assertEquals(page.url().startsWith(url), true);
    }, { path: "/wall", status: 503 })));

Deno.test("status-wall: the sign-in form appears once, and a sign-in makes the wall live", () =>
  withServer("status-wall", (url) =>
    withChrome(async (page) => {
      const asked: string[] = [];
      page.on("request", (request) => {
        if (request.url().endsWith("/wall")) asked.push(request.method());
      });
      await page.goto(url);
      const wall = page.locator("#wall");
      await expect(wall.getByText("Checkout")).toBeVisible();

      await page.getByRole("button", { name: "End my session" }).click();
      const signIn = page.getByRole("button", { name: "Sign in" });
      await expect(signIn).toBeVisible({ timeout: 15_000 });
      await expect(wall.getByRole("alert")).toHaveText("Your session ended.");
      await expect(wall.getByText("Checkout")).toHaveCount(0);

      // A second end of the session causes no request for the wall.
      const before = asked.length;
      const ended = page.waitForResponse((response) =>
        response.url().endsWith("/session/end")
      );
      await page.getByRole("button", { name: "End my session" }).click();
      await ended;
      await expect(signIn).toHaveCount(1);
      assertEquals(asked.length, before);

      await signIn.click();
      await expect(wall.getByText("Checkout")).toBeVisible();
      const last = await wallUpdate(page);
      await expect.poll(() => wallUpdate(page)).toBeGreaterThan(last);
      await expect(wall).toHaveAttribute("data-hsx-live", "");
    }, { path: "/wall", status: 401 })));

Deno.test("build-log: the lines arrive in order, and the build passes", () =>
  withExample("build-log", async (page, url) => {
    await page.goto(url);
    await page.getByRole("button", { name: "Start a build" }).click();
    await expect(page.getByText("Running")).toBeVisible();
    await expect(page.getByText("Passed")).toBeVisible();
    await expect(page.getByText("Running")).toHaveCount(0);
    await expect(page.getByRole("listitem")).toHaveText([
      "Read 42 files",
      "Check the types",
      "Run 128 tests",
      "Write the bundle, 31 kB",
    ]);
  }));

Deno.test("generative-ui: the chat answers with widgets", () =>
  withExample("generative-ui", async (page, url) => {
    await page.goto(url);
    const chat = page.getByRole("log");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(chat.getByRole("region", { name: "Weather in Oslo" }))
      .toContainText("18 °C");

    await page.getByLabel("Message").fill("Compare the sales");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(chat.getByRole("table", { name: "Sales" }))
      .toContainText("180");
  }));

Deno.test("lens: the workbench finds the two faults of the shop", () =>
  withExample("lens", async (page, url) => {
    await page.goto(url);
    // The workbench is a light page, also on a dark device.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByRole("link", { name: "Open the Lens" }).click();
    await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
    await expect(page.getByText('No element with id "#stock"')).toBeVisible();
    await expect(page.getByText("GET /items/new shadowed by /items/:item"))
      .toBeVisible();

    await page.goBack();
    await page.getByRole("button", { name: "New item" }).click();
    await expect(page.getByText('You see the item "new".')).toBeVisible();
  }));

Deno.test("trace-explorer: filters, streams, pages by cursor, and opens a trace", () =>
  withExample("trace-explorer", async (page, url) => {
    await page.goto(url);
    const rows = page.getByRole("table").getByRole("button", { name: /^tr-/ });
    const chart = page.getByRole("img", {
      name: /Request duration histogram/,
    });
    await expect(rows.first()).toHaveText("tr-10000");
    await expect(chart).toHaveAccessibleName(/peak 0-120 ms/);

    // Newer live traces do not move current rows; cursor pagination avoids duplicates.
    const loadNewer = page.getByRole("button", { name: "Load newer traces" });
    await expect(loadNewer).toBeVisible();
    await expect(rows.first()).toHaveText("tr-10000");

    await page.getByRole("button", { name: "Load next 40 traces" })
      .scrollIntoViewIfNeeded();
    await expect(rows).toHaveCount(80);
    const seen = await rows.allTextContents();
    assertEquals(new Set(seen).size, 80);

    await loadNewer.click();
    await expect(rows.first()).not.toHaveText("tr-10000");

    // Reset history stack to verify filter URL replacement and late-response dropping.
    await page.goto("about:blank");
    await page.goto(url);

    const firstHeld = Promise.withResolvers<void>();
    const releaseFirst = Promise.withResolvers<void>();
    const firstDone = Promise.withResolvers<void>();
    let intercepted = false;
    await page.route("**/traces?*", async (route) => {
      const q = new URL(route.request().url()).searchParams.get("q");
      if (!intercepted && q === "a") {
        intercepted = true;
        const req = route.request();
        const finish = (r: unknown) => {
          if (r === req) firstDone.resolve();
        };
        page.on("requestfinished", finish);
        page.on("requestfailed", finish);
        firstHeld.resolve();
        const response = await route.fetch();
        await releaseFirst.promise;
        try {
          await route.fulfill({ response });
        } catch { /* Aborted by sync="this:replace". */ }
        return;
      }
      await route.continue();
    });

    const search = page.getByLabel("Search");
    await search.click();
    await search.pressSequentially("a");
    await firstHeld.promise;
    await search.press("Backspace");
    await search.pressSequentially("ledger");

    await expect(page).toHaveURL(`${url}/?q=ledger`);
    await expect(search).toBeFocused();
    await expect(chart).toHaveAccessibleName(/peak (960|1080|1200)-/);
    await expect(page.getByText(/^9\d\d matching traces$/)).toBeVisible();

    releaseFirst.resolve();
    await firstDone.promise;
    await page.evaluate(() =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r()))
      )
    );
    await page.unrouteAll({ behavior: "ignoreErrors" });

    // Late "a" answer must not replace the newer "ledger" answer or histogram.
    await expect(chart).toHaveAccessibleName(/peak (960|1080|1200)-/);
    await expect(page.getByRole("table")).not.toContainText("POST /token");

    // Reload keeps the filter; Back does not step through typed letters.
    await page.reload();
    await expect(page.getByLabel("Search")).toHaveValue("ledger");
    await expect(chart).toHaveAccessibleName(/peak (960|1080|1200)-/);
    await page.goBack();
    assertEquals(page.url(), "about:blank");

    // Dialog opens at its own URL, closes on Escape with focus restored and clean URL,
    // and also cleans the URL on Escape after a reload.
    await page.goto(`${url}/?q=ledger`);
    const traceBtn = page.getByRole("button", { name: "tr-09998" });
    const dialog = page.getByRole("dialog");
    await traceBtn.click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("lock wait timeout on ledger_accounts");
    await expect(page).toHaveURL(`${url}/?q=ledger&trace=tr-09998`);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(traceBtn).toBeFocused();
    await expect(page).toHaveURL(`${url}/?q=ledger`);

    await traceBtn.click();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(`${url}/?q=ledger&trace=tr-09998`);
    await page.reload();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(`${url}/?q=ledger`);
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(`${url}/?q=ledger`);
  }));

Deno.test("release-matrix: polls with 304 keeping selection, revalidates regions, and deploys", () =>
  withExample("release-matrix", async (page, url) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(url);

    const log = page.getByRole("region", { name: "Recent requests" });
    const logRows = log.locator("tbody tr");
    const msPattern = /^\d+\.\d{2} ms$/;
    const kbPattern = /^(?:19\d|2[01]\d) KB$/;
    await expect(logRows.first().getByRole("cell")).toHaveText([
      "US East",
      "200",
      kbPattern,
      msPattern,
    ]);
    assertEquals(
      await page.evaluate(() => document.documentElement.scrollWidth),
      375,
    );

    const firstCell = page.getByRole("region", { name: "US East services" })
      .getByText("auth-api-0001");
    await firstCell.evaluate((node) => {
      const range = document.createRange();
      range.setStart(node.firstChild!, 0);
      range.setEnd(node.firstChild!, 8);
      const selection = document.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });

    const settled = page.evaluate(() =>
      new Promise<void>((resolve) =>
        document.getElementById("matrix-panel")!.addEventListener(
          "htmx:after:settle",
          () => resolve(),
          { once: true },
        )
      )
    );
    await expect(logRows.nth(1).getByRole("cell")).toHaveText([
      "US East",
      "304",
      "0 bytes",
      msPattern,
    ]);
    await settled;
    assertEquals(
      await page.evaluate(() => document.getSelection()?.toString()),
      "auth-api",
    );

    const euWest = page.getByRole("link", { name: "EU West" });
    await euWest.focus();
    await euWest.press("Enter");
    await expect(page.getByRole("status")).toContainText(
      "EU West: release 1, 1,000 services",
    );
    await expect(euWest).toHaveAttribute("aria-current", "page");
    await expect(euWest).toBeFocused();
    await expect(logRows.last().getByRole("cell")).toHaveText([
      "EU West",
      "200",
      kbPattern,
      msPattern,
    ]);

    const usEast = page.getByRole("link", { name: "US East" });
    await usEast.focus();
    await usEast.press("Enter");
    await expect(page.getByRole("status")).toContainText(
      "US East: release 1, 1,000 services",
    );
    await expect(usEast).toBeFocused();
    await expect(logRows.last().getByRole("cell")).toHaveText([
      "US East",
      "304",
      "0 bytes",
      msPattern,
    ]);

    await page.getByLabel("Services to update").selectOption("25");
    const deploy = page.getByRole("button", { name: "Deploy" });
    await deploy.focus();
    await deploy.press("Enter");
    await expect(page.getByRole("status")).toContainText(
      "US East: release 2, 1,000 services, version 24.2.0 (25 updated).",
    );
    await expect(deploy).toBeFocused();
    const serviceRows = page.getByRole("region", { name: "US East services" })
      .locator("tbody tr");
    await expect(serviceRows).toHaveCount(1_000);
    await expect(serviceRows.first()).toContainText("24.2.0");
    await expect(serviceRows.first()).toContainText("Updated");
    await expect(serviceRows.nth(25)).toContainText("24.1.0");
    await expect(serviceRows.nth(25)).toContainText("Healthy");
  }));

Deno.test("release-matrix: without JavaScript, region links revalidate with 304 and Deploy updates", () =>
  withServer("release-matrix", (url) =>
    withChrome(
      async (page) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(url);
        assertEquals(
          await page.evaluate(() => document.documentElement.scrollWidth),
          1280,
        );

        await page.getByRole("link", { name: "EU West" }).click();
        await expect(page.getByRole("status")).toContainText(
          "EU West: release 1, 1,000 services",
        );

        await page.getByRole("link", { name: "US East" }).click();
        await expect(page.getByRole("status")).toContainText(
          "US East: release 1, 1,000 services",
        );

        await page.getByRole("link", { name: "EU West" }).click();
        await expect(page.getByRole("heading", { name: "Release matrix" }))
          .toBeVisible();
        await expect(page.getByRole("status")).toContainText(
          "EU West: release 1, 1,000 services",
        );

        await page.getByLabel("Services to update").selectOption("100");
        await page.getByRole("button", { name: "Deploy" }).click();
        await expect(page.getByRole("status")).toContainText(
          "EU West: release 2, 1,000 services, version 24.2.0 (100 updated).",
        );
        const logRows = page.getByRole("region", { name: "Recent requests" })
          .locator("tbody tr");
        await expect(logRows.nth(2)).toContainText("EU West");
        await expect(logRows.nth(2)).toContainText("304");
        await expect(logRows.nth(2)).toContainText("0 bytes");
      },
      undefined,
      false,
    )));

/** The payments in the account, the newest first. */
const paymentsOf = (page: Page): Locator =>
  page.getByRole("list", { name: "Payments" }).getByRole("listitem");

const sendPayment = async (page: Page, amount: string, fault: string) => {
  await page.getByLabel("Fault to test").selectOption({ label: fault });
  await page.getByLabel("Amount in dollars").fill(amount);
  await page.getByRole("button", { name: "Send payment" }).click();
};

Deno.test("payout-desk: a payment goes out one time after a lost answer and after an outage", () =>
  withServer("payout-desk", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      const notice = page.getByRole("status");
      const amount = page.getByLabel("Amount in dollars");

      await sendPayment(page, "125", "Lose the answer after the payment");
      await expect(notice).toHaveText(/sends your payment again/);
      await expect(amount).toHaveValue("125");
      await expect(notice).toHaveText("$125.00 went to Ana.");
      await expect(paymentsOf(page)).toHaveText(["Ana$125.00"]);
      await expect(page.getByText("$875.00 left")).toBeVisible();
      await expect(amount).toBeFocused();

      await sendPayment(page, "50", "No service for 4 seconds");
      await expect(notice).toHaveText(/sends your payment again/);
      await expect(paymentsOf(page)).toHaveCount(1);
      await expect(notice).toHaveText("$50.00 went to Ana.", {
        timeout: 15_000,
      });
      await expect(paymentsOf(page)).toHaveText(["Ana$50.00", "Ana$125.00"]);
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        assertEquals(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
        );
      }
    }, [{ path: "/payouts", status: 502 }, {
      path: "/payouts",
      status: 503,
    }])));

Deno.test("payout-desk: a new amount after a lost answer goes out only after a look at the list", () =>
  withServer("payout-desk", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      const amount = page.getByLabel("Amount in dollars");
      await sendPayment(page, "125", "Lose the answer after the payment");
      await expect(page.getByRole("status")).toHaveText(
        /sends your payment again/,
      );
      await amount.fill("80");
      await expect(page.getByRole("status")).toHaveText("");
      await amount.press("Enter");
      await expect(page.getByRole("alert")).toContainText(
        "Your payment before this change went out.",
      );
      await expect(paymentsOf(page)).toHaveText(["Ana$125.00"]);
      await expect(amount).toHaveValue("80");
      await expect(amount).toBeFocused();

      // The person looked at the list and wants both.
      await amount.press("Enter");
      await expect(paymentsOf(page)).toHaveText(["Ana$80.00", "Ana$125.00"]);
    }, [{ path: "/payouts", status: 502 }, {
      path: "/payouts",
      status: 409,
    }])));

Deno.test("payout-desk: a form that changes during the wait keeps its new payee and amount", () =>
  withServer("payout-desk", (url) =>
    withChrome(async (page) => {
      const amount = page.getByLabel("Amount in dollars");
      const payee = page.getByLabel("Payee");
      const answers = [
        Promise.withResolvers<void>(),
        Promise.withResolvers<void>(),
      ];
      let posts = 0;
      await page.route("**/payouts", async (route) => {
        await answers[posts++]?.promise;
        await route.continue();
      });
      await page.goto(url);

      await sendPayment(page, "none", "No fault");
      await amount.fill("10");
      answers[0].resolve();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(amount).toHaveValue("10");

      await amount.press("Enter");
      await payee.selectOption("Ben");
      await amount.fill("7");
      answers[1].resolve();
      await expect(paymentsOf(page)).toHaveText(["Ana$10.00"]);
      await expect(payee).toHaveValue("Ben");
      // The person continues to type after the answer.
      await page.keyboard.type("5");
      await expect(amount).toHaveValue("75");

      await amount.press("Enter");
      await expect(paymentsOf(page)).toHaveText(["Ben$75.00", "Ana$10.00"]);
      // Nothing changed during this wait, so the form is empty again.
      await expect(amount).toHaveValue("");
      await expect(payee).toHaveValue("Ana");
    }, { path: "/payouts", status: 422 })));

Deno.test("payout-desk: without JavaScript, a second click sends no second payment", () =>
  withServer("payout-desk", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("Amount in dollars").fill("40");
        const button = page.getByRole("button", { name: "Send payment" });
        // The first answer waits for the second click.
        const [second, first] = [
          Promise.withResolvers<void>(),
          Promise.withResolvers<void>(),
        ];
        let posts = 0;
        await page.route("**/payouts", async (route) => {
          posts += 1;
          if (posts === 2) {
            second.resolve();
            return route.continue();
          }
          await route.fetch({ maxRedirects: 0 });
          first.resolve();
          await second.promise;
          await route.abort();
        });
        // A locator waits for the page before it clicks, and a person does not.
        const { x, y } = (await button.boundingBox())!;
        await page.mouse.click(x + 5, y + 5);
        await first.promise;
        await page.mouse.click(x + 5, y + 5);
        await expect(paymentsOf(page)).toHaveText(["Ana$40.00"]);
        assertEquals(posts, 2);
        await expect(page.getByText("$960.00 left")).toBeVisible();
      },
      undefined,
      false,
    )));

// =============================================================================
// Another page after a change
// =============================================================================

const signIn = async (
  page: Page | FrameLocator,
  opens: string,
  name = "Mira",
): Promise<void> => {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: opens })).toBeVisible();
};

const inDays = (days: number): string =>
  Temporal.Now.plainDateISO().add({ days }).toString();

Deno.test("rental-shop: the days stay in the address, and each item shows its total or its next days", () =>
  withServer("rental-shop", (url) =>
    withChrome(async (page) => {
      const first = page.getByLabel("First day");
      const last = page.getByLabel("Last day");
      const count = page.getByRole("heading", { level: 1 });
      await page.goto(url);
      await expect(count).toHaveText("9 available for 3 days");
      await expect(page.getByRole("button", { name: "Solo kayak" }))
        .toContainText("$66.75");
      await expect(page.getByRole("button", { name: "Gravel bike" }))
        .toContainText("Available");

      // A later first day moves the last day, and the rental keeps its length.
      await first.fill(inDays(20));
      await expect(count).toHaveText("12 available for 3 days");
      await expect(last).toHaveValue(inDays(22));

      await last.fill(inDays(19));
      await expect(last).toHaveAccessibleDescription(
        "The last day is before the first day.",
      );
      await expect(last).toBeFocused();
      await last.fill(inDays(23));
      await page.getByText("Kayaks", { exact: true }).click();
      await expect(count).toHaveText("4 available for 4 days");
      await page.reload();
      await expect(count).toHaveText("4 available for 4 days");
      await expect(first).toHaveValue(inDays(20));
      await expect(page.getByRole("button", { name: "Solo kayak" }))
        .toContainText("$89.00");
    })));

Deno.test("rental-shop: a person types a first day slowly, and the last day follows", () =>
  withServer("rental-shop", (url) =>
    withChrome(async (page) => {
      const first = page.getByLabel("First day");
      await page.goto(url);
      await first.focus();
      const [year, month, day] = inDays(20).split("-");
      // Each digit gives a full date, and the shop answers before the next one.
      await page.keyboard.type(month + day + year, { delay: 500 });
      await expect(page.getByRole("heading", { level: 1 }))
        .toHaveText("12 available for 3 days");
      await expect(first).toBeFocused();
      await expect(first).toHaveValue(inDays(20));
      await expect(page.getByLabel("Last day")).toHaveValue(inDays(22));
    })));

Deno.test("rental-shop: a sign-in at the rental, also after a sign-out in another window, returns to the same item and days", () =>
  withServer("rental-shop", (url) =>
    withChrome(async (page) => {
      // Two windows of one browser profile share the cookie.
      const context = await page.context().browser()!.newContext();
      const [first, other] = [await context.newPage(), await context.newPage()];
      const offer = async (window: Page) => {
        await window.goto(`${url}/?from=${inDays(20)}&to=${inDays(22)}`);
        await window.getByRole("button", { name: "Solo kayak" }).click();
      };
      const path = `/items/2/rent?from=${inDays(20)}&to=${inDays(22)}`;
      await offer(first);
      await first.getByRole("link", { name: "Sign in to rent" }).click();
      await signIn(first, "Solo kayak");
      assertEquals(first.url(), url + path);

      await offer(other);
      await first.getByRole("button", { name: "Sign out" }).click();
      await expect(first.getByRole("link", { name: "Sign in" })).toBeVisible();
      await other.getByRole("button", { name: "Rent", exact: true }).click();

      // An error of the form does not lose the page.
      await other.getByLabel("Name").fill(" ");
      await other.getByRole("button", { name: "Sign in" }).click();
      await expect(other.getByRole("alert")).toBeVisible();
      await signIn(other, "Solo kayak");
      assertEquals(other.url(), url + path);

      await other.getByRole("button", { name: "Rent" }).click();
      await expect(other.getByRole("heading", { name: "Rentals" }))
        .toBeVisible();
      await expect(other.getByRole("listitem")).toHaveText([
        /Solo kayak New.*\$66\.75/s,
      ]);
    }, { path: "/session", status: 422 })));

Deno.test("rental-shop: two people want the same days, and the second one gets the next days in the open dialog", () =>
  withServer("rental-shop", (url) =>
    withChrome(async (mira) => {
      const context = await mira.context().browser()!.newContext();
      const ben = await context.newPage();
      const rent = (page: Page) =>
        page.getByRole("dialog", { name: "Solo kayak" })
          .getByRole("button", { name: "Rent" });
      const marked = (page: Page) =>
        page.getByRole("listitem").filter({ hasText: "New" });
      for (const [page, name] of [[mira, "Mira"], [ben, "Ben"]] as const) {
        await page.goto(url);
        await page.getByRole("link", { name: "Sign in" }).click();
        await signIn(page, "available", name);
        await page.getByRole("button", { name: "Solo kayak" }).click();
      }
      await rent(mira).click();
      await expect(marked(mira)).toContainText("Solo kayak");

      await rent(ben).click();
      const refused = ben.getByRole("dialog").getByRole("alert");
      await expect(refused).toContainText("is not available.");
      await expect(refused).toBeFocused();
      await rent(ben).click();
      await expect(marked(ben)).toContainText("Solo kayak");
      // Mira has the days 1 to 3, and the kayak is taken on the days 6 to 8.
      await ben.goto(`${url}/?from=${inDays(9)}&to=${inDays(11)}`);
      await expect(ben.getByRole("button", { name: "Solo kayak" }))
        .toContainText("Available");
    }, { path: "/items/2/rent", status: 409 })));

Deno.test("rental-shop: without JavaScript, the same days, sign-in, rental, and sign-out work", () =>
  withServer("rental-shop", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await page.getByLabel("First day").fill(inDays(20));
        await page.getByLabel("Last day").fill(inDays(19));
        await page.getByRole("button", { name: "Show" }).click();
        await expect(page.getByLabel("Last day")).toHaveAccessibleDescription(
          "The last day is before the first day.",
        );
        await page.getByLabel("Last day").fill(inDays(22));
        await page.getByRole("button", { name: "Show" }).click();
        await page.getByRole("button", { name: "Solo kayak" }).click();
        await page.getByRole("link", { name: "Sign in to rent" }).click();
        await signIn(page, "Solo kayak");
        await page.getByRole("button", { name: "Rent" }).click();
        await expect(page.getByRole("listitem")).toContainText(
          "Solo kayak New",
        );
        await page.getByRole("button", { name: "Sign out" }).click();
        await page.goto(`${url}/rentals`);
        await expect(page.getByLabel("Name")).toBeVisible();
      },
      undefined,
      false,
    )));

// The browser keeps the last page in its memory, or only in its cache.
for (const memory of [true, false]) {
  const place = memory ? "memory" : "cache";
  Deno.test(`rental-shop: after a sign-out, Back shows no rentals from the ${place} of the browser`, () =>
    withServer("rental-shop", (url) =>
      withChrome(
        async (page) => {
          await page.goto(`${url}/rentals`);
          await signIn(page, "Rentals");
          await page.getByRole("button", { name: "Sign out" }).click();
          await expect(page.getByRole("link", { name: "Sign in" }))
            .toBeVisible();
          await page.evaluate(() => history.back());
          await expect(page.getByRole("heading", { name: "Sign in" }))
            .toBeVisible();
          await expect(page.getByText("Mira")).toHaveCount(0);
        },
        undefined,
        true,
        memory,
      )));
}

Deno.test("gallery: a frame of another site keeps the session of rental-shop", () =>
  withServer("gallery", (url) =>
    withChrome(async (page) => {
      await page.goto(`${url}/rental-shop`);
      const [first, second] = [0, 1].map((index) =>
        page.frameLocator("iframe").nth(index)
      );
      // Chrome drops a click for a frame of another site before its first paint.
      for (const frame of [first, second]) {
        await expect.poll(() =>
          frame.locator("html").evaluate(() =>
            performance.getEntriesByName("first-contentful-paint").length
          )
        ).toBe(1);
      }
      await second.getByRole("link", { name: "Rentals" }).click();
      await signIn(second, "Rentals");
      // The first frame has the cookie of the second one.
      await first.getByRole("link", { name: "Rentals" }).click();
      await expect(first.getByText("No rentals.")).toBeVisible();

      await first.getByRole("button", { name: "Sign out" }).click();
      await expect(first.getByRole("link", { name: "Sign in" })).toBeVisible();
      await second.getByRole("link", { name: "Rentals" }).click();
      await expect(second.getByRole("heading", { name: "Sign in" }))
        .toBeVisible();
    }), GALLERY));

// =============================================================================
// An error as a page
// =============================================================================

Deno.test("newsroom: an article that another window deleted shows as an error page, and Back returns to the list", () =>
  withServer("newsroom", (url) =>
    withChrome(async (page) => {
      const browser = page.context().browser()!;
      const other = await (await browser.newContext()).newPage();
      await page.goto(`${url}/?tag=htmx`);
      await other.goto(`${url}/articles/report-2`);

      const favorite = page.getByRole("button", {
        name: /^Favorite \d+: Report 6/,
      });
      await favorite.click();
      await expect(favorite).toHaveText("Favorite 3");
      await expect(favorite).toBeFocused();
      await expect(page.getByRole("status")).toHaveText("25 favorites");

      await other.getByRole("button", { name: "Delete" }).click();
      await expect(other.getByRole("heading", { name: "Articles" }))
        .toBeVisible();

      const row = page.getByRole("listitem").filter({ hasText: "Report 2 " });
      await row.getByRole("button").click();
      await expect(row).toContainText("Article not found");

      await page.getByRole("link", { name: "Report 2 about htmx" }).click();
      await expect(page.getByRole("heading", { name: "Article not found" }))
        .toBeVisible();
      await expect(page.getByRole("navigation", { name: "Newsroom" }))
        .toContainText("24 favorites");
      await expect(page).toHaveURL(`${url}/articles/report-2`);

      await page.goBack();
      await expect(page.getByRole("heading", { name: "Articles" }))
        .toBeVisible();
      await expect(page).toHaveURL(`${url}/?tag=htmx`);
    }, [
      { path: "/articles/report-2/favorite", status: 404 },
      { path: "/articles/report-2", status: 404 },
    ])));

Deno.test("newsroom: without JavaScript, Favorite keeps the tag and the page of the list", () =>
  withServer("newsroom", (url) =>
    withChrome(
      async (page) => {
        await page.goto(`${url}/?tag=htmx&page=2`);
        await page.getByRole("button", { name: /^Favorite \d+: Report 18/ })
          .click();
        await expect(
          page.getByRole("button", { name: /^Favorite \d+: Report 18/ }),
        )
          .toHaveText("Favorite 3");
        await expect(page.getByRole("status")).toHaveText("25 favorites");
        await expect(page.getByText("Page 2 of 2")).toBeVisible();
        await expect(page).toHaveURL(`${url}/?tag=htmx&page=2`);

        const missing = await page.goto(`${url}/none`);
        assertEquals(missing?.status(), 404);
        await expect(page.getByRole("heading", { name: "Page not found" }))
          .toBeVisible();
      },
      { path: "/none", status: 404 },
      false,
    )));

// =============================================================================
// week-planner
// =============================================================================

const WEEK_BOOKING = "/bookings/1";
const reviewOf = (page: Page): Locator =>
  page.getByRole("button", { name: /^Design review/ });

/**
 * Holds a handle near its right edge, with the pointer in the day and the top
 * edge of the handle in the hour.
 */
async function holdAt(
  page: Page,
  handle: Locator,
  day: string,
  hour: string,
): Promise<void> {
  const from = await handle.boundingBox();
  const column = await page.getByRole("heading", { name: day }).boundingBox();
  const row = await page.getByText(hour, { exact: true }).boundingBox();
  assert(from && column && row);
  const held = from.height / 2;
  await page.mouse.move(from.x + from.width - 8, from.y + held);
  await page.mouse.down();
  await page.mouse.move(column.x + 14, row.y + 6 + held, { steps: 4 });
}

Deno.test("week-planner: a drag moves a booking and changes its length, and Escape or a drop outside the week sends nothing", () =>
  withExample("week-planner", async (ana, url) => {
    const ben = await ana.context().browser()!.newPage();
    const sent: (string | null)[] = [];
    ana.on(
      "request",
      (request) => request.method() === "POST" && sent.push(request.postData()),
    );
    await ana.goto(url);
    await ben.goto(url);
    const status = ana.getByRole("status");

    await holdAt(ana, reviewOf(ana), "Fri 26", "08:00");
    await ana.mouse.up();
    await expect(status).toHaveText("Design review: Fri 08:00 to 09:00.");
    await expect(reviewOf(ben)).toContainText("Fri 08:00 to 09:00");

    const edge = ana.getByRole("button", {
      name: "Change the end of Design review",
    });
    await holdAt(ana, edge, "Fri 26", "10:00");
    await ana.mouse.up();
    await expect(status).toHaveText("Design review: Fri 08:00 to 10:30.");
    await expect(reviewOf(ben)).toContainText("Fri 08:00 to 10:30");

    await holdAt(ana, reviewOf(ana), "Mon 22", "14:00");
    await ana.keyboard.press("Escape");
    await ana.mouse.up();
    await holdAt(ana, reviewOf(ana), "Mon 22", "14:00");
    await ana.mouse.move(60, 40);
    await ana.mouse.up();

    // A click sends the form as before, also when the hand moves a little. It is
    // the third request.
    const box = await reviewOf(ana).boundingBox();
    assert(box);
    await ana.mouse.move(box.x + 8, box.y + 8);
    await ana.mouse.down();
    await ana.mouse.move(box.x + 10, box.y + 9);
    await ana.mouse.up();
    await expect.poll(() => sent.length).toBe(3);
    assertEquals(sent[2], "version=3&how=move");
    await expect(reviewOf(ana)).toContainText("Fri 08:00 to 10:30");
  }));

Deno.test("week-planner: a drop of a booking that the other window moved gets a 409, and Apply makes both windows agree", () =>
  withServer("week-planner", (url) =>
    withChrome(async (ana) => {
      const ben = await ana.context().browser()!.newPage();
      await ana.goto(url);
      await ben.goto(url);

      await holdAt(ana, reviewOf(ana), "Mon 22", "14:00");
      await reviewOf(ben).focus();
      await ben.getByRole("button", { name: "Later" }).press("Enter");
      await expect(reviewOf(ana)).toContainText("Tue 10:30 to 11:30");
      // The live update did not take the booking out of the hand of Ana.
      const held = await reviewOf(ana).boundingBox();
      const monday = await ana.getByRole("heading", { name: "Mon 22" })
        .boundingBox();
      const pointer = monday!.x + 14;
      assert(held && held.x < pointer && pointer < held.x + held.width);

      const [answer] = await Promise.all([
        ana.waitForResponse((r) => r.request().method() === "POST"),
        ana.mouse.up(),
      ]);
      assertEquals(answer.status(), 409);
      await expect(ana.getByRole("status")).toContainText(
        "Design review changed first. It is now at Tue 10:30 to 11:30.",
      );
      const apply = ana.getByRole("button", { name: "Apply my change" });
      await expect(apply).toBeFocused();
      await apply.press("Enter");
      const message = ana.getByText("Design review: Mon 14:00 to 15:00.");
      await expect(message).toBeFocused();
      await expect(reviewOf(ana)).toContainText("Mon 14:00 to 15:00");
      await expect(reviewOf(ben)).toContainText("Mon 14:00 to 15:00");
    }, { path: WEEK_BOOKING, status: 409 })));

Deno.test("week-planner: at 375 px, a touch moves a booking, a stopped touch sends nothing, and the page does not scroll sideways", () =>
  withExample("week-planner", async (first, url) => {
    const phone = await first.context().browser()!.newContext({
      viewport: { width: 375, height: 800 },
      hasTouch: true,
    });
    const page = await phone.newPage();
    let posts = 0;
    page.on(
      "request",
      (request) => posts += Number(request.method() === "POST"),
    );
    await page.goto(url);
    await first.goto(url);
    const cdp = await phone.newCDPSession(page);
    const from = await reviewOf(page).boundingBox();
    const column = await page.getByRole("heading", { name: "Mon 22" })
      .boundingBox();
    const other = await page.getByRole("button", { name: /^Call with Tokyo/ })
      .boundingBox();
    assert(from && column && other);
    // A style of the page must not give the touch back to the browser.
    await page.addStyleTag({
      content: "main form [data-page-grip] { touch-action: auto; }",
    });
    type Finger = {
      readonly x: number;
      readonly y: number;
      readonly id: number;
    };
    const touch = (type: string, ...touchPoints: Finger[]) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: type as "touchStart",
        touchPoints,
      });
    const dragTo = async (hour: string, end: string) => {
      const row = await page.getByText(hour, { exact: true }).boundingBox();
      assert(row);
      const at = (part: number) => ({
        x: from.x + 8 + (column.x + 6 - from.x) * part,
        y: from.y + 3 + (row.y + 6 - from.y) * part,
        id: 1,
      });
      await touch("touchStart", at(0));
      await touch("touchMove", at(0.5));
      await touch("touchMove", at(1));
      // A second finger holds another booking, and leaves it. It moves nothing.
      const second = { x: other.x + 8, y: other.y + 3, id: 2 };
      await touch("touchStart", at(1), second);
      await touch("touchMove", at(1), { ...second, y: second.y + 60 });
      await touch("touchEnd", second);
      await touch(end);
    };

    await dragTo("15:00", "touchCancel");
    await dragTo("13:00", "touchEnd");
    await expect(page.getByRole("status")).toHaveText(
      "Design review: Mon 13:00 to 14:00.",
    );
    await expect(reviewOf(first)).toContainText("Mon 13:00 to 14:00");
    assertEquals(posts, 1);
    assertEquals(
      await page.evaluate(() => [
        document.documentElement.scrollWidth <= innerWidth,
        scrollX,
        scrollY,
      ]),
      [true, 0, 0],
    );
  }));

Deno.test("week-planner: the time of a booking stays readable in each color scheme", () =>
  withExample("week-planner", async (page, url) => {
    await page.goto(url);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const time = await readability(page.getByText("Tue 10:00 to 11:00"));
      assertEquals(time.lightOnDark, colorScheme === "dark");
      assert(time.contrast >= 4.5, `${colorScheme}: ${time.contrast}`);
    }
  }));

Deno.test("week-planner: the buttons move a booking with the keyboard, the focus stays, and an overlap names the other booking", () =>
  withServer("week-planner", (url) =>
    withChrome(async (page) => {
      await page.goto(url);
      await reviewOf(page).focus();
      const nextDay = page.getByRole("button", { name: "Next day" });
      const status = page.getByRole("status");

      await nextDay.press("Enter");
      await expect(status).toHaveText(
        "Design review cannot overlap Call with Tokyo.",
      );
      await expect(reviewOf(page)).toContainText("Tue 10:00 to 11:00");
      await page.getByRole("button", { name: "Later" }).press("Enter");
      await expect(status).toHaveText("Design review: Tue 10:30 to 11:30.");
      await nextDay.press("Enter");
      await expect(status).toHaveText("Design review: Wed 10:30 to 11:30.");
      await expect(nextDay).toBeFocused();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(status).toHaveText("Design review: Wed 10:30 to 12:00.");
      await expect(page.getByRole("button", { name: "Longer" })).toBeFocused();
    }, { path: WEEK_BOOKING, status: 422 })));

Deno.test("week-planner: without JavaScript, the week shows its bookings and the buttons of a booking move it", () =>
  withServer("week-planner", (url) =>
    withChrome(
      async (page) => {
        await page.goto(url);
        await expect(page.getByRole("button", { name: /^[A-Z].* to \d/ }))
          .toHaveCount(4);
        await reviewOf(page).click();
        await page.getByRole("button", { name: "Later" }).click();
        await expect(page.getByRole("status")).toHaveText(
          "Design review: Tue 10:30 to 11:30.",
        );
        await expect(reviewOf(page)).toContainText("Tue 10:30 to 11:30");
        await expect(page.getByRole("button", { name: "Later" }))
          .toBeFocused();
        await page.getByRole("button", { name: "Shorter" }).click();
        await page.getByRole("button", { name: "Shorter" }).click();
        await expect(page.getByRole("status")).toHaveText(
          "Keep Design review in this week, from 08:00 to 18:00.",
        );
      },
      { path: WEEK_BOOKING, status: 422 },
      false,
    )));
