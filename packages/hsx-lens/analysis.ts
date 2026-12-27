/**
 * Static contract analysis over HSX Lens manifests and components.
 *
 * All checks in this module are opt-in and purely read-only: they never invoke
 * component handlers and never widen or mutate HsxManifest v1.
 *
 * @module analysis
 */

import type { AgentDescriptor, HttpMethod } from "@srdjan/hsx";
import type { HsxInteraction, HsxManifest } from "./manifest.ts";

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

const isRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const pathnameOf = (url: string): string => {
  const withoutHash = url.split("#")[0];
  return withoutHash.split("?")[0];
};

const pathParamsOf = (path: string): readonly string[] =>
  path.split("/").flatMap((segment) =>
    segment.startsWith(":") && segment.length > 1 ? [segment.slice(1)] : []
  );

const handlesRoute = (
  components: readonly HsxRoutableComponent[],
  routePath: string,
  method: HttpMethod,
): boolean =>
  components.some((component) =>
    component.path === routePath &&
    component.methods.some((candidate) => candidate === method)
  );

const firstMatchingComponent = (
  components: readonly HsxRoutableComponent[],
  pathname: string,
  method: HttpMethod,
): HsxRoutableComponent | undefined =>
  components.find((component) =>
    component.methods.some((candidate) => candidate === method) &&
    component.match(pathname) !== null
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
