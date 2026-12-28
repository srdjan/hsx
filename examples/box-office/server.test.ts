import { formRequests } from "@srdjan/hsx-lens/testing";
import { assert, assertEquals } from "@std/assert";
import { boxOffice } from "./server.tsx";

Deno.test("box-office books two seats for the evening in both modes", async () => {
  const first = boxOffice();
  const second = boxOffice();
  const url = new URL("https://example.test/");
  const page = await first.handler(new Request(url));
  const pair = formRequests(url, await page.text(), "#book-19", {
    "seats-19": "2",
  });
  assert(pair.ok);
  const fragment = await first.handler(pair.value.htmx);
  const navigation = await second.handler(pair.value.native);
  assertEquals(fragment.status, 200);
  assertEquals(navigation.status, 303);
  assertEquals(navigation.headers.get("location"), "/");
  assertEquals(first.seats(), { "15": 3, "19": 1 });
  assertEquals(second.seats(), { "15": 3, "19": 1 });
});
