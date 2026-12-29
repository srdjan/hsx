/**
 * Answers of `hsxComponent` and `serveComponents` that the other tests do not
 * state: the headers of an error, the cache of `prefetch`, the origin check,
 * and the answer without an option.
 */
import { assert, assertEquals } from "@std/assert";
import {
  hsxComponent,
  type HsxComponentOptions,
  HsxHttpError,
  localRoute,
  pageOf,
  serveComponents,
} from "./components.ts";
import { route } from "./hsx-types.ts";

const PAGE = "https://shop.test/list?page=2";
const HTMX = { "HX-Request": "true", "Sec-Fetch-Mode": "cors" };
const BROWSER = { "Sec-Fetch-Mode": "navigate" };

const send = (
  component: { handle(req: Request): Promise<Response> },
  headers: HeadersInit = {},
  method = "POST",
  body?: BodyInit,
) =>
  component.handle(
    new Request("https://shop.test/x", { method, headers, body }),
  );

type Options = HsxComponentOptions<Record<never, never>, null>;

const make = (options: Partial<Options> = {}) =>
  hsxComponent("/x", {
    methods: ["GET", "POST"],
    handler: () => null,
    render: () => <p>Done</p>,
    ...options,
  });

/** Run the action, and give each cause that went to console.error. */
const logged = async (action: () => Promise<unknown>) => {
  const causes: unknown[] = [];
  const log = console.error;
  console.error = (cause: unknown) => void causes.push(cause);
  try {
    await action();
  } finally {
    console.error = log;
  }
  return causes;
};

Deno.test("an error keeps the address of the page, unless it has its own headers", async () => {
  const refuse = (status: number, headers?: HeadersInit) =>
    send(make({
      handler: () => {
        throw new HsxHttpError(status, "No", { headers });
      },
    }));
  assertEquals((await refuse(404)).headers.get("hx-push-url"), "false");
  assertEquals((await refuse(304)).headers.get("hx-push-url"), null);
  const own = await refuse(422, {
    "HX-Push-Url": "/other",
    "Content-Type": "application/json",
  });
  assertEquals(own.headers.get("hx-push-url"), "/other");
  assertEquals(own.headers.get("content-type"), "application/json");
});

Deno.test("a change that opens a page drops the prefetched pages", async () => {
  const leaves = make({ leave: () => route("/next").bind() });
  const dropped = async (
    component: ReturnType<typeof make>,
    headers: HeadersInit,
    method = "POST",
  ) =>
    (await send(component, headers, method)).headers.get("clear-site-data") ===
      '"prefetchCache"';

  assertEquals(await dropped(make(), BROWSER), true);
  assertEquals(await dropped(leaves, HTMX), true);
  // HTMX stays on the page, the request changes nothing, or no browser sent it.
  assertEquals(await dropped(make(), HTMX), false);
  assertEquals(await dropped(make(), BROWSER, "GET"), false);
  assertEquals(await dropped(leaves, HTMX, "GET"), false);
  assertEquals(await dropped(leaves, { "HX-Request": "true" }), false);
});

Deno.test("a change that a person starts outside a page is not from another origin", async () => {
  assertEquals((await send(make(), { "Sec-Fetch-Site": "none" })).status, 200);
});

Deno.test("without native, a browser form with a status other than 204 gets render", async () => {
  const response = await send(make(), { ...BROWSER, Referer: PAGE });
  assertEquals([response.status, await response.text()], [200, "<p>Done</p>"]);
});

Deno.test("a native page has a tag, also when the status of render is not 200", async () => {
  const view = make({
    status: 206,
    etag: () => 1,
    native: () => new Response("page"),
  });
  const response = await send(view, BROWSER, "GET");
  const tag = response.headers.get("etag");
  assert(tag);
  const held = { ...BROWSER, "If-None-Match": tag };
  assertEquals((await send(view, held, "GET")).status, 304);
  assertEquals((await send(view, HTMX, "GET")).headers.get("etag"), null);
});

Deno.test("the reporter gets an intended failure that has no cause", async () => {
  const causes: unknown[] = [];
  const failure = new HsxHttpError(404, "No");
  await send(make({
    handler: () => {
      throw failure;
    },
    reportError: (cause) => void causes.push(cause),
  }));
  assertEquals(causes, [failure]);
});

Deno.test("an HsxHttpError that cannot become an answer is a defect with status 500", async () => {
  const causes: unknown[] = [];
  const impossible = [
    () => new HsxHttpError(1000, "No"),
    () => new HsxHttpError(101, "No"),
    () => new HsxHttpError(400, "No", { headers: { "a b": "1" } }),
  ];
  for (const create of impossible) {
    const response = await send(make({
      handler: () => {
        throw create();
      },
      reportError: (cause) => void causes.push(cause),
    }));
    assertEquals(response.status, 500);
    assertEquals(await response.text(), "Internal Server Error");
  }
  assertEquals(causes.length, 3);
});

Deno.test("pageOf() refuses a visit that a browser reads as another host", () => {
  const visit = new Request("https://shop.test//other.test/a", {
    headers: BROWSER,
  });
  assertEquals(pageOf(visit).path, "/");
  assertEquals(localRoute("//other.test/a"), undefined);
});

Deno.test("without errorPage, an error stays as the component made it", async () => {
  const missing = make({
    handler: () => {
      throw new HsxHttpError(404, "No");
    },
  });
  const causes = await logged(async () => {
    for (const client of [BROWSER, { ...HTMX, "HX-Request-Type": "full" }]) {
      const request = new Request("https://shop.test/x", { headers: client });
      const response = await serveComponents([missing], request);
      assertEquals(response?.status, 404);
      assertEquals(response?.headers.get("vary"), null);
      assertEquals(response?.headers.get("hx-redirect"), null);
    }
  });
  assertEquals(causes, []);
});

Deno.test("errorPage: a HEAD request for an unknown address goes to the next route", () => {
  const request = new Request("https://shop.test/other", { method: "HEAD" });
  const errorPage = () => new Response("page");
  assertEquals(serveComponents([make()], request, { errorPage }), null);
});

Deno.test("the reporter gets the name of the option that leaves this origin", async () => {
  const causes: unknown[] = [];
  const reportError = (cause: unknown) => void causes.push(cause);
  const away = { ...route("/next").bind(), path: "//other.test/" };
  await send(make({ native: () => away, reportError }), BROWSER);
  await send(make({ leave: () => away, reportError }), BROWSER);
  assertEquals(causes.map(String), [
    "Error: native must return a path on this origin.",
    "Error: leave must be a path on this origin.",
  ]);
});

/** A preview of a number that the test changes. */
const counter = (
  options: Pick<HsxComponentOptions<unknown, null, number>, "reportError">,
  page?: (form: unknown) => Response,
) => {
  const data = { count: 1, step: 0 };
  const component = hsxComponent("/x", {
    methods: ["POST"],
    preview: {
      plan: () => data.count += data.step,
      view: (count) => <button type="submit">Sell {count}</button>,
      page,
    },
    handler: () => null,
    render: () => <p>Sold</p>,
    ...options,
  });
  return { data, component };
};

const approval = async (response: Response) =>
  new URLSearchParams({
    "hsx-approval": /value="(hsxa\.[^"]+)"/.exec(await response.text())?.[1] ??
      "",
  });

Deno.test("preview: a request without a body gets the preview, and a body without a type does not", async () => {
  const { component } = counter({});
  assertEquals((await send(component)).status, 202);
  const typeless = await send(component, {}, "POST", new Blob(["a=1"]));
  assertEquals(typeless.status, 415);
});

Deno.test("preview: only a changed preview takes the focus and has a note, and it reports nothing", async () => {
  const causes: unknown[] = [];
  const { component, data } = counter({
    reportError: (cause) => void causes.push(cause),
  });
  const first = await (await send(component)).text();
  assert(!/tabindex|autofocus|role="alert"/.test(first), first);

  const approved = await approval(await send(component));
  data.count = 2;
  const refused = await send(component, {}, "POST", approved);
  const html = await refused.text();
  assertEquals(refused.status, 409);
  assert(html.includes('<p role="alert">The preview changed.</p>'), html);
  assertEquals(causes, []);
});

Deno.test("preview: without a reporter, the log gets the cause of a preview that differs each time", async () => {
  const { component, data } = counter({});
  data.step = 1;
  const causes = await logged(async () => {
    const approved = await approval(await send(component));
    await send(component, {}, "POST", approved);
  });
  assertEquals(causes.length, 1);
  assert(String(causes[0]).includes("two previews"), String(causes[0]));
});

Deno.test("preview: only a browser navigation gets the page, and without a page it gets the form", async () => {
  const text = async (
    component: { handle(req: Request): Promise<Response> },
    headers: HeadersInit,
  ) => {
    const response = await send(component, headers);
    assertEquals(response.status, 202);
    return await response.text();
  };
  const paged = counter({}, () => new Response("page")).component;
  assertEquals(await text(paged, BROWSER), "page");
  assert((await text(paged, HTMX)).startsWith("<form "));
  assert((await text(counter({}).component, BROWSER)).startsWith("<form "));
});
