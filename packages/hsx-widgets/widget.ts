/**
 * Widget protocol - the core abstraction of this package.
 *
 * A Widget<P> defines a pure render function of props, plus validation
 * and optional data loading. The server renders it through HSX.
 *
 * @module widget
 */

import type { Renderable } from "@srdjan/hsx/core";
import type { Result } from "@srdjan/hsx/regions";

// =============================================================================
// Error Types
// =============================================================================

/** Errors that can occur during widget validation or loading. */
export type WidgetError =
  | {
    readonly tag: "validation_error";
    readonly message: string;
    readonly field?: string;
  }
  | {
    readonly tag: "load_error";
    readonly message: string;
    readonly cause?: unknown;
  };

// =============================================================================
// Props Validation
// =============================================================================

/** Validates raw input into typed props. */
export type PropsValidator<P> = {
  readonly validate: (raw: unknown) => Result<P, WidgetError>;
};

// =============================================================================
// Widget Protocol
// =============================================================================

/**
 * A Widget is a self-contained UI component that renders on the server.
 *
 * The `tag` must follow custom element naming: `hsx-${string}` (contains a hyphen).
 * The `render` function is a pure function of props - no side effects.
 *
 * @typeParam P - The props type for this widget
 */
export type Widget<P> = {
  /** Custom element tag name. Must start with "hsx-". */
  readonly tag: `hsx-${string}`;

  /** Validates raw input (query params, attributes, etc.) into typed props. */
  readonly props: PropsValidator<P>;

  /** Scoped CSS styles for this widget. */
  readonly styles: string;

  /** Pure render function producing a VNode tree from validated props. */
  readonly render: (props: P) => Renderable;

  /** Optional async data loader. Called server-side to hydrate props from route params. */
  readonly load?: (
    params: Record<string, string>,
  ) => Promise<Result<P, WidgetError>>;

  /** Declarative Shadow DOM mode. Defaults to "none". */
  readonly shadow?: "open" | "closed" | "none";

  /** Attribute names for a client script of your own. HSX does not act on them. */
  readonly observed?: ReadonlyArray<keyof P & string>;
};
