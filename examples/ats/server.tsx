// @light-fp adapter -- example app
/**
 * ATS (Applicant Tracking System) Example
 *
 * Demonstrates Light DOM web components with HSX: a background check widget
 * rendered as `<hsx-bgcheck>` custom element, styled entirely by host CSS.
 * HTMX handles all interactivity - polling, form submission, panel loading.
 */

import {
  hsxComponent,
  hsxPage,
  id,
  idName,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import {
  bgcheckWidget,
  getCheckResult,
  initiateCheck,
  setCandidateLookup,
} from "./bgcheck-widget.tsx";

// =============================================================================
// Data Model
// =============================================================================

type CandidateStatus =
  | "applied"
  | "screening"
  | "interview"
  | "offer"
  | "hired"
  | "rejected";

type Candidate = {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly role: string;
  status: CandidateStatus;
  readonly appliedAt: string;
};

const candidates: Candidate[] = [
  {
    id: 1,
    name: "Alice Johnson",
    email: "alice@example.com",
    role: "Senior Engineer",
    status: "screening",
    appliedAt: "2026-02-01",
  },
  {
    id: 2,
    name: "Bob Chen",
    email: "bob@example.com",
    role: "Product Manager",
    status: "interview",
    appliedAt: "2026-02-03",
  },
  {
    id: 3,
    name: "Carol Davis",
    email: "carol@example.com",
    role: "Designer",
    status: "applied",
    appliedAt: "2026-02-10",
  },
  {
    id: 4,
    name: "Dave Wilson",
    email: "dave@example.com",
    role: "Backend Engineer",
    status: "offer",
    appliedAt: "2026-01-25",
  },
  {
    id: 5,
    name: "Eva Martinez",
    email: "eva@example.com",
    role: "Data Scientist",
    status: "screening",
    appliedAt: "2026-02-08",
  },
];

function findCandidate(idVal: number): Candidate | undefined {
  return candidates.find((c) => c.id === idVal);
}

// Wire candidate lookup into the widget module
setCandidateLookup((idVal) => findCandidate(idVal)?.name);

// =============================================================================
// Branded IDs
// =============================================================================

const ids = {
  candidateList: id("candidate-list"),
  candidateDetail: id("candidate-detail"),
};

// =============================================================================
// Status Helpers
// =============================================================================

const STATUS_LABELS: Record<CandidateStatus, string> = {
  applied: "Applied",
  screening: "Screening",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
};

const STATUS_TONES: Record<CandidateStatus, string> = {
  applied: "info",
  screening: "neutral",
  interview: "accent",
  offer: "success",
  hired: "success",
  rejected: "danger",
};

const PIPELINE_STEPS: CandidateStatus[] = [
  "applied",
  "screening",
  "interview",
  "offer",
  "hired",
];

// =============================================================================
// Background Check Widget SSR Wrapper
// =============================================================================

function StatusBadge({ status }: { status: CandidateStatus }) {
  return (
    <span class="badge" data-tone={STATUS_TONES[status]}>
      {STATUS_LABELS[status]}
    </span>
  );
}

/**
 * Render the bgcheck widget inside its custom element tag.
 * When a check is in progress, the wrapper carries HTMX polling attributes
 * so the entire `<hsx-bgcheck>` element refreshes every 3s.
 */
function BgCheckElement({ candidateId }: { candidateId: number }) {
  const result = getCheckResult(candidateId);
  const name = findCandidate(candidateId)?.name ?? "Unknown";

  const validationResult = bgcheckWidget.props.validate({
    candidateId,
    candidateName: name,
    status: result.status,
    requestedAt: result.requestedAt,
    completedAt: result.completedAt,
    details: result.details,
  });

  if (!validationResult.ok) {
    return (
      <hsx-bgcheck>
        <p>Error loading background check.</p>
      </hsx-bgcheck>
    );
  }

  const content = bgcheckWidget.render(validationResult.value);
  const isPolling = result.status === "pending" ||
    result.status === "in_progress";

  if (isPolling) {
    return (
      <hsx-bgcheck
        get={`/bgcheck/${candidateId}`}
        trigger="every 3s"
        swap="outerHTML"
      >
        {content}
      </hsx-bgcheck>
    );
  }

  return <hsx-bgcheck>{content}</hsx-bgcheck>;
}

// =============================================================================
// HSX Components (Routes)
// =============================================================================

const CandidateList = hsxComponent("/candidates", {
  methods: ["GET"],
  handler: () => ({ candidates }),
  render: ({ candidates: items }) => (
    <ul id={idName(ids.candidateList)} role="list">
      {items.map((c) => (
        <li>
          <button
            type="button"
            data-variant="ghost"
            data-page-candidate
            get={`/candidates/${c.id}`}
            target={ids.candidateDetail}
            swap="innerHTML"
          >
            <strong>{c.name}</strong>
            <small>{c.role}</small>
            <StatusBadge status={c.status} />
          </button>
        </li>
      ))}
    </ul>
  ),
});

const CandidateDetail = hsxComponent("/candidates/:id", {
  methods: ["GET"],
  handler: (_req, params) => {
    const candidate = findCandidate(Number(params.id));
    if (!candidate) throw new Error("Candidate not found");
    return { candidate };
  },
  render: ({ candidate }) => (
    <div class="stack">
      <div class="cluster">
        <h2>{candidate.name}</h2>
        <StatusBadge status={candidate.status} />
      </div>

      <dl class="card" data-page-facts>
        <dt>Email</dt>
        <dd>{candidate.email}</dd>
        <dt>Role</dt>
        <dd>{candidate.role}</dd>
        <dt>Applied</dt>
        <dd>
          <time datetime={candidate.appliedAt}>{candidate.appliedAt}</time>
        </dd>
      </dl>

      <section class="card" aria-labelledby="pipeline-title">
        <h3 id="pipeline-title">Pipeline</h3>
        <div class="cluster" style="--gap: var(--space-2)">
          {PIPELINE_STEPS.map((step) => (
            <button
              type="button"
              data-size="sm"
              data-variant={step === candidate.status ? "primary" : "secondary"}
              aria-pressed={step === candidate.status ? "true" : "false"}
              post={`/candidates/${candidate.id}/status`}
              vals={{ status: step }}
              target={ids.candidateDetail}
              swap="innerHTML"
            >
              {STATUS_LABELS[step]}
            </button>
          ))}
          <button
            type="button"
            data-size="sm"
            data-variant={candidate.status === "rejected"
              ? "danger"
              : "secondary"}
            aria-pressed={candidate.status === "rejected" ? "true" : "false"}
            post={`/candidates/${candidate.id}/status`}
            vals={{ status: "rejected" }}
            target={ids.candidateDetail}
            swap="innerHTML"
          >
            Reject
          </button>
        </div>
      </section>

      <section class="card" aria-labelledby="bgcheck-title">
        <h3 id="bgcheck-title">Background Check</h3>
        <BgCheckElement candidateId={candidate.id} />
      </section>
    </div>
  ),
});

const CandidateStatusUpdate = hsxComponent("/candidates/:id/status", {
  methods: ["POST"],
  handler: async (req, params) => {
    const form = await req.formData();
    const newStatus = form.get("status") as CandidateStatus;
    const candidate = findCandidate(Number(params.id));
    if (!candidate) throw new Error("Candidate not found");
    candidate.status = newStatus;
    return { candidate };
  },
  render: ({ candidate }) => (
    <CandidateDetail.Component candidate={candidate} />
  ),
});

const BgCheckRoute = hsxComponent("/bgcheck/:candidateId", {
  methods: ["GET"],
  handler: (_req, params) => {
    const candidateId = Number(params.candidateId);
    const candidate = findCandidate(candidateId);
    if (!candidate) throw new Error("Candidate not found");
    return { candidateId };
  },
  render: ({ candidateId }) => <BgCheckElement candidateId={candidateId} />,
});

const BgCheckInitiate = hsxComponent("/bgcheck/:candidateId/initiate", {
  methods: ["POST"],
  handler: (_req, params) => {
    const candidateId = Number(params.candidateId);
    const candidate = findCandidate(candidateId);
    if (!candidate) throw new Error("Candidate not found");
    initiateCheck(candidateId);
    return { candidateId };
  },
  render: ({ candidateId }) => <BgCheckElement candidateId={candidateId} />,
});

// =============================================================================
// Page
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>ATS - Applicant Tracking System</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>
        {`
        [data-page-ats] {
          display: grid;
          grid-template-columns: 20rem minmax(0, 1fr);
          align-items: start;
          gap: var(--space-6);
        }
        [data-page-candidate] {
          flex-direction: column;
          align-items: start;
          gap: var(--space-1);
          inline-size: 100%;
          block-size: auto;
          padding-block: var(--space-3);
        }
        [data-page-candidate]::before {
          content: none;
        }
        [data-page-facts] {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          gap: var(--space-2) var(--space-4);
        }
        [data-page-facts] dt {
          color: var(--color-text-muted);
        }
        [data-page-facts] dd {
          overflow-wrap: anywhere;
        }
        @media (width < 769px) {
          [data-page-ats] {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}
      </style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack">
          <h1>Candidates</h1>
          <div data-page-ats>
            <div class="card">
              <CandidateList.Component candidates={candidates} />
            </div>
            <section
              id={idName(ids.candidateDetail)}
              aria-label="Selected candidate"
            >
              <p>Select a candidate to view details</p>
            </section>
          </div>
        </main>
      </div>
    </body>
  </html>
));

// =============================================================================
// Server
// =============================================================================

const components = [
  CandidateList,
  CandidateDetail,
  CandidateStatusUpdate,
  BgCheckRoute,
  BgCheckInitiate,
];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
