import { assertEquals, assertThrows } from "@std/assert";
import {
  type BoundRoute,
  type Id,
  id,
  idName,
  type Route,
  route,
  type Urlish,
} from "@srdjan/hsx/routes";

Deno.test("@srdjan/hsx/routes binds, matches, and brands IDs without SSR imports", async () => {
  const post: Route<"/posts/:slug"> = route("/posts/:slug");
  const bound: BoundRoute<"/posts/:slug"> = post.bind({ slug: "hello world" });
  const url: Urlish = bound;
  assertEquals(url, bound);
  assertEquals(bound.path, "/posts/hello%20world");
  assertEquals(post.match(bound.path), { slug: "hello world" });

  const contentArea: Id<"content-area"> = id("content-area");
  assertEquals(contentArea, "#content-area");
  assertEquals(idName(contentArea), "content-area");

  assertThrows(() => post.bind({ slug: ".." }), TypeError, "must not be empty");

  const entrySource = await Deno.readTextFile(
    new URL("./routes.ts", import.meta.url),
  );
  for (
    const forbidden of [
      "./render.ts",
      "./jsx-runtime.ts",
      "./hsx-component.ts",
      "./hsx-page.ts",
      "./sse.ts",
      "./assets.ts",
    ]
  ) {
    assertEquals(
      entrySource.includes(forbidden),
      false,
      `routes.ts must not import ${forbidden}`,
    );
  }
});
