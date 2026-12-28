// @light-fp adapter -- example app
/**
 * File Upload Example
 *
 * A multipart form with a size limit. The server stops reading at the limit and
 * answers 413, and the form puts that answer in its error element.
 */
import {
  hsxComponent,
  hsxPage,
  id,
  limitBody,
  serveComponents,
} from "@srdjan/hsx";
import { serveAssets } from "@srdjan/hsx/assets";
import { HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";

type Upload = { readonly name: string; readonly size: number };

const MAX_BYTES = 1024 * 1024;
const uploads: Upload[] = [];

const ids = { files: id("files"), error: id("upload-error") };

const kilobytes = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "kilobyte",
  maximumFractionDigits: 1,
});

const Files = hsxComponent("/files", {
  methods: ["POST"],
  async handler(req) {
    const form = await limitBody(req, MAX_BYTES).formData();
    const files = form.getAll("files").filter((entry) => entry instanceof File);
    uploads.push(...files.map(({ name, size }) => ({ name, size })));
    return { uploads };
  },
  // The answer also empties the error of an earlier try.
  render: ({ uploads }) => (
    <>
      {uploads.map(({ name, size }) => (
        <li>
          {name} <small>{kilobytes.format(size / 1024)}</small>
        </li>
      ))}
      <p id="upload-error" role="alert" data-tone="danger" swapOob="true"></p>
    </>
  ),
});

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>File Upload</title>
      <link rel="stylesheet" href={HSX_STYLES_PATH} />
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>File upload</h1>
          <form
            class="card stack"
            post={Files.bind()}
            enctype="multipart/form-data"
            target={ids.files}
            statusSwap={{ "413": `target:${ids.error}` }}
            disableElt="find button"
          >
            <div>
              <label for="upload">Files, 1 MB in total</label>
              <input id="upload" type="file" name="files" multiple required />
            </div>
            <p id="upload-error" role="alert" data-tone="danger"></p>
            <div>
              <button type="submit" data-variant="primary">Upload</button>
            </div>
          </form>
          <ul id="files" aria-label="Uploaded files" aria-live="polite">
            {uploads.map(({ name, size }) => (
              <li>
                {name} <small>{kilobytes.format(size / 1024)}</small>
              </li>
            ))}
          </ul>
        </main>
      </div>
    </body>
  </html>
));

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();
  return serveAssets(req, { [HSX_STYLES_PATH]: hsxStyles }) ??
    serveComponents([Files], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
