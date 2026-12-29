// @light-fp adapter -- browser tests
/** Opens pages while older answers still wait, or after the browser loaded them. */
import { assertEquals } from "@std/assert";
import { expect } from "playwright/test";
import {
  hsxComponent,
  hsxPage,
  id,
  type Renderable,
  route,
  serveComponents,
} from "@srdjan/hsx";
import { withPage } from "./test_support.ts";

const partRoute = route("/part/:name");

const Page = hsxPage<{ readonly children: Renderable }>(({ children }) => (
  <html lang="en">
    <head>
      <title>Pages</title>
    </head>
    <body boostInherited>
      <main>
        <h1>{children}</h1>
        <a href="/slow">Open slow</a>
        <a href="/fast">Open fast</a>
        <form method="post" action="/save">
          <button type="submit">Save</button>
        </form>
        {["one", "two"].map((name) => (
          <p>
            <button
              type="button"
              get={partRoute.bind({ name })}
              target={id(name)}
            >
              Load {name}
            </button>
            <output id={name}></output>
          </p>
        ))}
      </main>
    </body>
  </html>
));

/** Answers a request for a path in `held` when the test releases it. */
const createServer = () => {
  const held = new Map<string, PromiseWithResolvers<void>>();
  const arrived = new Set<string>();
  return {
    hold: (path: string) => held.set(path, Promise.withResolvers()),
    release: (path: string) => held.get(path)?.resolve(),
    arrived,
    respond: async (request: Request): Promise<Response> => {
      const { pathname } = new URL(request.url);
      arrived.add(pathname);
      await held.get(pathname)?.promise;
      const part = partRoute.match(pathname);
      return part
        ? new Response(`part ${part.name}`, {
          headers: { "content-type": "text/html" },
        })
        : Page.render({ children: `Page ${pathname}` });
    },
  };
};

Deno.test("a change drops a page that still loads, and a new page drops no change and no fragment", async () => {
  const server = createServer();
  await withPage(server.respond, async (tab) => {
    const press = (name: string) => tab.getByRole("button", { name }).click();
    const heading = tab.getByRole("heading");
    const arrival = (path: string) =>
      expect.poll(() => server.arrived.has(path)).toBe(true);

    ["/part/one", "/part/two"].forEach(server.hold);
    await press("Load one");
    await press("Load two");
    await arrival("/part/two");
    server.release("/part/one");
    server.release("/part/two");
    await expect(tab.locator("#one")).toHaveText("part one");
    await expect(tab.locator("#two")).toHaveText("part two");

    server.hold("/slow");
    await tab.getByRole("link", { name: "Open slow" }).click();
    await arrival("/slow");
    await press("Save");
    await expect(heading).toHaveText("Page /save");
    server.release("/slow");
    await tab.waitForTimeout(300);
    assertEquals(await heading.textContent(), "Page /save");

    server.arrived.clear();
    server.hold("/save");
    await press("Save");
    await arrival("/save");
    await tab.getByRole("link", { name: "Open fast" }).click();
    await expect(heading).toHaveText("Page /fast");
    server.release("/save");
    await expect(heading).toHaveText("Page /save");
  });
});

for (
  const [kind, attributes] of [
    ["an HTMX form that leaves the page", { post: "/take" }],
    ["a browser form without HTMX", { method: "post", action: "/take" }],
  ] as const
) {
  Deno.test(`after ${kind}, a page that prefetch loaded before shows the change`, async () => {
    let stock = 10;
    const loads: (string | null)[] = [];
    const List = hsxPage(() => (
      <html lang="en">
        <head>
          <title>List</title>
        </head>
        <body>
          <h1>{stock} left</h1>
        </body>
      </html>
    ));
    const Part = hsxPage(() => (
      <html lang="en">
        <head>
          <title>Part</title>
        </head>
        <body>
          <h1>Part</h1>
          <a href="/list" prefetch>All parts</a>
          <form {...attributes}>
            <button type="submit">Take one</button>
          </form>
        </body>
      </html>
    ));
    const Take = hsxComponent("/take", {
      methods: ["POST"],
      handler: () => ({ stock: --stock }),
      render: () => <p>Taken</p>,
      leave: () => route("/list").bind(),
    });
    await withPage((request) => {
      if (new URL(request.url).pathname !== "/list") {
        return serveComponents([Take], request) ?? Part.render();
      }
      loads.push(request.headers.get("sec-purpose"));
      return List.render();
    }, async (tab) => {
      await tab.getByRole("link", { name: "All parts" }).hover();
      await expect.poll(() => loads).toEqual(["prefetch"]);
      await tab.getByRole("button", { name: "Take one" }).click();
      await expect(tab.getByRole("heading")).toHaveText("9 left");
    });
  });
}

Deno.test("a boosted link and Back load the page natively when the connection of HTMX breaks", async () => {
  await withPage(createServer().respond, async (tab) => {
    const heading = tab.getByRole("heading");
    let broken = true;
    await tab.route(
      "**/*",
      (request) =>
        broken && request.request().headers()["hx-request"]
          ? request.abort("connectionreset")
          : request.fallback(),
    );
    await tab.getByRole("link", { name: "Open fast" }).click();
    await expect(heading).toHaveText("Page /fast");

    broken = false;
    await tab.getByRole("link", { name: "Open slow" }).click();
    await expect(heading).toHaveText("Page /slow");
    broken = true;
    await tab.goBack({ waitUntil: "commit" });
    await expect(heading).toHaveText("Page /fast");
    assertEquals(new URL(tab.url()).pathname, "/fast");

    // A fragment is not a page, so the page stays.
    const failed = tab.waitForEvent("requestfailed");
    await tab.getByRole("button", { name: "Load one" }).click();
    await failed;
    broken = false;
    await tab.getByRole("button", { name: "Load two" }).click();
    await expect(tab.getByText("part two")).toBeVisible();
  }, [
    { path: "", status: "ERR_CONNECTION_RESET" },
    { path: "", status: "Failed to fetch" },
  ]);
});
