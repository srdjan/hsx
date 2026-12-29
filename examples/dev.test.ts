// @light-fp adapter -- browser tests
/**
 * Runs a server with `--watch` and the preloaded `@srdjan/hsx/dev`, and edits
 * its file while Chrome shows the page.
 */
import { assert, assertEquals } from "@std/assert";
import type { Page } from "playwright";
import { expect } from "playwright/test";
import { withChrome } from "./test_support.ts";

const source = (title: string, color: string): string => `
import { hsxComponent, hsxPage, id, serveComponents } from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import { changes, ok, place, serveRegion, watch } from "@srdjan/hsx/regions";

const ticks = changes();
let count = 0;
const Tick = hsxComponent("/tick", {
  methods: ["POST"],
  handler: () => { count++; ticks.notify(); },
  status: 204,
  render: () => null,
});
const Fail = hsxComponent("/fail", {
  methods: ["POST"],
  handler: () => { throw new TypeError("Seat 4 <b>is</b> missing"); },
  render: () => null,
});
const Live = hsxComponent("/live", { handler: () => {}, render: () => null });
const live = {
  target: id("live"),
  href: Live.bind(),
  source: watch(ticks.on(), () => Promise.resolve(ok(count))),
  view: (value: number) => <output>${title} tick {value}</output>,
  failed: () => <p>No ticks</p>,
};
const Page = hsxPage(() => (
  <html lang="en">
    <head><title>${title}</title><style>{"h1 { color: ${color} }"}</style></head>
    <body>
      <h1>${title}</h1>
      <label>Name <input name="name" value="" /></label>
      <button type="button" post={Tick.bind()} swap="none">Tick</button>
      <button type="button" post={Fail.bind()} swap="none">Fail</button>
      <details><summary>More</summary><p>${title} details</p></details>
      <button type="button" commandfor="note" command="show-modal">Note</button>
      <dialog id="note">
        <p>${title} dialog</p><label>Text <textarea>Start</textarea></label>
      </dialog>
      {place(live, live.view(count), "morph")}
    </body>
  </html>
));
const Home = hsxComponent("/", {
  handler: () => {},
  render: () => <p>Fragment</p>,
  native: () => Page.render(),
});
Deno.serve((request) => {
  const { pathname } = new URL(request.url);
  if (pathname === "/live") return serveRegion(request, live);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  return serveAssets(request) ?? serveComponents([Home, Tick, Fail], request) ??
    new Response("Not found", { status: 404 });
});
`;

const plain = (title: string): string => `
const html = "<!DOCTYPE html><title>Plain</title><h1>${title}</h1>";
Deno.serve(() =>
  new Response(html, { headers: { "content-type": "text/html" } })
);
`;

const freePort = (): number => {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const { port } = listener.addr;
  listener.close();
  return port;
};

const withDev = async (
  body: (page: Page, save: (text: string) => Promise<void>) => Promise<void>,
): Promise<void> => {
  const directory = await Deno.makeTempDir({ prefix: "hsx-dev-" });
  const file = `${directory}/server.tsx`;
  const save = (text: string) => Deno.writeTextFile(file, text);
  await save(source("First", "rgb(0, 0, 200)"));
  const address = `127.0.0.1:${freePort()}`;
  const server = new Deno.Command(Deno.execPath(), {
    args: [
      "run",
      "--config=deno.json",
      "--watch",
      "--preload=./packages/hsx/dev.ts",
      "--allow-net=127.0.0.1",
      file,
    ],
    cwd: new URL("..", import.meta.url),
    env: { DENO_SERVE_ADDRESS: `tcp:${address}`, NO_COLOR: "1" },
    stdin: "null",
    stdout: "null",
    stderr: "null",
  }).spawn();
  try {
    await withChrome(async (page) => {
      await expect(async () => {
        await page.goto(`http://${address}`);
      }).toPass({ timeout: 10_000 });
      await body(page, save);
    }, [
      { path: "/", status: "ERR_CONNECTION_REFUSED" },
      { path: "/__hsx/dev", status: "ERR_" },
      { path: "/live", status: "ERR_" },
      { path: "/fail", status: 500 },
    ]);
  } finally {
    server.kill();
    await server.status;
    await Deno.remove(directory, { recursive: true });
  }
};

Deno.test("dev: an edit changes the page in place", () =>
  withDev(async (page, save) => {
    await page.getByText("More").click();
    await page.getByLabel("Name").fill("Mira");
    await page.getByRole("button", { name: "Note" }).click();
    const text = page.getByLabel("Text");
    await text.fill("Three lines");
    await text.evaluate((box: HTMLTextAreaElement) =>
      box.setSelectionRange(2, 7)
    );

    await save(source("Second", "rgb(200, 0, 0)"));

    await expect(page.getByText("Second dialog")).toBeVisible();
    await expect(page).toHaveTitle("Second");
    await expect(text).toHaveValue("Three lines");
    await expect(text).toBeFocused();
    assertEquals(
      await text.evaluate((box: HTMLTextAreaElement) => [
        box.selectionStart,
        box.selectionEnd,
      ]),
      [2, 7],
    );
    assert(await page.locator("dialog").evaluate((it) => it.matches(":modal")));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading")).toHaveCSS(
      "color",
      "rgb(200, 0, 0)",
    );
    await expect(page.getByText("Second details")).toBeVisible();
    await expect(page.getByLabel("Name")).toHaveValue("Mira");
    await page.getByRole("button", { name: "Tick" }).click();
    await expect(page.getByText("Second tick 1")).toBeVisible();
  }));

Deno.test("dev: the page says that the server does not run, and follows the repair", () =>
  withDev(async (page, save) => {
    const name = page.getByLabel("Name");
    await name.fill("Mira");
    await save("const broken = ;");
    await expect(page.getByRole("alert")).toContainText(
      "The server does not run.",
    );
    await expect(name).toBeFocused();
    await save(source("Repaired", "rgb(0, 0, 200)"));
    await expect(page.getByRole("heading", { name: "Repaired" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(name).toHaveValue("Mira");
  }));

Deno.test("dev: a fault of the server shows its text and place", () =>
  withDev(async (page) => {
    await page.getByRole("button", { name: "Fail" }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("TypeError: Seat 4 <b>is</b> missing");
    await expect(alert).toContainText(/server\.tsx:\d+/);
    await alert.getByRole("button", { name: "Close" }).click();
    await expect(alert).toHaveCount(0);
  }));

Deno.test("dev: a page without HTMX loads again", () =>
  withDev(async (page, save) => {
    await save(plain("One"));
    await expect(page.getByRole("heading", { name: "One" })).toBeVisible();
    await page.reload();
    await save(plain("Two"));
    await expect(page.getByRole("heading", { name: "Two" })).toBeVisible();
  }));
