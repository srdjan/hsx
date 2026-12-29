/**
 * The `leave` option of `hsxComponent` and of `HsxHttpError`: one address for
 * HTMX and for a browser navigation, and `render` for another client.
 */
import { assertEquals } from "@std/assert";
import { hsxComponent, HsxHttpError } from "./components.ts";
import { route } from "./hsx-types.ts";

const Rentals = route("/rentals/:id");
const SignIn = route("/session");

/** The rental "0" is refused. */
const Rent = hsxComponent("/rent/:id", {
  methods: ["GET", "POST"],
  handler: (req, { id }) => {
    if (req.headers.get("cookie") !== "sid=1") {
      throw new HsxHttpError(401, "Sign in first.", {
        leave: SignIn.bind(),
        headers: { "set-cookie": "sid=; Max-Age=0" },
      });
    }
    return { id };
  },
  leave: ({ id }) => id === "0" ? undefined : Rentals.bind({ id }),
  headers: ({ id }) => ({ "set-cookie": `last=${id}` }),
  status: 422,
  render: ({ id }) => <p>Rental {id}</p>,
});

const clients = {
  htmx: { "HX-Request": "true", "Sec-Fetch-Mode": "cors" },
  // HTMX asks for a full page when a boosted form replaces the body.
  boosted: { "HX-Request": "true", "HX-Request-Type": "full" },
  browser: { "Sec-Fetch-Mode": "navigate" },
  agent: {},
};

const send = (id: string, client: keyof typeof clients, cookie = "sid=1") =>
  Rent.handle(
    new Request(`https://shop.test/rent/${id}`, {
      method: "POST",
      headers: { ...clients[client], cookie },
    }),
  );

const seen = async (response: Response) => ({
  status: response.status,
  to: response.headers.get("hx-redirect") ?? response.headers.get("location"),
  cookie: response.headers.get("set-cookie"),
  text: await response.text(),
});

Deno.test("leave: HTMX gets a 204 with HX-Redirect, a browser gets a 303, and an agent gets render", async () => {
  for (const client of ["htmx", "boosted"] as const) {
    const response = await send("7", client);
    assertEquals(response.headers.get("location"), null);
    assertEquals(await seen(response), {
      status: 204,
      to: "/rentals/7",
      cookie: "last=7",
      text: "",
    });
  }
  const browser = await send("7", "browser");
  assertEquals(browser.headers.get("hx-redirect"), null);
  assertEquals(await seen(browser), {
    status: 303,
    to: "/rentals/7",
    cookie: "last=7",
    text: "",
  });
  assertEquals(await seen(await send("7", "agent")), {
    status: 422,
    to: null,
    cookie: "last=7",
    text: "<p>Rental 7</p>",
  });
});

Deno.test("leave: without an address, each client gets render with the headers of the result", async () => {
  for (const client of ["htmx", "browser", "agent"] as const) {
    assertEquals(await seen(await send("0", client)), {
      status: 422,
      to: null,
      cookie: "last=0",
      text: "<p>Rental 0</p>",
    });
  }
});

Deno.test("leave: an address on another origin gives a 500 to each client", async () => {
  const errors: unknown[] = [];
  const away = { ...SignIn.bind(), path: "https://other.test/" };
  const Away = hsxComponent("/away", {
    handler: (req) => {
      if (new URL(req.url).search) {
        throw new HsxHttpError(401, "Sign in first.", { leave: away });
      }
      return {};
    },
    leave: () => away,
    render: () => "x",
    reportError: (error) => {
      errors.push(error);
    },
  });
  for (const path of ["/away", "/away?guard"]) {
    for (const client of ["htmx", "browser"] as const) {
      const response = await Away.handle(
        new Request(`https://shop.test${path}`, { headers: clients[client] }),
      );
      assertEquals(response.status, 500);
      assertEquals(response.headers.get("hx-redirect"), null);
      assertEquals(response.headers.get("location"), null);
    }
  }
  assertEquals(errors.length, 4);
});

Deno.test("leave of an error: HTMX keeps the status, a browser gets a 303, and an agent gets the text", async () => {
  const cookie = "sid=; Max-Age=0";
  assertEquals(await seen(await send("7", "htmx", "")), {
    status: 401,
    to: "/session",
    cookie,
    text: "Sign in first.",
  });
  const browser = await send("7", "browser", "");
  assertEquals(browser.headers.get("hx-redirect"), null);
  assertEquals(await seen(browser), {
    status: 303,
    to: "/session",
    cookie,
    text: "",
  });
  assertEquals(await seen(await send("7", "agent", "")), {
    status: 401,
    to: null,
    cookie,
    text: "Sign in first.",
  });
});

Deno.test("headers: a function of the result also applies without leave", async () => {
  const Count = hsxComponent("/count/:n", {
    handler: (_req, { n }) => ({ n }),
    headers: ({ n }) => ({ "x-count": n }),
    etag: ({ n }) => n,
    render: ({ n }) => n,
  });
  const first = await Count.handle(new Request("https://shop.test/count/3"));
  assertEquals(first.headers.get("x-count"), "3");
  const again = await Count.handle(
    new Request("https://shop.test/count/3", {
      headers: { "if-none-match": first.headers.get("etag") ?? "" },
    }),
  );
  assertEquals(again.status, 304);
  assertEquals(again.headers.get("x-count"), "3");
});
