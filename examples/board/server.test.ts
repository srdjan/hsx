// @light-fp adapter -- exercise the board through HTTP and a browser.
import { DOMParser } from "@b-fuze/deno-dom";
import { assertEquals, assertStringIncludes } from "@std/assert";
import { expect } from "playwright/test";
import { withChrome, withServer } from "../test_support.ts";

const request = (path: string, method = "GET", body?: BodyInit) =>
  new Request(`https://example.test${path}`, {
    method,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

// Wait for the handler to read the body before the other editor acts.
function delayed(text: string) {
  const reading = Promise.withResolvers<void>();
  const send = Promise.withResolvers<void>();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      reading.resolve();
      await send.promise;
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  }, { highWaterMark: 0 });
  return { body, reading: reading.promise, send: send.resolve };
}

Deno.test("board overlap: a late rename shows both titles in a conflict", async () => {
  const { handler } = await import("./server.tsx?rename");
  await handler(request("/Ana/cards/2/draft", "POST"));
  await handler(request("/Ben/cards/2/draft", "POST"));
  const ana = delayed("title=Ana+edit");
  const pending = handler(request("/Ana/cards/2", "PUT", ana.body));
  await ana.reading;
  const ben = await handler(request("/Ben/cards/2", "PUT", "title=Ben+edit"));
  ana.send();
  assertEquals(ben.status, 204);
  assertEquals((await pending).status, 409);
  const view = await handler(request("/Ana/board"));
  const conflict =
    new DOMParser().parseFromString(await view.text(), "text/html")
      .querySelector('[role="alert"]')!.textContent;
  assertStringIncludes(conflict, "Ben changed this card");
  assertStringIncludes(conflict, "Ana edit");
  assertStringIncludes(conflict, "Ben edit");
});

Deno.test("board overlap: two moves take one card to the last column", async () => {
  const { handler } = await import("./server.tsx?moves");
  const ana = delayed("by=1");
  const pending = handler(request("/Ana/cards/2/move", "POST", ana.body));
  await ana.reading;
  const ben = await handler(request("/Ben/cards/2/move", "POST", "by=1"));
  ana.send();
  assertEquals(ben.status, 204);
  assertEquals((await pending).status, 204);
  const view = await handler(request("/Ana/board"));
  const board = new DOMParser().parseFromString(await view.text(), "text/html");
  assertEquals(board.querySelectorAll('[id="card-2"]').length, 1);
  assertEquals(board.querySelector("#card-2")?.parentElement?.id, "cards-2");
});

Deno.test("board: Save marks a whitespace-only title invalid", () =>
  withServer("board", (url) =>
    withChrome(async (page) => {
      await page.goto(`${url}/?as=Ana`);
      await page.getByRole("button", { name: "Rename Fix the login form" })
        .click();
      const title = page.getByLabel("Title");
      await title.fill("   ");
      await page.getByRole("button", { name: "Save" }).click();
      assertEquals(
        await title.evaluate((input: HTMLInputElement) =>
          input.matches(":user-invalid")
        ),
        true,
      );
      await expect(title).toBeFocused();
    })));
