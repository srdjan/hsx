// @light-fp adapter -- browser and server test support
/**
 * Starts example servers and Chrome pages for the tests in this directory.
 */
import { assert, assertEquals } from "@std/assert";
import { serveAssets } from "@srdjan/hsx/assets";
import { chromium, type Locator, type Page } from "playwright";

type ServerAccess = {
  readonly flags?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};

/** An error that a test causes on purpose. The status can be a `net::` error. */
type ExpectedError = {
  readonly path: string;
  readonly status: number | string;
};

async function listeningUrl(
  reader: ReadableStreamDefaultReader<string>,
  seen = "",
): Promise<string> {
  const url = seen.match(/Listening on (http:\/\/[\d.:]+)\//)?.[1];
  if (url) return url;
  const chunk = await reader.read();
  assert(!chunk.done, `The server did not start:\n${seen}`);
  return listeningUrl(reader, seen + chunk.value);
}

/** Runs an example server as a separate process, and stops it after the body. */
export async function withServer(
  name: string,
  body: (url: string) => Promise<void>,
  { flags = [], env = {} }: ServerAccess = {},
): Promise<void> {
  const server = new Deno.Command(Deno.execPath(), {
    args: [
      "run",
      "--allow-net=127.0.0.1",
      ...flags,
      `examples/${name}/server.tsx`,
    ],
    cwd: new URL("..", import.meta.url),
    env: { DENO_SERVE_ADDRESS: "tcp:127.0.0.1:0", NO_COLOR: "1", ...env },
    stdin: "null",
    stdout: "null",
    stderr: "piped",
  }).spawn();
  try {
    const reader = server.stderr.pipeThrough(new TextDecoderStream())
      .getReader();
    const url = await listeningUrl(reader);
    await reader.cancel();
    await body(url);
  } finally {
    try {
      server.kill();
    } catch { /* The process already exited. Keep the error of the body. */ }
    await server.status;
  }
}

/**
 * Runs the body with a new Chrome page. The page must cause no page error,
 * console error, or error status, except the expected error.
 */
export async function withChrome(
  body: (page: Page) => Promise<void>,
  expected?: ExpectedError | readonly ExpectedError[],
  javaScriptEnabled = true,
  /** Playwright turns the back/forward cache off. A visitor has it. */
  backForwardCache = false,
): Promise<void> {
  const isExpected = (url: string, status: string): boolean =>
    [expected ?? []].flat().some((error) =>
      url.endsWith(error.path) && status.includes(String(error.status))
    );
  const browser = await chromium.launch({
    channel: "chrome",
    ignoreDefaultArgs: backForwardCache ? ["--disable-back-forward-cache"] : [],
  });
  try {
    const page = await browser.newPage({ javaScriptEnabled });
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      const { url } = message.location();
      // The page that contains a frame keeps the focus.
      if (message.text().startsWith("Blocked autofocusing")) return;
      if (message.type() === "error" && !isExpected(url, message.text())) {
        problems.push(`${message.text()} ${url}`);
      }
    });
    page.on("response", (response) => {
      const status = String(response.status());
      if (response.status() >= 400 && !isExpected(response.url(), status)) {
        problems.push(`${status} ${response.url()}`);
      }
    });
    await body(page);
    assertEquals(problems, []);
  } finally {
    await browser.close();
  }
}

/** Text contrast on the nearest painted background, and which is lighter. */
export const readability = (text: Locator) =>
  text.evaluate((element) => {
    const luminance = (cssColor: string): number => {
      const context = document.createElement("canvas").getContext("2d")!;
      context.fillStyle = cssColor;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data]
        .map((value) => value / 255)
        .map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const paintedBehind = (node: Element | null): string => {
      if (!node) return "white";
      const color = getComputedStyle(node).backgroundColor;
      return color === "rgba(0, 0, 0, 0)"
        ? paintedBehind(node.parentElement)
        : color;
    };
    const front = luminance(getComputedStyle(element).color);
    const back = luminance(paintedBehind(element));
    return {
      contrast: (Math.max(front, back) + 0.05) /
        (Math.min(front, back) + 0.05),
      lightOnDark: front > back,
    };
  });

/**
 * Serves the browser scripts and the given responses, and opens `/` in Chrome.
 */
export async function withPage(
  respond: (request: Request) => Response | Promise<Response>,
  body: (page: Page) => Promise<void>,
  expected?: ExpectedError | readonly ExpectedError[],
): Promise<void> {
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    (request) =>
      new URL(request.url).pathname === "/favicon.ico"
        ? new Response(null, { status: 204 })
        : serveAssets(request) ?? respond(request),
  );
  try {
    await withChrome(async (page) => {
      await page.goto(`http://127.0.0.1:${server.addr.port}/`);
      await body(page);
    }, expected);
  } finally {
    await server.shutdown();
  }
}
