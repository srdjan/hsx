/**
 * HSX Lens manifest extraction.
 *
 * The collector renders explicit page samples and observes raw HSX attributes
 * before normalization through renderHtml's onElement hook. It does not call
 * component handlers or synthesize application requests.
 *
 * @module manifest
 */

import type { AgentDescriptor, HttpMethod } from "@srdjan/hsx";
import { HSX_ATTRIBUTES, type Renderable, renderHtml } from "@srdjan/hsx/core";

// =============================================================================
// Public types
// =============================================================================

export type HsxPageSample = {
  readonly name: string;
  readonly path: string;
  readonly description?: string;
  readonly render: () => Renderable;
};

export type HsxLensComponent = {
  readonly path: string;
  readonly methods: readonly HttpMethod[];
  readonly agent?: AgentDescriptor;
};

export type HsxLensWidget = {
  readonly tag: string;
  readonly description?: string;
  readonly schema?: Readonly<Record<string, unknown>>;
  readonly category?: string;
  readonly shadow?: "open" | "closed" | "none";
  readonly observed?: ReadonlyArray<string>;
};

export type HsxManifestPage = {
  readonly name: string;
  readonly path: string;
  readonly description?: string;
};

export type HsxManifestComponent = {
  readonly path: string;
  readonly methods: readonly HttpMethod[];
  readonly agent?: {
    readonly name: string;
    readonly description: string;
    readonly method: HttpMethod;
    readonly schema: Readonly<Record<string, unknown>>;
  };
};

export type HsxManifestWidget = {
  readonly tag: string;
  readonly description?: string;
  readonly schema?: Readonly<Record<string, unknown>>;
  readonly category?: string;
  readonly shadow?: "open" | "closed" | "none";
  readonly observed?: ReadonlyArray<string>;
};

export type HsxTarget = {
  readonly selector: `#${string}`;
  readonly id: string;
  readonly page: string;
  readonly pagePath: string;
  readonly tag: string;
  readonly elementPath: string;
};

export type HsxInteraction = {
  readonly id: string;
  readonly page: string;
  readonly pagePath: string;
  readonly tag: string;
  readonly elementPath: string;
  readonly method?: HttpMethod;
  readonly sourceAttr?: string;
  readonly url?: string;
  readonly routePath?: string;
  readonly target?: string;
  readonly swap?: string;
  readonly trigger?: string;
  readonly indicator?: string;
  readonly select?: string;
  readonly sseConnect?: string;
  readonly sseSwap?: string;
  readonly pushUrl?: string;
  readonly sync?: string;
  readonly confirm?: string;
  readonly swapOob?: string;
  readonly vals?: Readonly<Record<string, unknown>>;
  readonly headers?: Readonly<Record<string, unknown>>;
  /** Each other HSX attribute of the element, such as `emit` or `targetInherited`. */
  readonly attrs?: Readonly<Record<string, unknown>>;
};

export type HsxWarning =
  | {
    readonly tag: "page_render_error";
    readonly page: string;
    readonly pagePath: string;
    readonly message: string;
  }
  | {
    readonly tag: "unresolved_route";
    readonly page: string;
    readonly pagePath: string;
    readonly elementPath: string;
    readonly routePath: string;
    readonly message: string;
  }
  | {
    readonly tag: "missing_target";
    readonly page: string;
    readonly pagePath: string;
    readonly elementPath: string;
    readonly selector: string;
    readonly attr: "target" | "indicator";
    readonly message: string;
  }
  | {
    readonly tag: "duplicate_component_route";
    readonly route: string;
    readonly message: string;
  }
  | {
    readonly tag: "duplicate_agent_tool";
    readonly tool: string;
    readonly message: string;
  };

export type HsxManifest = {
  readonly version: 1;
  readonly appName: string;
  readonly generatedAt: string;
  readonly pages: readonly HsxManifestPage[];
  readonly components: readonly HsxManifestComponent[];
  readonly widgets: readonly HsxManifestWidget[];
  readonly targets: readonly HsxTarget[];
  readonly interactions: readonly HsxInteraction[];
  readonly warnings: readonly HsxWarning[];
};

export type HsxManifestOptions = {
  readonly appName: string;
  readonly pages?: ReadonlyArray<HsxPageSample>;
  readonly components?: ReadonlyArray<HsxLensComponent>;
  readonly widgets?: ReadonlyArray<HsxLensWidget>;
};

// =============================================================================
// Internal helpers
// =============================================================================

type Props = Readonly<Record<string, unknown>>;

type PageCollection = {
  readonly targets: HsxTarget[];
  readonly interactions: HsxInteraction[];
  readonly warnings: HsxWarning[];
};

const VERB_ATTRS = [
  ["get", "GET"],
  ["post", "POST"],
  ["put", "PUT"],
  ["patch", "PATCH"],
  ["delete", "DELETE"],
  ["query", "QUERY"],
] as const satisfies ReadonlyArray<readonly [string, HttpMethod]>;

/** The attributes that have their own field in HsxInteraction. */
const FIELD_ATTRS: readonly string[] = [
  "target",
  "swap",
  "trigger",
  "indicator",
  "select",
  "sseConnect",
  "sseSwap",
  "pushUrl",
  "sync",
  "confirm",
  "swapOob",
  "vals",
  "headers",
];

export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }
  return undefined;
}

function pathString(
  ancestors: ReadonlyArray<string>,
  current: string,
): string {
  return [...ancestors, current].join(" > ");
}

function isBoundRoute(value: unknown): value is {
  readonly tag: "bound-route";
  readonly path: string;
  readonly template: string;
} {
  return isRecord(value) &&
    value.tag === "bound-route" &&
    typeof value.path === "string" &&
    typeof value.template === "string";
}

/** Dots and colons in an HTML ID need CSS escaping in a selector. */
export const isIdSelector = (
  value: string | undefined,
): value is HsxTarget["selector"] =>
  value !== undefined &&
  /^#(?:-?[a-zA-Z_\u0080-\u{10ffff}]|--)[a-zA-Z0-9_\u0080-\u{10ffff}-]*$/u.test(
    value,
  );

function firstVerb(
  props: Props,
): readonly [string, HttpMethod, unknown] | null {
  for (const [attr, method] of VERB_ATTRS) {
    const value = props[attr];
    if (value !== undefined) return [attr, method, value];
  }
  return null;
}

function hsxAttrs(props: Props): readonly [string, unknown][] {
  return Object.entries(props).filter(([name, value]) =>
    value !== undefined && HSX_ATTRIBUTES.has(name)
  );
}

export function collectTarget(
  page: HsxPageSample,
  tag: string,
  props: Props,
  elementPath: string,
): HsxTarget | null {
  const id = asString(props.id);
  if (!id) return null;
  return {
    selector: `#${id}`,
    id,
    page: page.name,
    pagePath: page.path,
    tag,
    elementPath,
  };
}

function resolveVerbUrl(
  value: unknown,
): Pick<HsxInteraction, "url" | "routePath"> {
  if (isBoundRoute(value)) {
    return { routePath: value.template, url: value.path };
  }

  return { url: asString(value) };
}

export function collectInteraction(
  page: HsxPageSample,
  tag: string,
  props: Props,
  elementPath: string,
  index: number,
): HsxInteraction | null {
  const attrs = hsxAttrs(props);
  if (attrs.length === 0) return null;

  const verb = firstVerb(props);
  const sourceAttr = verb?.[0];
  const resolved = verb ? resolveVerbUrl(verb[2]) : {};
  const others = attrs.filter(([name]) =>
    name !== sourceAttr && !FIELD_ATTRS.includes(name)
  );

  return {
    id: `${page.path || "/"}:${index}`,
    page: page.name,
    pagePath: page.path,
    tag,
    elementPath,
    method: verb?.[1],
    sourceAttr,
    ...resolved,
    target: asString(props.target),
    swap: asString(props.swap),
    trigger: asString(props.trigger),
    indicator: asString(props.indicator),
    select: asString(props.select),
    sseConnect: asString(props.sseConnect),
    sseSwap: asString(props.sseSwap),
    pushUrl: asString(props.pushUrl),
    sync: asString(props.sync),
    confirm: asString(props.confirm),
    swapOob: asString(props.swapOob),
    vals: asRecord(props.vals),
    headers: asRecord(props.headers),
    attrs: others.length > 0 ? Object.fromEntries(others) : undefined,
  };
}

function hasHsxAttr(props: Props): boolean {
  for (const name of Object.keys(props)) {
    if (props[name] !== undefined && HSX_ATTRIBUTES.has(name)) return true;
  }
  return false;
}

function collectPage(page: HsxPageSample): PageCollection {
  const targets: HsxTarget[] = [];
  const interactions: HsxInteraction[] = [];
  const warnings: HsxWarning[] = [];
  let index = 0;

  try {
    renderHtml(page.render(), {
      onElement(tag, props, ancestors) {
        index++;
        const hasId = asString(props.id) !== undefined;
        const hasInteraction = hasHsxAttr(props);
        if (!hasId && !hasInteraction) return;
        const elementPath = pathString(ancestors, tag);
        if (hasId) {
          const target = collectTarget(page, tag, props, elementPath);
          if (target) targets.push(target);
        }
        if (hasInteraction) {
          const interaction = collectInteraction(
            page,
            tag,
            props,
            elementPath,
            index,
          );
          if (interaction) interactions.push(interaction);
        }
      },
    });
  } catch (error) {
    warnings.push({
      tag: "page_render_error",
      page: page.name,
      pagePath: page.path,
      message: error instanceof Error ? error.message : String(error),
    });
  }

  return { targets, interactions, warnings };
}

function agentSummary(
  agent: AgentDescriptor | undefined,
): HsxManifestComponent["agent"] {
  if (!agent) return undefined;
  return {
    name: agent.name,
    description: agent.description,
    method: agent.method,
    schema: agent.schema,
  };
}

const routeKey = (method: HttpMethod, path: string): string =>
  `${method} ${path}`;

function indexComponentRoutes(
  components: ReadonlyArray<HsxLensComponent>,
): {
  readonly routes: ReadonlySet<string>;
  readonly warnings: readonly HsxWarning[];
} {
  const warnings: HsxWarning[] = [];
  const routes = new Set<string>();
  const tools = new Set<string>();

  for (const component of components) {
    for (const method of component.methods) {
      const route = routeKey(method, component.path);
      if (routes.has(route)) {
        warnings.push({
          tag: "duplicate_component_route",
          route,
          message: `Duplicate component route: ${route}`,
        });
      }
      routes.add(route);
    }

    if (component.agent) {
      const tool = component.agent.name;
      if (tools.has(tool)) {
        warnings.push({
          tag: "duplicate_agent_tool",
          tool,
          message: `Duplicate agent tool name: ${tool}`,
        });
      }
      tools.add(tool);
    }
  }

  return { routes: routes, warnings: warnings };
}

function collectMissingTargetWarnings(
  interactions: ReadonlyArray<HsxInteraction>,
  targets: ReadonlyArray<HsxTarget>,
): HsxWarning[] {
  const known = new Set(targets.map((target) => target.selector));
  const warnings: HsxWarning[] = [];

  for (const interaction of interactions) {
    const candidates = [
      ["target", interaction.target],
      ["indicator", interaction.indicator],
    ] as const;

    for (const [attr, selector] of candidates) {
      if (!isIdSelector(selector) || known.has(selector)) {
        continue;
      }
      warnings.push({
        tag: "missing_target",
        page: interaction.page,
        pagePath: interaction.pagePath,
        elementPath: interaction.elementPath,
        selector,
        attr,
        message:
          `No element with id "${selector}" was found in the rendered page sample.`,
      });
    }
  }

  return warnings;
}

export function handlesRoute(
  components: readonly HsxLensComponent[],
  routePath: string | undefined,
  method: HttpMethod | undefined,
): boolean {
  return components.some((component) =>
    component.path === routePath &&
    component.methods.some((candidate) => candidate === method)
  );
}

function collectUnresolvedRouteWarnings(
  interactions: readonly HsxInteraction[],
  routes: ReadonlySet<string> | undefined,
): readonly HsxWarning[] {
  if (routes === undefined) return [];
  return interactions.flatMap((interaction): readonly HsxWarning[] => {
    const { routePath, method } = interaction;
    if (
      routePath === undefined ||
      (method !== undefined && routes.has(routeKey(method, routePath)))
    ) return [];
    return [{
      tag: "unresolved_route",
      page: interaction.page,
      pagePath: interaction.pagePath,
      elementPath: interaction.elementPath,
      routePath,
      message:
        `No listed component handles ${interaction.method} ${routePath}.`,
    }];
  });
}

// =============================================================================
// Public API
// =============================================================================

/** Build the manifest. The caller supplies the time as an ISO 8601 string. */
export function buildHsxManifest(
  options: HsxManifestOptions,
  generatedAt: string,
): HsxManifest {
  const pages = options.pages ?? [];
  const components = options.components ?? [];
  const widgets = options.widgets ?? [];
  const pageCollections = pages.map(collectPage);

  const targets = pageCollections.flatMap((entry) => entry.targets);
  const interactions = pageCollections.flatMap((entry) => entry.interactions);
  const componentIndex = indexComponentRoutes(components);
  // An empty component list leaves route resolution unspecified.
  const declaredRoutes = components.length > 0
    ? componentIndex.routes
    : undefined;
  const warnings = [
    ...pageCollections.flatMap((entry) => [
      ...entry.warnings,
      ...collectMissingTargetWarnings(entry.interactions, entry.targets),
      ...collectUnresolvedRouteWarnings(entry.interactions, declaredRoutes),
    ]),
    ...componentIndex.warnings,
  ];

  return {
    version: 1,
    appName: options.appName,
    generatedAt: generatedAt,
    pages: pages.map((page) => ({
      name: page.name,
      path: page.path,
      ...(page.description !== undefined
        ? { description: page.description }
        : {}),
    })),
    components: components.map((component) => {
      const agent = agentSummary(component.agent);
      return {
        path: component.path,
        methods: component.methods,
        ...(agent ? { agent } : {}),
      };
    }),
    widgets: widgets.map((widget) => ({
      tag: widget.tag,
      ...(widget.description !== undefined
        ? { description: widget.description }
        : {}),
      ...(widget.schema !== undefined ? { schema: widget.schema } : {}),
      ...(widget.category !== undefined ? { category: widget.category } : {}),
      ...(widget.shadow !== undefined ? { shadow: widget.shadow } : {}),
      ...(widget.observed !== undefined ? { observed: widget.observed } : {}),
    })),
    targets,
    interactions,
    warnings,
  };
}
