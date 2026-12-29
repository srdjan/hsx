import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  hsxComponent,
  hsxPage,
  pagePolicy,
  type Renderable,
  serveComponents,
} from "./mod.ts";
import { defer, ok, type Result } from "./regions.ts";

const header = "Content-Security-Policy";
const wall = (messages: Renderable) => (
  <html>
    <head>
      <title>Wall</title>
    </head>
    <body>{messages}</body>
  </html>
);
const view = () => wall("Messages");

Deno.test("pagePolicy permits the HSX scripts and the two fixed inline scripts", () => {
  assertEquals(
    pagePolicy(),
    "default-src 'none'; script-src 'self' 'sha256-ZBGhwZEAIYBaQL7WRoR6IdlJ6kW/xfusMLyzk/ZNKXo=' 'sha256-DlzwEbRJk5etgUMKk6vCO1uD3h2FqtBjSIZIWNekZWY='; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'",
  );
});

Deno.test("pagePolicy replaces a list and adds other directives", () => {
  assertEquals(
    pagePolicy({
      "script-src": ["'none'"],
      "media-src": ["'self'"],
      "report-uri": ["/reports"],
    }),
    "default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'; media-src 'self'; report-uri /reports",
  );
});

Deno.test("a page without a policy sends no policy header", () => {
  assertEquals(hsxPage(view).render().headers.get(header), null);
});

const Page = hsxPage(view, { policy: "default-src 'none'" });

Deno.test("render sends the page policy with the caller's status and headers", () => {
  const response = Page.render({ status: 201, headers: { "x-page": "wall" } });
  assertEquals(response.status, 201);
  assertEquals(response.headers.get("x-page"), "wall");
  assertEquals(response.headers.get(header), "default-src 'none'");
});

Deno.test("render keeps both policies and leaves the caller's headers intact", () => {
  const headers = new Headers({ "Content-Security-Policy": "img-src 'none'" });
  const response = Page.render({ headers });
  assertEquals(
    response.headers.get(header),
    "img-src 'none', default-src 'none'",
  );
  assertEquals(headers.get(header), "img-src 'none'");
});

Deno.test("stream sends the page policy with the caller's status and headers before data arrives", async () => {
  const data = Promise.withResolvers<Result<string, never>>();
  const messages = defer(() => data.promise, {
    fallback: "Loading",
    view: (text) => <p>{text}</p>,
    failed: () => null,
  });
  const Streaming = hsxPage(() => wall(messages), {
    policy: "default-src 'none'",
  });
  const response = await Streaming.stream({
    status: 203,
    headers: new Headers({ "x-page": "wall" }),
  });
  assertEquals(response.status, 203);
  assertEquals(response.headers.get("x-page"), "wall");
  assertEquals(response.headers.get(header), "default-src 'none'");
  data.resolve(ok("Ready"));
  assertStringIncludes(await response.text(), "<p>Ready</p>");
});

Deno.test("a browser navigation keeps the policy of the error page", async () => {
  const Read = hsxComponent("/", {
    methods: ["GET"],
    handler: () => null,
    render: () => <p>Messages</p>,
  });
  const request = new Request("https://wall.test/", {
    method: "POST",
    headers: { "Sec-Fetch-Mode": "navigate" },
  });
  const response = await serveComponents([Read], request, {
    errorPage: () => Page.render(),
  });
  assertEquals(response?.status, 405);
  assertEquals(response?.headers.get(header), "default-src 'none'");
});
