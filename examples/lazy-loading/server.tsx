// @light-fp adapter -- example app
import { hsxComponent, hsxPage } from "@srdjan/hsx";
import { HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";
import { Card, Subtitle, UserList } from "./components.tsx";

// =============================================================================
// Helpers
// =============================================================================

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const LAZY_LOADING_STYLES = `
  :root {
    --primary: #10b981;
    --primary-hover: #059669;
    --primary-subtle: #d1fae5;
    --bg: #f0fdf4;
    --surface: #ffffff;
    --surface-raised: #ecfdf5;
    --border: #a7f3d0;
    --text: #064e3b;
    --text-muted: #047857;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
  }

  .stat {
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-raised);
  }

  .stat-value {
    font-size: var(--text-xl);
    font-weight: 700;
  }

  .stat-label {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }

  .skeleton {
    border-radius: var(--radius-md);
    background: linear-gradient(90deg, var(--surface-raised), color-mix(in oklch, var(--primary) 18%, white), var(--surface-raised));
    background-size: 200% 100%;
    animation: lazy-loading-pulse 1.3s ease-in-out infinite;
  }

  .skeleton-stat {
    min-height: 4.5rem;
  }

  .skeleton-chart {
    min-height: 12rem;
  }

  .skeleton-text {
    min-height: 1rem;
  }

  .chart {
    display: flex;
    align-items: end;
    gap: var(--space-2);
    min-height: 12rem;
    padding-block-start: var(--space-4);
  }

  .bar {
    flex: 1;
    border-radius: var(--radius-sm) var(--radius-sm) 0 0;
    background: linear-gradient(180deg, color-mix(in oklch, var(--primary) 75%, white), var(--primary));
  }

  #user-list {
    list-style: none;
    padding: 0;
    margin: 0;
  }

  .user-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3);
    border: 1px solid color-mix(in oklch, var(--border) 80%, transparent);
    border-radius: var(--radius-md);
    background: color-mix(in oklch, var(--surface) 90%, var(--primary-subtle));
  }

  .avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 2.5rem;
    block-size: 2.5rem;
    border-radius: 9999px;
    background: var(--primary-subtle);
    color: var(--text);
    font-weight: 700;
  }

  .user-name {
    font-weight: 600;
  }

  .user-email,
  .load-more {
    color: var(--text-muted);
  }

  .load-more {
    padding: var(--space-4);
    text-align: center;
  }

  @media (max-width: 640px) {
    .stats {
      grid-template-columns: 1fr;
    }
  }

  @keyframes lazy-loading-pulse {
    from { background-position: 0% 0; }
    to { background-position: 200% 0; }
  }
`;

// =============================================================================
// Components (render-only)
// =============================================================================

function LoadingSkeleton(props: { type: "stats" | "chart" | "text" }) {
  if (props.type === "stats") {
    return (
      <div class="stats">
        <div class="stat">
          <div class="skeleton skeleton-stat" />
        </div>
        <div class="stat">
          <div class="skeleton skeleton-stat" />
        </div>
        <div class="stat">
          <div class="skeleton skeleton-stat" />
        </div>
      </div>
    );
  }
  if (props.type === "chart") return <div class="skeleton skeleton-chart" />;
  return (
    <>
      <div class="skeleton skeleton-text" />
      <div class="skeleton skeleton-text" style={{ width: "40%" }} />
    </>
  );
}

function StatsContent() {
  return (
    <div class="stats">
      <div class="stat">
        <div class="stat-value">1,234</div>
        <div class="stat-label">Users</div>
      </div>
      <div class="stat">
        <div class="stat-value">567</div>
        <div class="stat-label">Active</div>
      </div>
      <div class="stat">
        <div class="stat-value">89%</div>
        <div class="stat-label">Retention</div>
      </div>
    </div>
  );
}

function ChartContent() {
  const heights = [40, 65, 45, 80, 55, 90, 70, 85, 60, 95, 75, 88];
  return (
    <div class="chart">
      {heights.map((h, index) => (
        <div key={index} class="bar" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

function UserItem(props: { key?: string; name: string; email: string }) {
  const initials = props.name.split(" ").map((n) => n[0]).join("");
  return (
    <li>
      <div class="user-row">
        <div class="avatar">{initials}</div>
        <div class="user-info">
          <div class="user-name">{props.name}</div>
          <div class="user-email">{props.email}</div>
        </div>
      </div>
    </li>
  );
}

function LoadMoreTrigger(props: { page: number }) {
  return (
    <div
      class="load-more"
      get={LoadMore.bind()}
      vals={{ page: props.page }}
      trigger="revealed"
      swap="outerHTML"
    >
      Loading more users...
    </div>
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
      <h2>Statistics</h2>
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
      <h2>Activity</h2>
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
      <link rel="stylesheet" href={HSX_STYLES_PATH} />
      <style>{LAZY_LOADING_STYLES}</style>
    </head>
    <body>
      <main data-layout="container stack" data-gap="6">
        <h1>Dashboard</h1>
        <Subtitle>Content loads lazily as it appears in viewport</Subtitle>
        <Card get={Stats.bind()} trigger="load" swap="innerHTML">
          <h2>Statistics</h2>
          <LoadingSkeleton type="stats" />
        </Card>
        <Card get={Chart.bind()} trigger="load" swap="innerHTML">
          <h2>Activity</h2>
          <LoadingSkeleton type="chart" />
        </Card>
        <Card>
          <h2>Team Members</h2>
          <UserList>
            <UserItem name="Alice Johnson" email="alice@example.com" />
            <UserItem name="Bob Smith" email="bob@example.com" />
            <UserItem name="Carol Williams" email="carol@example.com" />
            <LoadMoreTrigger page={2} />
          </UserList>
        </Card>
      </main>
    </body>
  </html>
));

// =============================================================================
// Server
// =============================================================================

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  const components = [Stats, Chart, LoadMore];
  for (const component of components) {
    const method = req.method as typeof component.methods[number];
    if (component.match(pathname) && component.methods.includes(method)) {
      return component.handle(req);
    }
  }

  if (pathname === "/static/htmx.js") {
    try {
      const js = await Deno.readTextFile(
        new URL("../../vendor/htmx/htmx.js", import.meta.url),
      );
      return new Response(js, {
        headers: { "content-type": "text/javascript; charset=utf-8" },
      });
    } catch {
      return new Response("// htmx.js not found", {
        status: 500,
        headers: { "content-type": "text/javascript" },
      });
    }
  }

  if (pathname === HSX_STYLES_PATH) {
    return new Response(hsxStyles, {
      headers: { "content-type": "text/css; charset=utf-8" },
    });
  }

  return new Response("Not found", { status: 404 });
});
