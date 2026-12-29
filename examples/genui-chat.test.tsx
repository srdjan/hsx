// @light-fp adapter -- browser tests
/** Uses the chat page of `@srdjan/hsx-genui` in Chrome on a page with the kit. */
import { expect } from "playwright/test";
import { render, unsafeHtml } from "@srdjan/hsx";
import {
  createGenUIHandler,
  createGenUIRoutes,
  createInMemoryConversationRepository,
} from "@srdjan/hsx-genui";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { scriptedProvider } from "./generative-ui/provider.ts";
import { catalog } from "./generative-ui/widgets.tsx";
import { readability, withPage } from "./test_support.ts";

const chat = createGenUIRoutes({
  handler: createGenUIHandler({ catalog, provider: scriptedProvider }),
  repository: createInMemoryConversationRepository(),
  basePath: "/chat",
});

const home = async (origin: string): Promise<Response> => {
  const fragment = await chat.page.handle(new Request(`${origin}/chat`));
  return render(
    <html lang="en">
      <head>
        <title>Chat</title>
        <link rel="stylesheet" href={HSX_STYLES_HREF} />
      </head>
      <body>
        <main>{unsafeHtml(await fragment.text())}</main>
      </body>
    </html>,
    { doctype: true, injectHtmx: true },
  );
};

const respond = (request: Request): Response | Promise<Response> => {
  const { origin, pathname } = new URL(request.url);
  if (pathname === HSX_STYLES_PATH) {
    return new Response(hsxStyles, { headers: { "content-type": "text/css" } });
  }
  const route = [chat.send, chat.stream].find((each) => each.match(pathname));
  return route ? route.handle(request) : home(origin);
};

Deno.test("genui: the chat stays readable in each color scheme", () =>
  withPage(respond, async (page) => {
    await page.getByLabel("Message").fill("weather in Oslo");
    const send = page.getByRole("button", { name: "Send" });
    await send.click();
    const question = page.getByText("weather in Oslo", { exact: true });
    await expect(question).toBeVisible();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(async () => {
        for (const text of [send, question]) {
          const { contrast } = await readability(text);
          expect(contrast).toBeGreaterThanOrEqual(4.5);
        }
      }).toPass({ timeout: 3000 });
    }
  }));
