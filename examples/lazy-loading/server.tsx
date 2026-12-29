// @light-fp adapter -- example app
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// =============================================================================
// Helpers
// =============================================================================

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const LAZY_LOADING_STYLES = `
  [data-page-chart] {
    display: flex;
    align-items: end;
    gap: var(--space-2);
    block-size: 12rem;
  }

  [data-page-chart] > div {
    flex: 1;
    block-size: var(--bar);
    border-radius: var(--radius-4) var(--radius-4) 0 0;
    background: var(--color-primary-1);
  }
`;

// =============================================================================
// Components (render-only)
// =============================================================================

function StatsContent() {
  return (
    <dl class="stats">
      <div>
        <dt>Users</dt>
        <dd>
          <data value="1234">1,234</data>
        </dd>
      </div>
      <div>
        <dt>Active</dt>
        <dd>
          <data value="567">567</data>
        </dd>
      </div>
      <div>
        <dt>Retention</dt>
        <dd>
          <data value="89">89%</data>
        </dd>
      </div>
    </dl>
  );
}

function ChartContent() {
  const heights = [40, 65, 45, 80, 55, 90, 70, 85, 60, 95, 75, 88];
  return (
    <div data-page-chart>
      {heights.map((h, index) => (
        <div key={index} style={{ "--bar": `${h}%` }} />
      ))}
    </div>
  );
}

function UserItem(props: { key?: string; name: string; email: string }) {
  const initials = props.name.split(" ").map((n) => n[0]).join("");
  return (
    <li class="cluster">
      <span class="avatar">{initials}</span>
      <div>
        <strong>{props.name}</strong>
        <br />
        <small>{props.email}</small>
      </div>
    </li>
  );
}

function LoadMoreTrigger(props: { page: number }) {
  return (
    <li
      get={LoadMore.bind()}
      vals={{ page: props.page }}
      trigger="revealed"
      swap="outerHTML"
    >
      <small>Loading more users...</small>
    </li>
  );
}

// =============================================================================
// Data
// =============================================================================

const allUsers = [
  { name: "David Brown", email: "david@example.com" },
  { name: "Eva Martinez", email: "eva@example.com" },
  { name: "Frank Lee", email: "frank@example.com" },
  { name: "Grace Chen", email: "grace@example.com" },
  { name: "Henry Wilson", email: "henry@example.com" },
  { name: "Ivy Taylor", email: "ivy@example.com" },
  { name: "Jack Anderson", email: "jack@example.com" },
  { name: "Kate Thomas", email: "kate@example.com" },
];

// =============================================================================
// HSX Components
// =============================================================================

const Stats = hsxComponent("/content/stats", {
  methods: ["GET"],
  async handler() {
    await delay(800);
    return {};
  },
  render: () => (
    <>
      <h2 id="stats-title">Statistics</h2>
      <StatsContent />
    </>
  ),
});

const Chart = hsxComponent("/content/chart", {
  methods: ["GET"],
  async handler() {
    await delay(1200);
    return {};
  },
  render: () => (
    <>
      <h2 id="chart-title">Activity</h2>
      <ChartContent />
    </>
  ),
});

const LoadMore = hsxComponent("/content/more", {
  methods: ["GET"],
  async handler(req) {
    await delay(500);
    const url = new URL(req.url);
    const page = parseInt(url.searchParams.get("page") ?? "2", 10);
    const start = (page - 2) * 3;
    const users = allUsers.slice(start, start + 3);
    const hasMore = start + 3 < allUsers.length;
    return { users, nextPage: hasMore ? page + 1 : null };
  },
  render: ({ users, nextPage }) => (
    <>
      {users.map((u) => (
        <UserItem key={u.email} name={u.name} email={u.email} />
      ))}
      {nextPage && <LoadMoreTrigger page={nextPage} />}
    </>
  ),
});

// =============================================================================
// Page
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Lazy Loading - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{LAZY_LOADING_STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Dashboard</h1>
          <p>Content loads lazily as it appears in viewport</p>
          <section
            class="card stack"
            aria-labelledby="stats-title"
            get={Stats.bind()}
            trigger="load"
            swap="innerHTML"
          >
            <h2 id="stats-title">Statistics</h2>
            <dl class="stats" aria-busy="true" inert>
              {["Users", "Active", "Retention"].map((label) => (
                <div>
                  <dt>{label}</dt>
                  <dd>
                    <data>000</data>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section
            class="card stack"
            aria-labelledby="chart-title"
            get={Chart.bind()}
            trigger="load"
            swap="innerHTML"
          >
            <h2 id="chart-title">Activity</h2>
            <div data-page-chart data-skeleton="whole" aria-busy="true" inert />
          </section>
          <section class="card stack" aria-labelledby="team-title">
            <h2 id="team-title">Team Members</h2>
            <ul id="user-list" class="stack" role="list">
              <UserItem name="Alice Johnson" email="alice@example.com" />
              <UserItem name="Bob Smith" email="bob@example.com" />
              <UserItem name="Carol Williams" email="carol@example.com" />
              <LoadMoreTrigger page={2} />
            </ul>
          </section>
        </main>
      </div>
    </body>
  </html>
));

// =============================================================================
// Server
// =============================================================================

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  const components = [Stats, Chart, LoadMore];
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
