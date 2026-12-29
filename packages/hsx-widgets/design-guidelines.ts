/**
 * Design Guidelines - AI-readable design system constraints.
 *
 * Converts hsx-styles design tokens and custom rules into a structured
 * format that can be included in AI system prompts or loaded on-demand
 * (similar to Claude's read_me tool pattern).
 *
 * @module design-guidelines
 */

// =============================================================================
// Types
// =============================================================================

/** Structured design guidelines for AI consumption. */
export type DesignGuidelines = {
  readonly colors: string;
  readonly typography: string;
  readonly spacing: string;
  readonly components: string;
  readonly constraints: string;
};

// =============================================================================
// Defaults
// =============================================================================

const DEFAULT_COLORS = `Use the hsx-styles CSS custom properties for all colors:
- --color-text-primary: Main text color
- --color-text-secondary: Secondary text
- --color-text-muted: Captions and hints
- --color-bg-base: Page background
- --color-bg-raised: Card and field background
- --color-border-subtle: Default border color
- --color-primary-1: Primary accent/action color
- --color-on-primary: Text on the primary color
Prefer deriving variants from tokens instead of hardcoding extra colors.
All colors must work in both light and dark modes. For a color that is not a
token, write both values: light-dark(<light>, <dark>).`;

const DEFAULT_TYPOGRAPHY = `Font: The page sets the font. Do not set another.
Weights: Headings, labels, and buttons have their weight. Do not set another.
Casing: Sentence case everywhere. Never Title Case or ALL CAPS.
Sizes: Use rem units. Base is 1rem (16px).`;

const DEFAULT_SPACING =
  `Use the spacing tokens for each gap, padding, and margin:
- --space-1: 4px
- --space-2: 8px
- --space-3: 12px
- --space-4: 16px
- --space-5: 20px
- --space-6: 24px
- --space-7: 32px
- --space-8: 40px`;

const DEFAULT_COMPONENTS =
  `Layout: prefer semantic HTML plus the classes stack (column), cluster (wrapping row), and grid (columns). Set --gap on one of them for another gap.
Cards: use <section class="card">. Do not set its surface, border, radius, or padding.
Buttons: prefer native buttons with data-variant="primary|secondary|ghost|danger", and data-size="sm" for a small one
Status: use <span class="badge" data-tone="success">Paid</span>. The tones are neutral, accent, info, success, and danger.
Notices: use <div class="callout" data-tone="danger"><p>message</p></div> with the same tones
Fields: use <div><label for="email">Email</label><input id="email" name="email" type="email"></div>
Lists: use <ul class="stack" role="list"> for a list without markers
Tables: use a plain <table> with <th scope="col"> headers, and <td><data value="1200">1,200</data></td> for a number. To compare amounts, set data-bars on the table to the largest value.
Figures: use <dl class="stats"> with one <div><dt>label</dt><dd><data value="1200">1,200</data></dd></div> for each figure
Shares: use <meter min="0" max="100" value="40" aria-label="Storage used">40%</meter>
Progress: use <ol class="steps" role="list"> with aria-current="step" on the present <li>`;

const DEFAULT_CONSTRAINTS =
  `Streaming-safe: No gradients, box-shadows, or blur - they flash during DOM updates.
No HTML comments - they waste tokens.
Structure order: <style> first, then HTML content.
Keep widget output compact - server-side rendering means large output increases latency.`;

// =============================================================================
// Public API
// =============================================================================

/**
 * Create design guidelines from optional overrides.
 *
 * Any section not provided uses sensible defaults based on
 * common UI patterns and streaming-safe constraints.
 */
export function createDesignGuidelines(
  overrides?: Partial<DesignGuidelines>,
): DesignGuidelines {
  return {
    colors: overrides?.colors ?? DEFAULT_COLORS,
    typography: overrides?.typography ?? DEFAULT_TYPOGRAPHY,
    spacing: overrides?.spacing ?? DEFAULT_SPACING,
    components: overrides?.components ?? DEFAULT_COMPONENTS,
    constraints: overrides?.constraints ?? DEFAULT_CONSTRAINTS,
  };
}

/**
 * Format design guidelines as a single AI-readable string.
 *
 * Suitable for inclusion in system prompts or as the response
 * to a "read_me" style tool call.
 */
export function formatForAI(guidelines: DesignGuidelines): string {
  return [
    "# Design System Guidelines",
    "",
    "## Colors",
    guidelines.colors,
    "",
    "## Typography",
    guidelines.typography,
    "",
    "## Spacing",
    guidelines.spacing,
    "",
    "## Component Patterns",
    guidelines.components,
    "",
    "## Constraints",
    guidelines.constraints,
  ].join("\n");
}
