// @light-fp adapter -- example app
/**
 * Page Stream Example
 *
 * A product page. The browser shows the product at once, and the slow parts
 * arrive in the same response. You can order before they arrive.
 */
import { hsxComponent, hsxPage, id, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { defer, fail, ok, type Result } from "@srdjan/hsx/regions";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// The data. A real load gives its signal to fetch(), so a visitor who leaves
// stops the request.

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });

const readReviews = async (
  signal: AbortSignal,
): Promise<Result<readonly string[], never>> => {
  await wait(1000, signal);
  return ok(["Good for daily use.", "The handle is comfortable."]);
};

const readDelivery = async (
  signal: AbortSignal,
): Promise<Result<string, { readonly tag: "no-address" }>> => {
  await wait(500, signal);
  return fail({ tag: "no-address" });
};

// The views

const orderCount = id("order-count");
const orders = { count: 0 };

const Order = hsxComponent("/orders", {
  methods: ["POST"],
  handler: () => ({ count: ++orders.count }),
  render: ({ count }) => <>{count} ordered</>,
});

const Loading = ({ label }: { readonly label: string }) => (
  <p aria-busy="true">Loading the {label}...</p>
);

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Page Stream</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Coffee cup</h1>
          <form class="cluster" post={Order.bind()} target={orderCount}>
            <button type="submit" variant="primary">Order one</button>
            <output id="order-count">0 ordered</output>
          </form>
          <section class="card stack" aria-labelledby="delivery">
            <h2 id="delivery">Delivery</h2>
            {defer(readDelivery, {
              fallback: <Loading label="delivery time" />,
              view: (day) => <p>Arrives on {day}.</p>,
              failed: (error) =>
                error.tag === "no-address"
                  ? <p>Add an address to see the delivery time.</p>
                  : <p role="alert">The delivery time is not available.</p>,
            })}
          </section>
          <section class="card stack" aria-labelledby="reviews">
            <h2 id="reviews">Reviews</h2>
            {defer(readReviews, {
              fallback: <Loading label="reviews" />,
              view: (reviews) => (
                <ul>{reviews.map((text) => <li key={text}>{text}</li>)}</ul>
              ),
              failed: () => <p role="alert">The reviews are not available.</p>,
            })}
          </section>
        </main>
      </div>
    </body>
  </html>
));

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.stream();
  return serveAssets(req) ??
    serveComponents([Order], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
