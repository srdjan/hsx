/**
 * Tests for a page that arrives in parts.
 *
 * Run with: deno test --allow-read packages/hsx/stream.test.tsx
 */

import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import { hsxPage } from "./hsx-page.ts";
import { id, route } from "./hsx-types.ts";
import { jsx, type Renderable } from "./jsx-runtime.ts";
import {
  defer,
  type DeferOptions,
  fail,
  ok,
  place,
  type Region,
  renderStream,
  type Result,
} from "./regions.ts";
import { renderHtml } from "./render.ts";
import { HTMX_HREF } from "./script-hrefs.ts";

type Hidden = { readonly tag: "hidden" };

const views: DeferOptions<string, Hidden> = {
  fallback: <i>wait</i>,
  view: (text) => <b>{text}</b>,
  failed: (error) => <u>{error.tag}</u>,
};

/** Data that arrives when the test says so. */
const createGate = (text: string) => {
  const gate = Promise.withResolvers<Result<string, Hidden>>();
  return {
    load: () => gate.promise,
    open: () => gate.resolve(ok(text)),
  };
};

const documentWith = (content: Renderable): Renderable => (
  <html lang="en">
    <head>
      <title>Stream</title>
    </head>
    <body>
      <main>{content}</main>
    </body>
  </html>
);

const readerOf = (response: Response) => {
  const reader = response.body!.pipeThrough(new TextDecoderStream())
    .getReader();
  return {
    next: async (): Promise<string> => (await reader.read()).value ?? "",
    rest: async (): Promise<string> => {
      let text = "";
      for (let part = await reader.read(); !part.done;) {
        text += part.value;
        part = await reader.read();
      }
      return text;
    },
    stop: () => reader.cancel(),
  };
};

const visible = (html: string): string => html.replace(/<script>.*/s, "");

Deno.test("a page with ready data has no fallback, also in a nested part", async () => {
  const response = await renderStream(documentWith(
    defer(() => Promise.resolve(ok("outer")), {
      ...views,
      view: (text) => (
        <b>
          {text} {defer(() => Promise.resolve(ok("inner")), views)}
        </b>
      ),
    }),
  ));

  assertEquals(
    await response.text(),
    '<html lang="en"><head><title>Stream</title></head><body><main>' +
      "<b>outer <b>inner</b></b></main></body></html>",
  );
});

Deno.test("the page arrives before its slow parts, and the parts arrive as they are ready", async () => {
  const first = createGate("first");
  const second = createGate("second");
  const response = await renderStream(
    documentWith(
      <>
        <h1>Title</h1>
        {defer(first.load, views)}
        {defer(second.load, views)}
      </>,
    ),
    { status: 203, headers: { "x-page": "yes" } },
  );
  assertEquals(response.status, 203);
  assertEquals(response.headers.get("x-page"), "yes");
  assertStringIncludes(response.headers.get("content-type")!, "text/html");

  const reader = readerOf(response);
  const shell = visible(await reader.next());
  assertStringIncludes(shell, "<h1>Title</h1>");
  assertEquals(shell.match(/<i>wait<\/i>/g)?.length, 2);

  second.open();
  const early = await reader.next();
  assertStringIncludes(early, "<b>second</b>");
  assertEquals(early.includes("first"), false);

  first.open();
  const last = await reader.rest();
  assertStringIncludes(last, "<b>first</b>");
  assert(last.endsWith("</body></html>"));
});

Deno.test("a part that fails shows its view, and only the server sees the cause", async () => {
  const signals: AbortSignal[] = [];
  const cases: readonly [
    (signal: AbortSignal) => Promise<Result<string, Hidden>>,
    string,
    readonly string[],
  ][] = [
    [() => Promise.resolve(fail({ tag: "hidden" })), "hidden", []],
    [
      () => Promise.reject(new Error("secret")),
      "unavailable",
      ["Error: secret"],
    ],
    [
      (signal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
      "unavailable",
      ["Error: No data after 5 ms."],
    ],
  ];
  for (const [load, text, causes] of cases) {
    const reported: string[] = [];
    const response = await renderStream(
      documentWith(defer(load, { ...views, timeoutMs: 5 })),
      { reportError: (cause) => void reported.push(String(cause)) },
    );
    const html = await response.text();

    assertStringIncludes(html, `<u>${text}</u>`);
    assertEquals(html.includes("secret"), false);
    assertEquals(reported, causes);
  }
  assertEquals(signals.map((signal) => signal.aborted), [true]);
});

Deno.test("a late part obeys the rules of the page", async () => {
  const slow = async (): Promise<Result<string, Hidden>> => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return ok("text");
  };
  const Page = hsxPage(() => (
    <html lang="en">
      <head>
        <title>Rules</title>
      </head>
      <body>
        <main>
          {defer(slow, {
            ...views,
            view: (text) => (
              <section>
                {text}
                {defer(slow, views)}
                <iframe src="/other"></iframe>
              </section>
            ),
          })}
        </main>
      </body>
    </html>
  ), { validateOnce: true });

  // The first stream must not end the checks of a page with validateOnce.
  for (const _ of [1, 2]) {
    const reported: string[] = [];
    const response = await Page.stream({
      reportError: (cause) => void reported.push(String(cause)),
    });
    const html = await response.text();

    assertStringIncludes(html, "<u>unavailable</u>");
    assertEquals(/iframe|<section>/.test(html), false);
    assertEquals(html.match(/<template for/g)?.length, 1);
    assertEquals(reported.length, 1);
    assertStringIncludes(
      reported[0],
      "html > body > main > section > iframe",
    );
  }
});

Deno.test("the node limit counts the late parts of the page together", async () => {
  const part = () =>
    defer(() => Promise.resolve(ok("text")), {
      ...views,
      view: (text) => Array.from({ length: 20 }, () => text),
    });
  const streamWith = async (maxNodes: number): Promise<readonly string[]> => {
    const reported: string[] = [];
    const response = await renderStream(
      documentWith([part(), part(), part()]),
      { maxNodes, reportError: (cause) => void reported.push(String(cause)) },
    );
    await response.text();
    return reported;
  };

  assertEquals(await streamWith(100), []);
  assertStringIncludes((await streamWith(60))[0], "Maximum node count");
});

Deno.test("a client that leaves stops each load, and nothing is reported", async () => {
  const signals: AbortSignal[] = [];
  const reported: unknown[] = [];
  const load = (signal: AbortSignal): Promise<Result<string, Hidden>> => {
    signals.push(signal);
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason))
    );
  };
  const reader = readerOf(
    await renderStream(
      documentWith([defer(load, views), defer(load, views)]),
      { reportError: (cause) => void reported.push(cause) },
    ),
  );
  await reader.next();
  assertEquals(signals.map((signal) => signal.aborted), [false, false]);

  await reader.stop();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(signals.map((signal) => signal.aborted), [true, true]);
  assertEquals(reported, []);
});

Deno.test("a script that only a late part needs arrives one time, with that part", async () => {
  const gates = [createGate("one"), createGate("two")];
  const view = (text: string) => <a get="/more">{text}</a>;
  const reader = readerOf(
    await renderStream(
      documentWith(gates.map(({ load }) => defer(load, { ...views, view }))),
    ),
  );
  const script = `src="${HTMX_HREF}"`;
  assertEquals((await reader.next()).includes(script), false);
  gates[0].open();
  assertStringIncludes(await reader.next(), script);
  gates[1].open();
  assertEquals((await reader.rest()).includes(script), false);
});

Deno.test("place() streams a region, and gives a request to a page that cannot wait", async () => {
  const region: Region<string, Hidden> = {
    target: id("news"),
    href: route("/news").bind(),
    source: async function* () {
      yield await Promise.resolve(ok("today"));
    },
    view: views.view,
    failed: views.failed,
  };

  const streamed = await (await renderStream(
    documentWith(place(region, <i>wait</i>)),
  )).text();
  assertStringIncludes(streamed, '<div id="news"><b>today</b></div>');
  assertEquals(streamed.includes("/news"), false);

  const buffered = renderHtml(documentWith(place(region, <i>wait</i>)));
  assertStringIncludes(buffered, 'hx-get="/news"');
  assertStringIncludes(buffered, "<i>wait</i>");
});

Deno.test("HTML without a <body> is complete, and waits for its slow parts", async () => {
  const slow = async (): Promise<Result<string, Hidden>> => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    return ok("text");
  };
  const never = () => new Promise<Result<string, Hidden>>(() => {});
  const response = await renderStream(
    <ul>
      <li>
        {defer(slow, { ...views, view: (text) => <a get="/more">{text}</a> })}
      </li>
      <li>{defer(never, { ...views, timeoutMs: 5 })}</li>
    </ul>,
    { reportError: () => {} },
  );

  assertEquals(
    await response.text(),
    '<ul><li><a hx-get="/more" href="/more">text</a></li>' +
      "<li><u>unavailable</u></li></ul>",
  );
});

Deno.test("defer() explains where it cannot work", async () => {
  const part = defer(() => Promise.resolve(ok("text")), views);
  const attempts: readonly (() => unknown)[] = [
    () => renderHtml(documentWith(part)),
    () =>
      renderStream(
        <html lang="en">
          <head>{part}</head>
          <body></body>
        </html>,
      ),
    () => renderStream(documentWith(<svg>{part}</svg>)),
    () => renderStream(jsx("SVG", { children: part })),
    () => renderStream(jsx("Math", { children: part })),
    () =>
      renderStream(documentWith(
        defer(() => Promise.resolve(ok("text")), { ...views, fallback: part }),
      )),
  ];
  for (const attempt of attempts) {
    await assertRejects(
      async () => void await attempt(),
      Error,
      "defer() needs renderStream()",
    );
  }
});
