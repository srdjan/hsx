// @light-fp adapter -- browser tests
/**
 * Checks what Chrome does with the HTML that HSX writes.
 */
import { assertEquals } from "@std/assert";
import { expect } from "playwright/test";
import {
  hsxComponent,
  hsxPage,
  id,
  render,
  type Renderable,
  unsafeHtml,
} from "@srdjan/hsx";
import { jsx } from "hsx/jsx-runtime";
import { withPage } from "./test_support.ts";

const PAYLOAD = '<img src="/pwned" onerror="document.title = \'pwned\'">';

Deno.test("text in an SVG or MathML style or script cannot add an element", () =>
  withPage(
    () =>
      render(
        <body>
          <svg>
            <style>{PAYLOAD}</style>
            <script type="text/plain">{PAYLOAD}</script>
          </svg>
          <svg>
            <style>{"svg > rect { fill: rgb(1, 2, 3) }"}</style>
            <rect width="9" height="9" />
            <foreignObject>
              <style>{"p > b { color: rgb(4, 5, 6) }"}</style>
              <p>
                <b>bold</b>
              </p>
            </foreignObject>
          </svg>
          {jsx("math", { children: <style>{PAYLOAD}</style> })}
        </body>,
        { doctype: true },
      ),
    async (page) => {
      assertEquals(await page.locator("img").count(), 0);
      await expect(page.locator("rect")).toHaveCSS("fill", "rgb(1, 2, 3)");
      await expect(page.locator("b")).toHaveCSS("color", "rgb(4, 5, 6)");
    },
  ));

/** Serves one page, and records each other request. */
const recordRequests = async (
  tree: Renderable,
  injectHtmx: boolean,
  body: Parameters<typeof withPage>[1],
): Promise<readonly string[]> => {
  const requests: string[] = [];
  await withPage(async (request) => {
    const url = new URL(request.url);
    if (url.pathname === "/" && url.search === "" && request.method === "GET") {
      return render(tree, { doctype: true, injectHtmx });
    }
    requests.push(
      `${request.method} ${url.pathname}${url.search} ${await request.text()}`
        .trim(),
    );
    return render(<p>done</p>, { doctype: true });
  }, (page) => {
    page.setDefaultTimeout(5000);
    return body(page);
  });
  return requests;
};

const verbsWithoutHtml = (
  <body>
    <form delete="/items/1" target="#out">
      <input name="secret" value="s" />
      <button type="submit">Delete form</button>
    </form>
    <form post="/save">
      <button type="submit" put="/items/1" target="#out">Put button</button>
    </form>
    <div id="out"></div>
  </body>
);

Deno.test("without HTMX, a verb that HTML does not have sends no request", async () => {
  const requests = await recordRequests(
    verbsWithoutHtml,
    false,
    async (page) => {
      await page.getByText("Delete form").click();
      await page.getByText("Put button").click();
      await page.waitForLoadState("networkidle");
    },
  );
  assertEquals(requests, []);
});

Deno.test("with HTMX, a verb that HTML does not have sends its request", async () => {
  const requests = await recordRequests(
    verbsWithoutHtml,
    true,
    async (page) => {
      await page.getByText("Delete form").click();
      await expect(page.getByText("done")).toBeVisible();
      await page.locator("#out").evaluate((out) => out.replaceChildren());
      await page.getByText("Put button").click();
      await expect(page.getByText("done")).toBeVisible();
    },
  );
  assertEquals(requests, ["DELETE /items/1?secret=s", "PUT /items/1"]);
});

Deno.test("without HTMX, a button in a form sends its own request", async () => {
  const requests = await recordRequests(
    <body>
      <form post="/save">
        <input name="title" value="t" />
        <button type="submit" post="/archive">Archive</button>
      </form>
    </body>,
    false,
    async (page) => {
      await page.getByText("Archive").click();
      await expect(page.getByText("done")).toBeVisible();
    },
  );
  assertEquals(requests, ["POST /archive title=t"]);
});

Deno.test("a branded id names the element that a button or label operates", () => {
  const dialog = id("box");
  const hint = id("hint");
  const field = id("field");
  return withPage(
    () =>
      render(
        <body>
          <button type="button" command="show-modal" commandfor={dialog}>
            Open
          </button>
          <button type="button" popovertarget={hint}>Hint</button>
          <label for={field}>Name</label>
          <input id="field" />
          <p id="hint" popover>Help</p>
          <dialog id="box">Dialog</dialog>
        </body>,
        { doctype: true },
      ),
    async (page) => {
      await page.getByText("Hint").click();
      await expect(page.getByText("Help")).toBeVisible();
      await page.getByText("Name").click();
      await expect(page.locator("#field")).toBeFocused();
      await page.getByText("Open").click();
      await expect(page.getByText("Dialog")).toBeVisible();
    },
  );
});

Deno.test("data-hx attributes in sanitized HTML send no request", async () => {
  const requests: string[] = [];
  const Page = hsxPage(() => (
    <html lang="en">
      <head>
        <title>Comments</title>
      </head>
      <body>
        <main>
          {unsafeHtml(
            '<div data-hx-get="/hit" data-hx-trigger="load">comment</div>',
          )}
          <button type="button" get="/more" target="#more">More</button>
          <div id="more"></div>
        </main>
      </body>
    </html>
  ));
  await withPage((request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/") return Page.render();
    requests.push(pathname);
    return render(<p>loaded</p>);
  }, async (page) => {
    await page.getByText("More").click();
    await expect(page.getByText("loaded")).toBeVisible();
  });
  assertEquals(requests, ["/more"]);
});

Deno.test("an address or a question that a person wrote never runs as code", async () => {
  const code = (name: string) => `window.ran = "${name}"`;
  const tree = (
    <body boostInherited>
      <a href={`javascript:void(${code("link")})`}>Link</a>
      <a href={` Java\tScript:void(${code("hidden")})`}>Hidden</a>
      <a href={`js:${code("boosted")}`}>Boosted</a>
      <form method="post" action={`javascript:void(${code("form")})`}>
        <button type="submit">Form</button>
      </form>
      <button type="button" delete="/item" confirm={`js:${code("question")}`}>
        Question
      </button>
    </body>
  );
  // On Linux, Chrome asks whether another program opens an unknown address, and
  // no later click reaches that page. So each click gets a new browser.
  for (const name of ["Link", "Hidden", "Boosted", "Form", "Question"]) {
    await withPage(() => render(tree, { doctype: true }), async (page) => {
      const questions: string[] = [];
      page.on("dialog", (dialog) => {
        questions.push(dialog.message().trim());
        return dialog.dismiss();
      });
      await page.evaluate(
        "addEventListener('click', () => window.clicked = true, true)",
      );
      await page.getByText(name, { exact: true }).click();
      await page.waitForTimeout(50);
      assertEquals(
        await page.evaluate("[window.clicked, window.ran ?? null]"),
        [true, null],
        name,
      );
      assertEquals(
        questions,
        name === "Question" ? [`js:${code("question")}`] : [],
      );
      // On macOS, Chrome tells the developer that it did not open the address.
    }, { path: "/", status: "Failed to launch 'unsafe:'" });
  }
});

Deno.test("a form on another site cannot change the application", async () => {
  let saves = 0;
  const Save = hsxComponent("/save", {
    methods: ["POST"],
    handler: () => ({ saves: ++saves }),
    render: ({ saves }) => <p>saved {saves}</p>,
  });
  await withPage(
    (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/save") return Save.handle(request);
      // Chrome treats 127.0.0.1 and localhost as two sites.
      const other = `http://localhost:${url.port}/save`;
      return render(
        <body>
          <form action={other} method="post">
            <button type="submit">Other site</button>
          </form>
          <form post={Save.bind()}>
            <button type="submit">Same site</button>
          </form>
        </body>,
        { doctype: true, injectHtmx: false },
      );
    },
    async (page) => {
      const home = page.url();
      await page.getByText("Other site").click();
      await page.waitForURL("**/save");
      assertEquals(saves, 0);
      await page.goto(home);
      await page.getByText("Same site").click();
      await expect(page.getByText("saved 1")).toBeVisible();
    },
    { path: "/save", status: 403 },
  );
});
