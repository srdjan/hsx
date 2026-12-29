/** Provider-neutral GenUI turn rendering over the shared agent loop. */

import { escapeHtml } from "@srdjan/hsx/core";
import type { ToolDefinition, WidgetCatalog } from "@srdjan/hsx-widgets";
import { type AgentLoopFailure, runAgentLoop } from "./agent-loop.ts";
import type { TurnId } from "./conversation.ts";
import type { AIProvider, Message } from "./provider.ts";

export type GenUIErrorReporter = (cause: unknown) => void | Promise<void>;

export type GenUIHandlerOptions = {
  readonly catalog: WidgetCatalog;
  readonly provider: AIProvider;
  readonly systemPrompt?: string;
  readonly includeGuidelines?: boolean;
  readonly maxTurns?: number;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: GenUIErrorReporter;
};

export type GenUITurn = {
  readonly turnId: TurnId;
  readonly message: string;
  readonly history: ReadonlyArray<Message>;
  readonly sourceRequest: Request;
  readonly signal?: AbortSignal;
};

export type RenderedFrame = {
  readonly event: "message";
  readonly data: string;
};

export type RenderedTurnFailure =
  | { readonly tag: "tool_failure"; readonly message: "Tool call failed." }
  | { readonly tag: "turn_failure"; readonly message: "Agent turn failed." }
  | {
    readonly tag: "incomplete_reply";
    readonly message:
      | "The reply was cut off."
      | "The model declined to answer.";
  };

export type RenderedTurnEvent =
  | { readonly tag: "frame"; readonly frame: RenderedFrame }
  | { readonly tag: "transcript"; readonly message: Message }
  | { readonly tag: "completed" }
  | { readonly tag: "failed"; readonly error: RenderedTurnFailure };

export type GenUIHandler = {
  readonly handleTurn: (turn: GenUITurn) => AsyncIterable<RenderedTurnEvent>;
  readonly tools: ReadonlyArray<ToolDefinition>;
};

const TOOL_FAILURE = {
  tag: "tool_failure",
  message: "Tool call failed.",
} as const;
const TURN_FAILURE = {
  tag: "turn_failure",
  message: "Agent turn failed.",
} as const;
const INCOMPLETE_REPLY = {
  truncated: {
    tag: "incomplete_reply",
    message: "The reply was cut off.",
  },
  refused: {
    tag: "incomplete_reply",
    message: "The model declined to answer.",
  },
} as const;

const publicFailure = (failure: AgentLoopFailure): RenderedTurnFailure => {
  switch (failure.tag) {
    case "executor_failure":
      return TOOL_FAILURE;
    case "incomplete_reply":
      return INCOMPLETE_REPLY[failure.stop];
    case "duplicate_tool_call":
    case "max_turns":
    case "provider_failure":
      return TURN_FAILURE;
  }
};

export const assistantPlaceholderId = (turnId: TurnId): string =>
  `genui-assistant-${turnId}`;

export const assistantTextId = (turnId: TurnId): string =>
  `genui-assistant-text-${turnId}`;

const renderTextAppend = (turnId: TurnId, delta: string): string =>
  `<div hx-swap-oob="beforeend:#${assistantTextId(turnId)}">` +
  `${escapeHtml(delta)}</div>`;

const renderToolInsert = (
  turnId: TurnId,
  index: number,
  html: string,
): string =>
  `<div id="genui-tool-${turnId}-${index}" class="genui-tool-output" ` +
  `hx-swap-oob="beforeend:#${assistantPlaceholderId(turnId)}">${html}</div>`;

const renderWidgetHtml = (html: string): string =>
  `<div class="genui-widget">${html}</div>`;

const renderErrorChunk = (message: string): string =>
  `<div class="genui-error" data-tone="danger"><p>Error: ${
    escapeHtml(message)
  }</p></div>`;

/** A reporter that throws or rejects cannot change the public behavior. */
export const report = (
  reporter: GenUIErrorReporter,
  cause: unknown,
): void => {
  void Promise.try(() => reporter(cause)).catch(() => {});
};

export function buildGenUIHandler(
  options: GenUIHandlerOptions & { readonly reportError: GenUIErrorReporter },
): GenUIHandler {
  const { catalog, provider } = options;
  const maxTurns = options.maxTurns ?? 10;
  const systemParts = options.systemPrompt ? [options.systemPrompt] : [];
  systemParts.push(
    "You are a UI assistant. When appropriate, use the available widget tools to render interactive UI components. " +
      "Each tool renders a specific widget. Call the tool with the required props and the widget will be displayed to the user.",
  );
  if (options.includeGuidelines ?? true) {
    systemParts.push(catalog.guidelines());
  }
  const systemPrompt = systemParts.join("\n\n");
  const tools = catalog.toTools();

  return {
    tools,
    async *handleTurn({ turnId, message, history, signal }) {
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
            tools,
            maxTurns,
            signal: signal,
            executeTool(call) {
              const result = catalog.render(call.name, call.arguments);
              if (result.ok) {
                return {
                  output: renderWidgetHtml(result.value),
                  observation: `Widget "${call.name}" rendered successfully.`,
                };
              }
              const publicMessage = result.error.tag === "unknown_widget"
                ? `Unknown widget: ${result.error.widgetTag}`
                : result.error.message;
              return {
                output: renderErrorChunk(publicMessage),
                observation: `Widget "${call.name}" render failed.`,
                isError: true,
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
            case "failed":
              if (
                event.error.tag === "provider_failure" ||
                event.error.tag === "executor_failure"
              ) {
                report(options.reportError, event.error.cause);
              }
              yield { tag: "failed", error: publicFailure(event.error) };
              return;
          }
        }
      } catch (cause) {
        report(options.reportError, cause);
        yield { tag: "failed", error: TURN_FAILURE };
      }
    },
  };
}
