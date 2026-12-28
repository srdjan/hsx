# Example gallery: implementation plan

Status: built. Date: 2026-12-28.

## Goal

One page hosts all examples, so that a reader can try each one without a new
command. Seven new examples show the features that have no example yet.

## The gallery

`deno task examples` starts `examples/gallery/server.tsx` on `127.0.0.1:8000`.
The page has one list of links and one frame. The link `/<name>` selects an
example.

Several examples use the same paths, for example `/todos`. Each example thus
gets its own host, `<name>.localhost:8000`, on the same server. A browser sends
such a host to this computer. The page, the styles, and the events of one
example cannot change another one.

Each `server.tsx` exports its `handler`, and it starts a server only when it is
the main module. The commands `deno task example:<name>` do not change.

- `live-region` and `votes` show two frames, because they connect windows.
- `todos-copilot` needs `ANTHROPIC_API_KEY`. Without it, the gallery says so in
  place of the frame.
- `hsxPage` refuses `iframe`, so the gallery uses `render()`.

## New examples

| Name            | Shows                                                        |
| --------------- | ------------------------------------------------------------ |
| `boosted-pages` | Several pages with one typed layout and boosted links        |
| `inline-edit`   | Edit, delete, and restore a contact                          |
| `file-upload`   | A multipart form with a size limit                           |
| `votes`         | Live results that all windows with one key share             |
| `build-log`     | A stream with `renderSSE` that ends                          |
| `generative-ui` | A chat that shows widgets from a catalog, without an API key |
| `lens`          | The workbench and its checks on an app with two faults       |

## Checks

- Each folder with a `server.tsx` is in the gallery, and each one shows its
  heading in the frame without an error in Chrome.
- One Chrome test for each new example uses it as a visitor does.
- `deno task quality` and `deno task test:bun`.

No file in `packages/` changes, so this work needs no release.
