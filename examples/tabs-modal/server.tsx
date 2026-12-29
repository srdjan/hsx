// @light-fp adapter -- example app
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { ids } from "./ids.ts";

type Tab = "overview" | "details" | "settings";
type VoidProps = Record<string, never>;

const TABS_MODAL_STYLES = `
  [data-page-panel] {
    padding: var(--space-5);
  }
`;

function TabLink(props: { tab: Tab; current: Tab; label: string }) {
  const isActive = props.tab === props.current;
  const routeMap = {
    overview: TabOverview,
    details: TabDetails,
    settings: TabSettings,
  } as const;
  return (
    <a
      id={`tab-${props.tab}`}
      href={routeMap[props.tab].bind()}
      get={routeMap[props.tab].bind()}
      target={ids.tabs}
      swap="outerHTML"
      aria-current={isActive ? "page" : undefined}
    >
      {props.label}
    </a>
  );
}

function Tabs(props: { current: Tab }) {
  const contentMap = {
    overview: OverviewContent,
    details: DetailsContent,
    settings: SettingsContent,
  } as const;
  const Content = contentMap[props.current];
  return (
    <div id="tabs" class="tabs">
      <nav aria-label="Dashboard">
        <TabLink tab="overview" current={props.current} label="Overview" />
        <TabLink tab="details" current={props.current} label="Details" />
        <TabLink tab="settings" current={props.current} label="Settings" />
      </nav>
      <section class="stack" data-page-panel>
        <Content />
      </section>
    </div>
  );
}

function OverviewContent() {
  return (
    <>
      <h2>Overview</h2>
      <p>Quick summary of your account.</p>
      <dl class="stats">
        <div>
          <dt>Projects</dt>
          <dd>
            <data value="12">12</data>
          </dd>
        </div>
        <div>
          <dt>Tasks</dt>
          <dd>
            <data value="48">48</data>
          </dd>
        </div>
        <div>
          <dt>Completed</dt>
          <dd>
            <data value="36">36</data>
          </dd>
        </div>
        <div>
          <dt>In Progress</dt>
          <dd>
            <data value="12">12</data>
          </dd>
        </div>
      </dl>
      <div class="cluster">
        <button
          type="button"
          data-variant="primary"
          aria-haspopup="dialog"
          commandfor="modal"
          command="show-modal"
          get={ModalOpen.bind()}
          target={ids.modal}
          swap="innerHTML"
        >
          Open Modal
        </button>
      </div>
    </>
  );
}

function DetailsContent() {
  return (
    <>
      <h2>Details</h2>
      <p>Detailed information about recent activity.</p>
      <ul>
        <li>Completed task "Update documentation"</li>
        <li>Created project "Q4 Planning"</li>
        <li>Added team member "Alex"</li>
      </ul>
    </>
  );
}

function SettingsContent() {
  return (
    <>
      <h2>Settings</h2>
      <div>
        <label htmlFor="display-name">Display Name</label>
        <input type="text" id="display-name" value="John Doe" />
      </div>
      <div>
        <label htmlFor="email">Email</label>
        <input type="email" id="email" value="john@example.com" />
      </div>
      <label>
        <input type="checkbox" role="switch" checked /> Notifications
      </label>
      <div class="cluster">
        <button type="button" data-variant="primary">Save</button>
      </div>
    </>
  );
}

function ModalContent() {
  return (
    <section>
      <header>
        <h2 id="modal-title">Confirm Action</h2>
      </header>
      <div>
        <p>Are you sure you want to proceed?</p>
      </div>
      <footer>
        <button
          type="button"
          data-variant="ghost"
          commandfor="modal"
          command="close"
        >
          Cancel
        </button>
        <button
          type="button"
          data-variant="primary"
          post={ModalConfirm.bind()}
          target={ids.confirmResult}
          swap="innerHTML"
          commandfor="modal"
          command="close"
        >
          Confirm
        </button>
      </footer>
    </section>
  );
}

function Notification(props: { message: string }) {
  return (
    <div class="callout" data-tone="success">
      <p>{props.message}</p>
    </div>
  );
}

// HSX Components

const TabOverview = hsxComponent("/tabs/overview", {
  methods: ["GET"],
  handler: () => ({} as VoidProps),
  render: () => <Tabs current="overview" />,
});

const TabDetails = hsxComponent("/tabs/details", {
  methods: ["GET"],
  handler: () => ({} as VoidProps),
  render: () => <Tabs current="details" />,
});

const TabSettings = hsxComponent("/tabs/settings", {
  methods: ["GET"],
  handler: () => ({} as VoidProps),
  render: () => <Tabs current="settings" />,
});

const ModalOpen = hsxComponent("/modal/open", {
  methods: ["GET"],
  handler: () => ({} as VoidProps),
  render: () => <ModalContent />,
});

const ModalConfirm = hsxComponent("/modal/confirm", {
  methods: ["POST"],
  handler: () => ({ message: "✓ Action confirmed!" }),
  render: ({ message }: { message: string }) => (
    <Notification message={message} />
  ),
});

// Page

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Tabs & Modal - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{TABS_MODAL_STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Dashboard</h1>
          <Tabs current="overview" />
          <div id="confirm-result" role="status"></div>
          <dialog id="modal" closedby="any" aria-labelledby="modal-title">
          </dialog>
        </main>
      </div>
    </body>
  </html>
));

// Server

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  const components = [
    TabOverview,
    TabDetails,
    TabSettings,
    ModalOpen,
    ModalConfirm,
  ];

  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
