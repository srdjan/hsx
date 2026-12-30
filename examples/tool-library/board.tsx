// @light-fp adapter -- example app
/**
 * The shadow board of the tool library. Each tool has its place on the board. A
 * tool that is out leaves only its painted shadow.
 */
import type { Renderable } from "@srdjan/hsx";

export type Tool = {
  readonly id: string;
  readonly name: string;
  /** Two paths in a square of 64 units: the metal, and the painted part. */
  readonly metal: string;
  readonly paint: string;
};

export const TOOLS: readonly Tool[] = [
  {
    id: "ladder",
    name: "Ladder",
    metal:
      "M21 11h22v4H21zM21 21h22v4H21zM21 31h22v4H21zM21 41h22v4H21zM21 51h22v4H21z",
    paint: "M16 3h6v58h-6zM42 3h6v58h-6z",
  },
  {
    id: "drill",
    name: "Drill",
    metal:
      "M46 15l6 2v8l-6 2zM52 20h10v2H52zM6 50h22a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM27 32h6l-3 7h-5z",
    paint:
      "M10 10h32a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H26l-3 18H9l3-18h-2a6 6 0 0 1-6-6V16a6 6 0 0 1 6-6z",
  },
  {
    id: "hand-saw",
    name: "Hand saw",
    metal: "M20 21L62 32v8l-3 3" + "-3-3-3 3".repeat(6) + "-3-3H20z",
    paint: "M7 19h15v26H9C4 42 2 37 2 32s1-10 5-13zM10 26c-2 4-2 8 0 12h6V26z",
  },
  {
    id: "hammer",
    name: "Hammer",
    metal: "M10 6h5v3h21c8 0 14 3 18 10-6-4-12-4-17-3v6H26v-5H15v3h-5z",
    paint: "M27 22h9l1 36a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3z",
  },
  {
    id: "spirit-level",
    name: "Spirit level",
    metal:
      "M27 10h10v8H27zM29 26h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM27 46h10v8H27z",
    paint:
      "M25 2h14a2 2 0 0 1 2 2v56a2 2 0 0 1-2 2H25a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z",
  },
  {
    id: "wrench",
    name: "Wrench",
    metal:
      "M26 3a11 11 0 1 0 12 0v9l-3 4h-6l-3-4zM28 22h8v5h-8zM28 40h8v3h-8zM32 42a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM32 47a5 5 0 1 1 0 10 5 5 0 0 1 0-10z",
    paint: "M28 26h8v15h-8z",
  },
  {
    id: "spade",
    name: "Spade",
    metal: "M30 14h4v22h-4zM20 34h24v11c0 8-7 14-12 17-5-3-12-9-12-17z",
    paint: "M23 2h18l-4 14H27zM28 6l2 6h4l2-6z",
  },
  {
    id: "paint-roller",
    name: "Paint roller",
    metal: "M49 11h9v18H34v9h-4V25h24V15h-5z",
    paint:
      "M9 4h38a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM30 36h4a2 2 0 0 1 2 2v22a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V38a2 2 0 0 1 2-2z",
  },
];

export const Drawing = ({ tool }: { readonly tool: Tool }) => (
  <svg viewBox="0 0 64 64" aria-hidden="true" data-page-tool>
    <path d={tool.paint} />
    <path d={tool.metal} data-page-metal />
  </svg>
);

/** The board, with one place for each tool. */
export const Board = (
  { title, place }: {
    readonly title: string;
    readonly place: (tool: Tool) => Renderable;
  },
) => (
  <section data-page-board data-theme="dark">
    <h1>{title}</h1>
    <ul role="list">
      {TOOLS.map((tool) => <li key={tool.id}>{place(tool)}</li>)}
    </ul>
  </section>
);

export const BOARD_STYLES = `
  :root {
    --brand: light-dark(#0b5a6e, #7fcadb);
    --font-family-heading: "DIN Alternate", Bahnschrift, "Roboto Condensed", "Arial Narrow", sans-serif;
    --board: oklch(35% .05 222);
    --board-hole: oklch(25% .04 222);
    --metal: oklch(91% .012 222);
    --paint: oklch(81% .16 78);
  }
  [data-page-board], [data-page-peg] {
    border-radius: var(--surface-radius);
    background: radial-gradient(circle, var(--board-hole) 2.5px, transparent 3px) center / 24px 24px var(--board);
    box-shadow: inset 0 1px rgb(255 255 255 / .16);
  }
  [data-page-board] {
    padding: clamp(var(--space-3), 4vi, var(--space-7));
  }
  /* The text covers the holes behind it. */
  [data-page-board] h1, [data-page-label] {
    inline-size: fit-content;
    background: var(--board);
    box-shadow: 0 0 6px 6px var(--board);
  }
  [data-page-board] h1 {
    margin: var(--space-1) var(--space-1) var(--space-5);
    line-height: 1;
  }
  [data-page-board] ul {
    display: grid;
    /* Four columns, or fewer when the text is large. */
    grid-template-columns: repeat(auto-fit, minmax(max(3.5rem, 22%), 1fr));
    gap: var(--space-3) var(--space-1);
  }
  [data-page-tool] {
    inline-size: 100%;
    block-size: clamp(3.5rem, 15vi, 7.5rem);
    fill: var(--paint);
    fill-rule: evenodd;
    filter: drop-shadow(0 5px 3px rgb(0 0 0 / .45));
    transform-origin: top;
    transition: transform var(--duration-2);
  }
  [data-page-metal] { fill: var(--metal); }
  [data-page-place] {
    display: grid;
    align-content: start;
    justify-items: center;
    gap: var(--space-3);
    inline-size: 100%;
    block-size: 100%;
    padding: var(--space-2) 0;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--color-text-primary);
    text-align: center;
    white-space: normal;
  }
  /* The kit gives a button an empty first line. */
  [data-page-place]::before { content: none; }
  [data-page-label] {
    display: grid;
    font-size: var(--font-size-body-3);
    line-height: var(--line-height-body-3);
  }
  [data-page-label] small {
    color: var(--paint);
    font-size: inherit;
  }
  [data-page-place="out"] small { color: var(--color-text-secondary); }
  [data-page-place="out"] [data-page-tool] {
    --paint: var(--board-hole);
    --metal: var(--board-hole);
    filter: none;
    stroke: oklch(55% .05 222);
  }
  button[data-page-place]:hover { background: rgb(255 255 255 / .08); }
  @media (min-width: 640px) {
    [data-page-label] {
      font-size: var(--font-size-body-2);
      line-height: var(--line-height-body-2);
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    button[data-page-place]:hover [data-page-tool] { transform: rotate(-3deg); }
    button[data-page-place][autofocus] [data-page-tool] { animation: page-hang .7s ease-out; }
    @keyframes page-hang {
      0% { transform: rotate(9deg); }
      40% { transform: rotate(-6deg); }
      70% { transform: rotate(3deg); }
    }
  }
  @media (forced-colors: active) {
    :root { --metal: CanvasText; --paint: CanvasText; }
  }
  [data-page-peg] { padding: var(--space-3); }
  [data-page-chip] {
    display: inline-flex;
    vertical-align: middle;
    align-items: center;
    gap: var(--space-2);
  }
  [data-page-chip] [data-page-tool] {
    box-sizing: border-box;
    flex: none;
    inline-size: 2rem;
    block-size: 2rem;
    padding: 4px;
    border-radius: 8px;
    background: var(--board);
    filter: none;
  }
`;
