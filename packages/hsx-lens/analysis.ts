/**
 * Static contract analysis over HSX Lens manifests and components.
 *
 * All checks in this module are opt-in and purely read-only: they never invoke
 * component handlers and never widen or mutate HsxManifest v1.
 *
 * @module analysis
 */

import type { AgentDescriptor, HttpMethod } from "@srdjan/hsx";
import {
  handlesRoute,
  type HsxInteraction,
  type HsxManifest,
  isRecord,
} from "./manifest.ts";

// =============================================================================
// Public types
// =============================================================================

/** Narrow structural view of a live component used for route dispatch checks. */
export type HsxRoutableComponent = {
  readonly path: string;
  readonly methods: readonly HttpMethod[];
  readonly match: (pathname: string) => unknown;
};

/** Narrow structural view of a component checked for agent schema alignment. */
export type HsxAgentInspectableComponent = {
  readonly path: string;
  readonly agent?: AgentDescriptor;
};

/** Narrow structural view of a component checked for static route shadowing. */
export type HsxRouteInspectableComponent = {
  readonly path: string;
  readonly methods: readonly HttpMethod[];
  readonly agent?: AgentDescriptor;
};

/** A static route shadow or overlap between two registered components. */
export type HsxShadowedRoute = {
  readonly kind: "full" | "partial";
  readonly method: HttpMethod;
  readonly intendedRoute: string;
  readonly winningRoute: string;
  readonly agentCallable: boolean;
  readonly tool?: string;
};

/** A bound interaction whose concrete URL is intercepted by an earlier route. */
export type HsxShadowedBinding = {
  readonly page: string;
  readonly pagePath: string;
  readonly elementPath: string;
  readonly method: HttpMethod;
  readonly url: string;
  readonly intendedRoute: string;
  readonly winningRoute: string;
};

/** A static disagreement between a component's route parameters and agent schema. */
export type HsxAgentSchemaMismatch =
  | {
    readonly tag: "missing_required_path_param";
    readonly tool: string;
    readonly route: string;
    readonly param: string;
    readonly message: string;
  }
  | {
    readonly tag: "invalid_path_param_type";
    readonly tool: string;
    readonly route: string;
    readonly param: string;
    readonly actualType: string;
    readonly message: string;
  };

// =============================================================================
// Internal helpers
// =============================================================================

const VALID_PARAM_TYPES: readonly string[] = [
  "string",
  "number",
  "integer",
];

const pathnameOf = (url: string): string => {
  const withoutHash = url.split("#")[0];
  return withoutHash.split("?")[0];
};

const percentByte = (byte: number): string =>
  `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;

/** Pure UTF-8 percent-encoder for non-ASCII characters (mirrors `encodeStatic` in `hsx-types.ts`). */
const encodeStaticChar = (char: string): string => {
  const codePoint = char.codePointAt(0);
  if (codePoint === undefined || codePoint <= 0x7f) return char;
  if (codePoint <= 0x7ff) {
    return `${percentByte(0xc0 + Math.floor(codePoint / 0x40))}${
      percentByte(0x80 + (codePoint % 0x40))
    }`;
  }
  if (codePoint <= 0xffff) {
    return `${percentByte(0xe0 + Math.floor(codePoint / 0x1000))}${
      percentByte(0x80 + (Math.floor(codePoint / 0x40) % 0x40))
    }${percentByte(0x80 + (codePoint % 0x40))}`;
  }
  return `${percentByte(0xf0 + Math.floor(codePoint / 0x40000))}${
    percentByte(0x80 + (Math.floor(codePoint / 0x1000) % 0x40))
  }${percentByte(0x80 + (Math.floor(codePoint / 0x40) % 0x40))}${
    percentByte(0x80 + (codePoint % 0x40))
  }`;
};

const encodeStatic = (segment: string): string =>
  Array.from(segment).map(encodeStaticChar).join("");

const compareRouteOverlap = (
  earlierPath: string,
  laterPath: string,
): "full" | "partial" | undefined => {
  const earlierSegments = earlierPath.split("/");
  const laterSegments = laterPath.split("/");
  if (earlierSegments.length !== laterSegments.length) return undefined;

  const hasDisjointStatic = earlierSegments.some((earlierSeg, index) => {
    const laterSeg = laterSegments[index];
    return !earlierSeg.startsWith(":") &&
      !laterSeg.startsWith(":") &&
      encodeStatic(earlierSeg) !== encodeStatic(laterSeg);
  });
  if (hasDisjointStatic) return undefined;

  const isFull = earlierSegments.every((earlierSeg, index) => {
    const laterSeg = laterSegments[index];
    return earlierSeg.startsWith(":") || !laterSeg.startsWith(":");
  });
  return isFull ? "full" : "partial";
};

const checkRouteMethodShadow = (
  later: HsxRouteInspectableComponent,
  earlierComponents: readonly HsxRouteInspectableComponent[],
  method: HttpMethod,
): readonly HsxShadowedRoute[] => {
  const matches = earlierComponents.flatMap((earlier) => {
    if (!earlier.methods.includes(method)) return [];
    const kind = compareRouteOverlap(earlier.path, later.path);
    return kind === undefined ? [] : [{ path: earlier.path, kind: kind }];
  });
  const winner = matches.find((entry) => entry.kind === "full") ??
    matches.find((entry) => entry.kind === "partial");
  if (winner === undefined) return [];

  const agent = later.agent;
  if (agent !== undefined && agent.method === method) {
    return [{
      kind: winner.kind,
      method: method,
      intendedRoute: later.path,
      winningRoute: winner.path,
      agentCallable: true,
      tool: agent.name,
    }];
  }
  return [{
    kind: winner.kind,
    method: method,
    intendedRoute: later.path,
    winningRoute: winner.path,
    agentCallable: false,
  }];
};

const pathParamsOf = (path: string): readonly string[] =>
  path.split("/").flatMap((segment) =>
    segment.startsWith(":") && segment.length > 1 ? [segment.slice(1)] : []
  );

const firstMatchingComponent = (
  components: readonly HsxRoutableComponent[],
  pathname: string,
  method: HttpMethod,
): HsxRoutableComponent | undefined =>
  components.find((component) =>
    component.methods.includes(method) && component.match(pathname) !== null
  );

const checkInteractionShadow = (
  interaction: HsxInteraction,
  components: readonly HsxRoutableComponent[],
): readonly HsxShadowedBinding[] => {
  const routePath = interaction.routePath;
  const url = interaction.url;
  const method = interaction.method;
  if (routePath === undefined || url === undefined || method === undefined) {
    return [];
  }
  if (!handlesRoute(components, routePath, method)) {
    return [];
  }
  const winner = firstMatchingComponent(components, pathnameOf(url), method);
  if (winner === undefined || winner.path === routePath) {
    return [];
  }
  return [{
    page: interaction.page,
    pagePath: interaction.pagePath,
    elementPath: interaction.elementPath,
    method: method,
    url: url,
    intendedRoute: routePath,
    winningRoute: winner.path,
  }];
};

const declaredTypesOf = (
  property: unknown,
): readonly string[] | undefined => {
  if (!isRecord(property)) return undefined;
  const rawType = property.type;
  if (typeof rawType === "string") return [rawType];
  if (
    Array.isArray(rawType) &&
    rawType.length > 0 &&
    rawType.every((entry): entry is string => typeof entry === "string")
  ) {
    return rawType;
  }
  return undefined;
};

const checkParamSchema = (
  route: string,
  tool: string,
  schema: Record<string, unknown>,
  param: string,
): readonly HsxAgentSchemaMismatch[] => {
  const required = Array.isArray(schema.required) ? schema.required : [];
  const missing: readonly HsxAgentSchemaMismatch[] = required.includes(param)
    ? []
    : [{
      tag: "missing_required_path_param",
      tool: tool,
      route: route,
      param: param,
      message:
        `Agent tool "${tool}" schema does not require path parameter "${param}" of "${route}".`,
    }];

  const properties = isRecord(schema.properties)
    ? schema.properties
    : undefined;
  const types = properties === undefined
    ? undefined
    : declaredTypesOf(properties[param]);
  const invalidType: readonly HsxAgentSchemaMismatch[] = types === undefined ||
      types.every((entry) => VALID_PARAM_TYPES.includes(entry))
    ? []
    : [{
      tag: "invalid_path_param_type",
      tool: tool,
      route: route,
      param: param,
      actualType: types.join(" | "),
      message:
        `Agent tool "${tool}" path parameter "${param}" must be string, number, or integer (found "${
          types.join(" | ")
        }").`,
    }];

  return [...missing, ...invalidType];
};

// =============================================================================
// Public API
// =============================================================================

/**
 * Find bound interactions whose concrete URL dispatches to an earlier
 * component in registration order (`serveComponents` semantics).
 *
 * Pass `components` in the same order your application passes to
 * `serveComponents()`. Custom routers may dispatch differently.
 */
export const findShadowedBindings = (
  manifest: HsxManifest,
  components: readonly HsxRoutableComponent[],
): readonly HsxShadowedBinding[] =>
  manifest.interactions.flatMap((interaction) =>
    checkInteractionShadow(interaction, components)
  );

/**
 * Check that every route `:param` of each agent-callable component is required
 * in its JSON Schema and restricted to bindable scalar types (`string`,
 * `number`, or `integer`).
 */
export const findAgentSchemaMismatches = (
  components: readonly HsxAgentInspectableComponent[],
): readonly HsxAgentSchemaMismatch[] =>
  components.flatMap((component) => {
    const agent = component.agent;
    if (agent === undefined) return [];
    return pathParamsOf(component.path).flatMap((param) =>
      checkParamSchema(component.path, agent.name, agent.schema, param)
    );
  });

/**
 * Statically detect routes shadowed or partially overlapped by earlier
 * components sharing an HTTP method in registration order.
 *
 * Static non-ASCII segments are UTF-8 percent-encoded so raw Unicode paths and
 * their percent-encoded equivalents match.
 */
export const findShadowedRoutes = (
  components: readonly HsxRouteInspectableComponent[],
): readonly HsxShadowedRoute[] =>
  components.flatMap((later, laterIndex) => {
    const earlier = components.slice(0, laterIndex);
    return later.methods.flatMap((method) =>
      checkRouteMethodShadow(later, earlier, method)
    );
  });
