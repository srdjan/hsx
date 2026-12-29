// @light-fp adapter -- example app
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

const POLLING_STYLES = `
  [data-page-progress] {
    inline-size: 100%;
  }
`;

// Simulated live data
let visitors = 1247;
let activeUsers = 89;
let requests = 5678;
let progress = 0;
const activityLog: { user: string; action: string; time: number }[] = [];
const users = ["Alice", "Bob", "Carol", "Dave", "Eva", "Frank"];
const actions = [
  "viewed dashboard",
  "updated profile",
  "created task",
  "completed item",
  "added comment",
];

function randomActivity() {
  return {
    user: users[Math.floor(Math.random() * users.length)],
    action: actions[Math.floor(Math.random() * actions.length)],
    time: Date.now(),
  };
}

function LiveStats() {
  const vChange = Math.floor(Math.random() * 20) - 5;
  const aChange = Math.floor(Math.random() * 10) - 3;
  return (
    <dl class="stats" id="live-stats">
      <div>
        <dt>Visitors</dt>
        <dd>
          <data value={String(visitors)}>{visitors.toLocaleString()}</data>
          <small data-tone={vChange >= 0 ? "success" : "danger"}>
            {vChange >= 0 ? "+" : ""}
            {vChange}
          </small>
        </dd>
      </div>
      <div>
        <dt>Active</dt>
        <dd>
          <data value={String(activeUsers)}>{activeUsers}</data>
          <small data-tone={aChange >= 0 ? "success" : "danger"}>
            {aChange >= 0 ? "+" : ""}
            {aChange}
          </small>
        </dd>
      </div>
      <div>
        <dt>Requests</dt>
        <dd>
          <data value={String(requests)}>{requests.toLocaleString()}</data>
        </dd>
      </div>
    </dl>
  );
}

function ActivityFeed() {
  const recent = activityLog.slice(-5).reverse();
  const timeAgo = (t: number) => {
    const s = Math.floor((Date.now() - t) / 1000);
    return s < 60 ? "just now" : `${Math.floor(s / 60)}m ago`;
  };
  return (
    <ul id="activity-feed" class="stack" role="list">
      {recent.length === 0
        ? (
          <li>
            <small>Waiting for activity...</small>
          </li>
        )
        : recent.map((a) => (
          <li class="cluster">
            <span class="avatar" data-size="sm">{a.user[0]}</span>
            <span>
              <strong>{a.user}</strong> {a.action}
            </span>
            <small>{timeAgo(a.time)}</small>
          </li>
        ))}
    </ul>
  );
}

function ProcessStatus() {
  const done = progress >= 100;
  const statusText = done ? "Complete!" : `Processing... ${progress}%`;
  const trigger = done ? undefined : "every 1s";
  return (
    <div
      id="connection-status"
      class="stack"
      get={Status.bind()}
      trigger={trigger}
      swap="outerHTML"
    >
      <p>
        <span class="badge" data-tone={done ? "success" : "info"}>
          {statusText}
        </span>
      </p>
      <progress
        data-page-progress
        max={100}
        value={progress}
        aria-label="Background process"
      />
    </div>
  );
}

// HSX Components

const Stats = hsxComponent("/stats", {
  methods: ["GET"],
  handler: () => {
    visitors += Math.floor(Math.random() * 10) - 3;
    activeUsers = Math.max(
      50,
      Math.min(150, activeUsers + Math.floor(Math.random() * 6) - 2),
    );
    requests += Math.floor(Math.random() * 50) + 10;
    return {};
  },
  render: () => <LiveStats />,
});

const Feed = hsxComponent("/feed", {
  methods: ["GET"],
  handler: () => {
    if (Math.random() > 0.3) activityLog.push(randomActivity());
    return {};
  },
  render: () => <ActivityFeed />,
});

const Status = hsxComponent("/status", {
  methods: ["GET"],
  handler: () => {
    if (progress < 100) {
      progress = Math.min(100, progress + Math.floor(Math.random() * 15) + 5);
    }
    return {};
  },
  render: () => <ProcessStatus />,
});

// Page

const Page = hsxPage(() => {
  visitors = 1247;
  activeUsers = 89;
  requests = 5678;
  progress = 0;
  activityLog.length = 0;

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Live Polling - HSX Example</title>
        <link rel="stylesheet" href={HSX_STYLES_HREF} />
        <style>{POLLING_STYLES}</style>
      </head>
      <body>
        <div class="shell">
          <main class="center stack">
            <h1>Live Dashboard</h1>
            <p>Data updates automatically via polling</p>
            <div class="grid" style={{ "--gap": "var(--space-4)" }}>
              <section class="card stack" aria-labelledby="stats-title">
                <h2 id="stats-title">Real-time Stats (every 2s)</h2>
                <div
                  get={Stats.bind()}
                  trigger="load, every 2s"
                  swap="innerHTML"
                >
                  <LiveStats />
                </div>
              </section>
              <section class="card stack" aria-labelledby="feed-title">
                <h2 id="feed-title">Activity Feed (every 3s)</h2>
                <div
                  get={Feed.bind()}
                  trigger="load, every 3s"
                  swap="innerHTML"
                >
                  <ActivityFeed />
                </div>
              </section>
            </div>
            <section class="card stack" aria-labelledby="process-title">
              <h2 id="process-title">Background Process (stops at 100%)</h2>
              <ProcessStatus />
            </section>
          </main>
        </div>
      </body>
    </html>
  );
});

// Server

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  const components = [Stats, Feed, Status];
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
