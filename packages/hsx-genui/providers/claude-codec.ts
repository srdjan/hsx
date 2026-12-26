/** Pure SSE and Anthropic stream protocol codec. */

import type { StreamEvent, ToolCall } from "../provider.ts";

export type ClaudeProtocolFailureCode =
  | "malformed_sse"
  | "invalid_event"
  | "invalid_transition"
  | "invalid_tool_arguments"
  | "truncated_stream"
  | "api_error";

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

type TextBlock = { readonly tag: "text" };
type ToolBlock = {
  readonly tag: "tool";
  readonly id: string;
  readonly name: string;
  readonly initialInput: Record<string, unknown>;
  readonly jsonChunks: ReadonlyArray<string>;
};
type UnknownBlock = { readonly tag: "unknown" };
type ContentBlock = TextBlock | ToolBlock | UnknownBlock;

export type ClaudeCodecState = {
  readonly lineBuffer: string;
  readonly dataLines: ReadonlyArray<string>;
  readonly phase: "awaiting_message" | "streaming" | "stopped";
  readonly blocks: ReadonlyMap<number, ContentBlock>;
};

export type ClaudeCodecResult = {
  readonly state: ClaudeCodecState;
  readonly events: ReadonlyArray<StreamEvent>;
};

export const createClaudeCodecState = (): ClaudeCodecState => ({
  lineBuffer: "",
  dataLines: [],
  phase: "awaiting_message",
  blocks: new Map(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const invalidEvent = (message: string): never => {
  throw new ClaudeProtocolError("invalid_event", message, undefined);
};

const invalidTransition = (message: string): never => {
  throw new ClaudeProtocolError("invalid_transition", message, undefined);
};

const invalidArguments = (message: string): never => {
  throw new ClaudeProtocolError("invalid_tool_arguments", message, undefined);
};

const apiError = (errorType: string): never => {
  throw new ClaudeProtocolError(
    "api_error",
    `Anthropic reported an error: ${errorType}.`,
    errorType,
  );
};

const requireRecord = (
  value: unknown,
  field: string,
): Record<string, unknown> =>
  isRecord(value) ? value : invalidEvent(`${field} must be an object.`);

const requireString = (value: unknown, field: string): string =>
  typeof value === "string"
    ? value
    : invalidEvent(`${field} must be a string.`);

const requireIndex = (value: unknown): number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : invalidEvent("index must be a non-negative integer.");

const parseEvent = (data: string): Record<string, unknown> => {
  try {
    return requireRecord(JSON.parse(data), "event");
  } catch (cause) {
    if (cause instanceof ClaudeProtocolError) throw cause;
    throw new ClaudeProtocolError(
      "malformed_sse",
      "SSE data is not valid JSON.",
      undefined,
    );
  }
};

const replaceBlock = (
  blocks: ReadonlyMap<number, ContentBlock>,
  index: number,
  block?: ContentBlock,
): ReadonlyMap<number, ContentBlock> => {
  const next = new Map(blocks);
  if (block) next.set(index, block);
  else next.delete(index);
  return next;
};

const parseToolCall = (block: ToolBlock): ToolCall => {
  const json = block.jsonChunks.join("");
  if (json === "") {
    return { id: block.id, name: block.name, arguments: block.initialInput };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return invalidArguments("Tool arguments are not valid JSON.");
  }
  if (!isRecord(parsed)) {
    return invalidArguments("Tool arguments must be an object.");
  }
  return { id: block.id, name: block.name, arguments: parsed };
};

const consumeEvent = (
  state: ClaudeCodecState,
  raw: Record<string, unknown>,
): ClaudeCodecResult => {
  const type = requireString(raw.type, "type");
  if (state.phase === "stopped") {
    return invalidTransition("An event followed message_stop.");
  }

  switch (type) {
    case "message_start":
      if (state.phase !== "awaiting_message") {
        return invalidTransition("message_start was repeated.");
      }
      requireRecord(raw.message, "message");
      return { state: { ...state, phase: "streaming" }, events: [] };

    case "ping":
      return { state, events: [] };

    case "error": {
      const error = requireRecord(raw.error, "error");
      return apiError(requireString(error.type, "error.type"));
    }

    case "content_block_start": {
      if (state.phase !== "streaming") {
        return invalidTransition("content_block_start preceded message_start.");
      }
      const index = requireIndex(raw.index);
      if (state.blocks.has(index)) {
        return invalidTransition(`Content block ${index} was already started.`);
      }
      const content = requireRecord(raw.content_block, "content_block");
      const blockType = requireString(content.type, "content_block.type");
      if (blockType === "text") {
        const text = requireString(content.text, "content_block.text");
        return {
          state: {
            ...state,
            blocks: replaceBlock(state.blocks, index, { tag: "text" }),
          },
          events: text === "" ? [] : [{ tag: "text", content: text }],
        };
      }
      if (blockType === "tool_use") {
        const block: ToolBlock = {
          tag: "tool",
          id: requireString(content.id, "content_block.id"),
          name: requireString(content.name, "content_block.name"),
          initialInput: requireRecord(content.input, "content_block.input"),
          jsonChunks: [],
        };
        return {
          state: { ...state, blocks: replaceBlock(state.blocks, index, block) },
          events: [],
        };
      }
      return {
        state: {
          ...state,
          blocks: replaceBlock(state.blocks, index, { tag: "unknown" }),
        },
        events: [],
      };
    }

    case "content_block_delta": {
      if (state.phase !== "streaming") {
        return invalidTransition("content_block_delta preceded message_start.");
      }
      const index = requireIndex(raw.index);
      const block = state.blocks.get(index);
      if (!block) {
        return invalidTransition(`Content block ${index} was not started.`);
      }
      const delta = requireRecord(raw.delta, "delta");
      const deltaType = requireString(delta.type, "delta.type");
      if (block.tag === "unknown") return { state: state, events: [] };
      if (block.tag === "text" && deltaType === "text_delta") {
        return {
          state,
          events: [{
            tag: "text",
            content: requireString(delta.text, "delta.text"),
          }],
        };
      }
      if (block.tag === "tool" && deltaType === "input_json_delta") {
        const next: ToolBlock = {
          ...block,
          jsonChunks: [
            ...block.jsonChunks,
            requireString(delta.partial_json, "delta.partial_json"),
          ],
        };
        return {
          state: { ...state, blocks: replaceBlock(state.blocks, index, next) },
          events: [],
        };
      }
      if (deltaType !== "text_delta" && deltaType !== "input_json_delta") {
        return { state: state, events: [] };
      }
      return invalidTransition(
        `Delta ${deltaType} does not match content block ${index}.`,
      );
    }

    case "content_block_stop": {
      if (state.phase !== "streaming") {
        return invalidTransition("content_block_stop preceded message_start.");
      }
      const index = requireIndex(raw.index);
      const block = state.blocks.get(index);
      if (!block) {
        return invalidTransition(`Content block ${index} was not started.`);
      }
      return {
        state: { ...state, blocks: replaceBlock(state.blocks, index) },
        events: block.tag === "tool"
          ? [{ tag: "tool_call", call: parseToolCall(block) }]
          : [],
      };
    }

    case "message_delta":
      if (state.phase !== "streaming") {
        return invalidTransition("message_delta preceded message_start.");
      }
      requireRecord(raw.delta, "delta");
      return { state, events: [] };

    case "message_stop":
      if (state.phase !== "streaming") {
        return invalidTransition("message_stop preceded message_start.");
      }
      if (state.blocks.size > 0) {
        return invalidTransition("message_stop preceded content_block_stop.");
      }
      return {
        state: { ...state, phase: "stopped" },
        events: [{ tag: "done" }],
      };

    // The API can add event types.
    default:
      return { state: state, events: [] };
  }
};

const consumeLine = (
  state: ClaudeCodecState,
  line: string,
): ClaudeCodecResult => {
  if (line !== "") {
    if (line.startsWith(":")) return { state, events: [] };
    if (!line.startsWith("data:")) return { state, events: [] };
    const value = line.slice(5).replace(/^ /, "");
    return {
      state: { ...state, dataLines: [...state.dataLines, value] },
      events: [],
    };
  }
  if (state.dataLines.length === 0) return { state, events: [] };
  const eventState = { ...state, dataLines: [] };
  return consumeEvent(eventState, parseEvent(state.dataLines.join("\n")));
};

const splitLines = (
  value: string,
  eof: boolean,
): { readonly lines: ReadonlyArray<string>; readonly rest: string } => {
  const lines: string[] = [];
  let start = 0;
  let index = 0;
  while (index < value.length) {
    const character = value[index];
    if (character !== "\r" && character !== "\n") {
      index++;
      continue;
    }
    if (character === "\r" && index + 1 === value.length && !eof) break;
    lines.push(value.slice(start, index));
    index += character === "\r" && value[index + 1] === "\n" ? 2 : 1;
    start = index;
  }
  const rest = value.slice(start);
  return eof && rest !== ""
    ? { lines: [...lines, rest], rest: "" }
    : { lines, rest };
};

/** Consume decoded text. Pass eof only after flushing the TextDecoder. */
export const decodeClaudeStream = (
  previous: ClaudeCodecState,
  text: string,
  eof = false,
): ClaudeCodecResult => {
  const { lines, rest } = splitLines(previous.lineBuffer + text, eof);
  let state: ClaudeCodecState = { ...previous, lineBuffer: rest };
  let events: ReadonlyArray<StreamEvent> = [];
  for (const line of lines) {
    const result = consumeLine(state, line);
    state = result.state;
    events = [...events, ...result.events];
  }

  if (eof && state.dataLines.length > 0) {
    const result = consumeLine(state, "");
    state = result.state;
    events = [...events, ...result.events];
  }
  if (eof && (state.phase !== "stopped" || state.blocks.size > 0)) {
    throw new ClaudeProtocolError(
      "truncated_stream",
      "Anthropic stream ended before message_stop.",
      undefined,
    );
  }
  return { state, events };
};
