// @light-fp adapter -- calls the Claude API
/** Claude Messages API adapter with explicit fetch and environment capabilities. */

import {
  type ClaudeCodecResult,
  type ClaudeCodecState,
  type ClaudeProtocolFailureCode,
  createClaudeCodecState,
  decodeClaudeStream,
} from "./claude-codec.ts";
import type { AIProvider, Message, StreamEvent } from "../provider.ts";

export class ClaudeProtocolError extends Error {
  readonly tag = "claude_protocol_error";
  override readonly name = "ClaudeProtocolError";

  constructor(
    readonly code: ClaudeProtocolFailureCode,
    message: string,
    /** Error type that the API reports, for the code `api_error`. */
    readonly errorType: string | undefined,
  ) {
    super(message);
  }
}

export type ClaudeProviderFailureCode =
  | "missing_api_key"
  | "transport_failure"
  | "http_failure"
  | "missing_body";

export class ClaudeProviderError extends Error {
  readonly tag = "claude_provider_error";

  constructor(
    readonly code: ClaudeProviderFailureCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ClaudeProviderError";
  }
}

export type ClaudeProviderOptions = {
  readonly apiKey?: string;
  readonly model?: string;
  readonly maxTokens?: number;
  readonly baseUrl?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly getEnv?: (name: string) => string | undefined;
};

type AnthropicContentBlock =
  | { readonly type: "text"; readonly text: string }
  | {
    readonly type: "tool_use";
    readonly id: string;
    readonly name: string;
    readonly input: Record<string, unknown>;
  }
  | {
    readonly type: "tool_result";
    readonly tool_use_id: string;
    readonly content: string;
    readonly is_error?: true;
  };

type AnthropicMessage = {
  readonly role: "user" | "assistant";
  readonly content:
    | string
    | ReadonlyArray<AnthropicContentBlock>
    | ReadonlyArray<Record<string, unknown>>;
};

const convertMessages = (
  messages: ReadonlyArray<Message>,
): {
  readonly system?: string;
  readonly messages: ReadonlyArray<AnthropicMessage>;
} => {
  let system: string | undefined;
  let converted: ReadonlyArray<AnthropicMessage> = [];
  // The results of parallel calls share one message, as the API expects.
  let results: AnthropicContentBlock[] = [];
  for (const message of messages) {
    if (message.role !== "tool_result") results = [];
    switch (message.role) {
      case "system":
        system = message.content;
        break;
      case "user":
        converted = [...converted, { role: "user", content: message.content }];
        break;
      case "tool_result":
        if (results.length === 0) {
          converted = [...converted, { role: "user", content: results }];
        }
        results.push({
          type: "tool_result",
          tool_use_id: message.toolCallId,
          content: message.content,
          ...(message.isError ? { is_error: true } : {}),
        });
        break;
      case "assistant": {
        // The API rejects a changed thinking block, so send the reply as it is.
        if (message.native?.provider === "anthropic") {
          converted = [
            ...converted,
            { role: "assistant", content: message.native.content },
          ];
          break;
        }
        if (!message.toolCalls) {
          converted = [
            ...converted,
            { role: "assistant", content: message.content },
          ];
          break;
        }
        const content: AnthropicContentBlock[] = message.content
          ? [{ type: "text", text: message.content }]
          : [];
        for (const call of message.toolCalls) {
          content.push({
            type: "tool_use",
            id: call.id,
            name: call.name,
            input: call.arguments,
          });
        }
        converted = [...converted, { role: "assistant", content }];
        break;
      }
    }
  }
  return system ? { system, messages: converted } : { messages: converted };
};

const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_SECONDS = 30;

/** The wait before the next attempt, or undefined when there must be none. */
const retryDelayMs = (
  response: Response,
  retries: number,
): number | undefined => {
  const busy = response.status === 429 || response.status === 529;
  if (!busy || retries >= MAX_RETRIES) return undefined;
  const seconds = Number(response.headers.get("retry-after") ?? Number.NaN);
  if (!(seconds >= 0)) return 1_000 * 2 ** retries;
  return seconds <= MAX_RETRY_AFTER_SECONDS ? seconds * 1_000 : undefined;
};

/** Rejects when the signal aborts, so a wait cannot outlive its turn. */
const pause = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });

/** A stream reports a failure to its reader as an exception. */
const decodeOrThrow = (
  state: ClaudeCodecState,
  text: string,
  eof: boolean,
): ClaudeCodecResult => {
  const result = decodeClaudeStream(state, text, eof);
  if (result.ok) return result.value;
  const { code, message, errorType } = result.error;
  throw new ClaudeProtocolError(code, message, errorType);
};

export function claudeProvider(
  options: ClaudeProviderOptions = {},
): AIProvider {
  const getEnv = options.getEnv ?? ((name: string) => Deno.env.get(name));
  const fetchCapability = options.fetch ?? globalThis.fetch;
  const apiKey = options.apiKey ?? getEnv("ANTHROPIC_API_KEY");
  const model = options.model ?? "claude-sonnet-4-6";
  const maxTokens = options.maxTokens ?? 4096;
  const baseUrl = options.baseUrl ?? "https://api.anthropic.com";

  if (!apiKey) {
    throw new ClaudeProviderError(
      "missing_api_key",
      "Anthropic API key is required.",
    );
  }

  return {
    async *stream(messages, tools, signal): AsyncIterable<StreamEvent> {
      const converted = convertMessages(messages);
      const body: Record<string, unknown> = {
        model,
        max_tokens: maxTokens,
        messages: converted.messages,
        stream: true,
      };
      if (converted.system) body.system = converted.system;
      if (tools.length > 0) {
        body.tools = tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.parameters,
        }));
      }

      const request = () =>
        fetchCapability(`${baseUrl}/v1/messages`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify(body),
          signal: signal,
        });
      let response: Response;
      try {
        response = await request();
        for (let retries = 0; !response.ok; retries++) {
          const delay = retryDelayMs(response, retries);
          if (delay === undefined) break;
          await response.body?.cancel();
          await pause(delay, signal);
          response = await request();
        }
      } catch {
        throw new ClaudeProviderError(
          "transport_failure",
          "Anthropic request failed.",
        );
      }

      if (!response.ok) {
        throw new ClaudeProviderError(
          "http_failure",
          `Anthropic request failed with status ${response.status}.`,
          response.status,
        );
      }
      if (!response.body) {
        throw new ClaudeProviderError(
          "missing_body",
          "Anthropic response did not include a stream body.",
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let codec = createClaudeCodecState();
      let exhausted = false;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) {
            exhausted = true;
            break;
          }
          const result = decodeOrThrow(
            codec,
            decoder.decode(chunk.value, { stream: true }),
            false,
          );
          codec = result.state;
          for (const event of result.events) yield event;
        }
      } finally {
        if (!exhausted) {
          try {
            void reader.cancel().catch(() => {});
          } catch { /* cancellation cannot mask the provider outcome */ }
        }
        reader.releaseLock();
      }
      const result = decodeOrThrow(codec, decoder.decode(), true);
      for (const event of result.events) yield event;
    },
  };
}
