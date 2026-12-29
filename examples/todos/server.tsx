// @light-fp adapter -- example app
/**
 * Todos Example
 *
 * Demonstrates hsxComponent pattern with hsxPage for the main layout.
 * Components are defined in components.tsx.
 */
import { hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import {
  TodoApp,
  TodoClear,
  TodoDelete,
  TodoList,
  todos,
  TodoToggle,
} from "./components.tsx";

// =============================================================================
// Page
// =============================================================================

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Todos - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>
        {`
        [data-page-todos] {
          --control-radius: 7px;
          --control-height: 44px;
          --touch: 0px;
          display: flex;
          min-block-size: 100dvb;
          padding: min(3vi, 1rem) clamp(8px, 3vi, 24px);
          font-family: "Helvetica Neue", Arial, sans-serif;
          background-image: radial-gradient(var(--tint-border-primary-light-1) .9px, transparent .95px);
          background-size: 16px 16px;
          background-position: center;
        }
        @layer alloy.tokens {
          :root {
            --tint-border-primary-light-1: #c7d5e8;
            --color-primary-1: #204fc2;
            --color-primary-2: #1844af;
            --color-primary-3: #103991;
            --color-bg-base: #eff4fb;
            --color-bg-raised: #fffefa;
            --color-text-primary: #112c4e;
            --color-text-secondary: #45596d;
            --color-text-muted: #627183;
            --color-border-subtle: #bac4ce;
            --color-border-default: #dce1e5;
            --color-border-strong: #8796a5;
            --color-focus-ring: var(--color-primary-1);
            --field-bg: white;
            --tint-primary-light-1: #e6edff;
            --ink-primary-dark-1: #184cb4;
            --tint-primary-light-2: #dce7ff;
            --tint-primary-light-3: #cfdeff;
          }
        }
        [data-page-todos] [aria-pressed=true] {
          --color-primary-1: var(--tint-primary-light-1);
          --color-on-primary: var(--ink-primary-dark-1);
          --color-primary-2: var(--tint-primary-light-2);
          --color-primary-3: var(--tint-primary-light-3);
        }
        [data-page-todos] main {
          margin: auto;
          inline-size: min(100%, 42.75rem);
          padding: 32px clamp(12px, 5vi, 36px) 24px;
          border-radius: 10px;
          box-shadow: 0 10px 26px -12px #13396238, 0 3px 6px -4px #1339621a;
        }
        [data-page-todos] h1 {
          font: italic 2.875rem/1 "Times New Roman", Times, serif;
          letter-spacing: -.04em;
          margin-block-end: 19px;
        }
        #todo-app { padding: 0; border: none; gap: 0; }
        [data-page-add] {
          --control-height: 48px;
          --field-inline: 15px;
          --field-border-focus: var(--color-primary-1);
          margin-block-end: 12px;
        }
        [data-page-add] input { flex: 1; min-inline-size: 0; }
        @media (prefers-contrast: no-preference) and (forced-colors: none) {
          [data-page-add] input:placeholder-shown:not(:hover, :focus, :user-invalid) {
            border-color: var(--color-border-strong);
            border-color: light-dark(#abb7c3, var(--color-border-strong));
          }
        }
        [data-page-add] input::placeholder {
          color: var(--color-text-muted);
          color: light-dark(#637386, var(--color-text-muted));
        }
        [data-page-add] button { padding-inline: 21px; font-weight: 500; }
        [data-page-add] button::before {
          inline-size: 18px;
          margin-inline-end: 7px;
          background: currentColor;
          mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 5v14M5 12h14' stroke='black' stroke-width='1.8' stroke-linecap='round'/%3E%3C/svg%3E") center/18px no-repeat;
        }
        #todo-list { gap: 0; }
        [data-page-row] { justify-content: space-between; line-height: 1.5; }
        footer[data-page-row], [data-page-row] button { font-size: .875rem; }
        [data-page-row] button {
          padding-inline: 0;
          font-weight: 400;
          border: 0;
          min-block-size: 44px;
        }
        footer[data-page-row] {
          margin-block-start: 16px;
          --color-text-primary: var(--color-text-secondary);
          color: var(--color-text-primary);
        }
        li[data-page-row] {
          flex-wrap: nowrap;
          min-block-size: 57px;
          font-size: 1.0625rem;
          letter-spacing: -.012em;
          border-block-end: 1px solid var(--color-border-default);
        }
        li[data-page-row] button { justify-content: end; letter-spacing: inherit; }
        li[data-page-row] button, [data-page-row] s { color: var(--color-text-muted); }
        [data-page-row] s { color: light-dark(#647488, var(--color-text-muted)); }
        [data-page-row] label {
          flex: 1;
          min-block-size: 44px;
          overflow-wrap: anywhere;
        }
        [data-page-row] input {
          --field-bg: transparent;
          --check-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 12l4.5 4.5L19 7' fill='none' stroke='black' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
          inline-size: 22px;
          block-size: 22px;
          margin-inline-end: 14px;
          border-radius: 50%;
        }
        [data-page-row] input::before { mask-size: 1rem; }
        #todo-filters { gap: 2px; }
        #todo-filters button { padding-inline: 12px; border-radius: 6px; }
        #todo-filters [aria-pressed=true] { font-weight: 500; }
        @media (any-pointer: coarse) {
          [data-page-row] button { min-inline-size: 44px; }
        }
        @media (max-width: 36rem) {
          [data-page-todos] main { padding-block: 16px; }
          [data-page-todos] h1 { font-size: 2rem; margin-block-end: 12px; }
          [data-page-add] { --field-inline: 8px; gap: 8px; }
          [data-page-add] button { padding-inline: 10px; }
          [data-page-add] button::before { display: none; }
          li[data-page-row] { font-size: 1rem; }
          [data-page-row] input { margin-inline-end: 8px; }
          footer[data-page-row] { display: grid; grid-template-columns: auto auto; gap: 0; }
          #todo-filters { grid-area: 1 / 1 / 2 / -1; justify-content: center; }
          #todo-filters button { padding-inline: 8px; }
        }
        @media (max-width: 20rem) {
          [data-page-add] { display: grid; }
        }
      `}
      </style>
    </head>
    <body data-page-todos>
      <main class="card">
        <h1>todos</h1>
        <TodoApp items={todos} filter="all" typing />
      </main>
    </body>
  </html>
));

// =============================================================================
// Server
// =============================================================================

const components = [TodoList, TodoToggle, TodoDelete, TodoClear];

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") {
    return new Response(null, { status: 204 });
  }

  if (pathname === "/") {
    return Page.render();
  }

  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
