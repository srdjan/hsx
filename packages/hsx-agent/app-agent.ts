/** Application component agent projected over the shared agent loop. */

import { escapeHtml } from "@srdjan/hsx/core";
import type { ToolDefinition } from "@srdjan/hsx-widgets";
import {
  type AIProvider,
  assistantPlaceholderId,
  assistantTextId,
  type Message,
  type RenderedTurnEvent,
  type TurnId,
} from "@srdjan/hsx-genui";
import {
  type AgentLoopFailure,
  runAgentLoop,
  type ToolExecution,
} from "@srdjan/hsx-genui/agent-loop";
import { observeToolResponse } from "./observation.ts";
import { createAgentRegistry } from "./registry.ts";
import type {
  AgentComponent,
  AgentErrorReporter,
  AgentToolInvoker,
} from "./types.ts";

export type AppAgentOptions = {
  readonly components: ReadonlyArray<AgentComponent>;
  readonly provider: AIProvider;
  readonly invokeTool: AgentToolInvoker;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: AgentErrorReporter;
  readonly systemPrompt?: string;
  readonly maxTurns?: number;
  readonly observationCap?: number;
  /** Format the model text. With `agentView`, only the selected HTML reaches this hook. */
  readonly observe?: (status: number, html: string) => string;
};

export type AppAgent = {
  readonly handleTurn: (turn: {
    readonly turnId: TurnId;
    readonly message: string;
    readonly history: ReadonlyArray<Message>;
    readonly sourceRequest: Request;
    readonly signal?: AbortSignal;
  }) => AsyncIterable<RenderedTurnEvent>;
  readonly tools: ReadonlyArray<ToolDefinition>;
};

const DEFAULT_SYSTEM_PROMPT =
  "You operate a web application by calling its tools. Each tool performs a real " +
  "action and returns the resulting HTML, which is shown to the user. Call tools to " +
  "fulfil the user's request, then briefly confirm what you did.";
const INVALID_ARGUMENTS_MESSAGE = "Tool arguments are invalid.";
const TOOL_FAILURE_MESSAGE = "Tool call failed.";
const TURN_FAILURE_MESSAGE = "Agent turn failed.";

const publicFailure = (
  failure: AgentLoopFailure,
): Extract<RenderedTurnEvent, { readonly tag: "failed" }>["error"] => {
  switch (failure.tag) {
    case "executor_failure":
      return { tag: "tool_failure", message: TOOL_FAILURE_MESSAGE };
    case "incomplete_reply":
      return {
        tag: "incomplete_reply",
        message: failure.stop === "truncated"
          ? "The reply was cut off."
          : "The model declined to answer.",
      };
    case "duplicate_tool_call":
    case "max_turns":
    case "provider_failure":
      return { tag: "turn_failure", message: TURN_FAILURE_MESSAGE };
  }
};

const renderTextAppend = (turnId: TurnId, delta: string): string =>
  `<div hx-swap-oob="beforeend:#${assistantTextId(turnId)}">` +
  `${escapeHtml(delta)}</div>`;

const renderToolInsert = (
  turnId: TurnId,
  index: number,
  html: string,
): string =>
  `<div id="agent-tool-${turnId}-${index}" class="agent-result" ` +
  `hx-swap-oob="beforeend:#${assistantPlaceholderId(turnId)}">${html}</div>`;

const renderErrorChunk = (message: string): string =>
  `<div class="agent-error" data-tone="danger"><p>Error: ${
    escapeHtml(message)
  }</p></div>`;

const projectObservation = (
  status: number,
  html: string,
  cap: number,
): string => {
  // A cut inside a surrogate pair would leave half of an emoji.
  const end = (html.codePointAt(cap - 1) ?? 0) > 0xffff ? cap - 1 : cap;
  const trimmed = html.length > cap
    ? `${html.slice(0, end)}\n...[truncated]`
    : html;
  return `HTTP ${status}\n${trimmed}`;
};

/** A reporter that throws or rejects cannot change the public behavior. */
const reportFailure = (
  reporter: AgentErrorReporter,
  cause: unknown,
): void => {
  void Promise.try(() => reporter(cause)).catch(() => {});
};

export function buildAppAgent(
  options: AppAgentOptions & { readonly reportError: AgentErrorReporter },
): AppAgent {
  const { components, invokeTool, provider } = options;
  const maxTurns = options.maxTurns ?? 10;
  const observationCap = options.observationCap ?? 4096;
  const systemPrompt = options.systemPrompt
    ? `${options.systemPrompt}\n\n${DEFAULT_SYSTEM_PROMPT}`
    : DEFAULT_SYSTEM_PROMPT;
  const registry = createAgentRegistry(components);

  return {
    tools: registry.tools,
    async *handleTurn({ turnId, message, history, sourceRequest, signal }) {
      const messages: ReadonlyArray<Message> = [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: message },
      ];
      let toolIndex = 0;

      try {
        for await (
          const event of runAgentLoop({
            provider,
            messages,
            tools: registry.tools,
            maxTurns,
            signal: signal,
            async executeTool(call): Promise<ToolExecution<string>> {
              const resolution = registry.resolve(call.name, call.arguments);
              if (resolution.tag !== "ready") {
                const publicMessage = resolution.tag === "invalid_arguments"
                  ? INVALID_ARGUMENTS_MESSAGE
                  : TOOL_FAILURE_MESSAGE;
                return {
                  output: renderErrorChunk(publicMessage),
                  observation: publicMessage,
                  isError: true,
                };
              }
              const response = await invokeTool({
                args: resolution.args,
                component: resolution.component,
                sourceRequest,
                signal: signal,
              });
              const html = await response.text();
              return {
                output: html,
                observation: observeToolResponse(
                  resolution.component,
                  response,
                  html,
                  options.observe ??
                    ((status, safe) =>
                      projectObservation(status, safe, observationCap)),
                ).text,
                isError: response.status >= 400,
              };
            },
          })
        ) {
          switch (event.tag) {
            case "text":
              yield {
                tag: "frame",
                frame: {
                  event: "message",
                  data: renderTextAppend(turnId, event.content),
                },
              };
              break;
            case "tool_output":
              yield {
                tag: "frame",
                frame: {
                  event: "message",
                  data: renderToolInsert(turnId, ++toolIndex, event.output),
                },
              };
              break;
            case "transcript":
              yield { tag: "transcript", message: event.message };
              break;
            case "completed":
              yield { tag: "completed" };
              return;
            case "failed": {
              const isTimeoutCancellation =
                event.error.tag === "executor_failure" && signal?.aborted &&
                event.error.cause === signal.reason;
              if (
                !isTimeoutCancellation &&
                (event.error.tag === "provider_failure" ||
                  event.error.tag === "executor_failure")
              ) {
                reportFailure(options.reportError, event.error.cause);
              }
              yield { tag: "failed", error: publicFailure(event.error) };
              return;
            }
          }
        }
      } catch (cause) {
        reportFailure(options.reportError, cause);
        yield {
          tag: "failed",
          error: { tag: "turn_failure", message: TURN_FAILURE_MESSAGE },
        };
      }
    },
  };
}
