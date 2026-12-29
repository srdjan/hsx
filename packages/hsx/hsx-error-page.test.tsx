/**
 * The `errorPage` option of `serveComponents`, and `native: "back"` of
 * `hsxComponent`: what each client gets for an error and for a browser form.
 */
import { assertEquals } from "@std/assert";
import {
  type ErrorPage,
  hsxComponent,
  HsxHttpError,
  serveComponents,
} from "./components.ts";

const reported: unknown[] = [];

const Article = hsxComponent("/articles/:slug", {
  handler: (_req, { slug }) => {
    if (slug === "gone") {
      throw new HsxHttpError(404, "Article not found", {
        headers: { "set-cookie": "seen=1", "retry-after": "30" },
      });
    }
    if (slug === "defect") throw new Error("The database password is 1234");
    return { slug };
  },
  status: ({ slug }) => slug === "refused" ? 422 : 200,
  reportError: (cause) => void reported.push(cause),
  render: ({ slug }) => <p>Article {slug}</p>,
});

const Favorite = hsxComponent("/articles/:slug/favorite", {
  methods: ["GET", "POST"],
  handler: (_req, { slug }) => ({ slug }),
  status: ({ slug }) => slug === "full" ? 409 : 200,
  headers: { "set-cookie": "favorites=1" },
  render: ({ slug }) => <button type="submit">Favorite {slug}</button>,
  native: "back",
});

/** Bun adds no content type to a text. */
const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "content-type": "text/plain" } });

/** A component at an address that a browser reads as another host. */
const OtherHost = {
  methods: ["GET"] as const,
  match: (pathname: string) => pathname.startsWith("//") ? {} : null,
  handle: () => Promise.resolve(text("Not here", 404)),
};

/** A text that is not an error. */
const Robots = {
  methods: ["GET"] as const,
  match: (pathname: string) => pathname === "/robots.txt" ? {} : null,
  handle: () => Promise.resolve(text("User-agent: *", 200)),
};

const clients = {
  browser: { "Sec-Fetch-Mode": "navigate" },
  // HTMX asks for a full page when a boosted link replaces the body.
  boosted: { "HX-Request": "true", "HX-Request-Type": "full" },
  partial: { "HX-Request": "true", "HX-Request-Type": "partial" },
  agent: {},
};
type Client = keyof typeof clients;

const shown: string[] = [];

/** A page that does not copy the status. */
const errorPage: ErrorPage = ({ message }) =>
  Promise.resolve(shown.push(message)).then(() =>
    new Response(`<h1>${message}</h1>`, {
      headers: { "content-type": "text/html; charset=utf-8" },
    })
  );

const send = (
  client: Client,
  method: string,
  path: string,
  page: ErrorPage = errorPage,
  referer?: string,
): Promise<Response> =>
  serveComponents(
    [Article, Favorite, OtherHost, Robots],
    new Request(`https://news.test${path}`, {
      method,
      headers: { ...clients[client], ...(referer ? { referer } : {}) },
    }),
    { errorPage: page },
  ) ?? Promise.resolve(new Response("No component", { status: 404 }));

const seen = async (response: Response) => ({
  status: response.status,
  type: response.headers.get("content-type")?.split(";")[0],
  to: response.headers.get("hx-redirect") ?? response.headers.get("location"),
  body: await response.text(),
});

const GONE = "/articles/gone?page=2";
const TEXT = { status: 404, type: "text/plain", body: "Article not found" };

Deno.test("errorPage: a browser navigation gets the page with the status and the headers of the error", async () => {
  const response = await send("browser", "GET", GONE);
  assertEquals(
    response.headers.get("content-type"),
    "text/html; charset=utf-8",
  );
  assertEquals(response.headers.get("set-cookie"), "seen=1");
  assertEquals(response.headers.get("retry-after"), "30");
  assertEquals(
    response.headers.get("vary"),
    "Sec-Fetch-Mode, HX-Request, HX-Request-Type, Accept",
  );
  assertEquals(await seen(response), {
    status: 404,
    type: "text/html",
    to: null,
    body: "<h1>Article not found</h1>",
  });

  // No component accepts the method. The form of a browser gets the page.
  const refused = await send("browser", "POST", GONE);
  assertEquals(refused.headers.get("allow"), "GET");
  assertEquals(await seen(refused), {
    status: 405,
    type: "text/html",
    to: null,
    body: "<h1>Method Not Allowed</h1>",
  });

  const head = await send("browser", "HEAD", GONE);
  assertEquals(await seen(head), {
    status: 404,
    type: "text/html",
    to: null,
    body: "",
  });
  assertEquals(shown.at(-1), "Article not found");
});

Deno.test("errorPage: the page of a defect has the public text, never the cause", async () => {
  reported.length = 0;
  assertEquals(await seen(await send("browser", "GET", "/articles/defect")), {
    status: 500,
    type: "text/html",
    to: null,
    body: "<h1>Internal Server Error</h1>",
  });
  assertEquals(reported.length, 1);
});

Deno.test("errorPage: a boosted link loads the same address again, only on this origin", async () => {
  assertEquals(await seen(await send("boosted", "GET", GONE)), {
    ...TEXT,
    to: GONE,
  });
  assertEquals(await seen(await send("boosted", "GET", "//other.test/a")), {
    status: 404,
    type: "text/plain",
    to: null,
    body: "Not here",
  });
});

Deno.test("errorPage: a partial request, an agent, and a change through HTMX keep the text", async () => {
  for (const client of ["partial", "agent"] as const) {
    const response = await send(client, "GET", GONE);
    assertEquals(response.headers.get("set-cookie"), "seen=1");
    assertEquals(await seen(response), { ...TEXT, to: null });
  }
  assertEquals(await seen(await send("boosted", "POST", GONE)), {
    status: 405,
    type: "text/plain",
    to: null,
    body: "Method Not Allowed",
  });
});

Deno.test("errorPage: a page that fails gives the text, and the cause goes to the log", async () => {
  const logged: unknown[] = [];
  const log = console.error;
  console.error = (cause: unknown) => void logged.push(cause);
  try {
    const cause = new Error("The layout failed");
    const response = await send("browser", "GET", GONE, () => {
      throw cause;
    });
    assertEquals(response.headers.get("set-cookie"), "seen=1");
    assertEquals(await seen(response), { ...TEXT, to: null });
    assertEquals(logged, [cause]);
  } finally {
    console.error = log;
  }
});

Deno.test("errorPage: an answer without an error, and an error that render shows, stay", async () => {
  assertEquals(await seen(await send("browser", "GET", "/articles/refused")), {
    status: 422,
    type: "text/html",
    to: null,
    body: "<p>Article refused</p>",
  });
  assertEquals(await seen(await send("browser", "GET", "/robots.txt")), {
    status: 200,
    type: "text/plain",
    to: null,
    body: "User-agent: *",
  });
  const response = await send("browser", "GET", "/articles/first");
  assertEquals(response.headers.get("vary"), null);
  assertEquals(await seen(response), {
    status: 200,
    type: "text/html",
    to: null,
    body: "<p>Article first</p>",
  });
});

const LIST = "https://news.test/?tag=deno&page=2";
const back = async (
  client: Client,
  method: string,
  referer?: string,
  slug = "first",
) => {
  const path = `/articles/${slug}/favorite`;
  const response = await send(client, method, path, errorPage, referer);
  assertEquals(response.headers.get("set-cookie"), "favorites=1");
  const { status, to, body } = await seen(response);
  return { status, to, body };
};

Deno.test('native "back": a browser form returns to its page on this host, with the headers', async () => {
  assertEquals(await back("browser", "POST", LIST), {
    status: 303,
    to: LIST,
    body: "",
  });
});

Deno.test('native "back": another host, no Referer, HTMX, a GET, and an error get render', async () => {
  const rendered = (status: number, slug: string) => ({
    status,
    to: null,
    body: `<button type="submit">Favorite ${slug}</button>`,
  });
  const first = rendered(200, "first");
  assertEquals(
    await back("browser", "POST", "https://other.test/?page=2"),
    first,
  );
  assertEquals(await back("browser", "POST"), first);
  assertEquals(await back("partial", "POST", LIST), first);
  assertEquals(await back("browser", "GET", LIST), first);
  assertEquals(
    await back("browser", "POST", LIST, "full"),
    rendered(409, "full"),
  );
});
