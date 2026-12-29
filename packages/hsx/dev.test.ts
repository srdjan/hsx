// @light-fp adapter -- tests a module that wraps Deno.serve
/**
 * Loads `@srdjan/hsx/dev` in this test process, where it wraps `Deno.serve`.
 * The browser side has its tests in `examples/dev.test.ts`.
 */
import { assert, assertEquals, assertStringIncludes } from "@std/assert";

// Bun has no `Deno.serve`, and skips the tests that use it.
if ("serve" in Deno) await import("./dev.ts");

const SCRIPT = "/__hsx/dev.js";
const HTML = { headers: { "content-type": "text/html; charset=utf-8" } };
const PAGE = "<!DOCTYPE html><html><body><h1>Desk</h1></body></html>";
const options = { hostname: "127.0.0.1", port: 0, onListen: () => {} };

type Server = Deno.HttpServer<Deno.NetAddr>;
/** A read that gets nothing ends, so a broken stream fails its test. */
const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(5000) });
const addressOf = ({ addr }: Server) => `127.0.0.1:${addr.port}`;

/** `fetch` does not send another host name, so write the request. */
const getAs = async (
  server: Server,
  host: string,
  path: string,
): Promise<string> => {
  using connection = await Deno.connect({
    hostname: "127.0.0.1",
    port: server.addr.port,
  });
  const lines = [`GET ${path} HTTP/1.1`, `Host: ${host}`, "Connection: close"];
  const request = new TextEncoder().encode(lines.join("\r\n") + "\r\n\r\n");
  await new Blob([request]).stream().pipeTo(connection.writable, {
    preventClose: true,
  });
  return await new Response(connection.readable).text();
};

Deno.test("dev: a page gets the script in each form of Deno.serve", async () => {
  const handler = () =>
    new Response(PAGE, {
      headers: { ...HTML.headers, "content-length": String(PAGE.length) },
    });
  const servers = [
    Deno.serve(options, handler),
    Deno.serve({ ...options, handler }),
  ];
  for (const server of servers) {
    const html = await (await fetch(`http://${addressOf(server)}/`)).text();
    assert(html.startsWith(PAGE));
    assertStringIncludes(html, SCRIPT);
    await server.shutdown();
  }
});

Deno.test("dev: a fragment, a file, and another host stay the same", async () => {
  const server = Deno.serve(options, (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/part") return new Response("<p>Part</p>", HTML);
    if (pathname === "/text") return new Response(PAGE);
    return new Response(PAGE, HTML);
  });
  const url = `http://${addressOf(server)}`;
  assertEquals(await (await fetch(`${url}/part`)).text(), "<p>Part</p>");
  assertEquals(await (await fetch(`${url}/text`)).text(), PAGE);

  assertStringIncludes(await getAs(server, "desk.localhost", "/"), SCRIPT);
  for (const path of ["/", "/__hsx/dev", SCRIPT]) {
    const answer = await getAs(server, "desk.example.com", path);
    assertStringIncludes(answer, PAGE);
    assert(!answer.includes(SCRIPT));
  }
  await server.shutdown();
});

Deno.test("dev: a streamed page stays a stream", async () => {
  const rest = Promise.withResolvers<void>();
  const server = Deno.serve(options, () =>
    new Response(
      ReadableStream.from(async function* () {
        yield "<!DOCTYPE html><html><body><p>First</p>";
        await rest.promise;
        yield "<p>Last</p></body></html>";
      }()).pipeThrough(new TextEncoderStream()),
      HTML,
    ));
  const answer = await get(`http://${addressOf(server)}/`);
  const text = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
  assertStringIncludes((await text.read()).value ?? "", "First");
  rest.resolve();
  let end = "";
  for (let part = await text.read(); !part.done; part = await text.read()) {
    end += part.value;
  }
  assert(end.indexOf(SCRIPT) > end.indexOf("Last"));
  await server.shutdown();
});

Deno.test("dev: the stream names this run and shows each fault", async () => {
  const server = Deno.serve(
    { ...options, onError: () => new Response() },
    () => {
      throw new TypeError("Seat 4 is missing");
    },
  );
  const url = `http://${addressOf(server)}`;
  const feed = await get(`${url}/__hsx/dev`);
  const text = feed.body!.pipeThrough(new TextDecoderStream()).getReader();
  assertStringIncludes((await text.read()).value ?? "", "event: run\n");

  await (await fetch(url)).text();
  const thrown = (await text.read()).value ?? "";
  assertStringIncludes(thrown, "data: TypeError: Seat 4 is missing\n");
  assertStringIncludes(thrown, "dev.test.ts:");

  console.error("No fault", new RangeError("Row 9 is missing"));
  assertStringIncludes((await text.read()).value ?? "", "Row 9 is missing");
  await text.cancel();
  await server.shutdown();
});
