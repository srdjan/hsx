/** `once()`: a form that comes again has its effect one time. */
import { assert, assertEquals, assertRejects } from "@std/assert";
import { formFields, hsxPage, once } from "./mod.ts";
import { BUS_HREF } from "./script-hrefs.ts";

const formOf = (...keys: readonly string[]): URLSearchParams =>
  new URLSearchParams([
    ["amount", "5"],
    ...keys.map((key) => ["hsx-once", key]),
  ]);

/** An account, and a payment that waits for `open`. */
const account = () => {
  const paid: number[] = [];
  const gate = Promise.withResolvers<void>();
  const pay = (amount: number) => async () => {
    await gate.promise;
    paid.push(amount);
    return paid.length;
  };
  return { paid, pay, open: gate.resolve };
};

Deno.test("once: the same form gets the first result, also while the first call runs", async () => {
  const store = once<number>();
  const { paid, pay, open } = account();
  const calls = [
    store.run(formOf("a"), { amount: 5 }, pay(5)),
    store.run(formOf("a"), { amount: 5 }, pay(5)),
  ];
  open();
  assertEquals(await Promise.all(calls), [
    { ok: true, value: 1 },
    { ok: true, value: 1 },
  ]);
  assertEquals(await store.run(formOf("a"), { amount: 5 }, pay(5)), {
    ok: true,
    value: 1,
  });
  assertEquals(paid, [5]);

  // Another form with the same data is another payment.
  await store.run(formOf("b"), { amount: 5 }, pay(5));
  assertEquals(paid, [5, 5]);
});

Deno.test("once: a key with other data, two keys, or a very long key has no effect", async () => {
  const store = once<number>();
  const { paid, pay, open } = account();
  open();
  await store.run(formOf("a"), { user: "ana", amount: 5 }, pay(5));
  for (
    const [form, payload] of [
      [formOf("a"), { user: "ana", amount: 6 }],
      [formOf("a"), { user: "ben", amount: 5 }],
      [formOf("b", "c"), { user: "ana", amount: 5 }],
      [formOf("k".repeat(1000)), { user: "ana", amount: 5 }],
    ] as const
  ) {
    assertEquals(await store.run(form, payload, pay(6)), {
      ok: false,
      error: { tag: "conflict" },
    });
  }
  assertEquals(paid, [5]);
});

Deno.test("once: an effect that throws can run again, and a form without a key always runs", async () => {
  const store = once<number>();
  const { paid, pay, open } = account();
  open();
  await assertRejects(
    () => store.run(formOf("a"), 5, () => Promise.reject(new Error("offline"))),
    Error,
    "offline",
  );
  await store.run(formOf("a"), 5, pay(5));
  await store.run(formOf(), 5, pay(5));
  await store.run(formOf(), 5, pay(5));
  assertEquals(paid, [5, 5, 5]);
});

Deno.test("once: a result stays for ten minutes, and the store has a limit", async () => {
  const store = once<number>();
  const { paid, pay, open } = account();
  open();
  const now = Date.now;
  const start = now();
  try {
    await store.run(formOf("a"), 5, pay(5));
    Date.now = () => start + 9 * 60_000;
    await store.run(formOf("a"), 5, pay(5));
    assertEquals(paid.length, 1);
    Date.now = () => start + 11 * 60_000;
    await store.run(formOf("a"), 5, pay(5));
    assertEquals(paid.length, 2);
    for (let n = 1; n < 10_000; n++) {
      await store.run(formOf(`other-${n}`), 5, () => 0);
    }
    // The store is full, and this is its oldest result.
    await store.run(formOf("a"), 5, pay(5));
    assertEquals(paid.length, 2);
    await store.run(formOf("other-10000"), 5, () => 0);
    await store.run(formOf("a"), 5, pay(5));
    assertEquals(paid.length, 3);
  } finally {
    Date.now = now;
  }
});

Deno.test("once: a page with the field loads the client bus, and formFields ignores the key", async () => {
  const field = once().field();
  const Page = hsxPage(() => (
    <html lang="en">
      <head>
        <title>Pay</title>
      </head>
      <body>
        <form method="post" action="/pay">
          <input {...field} />
        </form>
      </body>
    </html>
  ));
  const html = await Page.render().text();
  assert(
    html.includes(
      `<input type="hidden" name="hsx-once" value="${field.value}">`,
    ),
  );
  assert(html.includes(`src="${BUS_HREF}"`), html);

  const fields = formFields({ amount: { required: true } });
  const parsed = fields.parse(formOf(field.value));
  assertEquals(parsed.ok && { ...parsed.value }, { amount: "5" });
  assertEquals(fields.review(formOf(field.value)).ok, true);
});
