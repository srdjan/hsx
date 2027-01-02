// @light-fp adapter -- example app
/**
 * Inline Edit Example
 *
 * One route shows, saves, deletes, and restores a contact. Each answer replaces
 * only that contact, and the focus moves to the next useful control.
 */
import {
  hsxComponent,
  HsxHttpError,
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

type Contact = { readonly name: string; readonly email: string };
type ContactState =
  | { readonly tag: "saved"; readonly key: string; readonly contact: Contact }
  | {
    readonly tag: "editing";
    readonly key: string;
    readonly contact: Contact;
    readonly error?: string;
  }
  | {
    readonly tag: "deleted";
    readonly key: string;
    readonly contact: Contact;
  };

const contacts = new Map<string, Contact>([
  ["1", { name: "Ada Lovelace", email: "ada@example.com" }],
  ["2", { name: "Grace Hopper", email: "grace@example.com" }],
  ["3", { name: "Mary Jackson", email: "mary@example.com" }],
]);
const deleted = new Set<string>();

const contactOf = (key: string): Contact => {
  const contact = contacts.get(key);
  if (!contact) throw new HsxHttpError(404, "Contact not found");
  return contact;
};

const textOf = (form: FormData, name: string): string =>
  String(form.get(name) ?? "").trim();

const save = (key: string, contact: Contact): ContactState => {
  if (contact.name === "") {
    return { tag: "editing", key, contact, error: "Enter a name" };
  }
  contacts.set(key, contact);
  return { tag: "saved", key, contact };
};

/** `moved` puts the focus on the control that replaces the used one. */
const ContactView = (
  { state, moved = false }: {
    readonly state: ContactState;
    readonly moved?: boolean;
  },
) => {
  const { key, contact } = state;
  const target = id(`contact-${key}`);
  const url = ContactItem.bind({ key });
  switch (state.tag) {
    case "saved":
      return (
        <li id={idName(target)} class="card cluster" data-page-contact>
          <div>
            <b>{contact.name}</b>
            <br />
            <small>{contact.email}</small>
          </div>
          <div class="cluster">
            <button
              type="button"
              get={EditContact.bind({ key })}
              target={target}
              swap="outerHTML"
              aria-label={`Edit ${contact.name}`}
              autoFocus={moved}
            >
              Edit
            </button>
            <button
              type="button"
              delete={url}
              target={target}
              swap="outerHTML"
              aria-label={`Delete ${contact.name}`}
            >
              Delete
            </button>
          </div>
        </li>
      );
    case "editing":
      return (
        <li id={idName(target)} class="card">
          <form class="stack" put={url} target={target} swap="outerHTML">
            <div>
              <label for={`name-${key}`}>Name</label>
              <input
                id={`name-${key}`}
                name="name"
                value={contact.name}
                aria-invalid={state.error ? "true" : undefined}
                aria-describedby={state.error ? `error-${key}` : undefined}
                autoFocus
              />
              {state.error
                ? <p id={`error-${key}`} tone="danger">{state.error}</p>
                : null}
            </div>
            <div>
              <label for={`email-${key}`}>Email</label>
              <input
                id={`email-${key}`}
                name="email"
                type="email"
                value={contact.email}
              />
            </div>
            <div class="cluster">
              <button type="submit" variant="primary">Save</button>
              <button
                type="button"
                get={url}
                target={target}
                swap="outerHTML"
              >
                Cancel
              </button>
            </div>
          </form>
        </li>
      );
    case "deleted":
      return (
        <li id={idName(target)} class="card cluster" data-page-contact>
          <span>{contact.name} is deleted</span>
          <button
            type="button"
            post={url}
            target={target}
            swap="outerHTML"
            autoFocus={moved}
          >
            Undo
          </button>
        </li>
      );
  }
};

const ContactItem = hsxComponent("/contacts/:key", {
  methods: ["GET", "PUT", "DELETE", "POST"],
  async handler(req, { key }): Promise<ContactState> {
    const contact = contactOf(key);
    switch (req.method) {
      case "PUT": {
        const form = await req.formData();
        return save(key, {
          name: textOf(form, "name"),
          email: textOf(form, "email"),
        });
      }
      case "DELETE":
        deleted.add(key);
        return { tag: "deleted", key, contact };
      case "POST":
        deleted.delete(key);
        return { tag: "saved", key, contact };
      default:
        return { tag: "saved", key, contact };
    }
  },
  render: (state) => <ContactView state={state} moved />,
});

const EditContact = hsxComponent("/contacts/:key/edit", {
  handler: (_req, { key }): ContactState => ({
    tag: "editing",
    key,
    contact: contactOf(key),
  }),
  render: (state) => <ContactView state={state} />,
});

const STYLES = `
  [data-page-contact] {
    justify-content: space-between;
  }
`;

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Inline Edit</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Contacts</h1>
          <ul role="list" class="stack">
            {[...contacts].map(([key, contact]) => (
              <ContactView
                state={{
                  tag: deleted.has(key) ? "deleted" : "saved",
                  key,
                  contact,
                }}
              />
            ))}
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
    serveComponents([ContactItem, EditContact], req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
