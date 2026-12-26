/** Provider-neutral GenUI turn rendering over the shared agent loop. */

import { escapeHtml } from "@srdjan/hsx/core";
import type { ToolDefinition, WidgetCatalog } from "@srdjan/hsx-widgets";
import { createDesignGuidelines, formatForAI } from "@srdjan/hsx-widgets";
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

const renderTextReplacement = (turnId: TurnId, text: string): string =>
  `<div id="${assistantTextId(turnId)}" class="genui-text" ` +
  `hx-swap-oob="outerHTML"><p>${escapeHtml(text)}</p></div>`;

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
  `<div class="genui-error"><p>Error: ${escapeHtml(message)}</p></div>`;

const report = (
  reporter: GenUIErrorReporter | undefined,
  cause: unknown,
): void => {
  if (!reporter) return;
  try {
    void Promise.resolve(reporter(cause)).catch(() => {});
  } catch { /* reporting cannot change turn behavior */ }
};

export function createGenUIHandler(options: GenUIHandlerOptions): GenUIHandler {
  const { catalog, provider } = options;
  const maxTurns = options.maxTurns ?? 10;
  const systemParts = options.systemPrompt ? [options.systemPrompt] : [];
  systemParts.push(
    "You are a UI assistant. When appropriate, use the available widget tools to render interactive UI components. " +
      "Each tool renders a specific widget. Call the tool with the required props and the widget will be displayed to the user.",
  );
  if (options.includeGuidelines ?? true) {
    systemParts.push(formatForAI(createDesignGuidelines()));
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
      let accumulatedText = "";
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
              };
            },
          })
        ) {
          switch (event.tag) {
            case "text":
              accumulatedText += event.content;
              yield {
                tag: "frame",
                frame: {
                  event: "message",
                  data: renderTextReplacement(turnId, accumulatedText),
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
