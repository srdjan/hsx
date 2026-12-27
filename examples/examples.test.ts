// @light-fp adapter -- browser tests
/**
 * Runs each example server as a separate process and uses it in Chrome.
 */
import { assert, assertEquals } from "@std/assert";
import { chromium, type Page } from "playwright";
import { expect } from "playwright/test";

// =============================================================================
// Helper
// =============================================================================

type ServerAccess = {
  readonly flags?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};

async function listeningUrl(
  reader: ReadableStreamDefaultReader<string>,
  seen = "",
): Promise<string> {
  const url = seen.match(/Listening on (http:\/\/[\d.:]+)\//)?.[1];
  if (url) return url;
  const chunk = await reader.read();
  assert(!chunk.done, `The server did not start:\n${seen}`);
  return listeningUrl(reader, seen + chunk.value);
}

/**
 * Starts an example, runs the test body in a new page, and stops both.
 * Each example must render in standards mode and must cause no page error,
 * console error, or response with an error status.
 */
async function withExample(
  name: string,
  body: (page: Page, url: string) => Promise<void>,
  { flags = [], env = {} }: ServerAccess = {},
): Promise<void> {
  const server = new Deno.Command(Deno.execPath(), {
    args: [
      "run",
      "--allow-net=127.0.0.1",
      ...flags,
      `examples/${name}/server.tsx`,
    ],
    cwd: new URL("..", import.meta.url),
    env: { DENO_SERVE_ADDRESS: "tcp:127.0.0.1:0", NO_COLOR: "1", ...env },
    stdin: "null",
    stdout: "null",
    stderr: "piped",
  }).spawn();
  try {
    const reader = server.stderr.pipeThrough(new TextDecoderStream())
      .getReader();
    const url = await listeningUrl(reader);
    await reader.cancel();
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const page = await browser.newPage();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") {
          problems.push(`${message.text()} ${message.location().url}`);
        }
      });
      page.on("response", (response) => {
        if (response.status() >= 400) {
          problems.push(`${response.status()} ${response.url()}`);
        }
      });
      await body(page, url);
      assertEquals(
        await page.evaluate(() => document.compatMode),
        "CSS1Compat",
      );
      assertEquals(problems, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
    await server.status;
  }
}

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
  }));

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
    await page.getByLabel("Password").pressSequentially("Abcdef123456");
    await expect(page.getByText("Strong password")).toBeVisible();
    await page.getByRole("button", { name: "Create Account" }).click();

    await expect(page.getByText("Account created successfully!")).toBeVisible();
  }));

Deno.test("auras-showcase: a scene tab changes the scene", () =>
  withExample("auras-showcase", async (page, url) => {
    await page.goto(url);
    const launch = page.getByRole("heading", {
      name: "Ship a polished launch page from semantic building blocks.",
    });
    await expect(launch).toBeVisible();

    await page.getByRole("button", { name: "Ops View" }).click();

    await expect(
      page.getByRole("heading", { name: "Dense screens still read cleanly." }),
    ).toBeVisible();
    await expect(launch).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ops View" }))
      .toHaveAttribute("aria-pressed", "true");
  }));

Deno.test("auras-showcase: dark mode restores dark surfaces and WCAG AA contrast", () =>
  withExample("auras-showcase", async (page, url) => {
    const measureContrast = () =>
      page.evaluate(() => {
        const toRgb = (cssColor: string): [number, number, number] => {
          const canvas = document.createElement("canvas");
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = cssColor;
          ctx.fillRect(0, 0, 1, 1);
          const data = ctx.getImageData(0, 0, 1, 1).data;
          return [data[0], data[1], data[2]];
        };
        const luminance = ([r, g, b]: [number, number, number]): number => {
          const linear = [r, g, b].map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
        };
        const ratio = (a: number, b: number): number =>
          (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

        const rootStyle = getComputedStyle(document.documentElement);
        const bgLum = luminance(toRgb(rootStyle.getPropertyValue("--bg")));
        const textLum = luminance(toRgb(rootStyle.getPropertyValue("--text")));
        const surfaceLum = luminance(
          toRgb(rootStyle.getPropertyValue("--surface")),
        );
        const primaryLum = luminance(
          toRgb(rootStyle.getPropertyValue("--primary")),
        );
        const onPrimaryLum = luminance(
          toRgb(rootStyle.getPropertyValue("--text-on-primary")),
        );
        return {
          bgLum,
          surfaceLum,
          textContrast: ratio(textLum, bgLum),
          buttonContrast: ratio(onPrimaryLum, primaryLum),
        };
      });

    // 1. OS prefers-color-scheme: dark
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(url);
    const osDark = await measureContrast();
    assert(
      osDark.bgLum < 0.05,
      `Expected dark --bg luminance < 0.05, got ${osDark.bgLum}`,
    );
    assert(
      osDark.surfaceLum < 0.05,
      `Expected dark --surface luminance < 0.05, got ${osDark.surfaceLum}`,
    );
    assert(
      osDark.textContrast >= 4.5,
      `Expected dark text contrast >= 4.5, got ${osDark.textContrast}`,
    );
    assert(
      osDark.buttonContrast >= 4.5,
      `Expected dark primary button contrast >= 4.5, got ${osDark.buttonContrast}`,
    );

    // 2. Explicit data-theme="dark" under light OS media
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
    });
    const attrDark = await measureContrast();
    assert(attrDark.bgLum < 0.05);
    assert(attrDark.textContrast >= 4.5);
    assert(attrDark.buttonContrast >= 4.5);

    // 3. Explicit data-theme="light" stays light under dark OS media
    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    const attrLight = await measureContrast();
    assert(
      attrLight.bgLum > 0.85,
      `Expected light --bg luminance > 0.85, got ${attrLight.bgLum}`,
    );
    assert(attrLight.textContrast >= 4.5);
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
    await expect(page.getByRole("listitem")).toHaveCount(2);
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

  assertEquals(requests.length, 3);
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
      content: `HTTP 200\n<ul id="todo-list" hx-swap-oob="true">` +
        `<li data-empty="true">No todos yet. Add one, or ask the copilot.` +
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
    const overview = page.getByRole("button", { name: "Overview" });
    const details = page.getByRole("button", { name: "Details" });
    const settings = page.getByRole("button", { name: "Settings" });
    await details.click();
    await expect(page.getByRole("heading", { name: "Details" })).toBeVisible();
    await expect(details).toHaveAttribute("aria-selected", "true");
    await expect(overview).toHaveAttribute("aria-selected", "false");
    await expect(settings).toHaveAttribute("aria-selected", "false");
    await overview.click();
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    await expect(overview).toHaveAttribute("aria-selected", "true");
    await expect(details).toHaveAttribute("aria-selected", "false");

    const openModal = page.getByRole("button", { name: "Open Modal" });
    const dialog = page.getByRole("heading", { name: "Confirm Action" });
    await openModal.click();
    await expect(dialog).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await openModal.click();
    await page.getByRole("button", { name: "Confirm" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("✓ Action confirmed!")).toBeVisible();
  }));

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
      // The headers of a 304 response are all that arrives.
      assert(file.transferSize < 1000, JSON.stringify(file));
    }
    // The browser runs the copy that it kept.
    await page.getByPlaceholder("What needs to be done?").fill("Water plants");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(page.getByText("Water plants")).toBeVisible();
    assertEquals(new URL(page.url()).pathname, "/");
  }));
