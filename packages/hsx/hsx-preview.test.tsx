/**
 * The `preview` option of `hsxComponent`: the change that runs is the change
 * that the person saw.
 */
import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  APPROVAL_FIELD,
  formFields,
  hsxComponent,
  removeApprovals,
} from "./components.ts";
import { route } from "./hsx-types.ts";
import { render } from "./render.ts";

type Prices = Record<string, number>;
type Row = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
};

/** One price list, and a component that cuts each price by a percentage. */
const shop = (start: Prices, key?: CryptoKey) => {
  const prices = { ...start };
  const Cut = hsxComponent("/shops/:shop/cut", {
    methods: ["POST"],
    preview: {
      plan: async (req): Promise<readonly Row[]> => {
        const percent = Number((await req.formData()).get("percent"));
        return Object.entries(prices).map(([name, from]) => ({
          name,
          from,
          to: from - from * percent / 100,
        }));
      },
      view: (rows) => (
        <>
          <ul>
            {rows.map((row) => (
              <li key={row.name}>{row.name}: {row.from} to {row.to}</li>
            ))}
          </ul>
          <button type="submit">Approve</button>
        </>
      ),
      changed: <p role="alert">Other prices now.</p>,
      page: (form) =>
        render(
          <html lang="en">
            <body>
              <h1>Shop</h1>
              {form}
            </body>
          </html>,
          { doctype: true },
        ),
      key,
    },
    // The handler writes the plan, and reads no price.
    handler: async (req, { shop }, rows) => {
      for (const row of rows) prices[row.name] = row.to;
      return { shop, fields: [...new URLSearchParams(await req.text())] };
    },
    render: ({ shop, fields }) => (
      <p>Done in {shop}: {JSON.stringify(fields)}</p>
    ),
  });
  return { prices, Cut };
};

const post = (
  path: string,
  fields: Iterable<readonly [string, string]>,
  headers: HeadersInit = {},
): Request =>
  new Request(`http://app.test${path}`, {
    method: "POST",
    headers,
    body: new URLSearchParams(
      [...fields].map(([name, value]) => [name, value]),
    ),
  });

const unescape = (text: string): string =>
  text.replaceAll("&quot;", '"').replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** The fields that a browser sends for the form in this HTML. */
const formOf = (html: string): readonly (readonly [string, string])[] =>
  [...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)]
    .map(([, name, value]) => [unescape(name), unescape(value)] as const);

const ask = async (
  component: { handle(req: Request): Promise<Response> },
  path = "/shops/a/cut",
  fields: readonly (readonly [string, string])[] = [["percent", "50"]],
) => {
  const response = await component.handle(post(path, fields));
  const html = await response.text();
  return { response, html, form: formOf(html) };
};

Deno.test("preview: a request without an approval writes nothing and gets the preview in a form", async () => {
  const { prices, Cut } = shop({ tent: 100, "a&b": 40 });
  const { response, html, form } = await ask(Cut, "/shops/a/cut?x=1", [
    ["percent", "50"],
    ["note", 'a "b" <c>'],
  ]);

  assertEquals(response.status, 202);
  assertEquals(response.headers.get("cache-control"), "no-store");
  assertEquals(prices, { tent: 100, "a&b": 40 });
  assert(html.includes("<li>tent: 100 to 50</li>"), html);
  assert(html.includes('<button type="submit">Approve</button>'), html);
  assert(html.includes('<form method="post" action="/shops/a/cut?x=1"'), html);
  assertEquals(form.slice(0, 2), [["percent", "50"], ["note", 'a "b" <c>']]);
  assertEquals(form.map(([name]) => name).slice(2), [APPROVAL_FIELD]);
  assert(!html.includes("Other prices now."), html);
});

Deno.test("preview: the approval of the same preview runs the handler with the sent fields", async () => {
  const { prices, Cut } = shop({ tent: 100 });
  const { form } = await ask(Cut);

  const approved = await Cut.handle(post("/shops/a/cut", form));
  assertEquals(approved.status, 200);
  assertEquals(
    unescape(await approved.text()),
    '<p>Done in a: [["percent","50"]]</p>',
  );
  assertEquals(prices, { tent: 50 });
});

Deno.test("preview: an approved change can leave, and the request for the preview does not", async () => {
  let sold = 0;
  const Sell = hsxComponent("/sell", {
    methods: ["POST"],
    preview: { plan: () => 2, view: (count) => <p>Sell {count}</p> },
    handler: (_req, _params, count) => ({ sold: sold += count }),
    leave: () => route("/sales").bind(),
    render: ({ sold }) => <p>Sold {sold}</p>,
  });
  const htmx = { "HX-Request": "true" };
  const asked = await Sell.handle(post("/sell", [], htmx));
  const form = formOf(await asked.text());
  assertEquals([asked.status, asked.headers.get("hx-redirect")], [202, null]);
  assertEquals(sold, 0);

  const approved = await Sell.handle(post("/sell", form, htmx));
  assertEquals(
    [approved.status, approved.headers.get("hx-redirect"), sold],
    [204, "/sales", 2],
  );
});

Deno.test("preview: the approved request keeps row keys, texts and order", async () => {
  const fields = formFields({
    lines: { rows: { text: { required: true } }, max: 2 },
  });
  const Invoice = hsxComponent("/invoice", {
    methods: ["POST"],
    preview: {
      plan: async (req) => fields.parse(await req.formData()),
      view: (plan) => <p>{JSON.stringify(plan)}</p>,
    },
    handler: async (req) => fields.parse(await req.formData()),
    render: (sent) => (
      <p>
        {sent.ok &&
          sent.value.lines.map((line) => (
            <b key={line.key}>{line.key}={line.text}</b>
          ))}
      </p>
    ),
  });
  const { form } = await ask(Invoice, "/invoice", [
    ["lines.z.text", "a & b"],
    ["lines.2.text", " c "],
  ]);
  const approved = await Invoice.handle(post("/invoice", form));
  assertEquals(approved.status, 200);
  assertEquals(
    unescape(await approved.text()),
    "<p><b>z=a & b</b><b>2= c </b></p>",
  );
});

Deno.test("preview: after a change, the approval gets a 409 with the new preview, and its approval writes", async () => {
  const { prices, Cut } = shop({ tent: 100 });
  const { form } = await ask(Cut);
  prices.tent = 80;

  const refused = await Cut.handle(post("/shops/a/cut", form));
  const html = await refused.text();
  assertEquals(refused.status, 409);
  assertEquals(prices, { tent: 80 });
  assert(html.includes("<li>tent: 80 to 40</li>"), html);
  assert(html.includes('<p role="alert">Other prices now.</p>'), html);
  // The keyboard focus goes to the new form, not to its submit button.
  assert(/<form [^>]*tabindex="-1" autofocus/.test(html), html);

  const approved = await Cut.handle(post("/shops/a/cut", formOf(html)));
  assertEquals(approved.status, 200);
  assertEquals(prices, { tent: 40 });
});

Deno.test("preview: the handler gets the plan of the approved preview when the data changes after the plan", async () => {
  const written: number[] = [];
  let stock = 5;
  const Sell = hsxComponent("/sell", {
    methods: ["POST"],
    preview: {
      plan: () => {
        const seen = stock;
        // Another request changes the data while HSX checks the approval.
        queueMicrotask(() => stock += 1);
        return { seen };
      },
      view: ({ seen }) => <button type="submit">Sell {seen}</button>,
    },
    handler: (_req, _params, { seen }) => {
      written.push(seen);
      return {};
    },
    render: () => <p>Sold</p>,
  });
  const first = await Sell.handle(post("/sell", []));
  stock = 5;
  const approved = await Sell.handle(post("/sell", formOf(await first.text())));

  assertEquals(approved.status, 200);
  assertEquals(written, [5]);
});

Deno.test("preview: an approval for other fields, another path, or a query field gets a new preview", async () => {
  const { prices, Cut } = shop({ tent: 100 });
  const { form } = await ask(Cut);
  const token = form.at(-1)![1];
  const tries = [
    post("/shops/a/cut", [["percent", "90"], [APPROVAL_FIELD, token]]),
    post("/shops/b/cut", form),
    post("/shops/a/cut?x=1", form),
    post(`/shops/a/cut?${APPROVAL_FIELD}=${token}`, [["percent", "50"]]),
    post("/shops/a/cut", [["percent", "50"], [APPROVAL_FIELD, `${token}0`]]),
    post("/shops/a/cut", [["percent", "50"], [APPROVAL_FIELD, "hsxa.zz.1.2"]]),
  ];
  for (const request of tries) {
    const response = await Cut.handle(request);
    assertEquals(response.status, 202, request.url);
  }
  assertEquals(prices, { tent: 100 });
});

Deno.test("preview: HTMX can approve a text with line breaks that the browser sent", async () => {
  const { prices, Cut } = shop({ tent: 100 });
  // A browser sends CRLF for a line break, and HTMX sends LF.
  const { form } = await ask(Cut, "/shops/a/cut", [
    ["percent", "50"],
    ["note", "one\r\ntwo"],
  ]);
  const approved = await Cut.handle(
    post(
      "/shops/a/cut",
      form.map(([name, value]) => [name, value.replaceAll("\r\n", "\n")]),
    ),
  );
  assertEquals(approved.status, 200);
  assertEquals(prices, { tent: 50 });
});

Deno.test("preview: an approval is good for ten minutes", async () => {
  const now = Date.now;
  const start = now();
  try {
    Date.now = () => start;
    const { prices, Cut } = shop({ tent: 100 });
    const { form } = await ask(Cut);
    Date.now = () => start + 10 * 60_000 + 1;
    assertEquals((await Cut.handle(post("/shops/a/cut", form))).status, 202);
    assertEquals(prices, { tent: 100 });

    const later = await ask(Cut);
    Date.now = () => start + 19 * 60_000;
    const approved = await Cut.handle(post("/shops/a/cut", later.form));
    assertEquals(approved.status, 200);
  } finally {
    Date.now = now;
  }
});

Deno.test("preview: two servers accept the approvals of each other only with one key", async () => {
  const key = () =>
    crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
  const shared = await key();
  const { form } = await ask(shop({ tent: 100 }, shared).Cut);

  const other = shop({ tent: 100 }, await key());
  assertEquals(
    (await other.Cut.handle(post("/shops/a/cut", form))).status,
    202,
  );
  const same = shop({ tent: 100 }, shared);
  assertEquals((await same.Cut.handle(post("/shops/a/cut", form))).status, 200);
  assertEquals(same.prices, { tent: 50 });
});

Deno.test("preview: a preview that differs at each render reports the cause at the 409", async () => {
  const causes: unknown[] = [];
  let renders = 0;
  const Unstable = hsxComponent("/unstable", {
    methods: ["POST"],
    preview: {
      plan: () => ({}),
      view: () => <button type="submit">Approve {++renders}</button>,
    },
    handler: () => ({}),
    render: () => <p>Done</p>,
    reportError: (cause) => void causes.push(cause),
  });
  const first = await Unstable.handle(post("/unstable", []));
  assertEquals(causes, []);
  const second = await Unstable.handle(
    post("/unstable", formOf(await first.text())),
  );
  await Promise.resolve();

  assertEquals(second.status, 409);
  assertEquals(causes.length, 1);
  assert(
    String(causes[0]).includes("two previews"),
    String(causes[0]),
  );
});

Deno.test("preview: a form that the browser sends itself gets the page with the form", async () => {
  const { Cut } = shop({ tent: 100 });
  const response = await Cut.handle(
    post("/shops/a/cut", [["percent", "50"]], { "sec-fetch-mode": "navigate" }),
  );
  const html = await response.text();

  assertEquals(response.status, 202);
  assertEquals(response.headers.get("cache-control"), "no-store");
  assert(
    html.startsWith('<!DOCTYPE html><html lang="en"><body><h1>Shop</h1><form '),
  );
  assert(html.includes("<li>tent: 100 to 50</li>"), html);
});

Deno.test("preview: a body that is not a URL-encoded form, or is too large, writes nothing", async () => {
  const { prices, Cut } = shop({ tent: 100 });
  const upload = new FormData();
  upload.set("percent", "50");
  const files = await Cut.handle(
    new Request("http://app.test/shops/a/cut", {
      method: "POST",
      body: upload,
    }),
  );
  assertEquals(files.status, 415);

  const large = await Cut.handle(
    post("/shops/a/cut", [["percent", "5".repeat(70_000)]]),
  );
  assertEquals(large.status, 413);
  assertEquals(prices, { tent: 100 });
});

Deno.test("preview: a component with another method than POST is refused at its definition", () => {
  assertThrows(
    () =>
      hsxComponent("/x", {
        methods: ["POST", "DELETE"],
        preview: { plan: () => 1, view: () => null },
        handler: () => ({}),
        render: () => null,
      }),
    TypeError,
    "POST",
  );
});

Deno.test("removeApprovals: a text for a model holds no approval", async () => {
  const { html, form } = await ask(shop({ tent: 100 }).Cut);
  const token = form.at(-1)![1];
  const safe = removeApprovals(`${html} ${JSON.stringify({ token })}`);

  assert(html.includes(token));
  assert(!safe.includes(token.split(".").at(-1)!), safe);
  assert(safe.includes("<li>tent: 100 to 50</li>"), safe);
});

// The compiler checks this, and no test runs it.
void (() =>
  hsxComponent("/move", {
    methods: ["POST"],
    // @ts-expect-error without `preview`, no person approved a plan
    handler: (_req, _params, plan: { readonly to: string }) => plan,
    render: ({ to }) => to,
  }));
