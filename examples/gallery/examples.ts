// @light-fp adapter -- loads the example apps
/** All examples, in the order of the gallery. */
import * as activeSearch from "../active-search/server.tsx";
import * as ats from "../ats/server.tsx";
import * as badgePress from "../badge-press/server.tsx";
import * as board from "../board/server.tsx";
import * as boostedPages from "../boosted-pages/server.tsx";
import * as boxOffice from "../box-office/server.tsx";
import * as buildLog from "../build-log/server.tsx";
import * as bulkArchive from "../bulk-archive/server.tsx";
import * as copyDesk from "../copy-desk/server.tsx";
import * as eventBus from "../event-bus/server.tsx";
import * as fileUpload from "../file-upload/server.tsx";
import * as finalEight from "../final-eight/server.tsx";
import * as formValidation from "../form-validation/server.tsx";
import * as generativeUi from "../generative-ui/server.tsx";
import * as hsxComponents from "../hsx-components/server.tsx";
import * as hsxPage from "../hsx-page/server.tsx";
import * as hsxWidget from "../hsx-widget/server.tsx";
import * as importDesk from "../import-desk/server.tsx";
import * as inlineEdit from "../inline-edit/server.tsx";
import * as invoiceDesk from "../invoice-desk/server.tsx";
import * as lazyLoading from "../lazy-loading/server.tsx";
import * as lens from "../lens/server.tsx";
import * as liveRegion from "../live-region/server.tsx";
import * as lowLevelApi from "../low-level-api/server.tsx";
import * as mcpTodos from "../mcp-todos/server.tsx";
import * as messageWall from "../message-wall/server.tsx";
import * as newsroom from "../newsroom/server.tsx";
import * as pageStream from "../page-stream/server.tsx";
import * as partsCatalog from "../parts-catalog/server.tsx";
import * as payoutDesk from "../payout-desk/server.tsx";
import * as polling from "../polling/server.tsx";
import * as potluck from "../potluck/server.tsx";
import * as priceDesk from "../price-desk/server.tsx";
import * as printRoom from "../print-room/server.tsx";
import * as rentalShop from "../rental-shop/server.tsx";
import * as releaseMatrix from "../release-matrix/server.tsx";
import * as roomChange from "../room-change/server.tsx";
import * as statusWall from "../status-wall/server.tsx";
import * as tabsModal from "../tabs-modal/server.tsx";
import * as todos from "../todos/server.tsx";
import * as toolLibrary from "../tool-library/server.tsx";
import * as traceExplorer from "../trace-explorer/server.tsx";
import * as votes from "../votes/server.tsx";
import * as weekPlanner from "../week-planner/server.tsx";

export type Example = {
  readonly title: string;
  /** Absent when the example needs an API key that is not set. */
  readonly handler?: (req: Request) => Response | Promise<Response>;
  /** Two windows show that a change in one arrives in the other. */
  readonly windows?: 2;
};

// This module throws at its start without the key.
const todosCopilot = Deno.env.get("ANTHROPIC_API_KEY")
  ? await import("../todos-copilot/server.tsx")
  : undefined;

export const groups: Readonly<
  Record<string, Readonly<Record<string, Example>>>
> = {
  "Basics": {
    "todos": { title: "Todo list", ...todos },
    "potluck": { title: "Potluck", windows: 2, ...potluck },
    "hsx-components": { title: "Components", ...hsxComponents },
    "hsx-page": { title: "Page checks", ...hsxPage },
    "message-wall": { title: "Message wall", ...messageWall },
    "low-level-api": { title: "Low-level API", ...lowLevelApi },
    "boosted-pages": { title: "Boosted pages", ...boostedPages },
  },
  "Forms and lists": {
    "form-validation": { title: "Form validation", ...formValidation },
    "tool-library": { title: "Tool library", ...toolLibrary },
    "badge-press": { title: "Badge press", ...badgePress },
    "invoice-desk": { title: "Invoice desk", ...invoiceDesk },
    "box-office": { title: "Box office", ...boxOffice },
    "payout-desk": { title: "Payout desk", ...payoutDesk },
    "rental-shop": { title: "Rental shop", windows: 2, ...rentalShop },
    "newsroom": { title: "Newsroom", windows: 2, ...newsroom },
    "inline-edit": { title: "Inline edit", ...inlineEdit },
    "file-upload": { title: "File upload", ...fileUpload },
    "active-search": { title: "Active search", ...activeSearch },
    "lazy-loading": { title: "Lazy loading", ...lazyLoading },
    "tabs-modal": { title: "Tabs and dialog", ...tabsModal },
    "release-matrix": { title: "Release matrix", ...releaseMatrix },
    "trace-explorer": { title: "Trace explorer", ...traceExplorer },
  },
  "Live": {
    "live-region": { title: "Live region", windows: 2, ...liveRegion },
    "copy-desk": { title: "Copy desk", windows: 2, ...copyDesk },
    "votes": { title: "Votes", windows: 2, ...votes },
    "final-eight": { title: "Final eight", windows: 2, ...finalEight },
    "board": { title: "Shared board", windows: 2, ...board },
    "week-planner": { title: "Week planner", windows: 2, ...weekPlanner },
    "print-room": { title: "Print room", windows: 2, ...printRoom },
    "import-desk": { title: "Import desk", windows: 2, ...importDesk },
    "status-wall": { title: "Status wall", ...statusWall },
    "parts-catalog": { title: "Parts catalog", ...partsCatalog },
    "page-stream": { title: "Page stream", ...pageStream },
    "build-log": { title: "Build log", ...buildLog },
    "polling": { title: "Polling", ...polling },
    "event-bus": { title: "Event bus", ...eventBus },
  },
  "Widgets, AI, and tools": {
    "hsx-widget": { title: "Widgets", ...hsxWidget },
    "ats": { title: "Applicant tracking", ...ats },
    "generative-ui": { title: "Generative UI", ...generativeUi },
    "todos-copilot": { title: "Todos copilot", ...todosCopilot },
    "mcp-todos": { title: "MCP server", ...mcpTodos },
    "price-desk": { title: "Price desk", windows: 2, ...priceDesk },
    "bulk-archive": { title: "Bulk archive", ...bulkArchive },
    "room-change": { title: "Room change", windows: 2, ...roomChange },
    "lens": { title: "HSX Lens", ...lens },
  },
};
