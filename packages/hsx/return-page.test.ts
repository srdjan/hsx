import { assertEquals } from "@std/assert";
import { hsxComponent, HsxHttpError, localRoute, pageOf } from "./mod.ts";

const visit = (url: string, headers: HeadersInit, method = "GET") =>
  pageOf(new Request(`https://shop.test${url}`, { method, headers })).path;
const page = "https://shop.test/items?q=10:30&kind=a/:b";

Deno.test("pageOf() gives the page that a person sees, for a visit, a fragment, a form, and a live region", () => {
  const seen = "/items?q=10:30&kind=a/:b";
  assertEquals(visit(seen, { "Sec-Fetch-Mode": "navigate" }), seen);
  // A boosted link asks for a page, and a fragment does not.
  const htmx = { "HX-Request": "true", "HX-Current-URL": page };
  assertEquals(
    visit("/rentals", { ...htmx, "HX-Request-Type": "full" }),
    "/rentals",
  );
  assertEquals(visit("/items?part=2", htmx), seen);
  assertEquals(visit("/rent", htmx, "POST"), seen);
  const form = { "Sec-Fetch-Mode": "navigate", referer: page };
  assertEquals(visit("/rent", form, "POST"), seen);
  assertEquals(
    visit("/live", { accept: "text/event-stream", referer: page }),
    seen,
  );
});

Deno.test("pageOf() gives the first page when no page of this host sent the request", () => {
  assertEquals(visit("/rent", {}, "POST"), "/");
  assertEquals(visit("/rent", { referer: "about:client" }, "POST"), "/");
  const other = { referer: "https://other.test/a", "Sec-Fetch-Mode": "cors" };
  assertEquals(visit("/rent", other, "POST"), "/");
});

Deno.test("localRoute() accepts a path of this origin and refuses each other text", () => {
  for (const path of ["/", "/items/7", "/?q=10:30", "/:id/a", "/a#b"]) {
    assertEquals(localRoute(path)?.path, path);
  }
  for (
    const text of [
      undefined,
      null,
      "",
      "items",
      "//other.test",
      "/\\other.test",
      "/\t/other.test",
      "https://other.test/",
      "javascript:alert(1)",
    ]
  ) assertEquals(localRoute(text), undefined, String(text));
});

Deno.test("leave opens the page that localRoute() accepts", async () => {
  const SignIn = hsxComponent("/session", {
    methods: ["GET"],
    handler: (req) => new URL(req.url).searchParams.get("next"),
    leave: localRoute,
    render: () => "Sign in",
  });
  const answer = (next: string) =>
    SignIn.handle(
      new Request(
        `https://shop.test/session?${new URLSearchParams({ next })}`,
        { headers: { "Sec-Fetch-Mode": "navigate" } },
      ),
    );
  assertEquals(
    (await answer("/?q=10:30")).headers.get("location"),
    "/?q=10:30",
  );
  assertEquals((await answer("//other.test")).headers.get("location"), null);
  // An error can also name the page.
  const error = new HsxHttpError(401, "Sign in.", {
    leave: localRoute("/a:b"),
  });
  assertEquals(error.leave?.path, "/a:b");
});
