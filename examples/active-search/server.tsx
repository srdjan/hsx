// @light-fp adapter -- example app
/**
 * Active Search Example
 *
 * Demonstrates HSX features:
 * - `get` attribute for AJAX requests
 * - `trigger` with two events and a delay
 * - `target` with branded IDs
 * - `swap` strategies
 * - `vals` for passing additional data
 * - CSS indicator class for loading states
 */
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { id } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";

// =============================================================================
// Sample Data
// =============================================================================

type Contact = { id: number; name: string; email: string; company: string };

const ids = {
  results: id("search-results"),
};

const contacts: Contact[] = [
  {
    id: 1,
    name: "Alice Johnson",
    email: "alice@example.com",
    company: "Acme Corp",
  },
  { id: 2, name: "Bob Smith", email: "bob@example.com", company: "Tech Inc" },
  {
    id: 3,
    name: "Carol Williams",
    email: "carol@example.com",
    company: "Acme Corp",
  },
  {
    id: 4,
    name: "David Brown",
    email: "david@example.com",
    company: "Startup LLC",
  },
  {
    id: 5,
    name: "Eva Martinez",
    email: "eva@example.com",
    company: "Tech Inc",
  },
  { id: 6, name: "Frank Lee", email: "frank@example.com", company: "Big Corp" },
  {
    id: 7,
    name: "Grace Chen",
    email: "grace@example.com",
    company: "Startup LLC",
  },
  {
    id: 8,
    name: "Henry Wilson",
    email: "henry@example.com",
    company: "Big Corp",
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ACTIVE_SEARCH_STYLES = `
  [data-page-indicator] {
    visibility: hidden;
  }
  search:has(.htmx-request) ~ [data-page-indicator] {
    visibility: visible;
  }
`;

// =============================================================================
// Components
// =============================================================================

function SearchResults(props: { contacts: Contact[]; query: string }) {
  const { contacts, query } = props;

  if (contacts.length === 0) {
    return <p>No contacts found for "{query}"</p>;
  }

  // Highlight matching text
  const highlight = (text: string) => {
    if (!query) return text;
    const regex = new RegExp(`(${escapeRegExp(query)})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, index) =>
      part.toLowerCase() === query.toLowerCase()
        ? <mark key={`${part}-${index}`}>{part}</mark>
        : part
    );
  };

  return (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Email</th>
          <th>Company</th>
        </tr>
      </thead>
      <tbody>
        {contacts.map((c) => (
          <tr key={c.id}>
            <td>{highlight(c.name)}</td>
            <td>{highlight(c.email)}</td>
            <td>{highlight(c.company)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function searchContacts(query: string): Contact[] {
  if (!query) return contacts;
  const q = query.toLowerCase();
  return contacts.filter((c) =>
    c.name.toLowerCase().includes(q) ||
    c.email.toLowerCase().includes(q) ||
    c.company.toLowerCase().includes(q)
  );
}

const countLabel = ({ length }: Contact[]) =>
  length === 1 ? "1 contact" : `${length} contacts`;

const Search = hsxComponent("/search", {
  methods: ["GET"],
  async handler(req) {
    const url = new URL(req.url);
    const q = url.searchParams.get("q") ?? "";
    // small artificial delay for demo smoothness
    if (q) await new Promise((r) => setTimeout(r, 200));
    return { contacts: searchContacts(q), query: q };
  },
  render: ({ contacts, query }) => (
    <>
      <SearchResults contacts={contacts} query={query} />
      <span id="search-count" swapOob="innerHTML">{countLabel(contacts)}</span>
    </>
  ),
  native: (found): Response => Page.render(found),
});

type Found = { readonly contacts: Contact[]; readonly query: string };

const Page = hsxPage((
  { contacts, query, typing = true }: Found & { readonly typing?: boolean },
) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Active Search - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{ACTIVE_SEARCH_STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Contact Search</h1>
          <div class="card stack">
            <div>
              <search>
                <form
                  get={Search.bind()}
                  trigger="input delay:300ms, submit"
                  target={ids.results}
                  swap="innerHTML"
                >
                  <input
                    type="search"
                    name="q"
                    aria-label="Search contacts"
                    placeholder="Search contacts..."
                    value={query}
                    autofocus={typing}
                  />
                </form>
              </search>
              <small id="search-count" role="status">
                {countLabel(contacts)}
              </small>{" "}
              <small data-page-indicator>Searching...</small>
            </div>
            <div
              id="search-results"
              role="region"
              aria-label="Contacts"
              tabIndex={0}
            >
              <SearchResults contacts={contacts} query={query} />
            </div>
          </div>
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
  if (url.pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }
  if (url.pathname === "/") {
    // A frame of another site, such as the gallery, cannot take the focus.
    const typing = req.headers.get("sec-fetch-dest") !== "iframe";
    return Page.render({ contacts, query: "", typing });
  }

  const components = [Search];
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
