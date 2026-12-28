// @light-fp adapter -- browser tests
/**
 * Uses a streamed page in Chrome while it loads. The policy of the page allows
 * script files, and only one inline script: the script of a streamed page.
 */
import { assertEquals } from "@std/assert";
import type { Page as Tab } from "playwright";
import { expect } from "playwright/test";
import { event, hsxPage, id, type Renderable, route } from "@srdjan/hsx";
import {
  defer,
  ok,
  place,
  type Region,
  serveRegion,
  STREAM_SCRIPT_HASH,
  watch,
} from "@srdjan/hsx/regions";
import { withPage } from "./test_support.ts";

const homeRoute = route("/");
const streamRoute = route("/stream");
const greetRoute = route("/greet");
const stockRoute = route("/stock");
const picked = event("picked");

const documentWith = (content: Renderable) => (
  <html lang="en">
    <head>
      <title>Stream</title>
    </head>
    <body>
      <main>{content}</main>
    </body>
  </html>
);

const Home = hsxPage(() =>
  documentWith(<a href={streamRoute.bind()} behavior="boost">Open</a>)
);

const Greeting = ({ name }: { readonly name: string }) => (
  <p>
    <button type="button" get={greetRoute.bind()} target={id(name)}>
      Greet {name}
    </button>
    <output id={name}></output>
  </p>
);

/** A part that arrives when the test opens its gate. */
const createPart = (view: () => Renderable) => {
  const gate = Promise.withResolvers<void>();
  return {
    open: gate.resolve,
    node: () =>
      defer(() => gate.promise.then(() => ok("ready")), {
        fallback: <p>Loading</p>,
        view,
        failed: () => <p role="alert">No data.</p>,
      }),
  };
};

/**
 * Firefox and Safari read the markers of a late part as comments, so there the
 * script of the page moves the part. Chrome needs the script too when the
 * markers arrive as comments.
 */
const withoutNativeSupport = (page: Response): Response =>
  new Response(
    page.body!.pipeThrough(new TextDecoderStream()).pipeThrough(
      new TransformStream<string, string>({
        transform: (html, controller) =>
          controller.enqueue(
            html.replace(/<\?(start [^>]*|end)>/g, "<!--?$1-->"),
          ),
      }),
    ).pipeThrough(new TextEncoderStream()),
    page,
  );

const respondWith = (
  stream: () => Promise<Response>,
  others: (request: Request) => Response | Promise<Response>,
) =>
async (request: Request): Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (homeRoute.match(pathname)) return Home.render();
  if (!streamRoute.match(pathname)) return others(request);
  const response = await stream();
  response.headers.set(
    "content-security-policy",
    `script-src 'self' '${STREAM_SCRIPT_HASH}'`,
  );
  return response;
};

const html = (text: string): Response =>
  new Response(text, { headers: { "content-type": "text/html" } });

/** Opens the streamed page, and does not wait for its end. */
const openStream = (tab: Tab): Promise<unknown> =>
  tab.goto(new URL(streamRoute.bind().path, tab.url()).href, {
    waitUntil: "commit",
  });

for (
  const [browser, send] of [
    ["native support", (page: Response) => page],
    ["the page script", withoutNativeSupport],
  ] as const
) {
  Deno.test(`a page works while it loads, and each part works when it arrives (${browser})`, async () => {
    const inner = createPart(() => <Greeting name="inner" />);
    const outer = createPart(() => (
      <section>
        <Greeting name="outer" />
        <p id="picked" on={picked} act="set-attr title=yes">Picked</p>
        {inner.node()}
      </section>
    ));
    const Page = hsxPage(() =>
      documentWith(
        <>
          <Greeting name="shell" />
          <button type="button" emit={picked}>Pick</button>
          {outer.node()}
        </>,
      )
    );
    let greetings = 0;
    const respond = respondWith(
      async () => send(await Page.stream()),
      () => html(`hello ${++greetings}`),
    );

    await withPage(respond, async (tab) => {
      const greet = async (name: string, answer: string) => {
        await tab.getByRole("button", { name: `Greet ${name}` }).click();
        await expect(tab.locator(`#${name}`)).toHaveText(answer);
      };
      await openStream(tab);
      await greet("shell", "hello 1");
      await expect(tab.getByText("Loading")).toHaveCount(1);

      outer.open();
      await expect(tab.locator("#picked")).toBeVisible();
      await tab.getByRole("button", { name: "Pick" }).click();
      await expect(tab.locator("#picked")).toHaveAttribute("title", "yes");
      await greet("outer", "hello 2");
      await expect(tab.getByText("Loading")).toHaveCount(1);
      assertEquals(await tab.evaluate(() => document.readyState), "loading");

      inner.open();
      await greet("inner", "hello 3");
      await expect(tab.getByText("Loading")).toHaveCount(0);
      await greet("shell", "hello 4");
    });
  });

  Deno.test(`a link that HTMX boosts shows the late parts of a page (${browser})`, async () => {
    const slow = createPart(() => <Greeting name="slow" />);
    const Page = hsxPage(() => documentWith(slow.node()));
    const respond = respondWith(
      async () => send(await Page.stream()),
      () => html("hello"),
    );

    await withPage(respond, async (tab) => {
      setTimeout(slow.open, 100);
      await tab.getByRole("link", { name: "Open" }).click();
      await tab.getByRole("button", { name: "Greet slow" }).click();
      await expect(tab.locator("#slow")).toHaveText("hello");
      await expect(tab.getByText("Loading")).toHaveCount(0);
    });
  });
}

Deno.test("HTMX starts when the first part that needs it arrives", async () => {
  const slow = createPart(() => <Greeting name="slow" />);
  const last = createPart(() => <p>Done</p>);
  const Page = hsxPage(() => documentWith([slow.node(), last.node()]));

  await withPage(
    respondWith(() => Page.stream(), () => html("hello")),
    async (tab) => {
      await openStream(tab);
      await expect(tab.getByText("Loading")).toHaveCount(2);
      slow.open();
      await expect.poll(() => tab.evaluate(() => "htmx" in window)).toBe(true);
      await tab.getByRole("button", { name: "Greet slow" }).click();
      await expect(tab.locator("#slow")).toHaveText("hello");
      assertEquals(await tab.evaluate(() => document.readyState), "loading");
      last.open();
      await expect(tab.getByText("Done")).toBeVisible();
    },
  );
});

Deno.test("a live region gets its first state in the page, and then each change", async () => {
  let count = 3;
  const wakes = new Set<() => void>();
  const region: Region<number, never> = {
    target: id("stock"),
    href: stockRoute.bind(),
    source: watch((wake) => {
      wakes.add(wake);
      return () => wakes.delete(wake);
    }, () => Promise.resolve(ok(count))),
    view: (value) => <output>{value} available</output>,
    failed: () => <p role="alert">No stock data.</p>,
  };
  const connection = Promise.withResolvers<void>();
  const slow = createPart(() => <p>Done</p>);
  const Page = hsxPage(() =>
    documentWith(
      <>
        {place(region, <p>No state</p>, true)}
        {slow.node()}
      </>,
    )
  );

  await withPage(
    respondWith(
      () => Page.stream(),
      (request) => connection.promise.then(() => serveRegion(request, region)),
    ),
    async (tab) => {
      await openStream(tab);
      await expect(tab.locator("#stock")).toHaveText("3 available");

      connection.resolve();
      await expect.poll(() => wakes.size).toBe(1);
      count = 2;
      wakes.forEach((wake) => wake());
      await expect(tab.locator("#stock")).toHaveText("2 available");
      slow.open();
      await expect(tab.getByText("Done")).toBeVisible();
    },
  );
});
