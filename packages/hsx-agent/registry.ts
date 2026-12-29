import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import type { ToolDefinition } from "@srdjan/hsx-widgets";
import { APPROVAL_FIELD } from "@srdjan/hsx/components";
import type { AgentComponent } from "./types.ts";

export type AgentToolFailure =
  | { readonly tag: "unknown_tool"; readonly name: string }
  | { readonly tag: "invalid_arguments"; readonly name: string };

export type AgentToolResolution =
  | {
    readonly tag: "ready";
    readonly args: Readonly<Record<string, unknown>>;
    readonly component: AgentComponent;
  }
  | AgentToolFailure;

export type AgentRegistry = {
  readonly tools: ReadonlyArray<ToolDefinition>;
  readonly resolve: (name: string, args: unknown) => AgentToolResolution;
};

type RegisteredAgentTool = {
  readonly component: AgentComponent;
  readonly validate: ValidateFunction<Readonly<Record<string, unknown>>>;
};

/** Discover, compile, and index every agent-callable component once. */
export function createAgentRegistry(
  components: ReadonlyArray<AgentComponent>,
): AgentRegistry {
  const ajv = new Ajv2020({
    coerceTypes: false,
    useDefaults: false,
    removeAdditional: false,
    ownProperties: true,
    // JSON Schema 2020-12 treats `format` as an annotation.
    validateFormats: false,
  }).addKeyword("example");
  const tools: ToolDefinition[] = [];
  const byName = new Map<string, RegisteredAgentTool>();

  for (const component of components) {
    const agent = component.agent;
    if (!agent) continue;
    if (byName.has(agent.name)) {
      throw new Error(`Duplicate agent tool name: ${agent.name}`);
    }
    let validate: RegisteredAgentTool["validate"];
    try {
      validate = ajv.compile<Record<string, unknown>>(agent.schema);
    } catch (cause) {
      throw new TypeError(`Invalid schema for agent tool ${agent.name}`, {
        cause,
      });
    }
    if (agent.schema.$async === true) {
      throw new TypeError(
        `Agent tool ${agent.name} schema must validate synchronously`,
      );
    }
    if (agent.schema.type !== "object") {
      throw new TypeError(
        `Agent tool ${agent.name} schema must have an object root`,
      );
    }

    byName.set(agent.name, { component, validate });
    tools.push({
      name: agent.name,
      description: agent.description,
      parameters: agent.schema,
    });
  }

  return {
    tools: Object.freeze(tools),
    resolve(name: string, args: unknown): AgentToolResolution {
      const registered = byName.get(name);
      if (!registered) return { tag: "unknown_tool", name };
      // Only a person sends an approval, also when the schema permits the name.
      if (!registered.validate(args) || Object.hasOwn(args, APPROVAL_FIELD)) {
        return { tag: "invalid_arguments", name };
      }
      return {
        tag: "ready",
        args: args,
        component: registered.component,
      };
    },
  };
}
