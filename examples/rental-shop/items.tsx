// @light-fp adapter -- example app
/** The items of the rental shop, their drawings, and the styles of its pages. */
import type { Renderable } from "@srdjan/hsx";

export const KINDS = ["Bike", "Kayak", "Tent"] as const;

export type Item = {
  readonly id: number;
  readonly name: string;
  readonly kind: typeof KINDS[number];
  /** The price of one day. */
  readonly cents: number;
  readonly art: Renderable;
};

// The drawings. Each one fills a box of 200 by 132 units.
const INK = "#23272f";

const Wheel = ({ x, r }: { readonly x: number; readonly r: number }) => (
  <g stroke={INK} stroke-linecap="butt">
    <circle cx={x} cy={116 - r} r={r} stroke-width={5} />
    {/* The spokes are the dashes of a wide line. */}
    <circle
      cx={x}
      cy={116 - r}
      r={r / 2}
      stroke-width={r}
      stroke-dasharray={`1 ${Math.PI * r / 12 - 1}`}
      stroke-opacity={.3}
    />
  </g>
);

const Bike = (
  { color, frame, bars, back = 30, front = [150, back], box }: {
    readonly color: string;
    readonly frame: string;
    readonly bars: string;
    readonly back?: number;
    readonly front?: readonly [x: number, r: number];
    readonly box?: string;
  },
) => (
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <Wheel x={50} r={back} />
    <Wheel x={front[0]} r={front[1]} />
    <path d={frame} stroke={color} stroke-width={6.5} />
    {box && <path d={box} fill={color} />}
    <g stroke={INK} stroke-width={5}>
      <path d="M66 45Q80 41 94 46M79 50V45" />
      <path d={bars} />
      <path d={`M92 ${118 - back}l7 13M95 ${132 - back}h10`} />
    </g>
    <circle cx={92} cy={118 - back} r={8} fill={INK} />
  </g>
);

const Kayak = (
  { color, half, wide, seats = [100] }: {
    readonly color: string;
    readonly half: number;
    readonly wide: number;
    readonly seats?: readonly number[];
  },
) => {
  const hull = `M${100 - half} 66Q100 ${66 - 2 * wide} ${100 + half} 66` +
    `Q100 ${66 + 2 * wide} ${100 - half} 66Z`;
  return (
    <>
      <g transform="rotate(-17 100 66)">
        <path d={hull} fill={color} transform="translate(0 5)" />
        <path d={hull} fill="#000" opacity={.25} transform="translate(0 5)" />
        <path d={hull} fill={color} />
        <path
          d={`M${106 - half} 66H${94 + half}`}
          stroke="#fff"
          stroke-opacity={.5}
          stroke-width={2}
        />
        {seats.map((x) => (
          <ellipse cx={x} cy={66} rx={17} ry={wide * .56} fill={INK} />
        ))}
      </g>
      <g transform="rotate(38 100 66)" stroke={INK} stroke-width={3}>
        <path d="M34 66H166" />
        <path
          d="M12 66Q14 57 34 60L40 66L34 72Q14 75 12 66ZM188 66Q186 57 166 60L160 66L166 72Q186 75 188 66Z"
          fill="#fff"
        />
      </g>
    </>
  );
};

const Tent = (
  { color, body, side, door }: {
    readonly color: string;
    readonly body: string;
    readonly side: string;
    readonly door: string;
  },
) => (
  <g stroke-linejoin="round">
    <path d="M18 112L4 117M184 112L196 117" stroke={INK} stroke-width={2.5} />
    <path d={body} fill={color} />
    <path d={side} fill="#000" fill-opacity={.16} />
    <path d={door} fill="#ffd98a" stroke={INK} stroke-width={4} />
  </g>
);

const CITY_BARS = "M134 47L131 36Q128 31 114 33";

export const ITEMS: readonly Item[] = [
  {
    id: 1,
    name: "City bike",
    kind: "Bike",
    cents: 1500,
    art: (
      <Bike
        color="#2f6df0"
        frame="M50 86L92 88L78 50M50 86L80 56M92 88Q120 82 135 50M134 46L138 60L150 86"
        bars={CITY_BARS}
      />
    ),
  },
  {
    id: 2,
    name: "Solo kayak",
    kind: "Kayak",
    cents: 2225,
    art: <Kayak color="#f0532d" half={90} wide={21} />,
  },
  {
    id: 3,
    name: "Dome tent",
    kind: "Tent",
    cents: 2225,
    art: (
      <Tent
        color="#f0772b"
        body="M18 112Q48 24 104 22Q158 26 184 112Z"
        side="M104 22Q120 62 118 112H184Q158 26 104 22Z"
        door="M54 112Q60 66 80 52Q96 68 100 112Z"
      />
    ),
  },
  {
    id: 4,
    name: "Gravel bike",
    kind: "Bike",
    cents: 2950,
    art: (
      <Bike
        color="#d8432f"
        frame="M50 86L92 88L78 50M50 86L80 56M92 88L136 58M81 56L134 52M134 46L138 60L150 86"
        bars="M134 47L133 40H146Q154 41 151 49Q148 54 141 53"
      />
    ),
  },
  {
    id: 5,
    name: "Tandem kayak",
    kind: "Kayak",
    cents: 3675,
    art: <Kayak color="#f4b81c" half={96} wide={23} seats={[72, 122]} />,
  },
  {
    id: 6,
    name: "Trail tent",
    kind: "Tent",
    cents: 1500,
    art: (
      <Tent
        color="#2f8f5b"
        body="M14 112L84 30L186 112Z"
        side="M84 30L122 112H186Z"
        door="M54 112L82 52L100 112Z"
      />
    ),
  },
  {
    id: 7,
    name: "Cargo bike",
    kind: "Bike",
    cents: 3675,
    art: (
      <Bike
        color="#1f8a70"
        frame="M50 86L92 88L78 50M50 86L80 56M92 88Q120 82 129 50M130 60L138 104H170"
        bars="M128 47L125 36Q122 31 108 33"
        front={[170, 20]}
        box="M134 62H188L180 96H140Z"
      />
    ),
  },
  {
    id: 8,
    name: "Sea kayak",
    kind: "Kayak",
    cents: 4400,
    art: <Kayak color="#1c8fb8" half={98} wide={15} />,
  },
  {
    id: 9,
    name: "Family tent",
    kind: "Tent",
    cents: 3675,
    art: (
      <Tent
        color="#3567c9"
        body="M20 112V62L74 24H138L182 62V112Z"
        side="M126 62V112H182V62L138 24H112Z"
        door="M50 112V72H90V112Z"
      />
    ),
  },
  {
    id: 10,
    name: "Kids bike",
    kind: "Bike",
    cents: 1500,
    art: (
      <Bike
        color="#e0569b"
        frame="M50 93L92 95L78 50M50 93L80 56M92 95L136 58M81 56L134 52M134 46L138 60L150 93"
        bars={CITY_BARS}
        back={23}
      />
    ),
  },
  {
    id: 11,
    name: "River kayak",
    kind: "Kayak",
    cents: 2950,
    art: <Kayak color="#7a52d6" half={74} wide={26} />,
  },
  {
    id: 12,
    name: "Tunnel tent",
    kind: "Tent",
    cents: 2950,
    art: (
      <Tent
        color="#c23b4e"
        body="M16 112Q16 34 62 34H136Q186 38 188 112Z"
        side="M62 34Q106 38 106 112H188Q186 38 136 34Z"
        door="M38 112Q38 58 61 58Q84 58 84 112Z"
      />
    ),
  },
];

/** The drawing on the color of its kind. A taken item has no color. */
export const Picture = (
  { item, taken }: { readonly item: Item; readonly taken?: boolean },
) => (
  <span data-page-picture={taken ? "taken" : item.kind}>
    <svg viewBox="0 0 200 132" aria-hidden="true">{item.art}</svg>
  </span>
);

export const SHOP_STYLES = `
  :root {
    --brand: light-dark(#14181f, #eef1f5);
    --color-text-primary: light-dark(#14181f, #eef1f5);
    --font-family-base: Avenir, Montserrat, Corbel, "URW Gothic", sans-serif;
    --font-family-heading: var(--font-family-base);
    --control-radius: 14px;
    --surface-radius: 22px;
  }
  body { background: light-dark(var(--color-bg-raised), var(--color-bg-base)); }
  [data-page-shop] {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    max-inline-size: 70rem;
    margin-inline: auto;
    padding: var(--space-4) clamp(var(--space-4), 4vi, var(--space-8)) var(--space-8);
  }
  [data-page-top] { min-block-size: 44px; }
  [data-page-top] > :first-child { margin-inline-end: auto; font-size: var(--font-size-h5); font-weight: var(--font-weight-bold); }
  [data-page-top] a { color: inherit; text-decoration: none; }
  [data-page-top] a:hover { text-decoration: underline; }
  h1 { font-size: clamp(1.625rem, 1.25rem + 1.6vi, 2.25rem); line-height: 1.2; letter-spacing: -.02em; }

  /* The days and the kind, in one bar that stays in view. */
  [data-page-bar] {
    position: sticky;
    inset-block-start: var(--space-2);
    z-index: 1;
    display: grid;
    /* Two columns, or one when the text is large. */
    grid-template-columns: repeat(auto-fit, minmax(min(8rem, 100%), 1fr));
    border: 1px solid var(--color-border-subtle);
    border-radius: 20px;
    overflow: clip;
    background: var(--color-bg-raised);
    box-shadow: 0 8px 28px rgb(20 24 31 / .12);
  }
  [data-page-bar] > div { padding: var(--space-2) var(--space-3) var(--space-1); }
  [data-page-bar] > div + div { box-shadow: -1px -1px var(--color-border-subtle); }
  [data-page-bar] > div label { margin: 0; }
  [data-page-bar] > div input {
    inline-size: 100%;
    min-inline-size: 0;
    padding: 0;
    border-color: transparent;
    background: none;
    box-shadow: none;
    font-weight: var(--font-weight-semibold);
  }
  /* The ring goes around the label and the control. */
  [data-page-bar] > div:has(input:focus-visible) { outline: 2px solid var(--color-focus-ring); outline-offset: -2px; border-radius: 19px; }
  [data-page-bar] > div input:focus-visible { outline: 0; }
  [data-page-bar] > div p { margin-block-end: var(--space-1); }
  [data-page-bar] .choices {
    grid-column: 1 / -1;
    gap: 2px;
    padding: 6px;
    border-block-start: 1px solid var(--color-border-subtle);
  }
  [data-page-bar] .choices > label {
    flex: 1;
    justify-content: center;
    min-block-size: 44px;
    border-color: transparent;
    background: none;
    font-size: var(--font-size-body-1);
    font-weight: var(--font-weight-semibold);
  }
  [data-page-bar] .choices > label:has(:checked) {
    background: var(--brand);
    color: var(--color-bg-raised);
    box-shadow: none;
  }
  [data-page-bar] noscript { grid-column: 1 / -1; padding: 0 6px 6px; }
  @media (min-width: 48rem) {
    [data-page-bar] { grid-template-columns: 1fr 1fr auto; }
    [data-page-bar] .choices { grid-column: auto; align-items: center; border-block-start: 0; border-inline-start: 1px solid var(--color-border-subtle); }
    [data-page-bar] .choices > label { padding-inline: var(--space-4); }
  }

  [data-page-tiles] {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(max(8rem, 22%), 1fr));
    gap: var(--space-6) var(--space-4);
  }
  [data-page-tile] {
    display: grid;
    align-content: start;
    justify-items: stretch;
    inline-size: 100%;
    block-size: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--surface-radius);
    background: none;
    text-align: start;
    white-space: normal;
  }
  /* The kit gives a button an empty first line. */
  [data-page-tile]::before { content: none; }
  [data-page-tile]:hover:not(:active) { background: none; }
  [data-page-tile] > :not([data-page-picture]) { padding-inline: var(--space-1); }
  [data-page-tile] > b { margin-block-start: var(--space-2); }
  [data-page-tile] small { color: var(--color-text-secondary); font-size: var(--font-size-body-2); font-weight: var(--font-weight-regular, 400); }
  [data-page-tile] small b { color: var(--color-text-primary); }

  /* A drawing needs a light ground, also in the dark theme. */
  [data-page-picture] {
    display: grid;
    place-items: center;
    aspect-ratio: 1 / .92;
    padding: 12%;
    border-radius: var(--surface-radius);
    background: var(--page-ground);
  }
  [data-page-picture="Bike"] { --page-ground: light-dark(#ffe49a, #e3c471); }
  [data-page-picture="Kayak"] { --page-ground: light-dark(#c4e4ff, #9cc3e4); }
  [data-page-picture="Tent"] { --page-ground: light-dark(#cdeec9, #a5cda0); }
  [data-page-picture="taken"] { --page-ground: light-dark(#eef1f5, #b4bac4); }
  [data-page-picture="taken"] svg { filter: grayscale(1); opacity: .4; }
  [data-page-picture] svg { inline-size: 100%; }
  @media (prefers-reduced-motion: no-preference) {
    [data-page-picture] svg { transition: transform var(--duration-2); }
    [data-page-tile]:hover svg { transform: scale(1.05); }
  }

  /* An offer: in a dialog, or on a page of its own after a sign-in. */
  [data-page-offer] { display: grid; gap: var(--space-4); }
  [data-page-offer] > * { margin: 0; }
  [data-page-offer] [data-page-picture] { aspect-ratio: 2.1; padding: 4% 25%; }
  [data-page-offer] dl { display: grid; grid-template-columns: 1fr auto; row-gap: var(--space-2); }
  [data-page-offer] dd { margin: 0; text-align: end; font-weight: var(--font-weight-semibold); font-variant-numeric: tabular-nums; }
  [data-page-offer] :is(dt, dd):nth-last-child(-n + 2) {
    padding-block-start: var(--space-2);
    border-block-start: 1px solid var(--color-border-subtle);
    font-size: var(--font-size-h5);
    font-weight: var(--font-weight-bold);
  }
  [data-page-shop] main:has(> :is([data-page-offer], .stack)) { justify-self: center; inline-size: min(26rem, 100%); }
  dialog {
    --dialog-width: 27rem;
    padding: var(--space-4);
    border-radius: 28px;
  }
  [data-page-close] {
    position: absolute;
    inset: var(--space-6) var(--space-6) auto auto;
    inline-size: 44px;
    block-size: 44px;
    padding: 14px;
    border: 0;
    border-radius: 50%;
  }
  [data-page-close]::before { content: none; }
  [data-page-close] svg { inline-size: 16px; stroke: currentColor; stroke-width: 2; }
  /* On a phone, a short dialog is a sheet at the lower edge. */
  @media (width < 577px) {
    dialog {
      block-size: fit-content;
      max-block-size: 100dvb;
      margin-block: auto 0;
      border-end-start-radius: 0;
      border-end-end-radius: 0;
      padding-block-end: max(var(--space-4), env(safe-area-inset-bottom));
    }
  }

  [data-page-rentals] > li {
    display: grid;
    grid-template-columns: 5rem 1fr auto;
    align-items: center;
    gap: var(--space-4);
    padding-block: var(--space-3);
    border-block-end: 1px solid var(--color-border-subtle);
  }
  [data-page-rentals] [data-page-picture] { border-radius: 14px; }
  [data-page-rentals] small { display: block; color: var(--color-text-secondary); font-size: var(--font-size-body-2); }
`;
