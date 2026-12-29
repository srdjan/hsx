/**
 * Provider-neutral agent loop with explicit provider and tool capabilities.
 *
 * The loop owns transcript construction and termination policy. Adapters own
 * tool execution, presentation, reporting, and transport framing.
 *
 * @module agent-loop
 */

import type { ToolDefinition } from "@srdjan/hsx-widgets";
import type { AIProvider, Message, StreamEvent, ToolCall } from "./provider.ts";

export type ToolExecution<Output> = {
  readonly output: Output;
  readonly observation: string;
  /** The call failed, and `observation` says why. Absent means success. */
  readonly isError?: boolean;
};

export type ExecuteTool<Output> = (
  call: ToolCall,
) => ToolExecution<Output> | Promise<ToolExecution<Output>>;

export type AgentLoopFailure =
  | { readonly tag: "duplicate_tool_call"; readonly callId: string }
  | { readonly tag: "max_turns"; readonly maxTurns: number }
  | {
    readonly tag: "incomplete_reply";
    readonly stop: "truncated" | "refused";
  }
  | { readonly tag: "provider_failure"; readonly cause: unknown }
  | {
    readonly tag: "executor_failure";
    readonly call: ToolCall;
    readonly cause: unknown;
  };

export type AgentLoopEvent<Output> =
  | { readonly tag: "text"; readonly content: string }
  | {
    readonly tag: "tool_output";
    readonly call: ToolCall;
    readonly output: Output;
  }
  | { readonly tag: "transcript"; readonly message: Message }
  | { readonly tag: "completed"; readonly messages: ReadonlyArray<Message> }
  | { readonly tag: "failed"; readonly error: AgentLoopFailure };

export type RunAgentLoopOptions<Output> = {
  readonly provider: AIProvider;
  readonly messages: ReadonlyArray<Message>;
  readonly tools: ReadonlyArray<ToolDefinition>;
  readonly executeTool: ExecuteTool<Output>;
  readonly maxTurns: number;
  readonly signal?: AbortSignal;
};

const incompleteProviderStream = (): Error =>
  new Error("AI provider stream ended before its done event.");
const TOOL_FAILURE_OBSERVATION = "Tool call failed.";

/** Run one complete provider/tool interaction without ambient capabilities. */
export async function* runAgentLoop<Output>(
  options: RunAgentLoopOptions<Output>,
): AsyncIterable<AgentLoopEvent<Output>> {
  let messages = [...options.messages];
  const callIds = new Set<string>();

  for (let turn = 0; turn < options.maxTurns; turn++) {
    let text = "";
    let calls: ReadonlyArray<ToolCall> = [];
    let done: Extract<StreamEvent, { readonly tag: "done" }> | undefined;

    try {
      for await (
        const event of options.provider.stream(
          messages,
          options.tools,
          options.signal,
        )
      ) {
        if (event.tag === "done") {
          done = event;
          break;
        }

        if (event.tag === "text") {
          text += event.content;
          yield event;
          continue;
        }

        const { call } = event;
        if (callIds.has(call.id)) {
          yield {
            tag: "failed",
            error: { tag: "duplicate_tool_call", callId: call.id },
          };
          return;
        }
        callIds.add(call.id);
        calls = [...calls, call];
      }
    } catch (cause) {
      if (options.signal?.aborted) return;
      yield { tag: "failed", error: { tag: "provider_failure", cause } };
      return;
    }

    // A provider can ignore the signal. No tool runs after the abort.
    if (options.signal?.aborted) return;
    if (!done) {
      yield {
        tag: "failed",
        error: {
          tag: "provider_failure",
          cause: incompleteProviderStream(),
        },
      };
      return;
    }

    // An incomplete reply can hold a partial tool call, so none runs.
    if (done.stop === "truncated" || done.stop === "refused") {
      if (done.stop === "truncated" && text.trim() !== "") {
        yield {
          tag: "transcript",
          message: { role: "assistant", content: text },
        };
      }
      yield {
        tag: "failed",
        error: { tag: "incomplete_reply", stop: done.stop },
      };
      return;
    }

    // Claude rejects a history with an assistant message that has no visible text.
    if (text.trim() === "" && calls.length === 0) {
      yield { tag: "completed", messages: messages };
      return;
    }

    const assistant: Message = {
      role: "assistant",
      content: text,
      ...(calls.length === 0 ? {} : { toolCalls: calls }),
      ...(done.native ? { native: done.native } : {}),
    };
    messages = [...messages, assistant];
    yield { tag: "transcript", message: assistant };

    for (let callIndex = 0; callIndex < calls.length; callIndex++) {
      const call = calls[callIndex];
      let execution: ToolExecution<Output>;
      try {
        execution = await options.executeTool(call);
      } catch (cause) {
        for (const pending of calls.slice(callIndex)) {
          yield {
            tag: "transcript",
            message: {
              role: "tool_result",
              toolCallId: pending.id,
              content: TOOL_FAILURE_OBSERVATION,
              isError: true,
            },
          };
        }
        yield {
          tag: "failed",
          error: { tag: "executor_failure", call: call, cause: cause },
        };
        return;
      }
      const result: Message = {
        role: "tool_result",
        toolCallId: call.id,
        content: execution.observation,
        isError: execution.isError ?? false,
      };
      messages = [...messages, result];
      yield { tag: "transcript", message: result };
      yield { tag: "tool_output", call, output: execution.output };
    }

    if (calls.length === 0) {
      yield { tag: "completed", messages };
      return;
    }
  }

  yield {
    tag: "failed",
    error: { tag: "max_turns", maxTurns: options.maxTurns },
  };
}
