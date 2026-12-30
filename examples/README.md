# HSX Examples

Run all examples on one page, and open `http://localhost:8000`:

```bash
deno task examples
```

The page shows each example in a frame at `http://<name>.localhost:8000`. If
your browser does not find that address, run one example alone with
`deno task example:<name>`, and open `http://localhost:8000`.

| Name              | Shows                                                         |
| ----------------- | ------------------------------------------------------------- |
| `todos`           | A full todo list with `hsxPage` and `hsxComponent`            |
| `potluck`         | The finished application of the first book, `docs/BOOK.md`    |
| `hsx-components`  | The smallest route, handler, and render definitions           |
| `hsx-page`        | The checks that `hsxPage` makes on a full document            |
| `message-wall`    | Send HTML and see what the page policy blocks                 |
| `low-level-api`   | `render`, `renderHtml`, and `route` without components        |
| `boosted-pages`   | Several pages with one typed layout and boosted links         |
| `inline-edit`     | A contact that you edit, delete, and restore in place         |
| `file-upload`     | An upload with a size limit, a progress bar, and Stop         |
| `active-search`   | A search that updates while you type                          |
| `lazy-loading`    | Content that loads after the page, or when it becomes visible |
| `form-validation` | Validation of one field and of a full form on the server      |
| `tool-library`    | Components for a dialog, a field, a stacked table and a toast |
| `badge-press`     | Fix a roster and prepare badges with or without JavaScript    |
| `invoice-desk`    | Add and remove invoice lines and correct a quantity           |
| `box-office`      | Check which seats a form books with and without JavaScript    |
| `payout-desk`     | A payment form that applies one time across lost answers      |
| `rental-shop`     | Sign in, rent for two dates, and go to another page after     |
| `newsroom`        | An error as a page, and a form that returns to its list page  |
| `polling`         | A dashboard that updates at an interval                       |
| `live-region`     | One region that stays current in each open window             |
| `copy-desk`       | Two editors merge changes and resolve conflicts by field      |
| `votes`           | Live results that all windows with one question share         |
| `final-eight`     | Compare two update rates as 50 runners finish a race          |
| `board`           | A board for two people: typed text stays, and saves conflict  |
| `week-planner`    | Drag a booking in a shared week, or use its buttons           |
| `print-room`      | Eight live presses on one connection in each window           |
| `status-wall`     | A live list that returns after an outage and a lost session   |
| `parts-catalog`   | Live stock on many pages: one stream, and Back keeps the list |
| `build-log`       | A log that arrives line by line, and then ends                |
| `import-desk`     | A long import that continues after its window closes          |
| `page-stream`     | A page that shows at once, and gets its slow parts later      |
| `tabs-modal`      | Tabs and a modal dialog from server fragments                 |
| `release-matrix`  | 1,000 services in four regions with 304 polls and deploys     |
| `trace-explorer`  | 10,000 traces: search, a chart, rows on scroll, and details   |
| `event-bus`       | Client events: filters, a toast, and an optimistic add        |
| `ats`             | Light DOM custom elements that use the styles of the host     |
| `hsx-widget`      | Two widgets as HSX routes                                     |
| `generative-ui`   | A chat that answers with widgets, without an API key          |
| `lens`            | The HSX Lens on a shop with two faults                        |
| `todos-copilot`   | An AI copilot and an MCP server on the same components        |
| `mcp-todos`       | Keyless loopback MCP server with `list_todos` + HTMX UI       |
| `price-desk`      | A person approves the exact change that a copilot proposes    |
| `bulk-archive`    | A person stops an agent that archives orders one by one       |
| `room-change`     | An MCP chat shows the plan. The site keeps the private note.  |

Start with `todos`.

## Widget Routes

`hsx-widget` serves `/widgets/greeting/World` and
`/widgets/status/Build%20Healthy?tone=ok`.

## Todos Copilot

In the gallery, this example needs `ANTHROPIC_API_KEY`. Alone, the server does
not start without it, and it accepts connections only on `127.0.0.1`:

```bash
ANTHROPIC_API_KEY=sk-... deno task example:todos-copilot
```

Ask the copilot to "add milk and eggs, then mark the first one done". It calls
the same components as the form, and the list updates.

The example also serves the components to MCP clients at `/mcp`. That path does
not use the key, so any non-empty value is sufficient for it. Connect from
Claude Code:

```bash
claude mcp add --transport http todos http://localhost:8000/mcp
```

## Keyless MCP Todos

To try MCP without configuring any AI provider key, run `mcp-todos` (binds
strictly to `127.0.0.1` and exposes `list_todos`, `add_todo`, `toggle_todo`, and
`clear_done`):

```bash
deno task example:mcp-todos
```
