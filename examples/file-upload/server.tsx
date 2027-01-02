// @light-fp adapter -- example app
/**
 * File Upload Example
 *
 * A multipart form with a size limit, a progress bar, and a Stop button.
 *
 * Try this:
 * - Select a file above 8 MB. The browser refuses it, and sends nothing.
 * - Upload a file of some megabytes. The bar shows the part that is sent.
 * - Select Stop during the upload. The file stays selected, and no part of it
 *   is in the list.
 *
 * The server reads the body slowly, so that the progress is visible on a local
 * network. Without JavaScript, the server stops reading at the limit and
 * answers 413.
 */
import {
  hsxComponent,
  HsxHttpError,
  hsxPage,
  id,
  limitBody,
  route,
  serveComponents,
  uploadProgress,
  uploadStop,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

type Upload = { readonly name: string; readonly size: number };

const MAX_MB = 8;
/** One limit for the browser and the server. */
const MAX_BYTES = MAX_MB * 1024 * 1024;
const READ_BYTES_PER_SECOND = 1024 * 1024;
const MAX_UPLOADS = 20;
const MAX_NAME = 80;

const uploads: Upload[] = [];

const home = route("/");
const ids = {
  files: id("files"),
  error: id("upload-error"),
  status: id("upload-status"),
};

const kilobytes = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "kilobyte",
  maximumFractionDigits: 1,
});

/** Gives the body at a fixed rate. A stopped upload makes the body fail. */
const slowly = (req: Request): Request =>
  req.body === null ? req : new Request(req, {
    body: req.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform: async (chunk, controller) => {
          await new Promise((done) =>
            setTimeout(done, chunk.byteLength / READ_BYTES_PER_SECOND * 1000)
          );
          controller.enqueue(chunk);
        },
      }),
    ),
  });

const FileItems = () => (
  <>
    {uploads.map(({ name, size }) => (
      <li>
        {name} <small>{kilobytes.format(size / 1024)}</small>
      </li>
    ))}
  </>
);

/** The complete form. A stopped upload gives no form, and nobody reads the 400. */
const readForm = (req: Request): Promise<FormData> =>
  limitBody(slowly(req), MAX_BYTES).formData().catch((error: unknown) => {
    throw error instanceof HsxHttpError
      ? error
      : new HsxHttpError(400, "The upload did not arrive.");
  });

const Files = hsxComponent("/files", {
  methods: ["POST"],
  async handler(req) {
    // The list changes only after the complete body arrived.
    const form = await readForm(req);
    const files = form.getAll("files").filter((entry) => entry instanceof File);
    uploads.push(
      ...files.map(({ name, size }) => ({
        name: name.slice(0, MAX_NAME),
        size,
      })),
    );
    uploads.splice(0, uploads.length - MAX_UPLOADS);
    return {};
  },
  native: () => home.bind(),
  // The answer also empties the error of an earlier try.
  render: () => (
    <>
      <FileItems />
      <p id="upload-error" role="alert" tone="danger" swapOob="true"></p>
    </>
  ),
});

// The bar and Stop keep their place, so that no button moves under a pointer.
// Stop stays while it has the focus.
const STYLES = `
  [data-page-files] { max-inline-size: 100%; }
  [data-page-actions] { flex-wrap: nowrap; }
  [data-page-actions] progress { flex: 1; min-inline-size: 0; }
  [data-page-form]:not(.htmx-request) [data-page-sending]:not(:focus-visible) { visibility: hidden; }
  [data-page-status] { min-block-size: 1lh; }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>File Upload</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>File upload</h1>
          <form
            id="upload"
            class="card stack"
            data-page-form
            post={Files.bind()}
            enctype="multipart/form-data"
            target={ids.files}
            statusSwap={{ "413": `target:${ids.error}` }}
            disableElt="find [type=submit]"
          >
            <div>
              <label for="upload-files">Files, {MAX_MB} MB in total</label>
              <input
                id="upload-files"
                type="file"
                name="files"
                multiple
                required
                data-page-files
                sizeLimit={{
                  maxBytes: MAX_BYTES,
                  message: `Select at most ${MAX_MB} MB.`,
                }}
              />
            </div>
            <p id="upload-error" role="alert" tone="danger"></p>
            <div class="cluster" data-page-actions>
              <button type="submit" variant="primary">Upload</button>
              {/* Each new upload removes the text of an earlier Stop. */}
              <progress
                max={100}
                value={0}
                aria-label="Upload"
                data-page-sending
                on={uploadProgress}
                act={`set-attr value=$detail.percent; set-text  on ${ids.status}`}
              />
              <button type="button" data-page-sending emit={uploadStop}>
                Stop
              </button>
            </div>
            <p
              id="upload-status"
              role="status"
              data-page-status
              on={uploadStop}
              act="set-text Upload stopped."
            />
          </form>
          <ul id="files" aria-label="Uploaded files" aria-live="polite">
            <FileItems />
          </ul>
        </main>
      </div>
    </body>
  </html>
));

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);
  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();
  return serveAssets(req) ??
    serveComponents([Files], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
