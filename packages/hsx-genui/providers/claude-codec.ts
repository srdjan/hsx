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

/** `start` is the block of content_block_start. Deltas add to the other fields. */
type TextBlock = {
  readonly tag: "text";
  readonly start: Record<string, unknown>;
  readonly text: string;
};
type ToolBlock = {
  readonly tag: "tool";
  readonly start: Record<string, unknown>;
  readonly id: string;
  readonly name: string;
  readonly initialInput: Record<string, unknown>;
  readonly jsonChunks: ReadonlyArray<string>;
};
type ThinkingBlock = {
  readonly tag: "thinking";
  readonly start: Record<string, unknown>;
  readonly thinking: string;
  readonly signature: string;
};
type RedactedBlock = {
  readonly tag: "redacted";
  readonly start: Record<string, unknown>;
};
type UnknownBlock = { readonly tag: "unknown" };
type ContentBlock =
  | TextBlock
  | ToolBlock
  | ThinkingBlock
  | RedactedBlock
  | UnknownBlock;

const KNOWN_DELTA_TYPES: readonly string[] = [
  "text_delta",
  "input_json_delta",
  "thinking_delta",
  "signature_delta",
];

export type ClaudeCodecState = {
  readonly lineBuffer: string;
  readonly dataLines: ReadonlyArray<string>;
  readonly phase: "awaiting_message" | "streaming" | "stopped";
  readonly blocks: ReadonlyMap<number, ContentBlock>;
  /** Stopped blocks with their index, as a later request sends them back. */
  readonly content: readonly (readonly [number, Record<string, unknown>])[];
  readonly stop: "truncated" | "refused" | undefined;
  /** Why the arguments of a stopped tool call are not usable. */
  readonly invalidCall: string | undefined;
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
  content: [],
  stop: undefined,
  invalidCall: undefined,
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

/** The call, or why its arguments are not usable. */
const parseToolCall = (block: ToolBlock): ToolCall | string => {
  const json = block.jsonChunks.join("");
  if (json === "") {
    return { id: block.id, name: block.name, arguments: block.initialInput };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return "Tool arguments are not valid JSON.";
  }
  if (!isRecord(parsed)) {
    return "Tool arguments must be an object.";
  }
  return { id: block.id, name: block.name, arguments: parsed };
};

/** A content block that is not text or a tool call. */
const openBlock = (
  blockType: string,
  content: Record<string, unknown>,
): ContentBlock => {
  if (blockType === "thinking") {
    return {
      tag: "thinking",
      start: content,
      thinking: requireString(content.thinking, "content_block.thinking"),
      signature: requireString(content.signature, "content_block.signature"),
    };
  }
  if (blockType === "redacted_thinking") {
    return { tag: "redacted", start: content };
  }
  return { tag: "unknown" };
};

/** The block as a later request sends it back. Empty text has no such form. */
const sentBlock = (
  block: ContentBlock,
  call: ToolCall | undefined,
): Record<string, unknown> | undefined => {
  switch (block.tag) {
    case "text":
      return block.text === ""
        ? undefined
        : { ...block.start, text: block.text };
    case "tool":
      return { ...block.start, input: call?.arguments };
    case "thinking":
      return {
        ...block.start,
        thinking: block.thinking,
        signature: block.signature,
      };
    case "redacted":
      return block.start;
    case "unknown":
      return undefined;
  }
};

const COMPLETE_STOP_REASONS: readonly string[] = [
  "end_turn",
  "stop_sequence",
  "tool_use",
];

const stopOf = (reason: string): ClaudeCodecState["stop"] => {
  if (reason === "refusal") return "refused";
  if (COMPLETE_STOP_REASONS.includes(reason)) return undefined;
  return "truncated";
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
            blocks: replaceBlock(state.blocks, index, {
              tag: "text",
              start: content,
              text: text,
            }),
          },
          events: text === "" ? [] : [{ tag: "text", content: text }],
        };
      }
      if (blockType === "tool_use") {
        const block: ToolBlock = {
          tag: "tool",
          start: content,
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
      const block = openBlock(blockType, content);
      return {
        state: { ...state, blocks: replaceBlock(state.blocks, index, block) },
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
      const grow = (
        next: ContentBlock,
        events: readonly StreamEvent[],
      ): ClaudeCodecResult => ({
        state: { ...state, blocks: replaceBlock(state.blocks, index, next) },
        events: events,
      });
      if (block.tag === "text" && deltaType === "text_delta") {
        const text = requireString(delta.text, "delta.text");
        return grow({ ...block, text: block.text + text }, [
          { tag: "text", content: text },
        ]);
      }
      if (block.tag === "tool" && deltaType === "input_json_delta") {
        const json = requireString(delta.partial_json, "delta.partial_json");
        return grow(
          { ...block, jsonChunks: [...block.jsonChunks, json] },
          [],
        );
      }
      if (block.tag === "thinking" && deltaType === "thinking_delta") {
        const thinking = requireString(delta.thinking, "delta.thinking");
        return grow({ ...block, thinking: block.thinking + thinking }, []);
      }
      if (block.tag === "thinking" && deltaType === "signature_delta") {
        const signature = requireString(delta.signature, "delta.signature");
        return grow({ ...block, signature: block.signature + signature }, []);
      }
      if (!KNOWN_DELTA_TYPES.includes(deltaType)) {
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
      const call = block.tag === "tool" ? parseToolCall(block) : undefined;
      if (typeof call === "string") {
        // The API can cut a reply inside the arguments. The stop reason, which
        // comes later, tells whether it did.
        return {
          state: {
            ...state,
            blocks: replaceBlock(state.blocks, index),
            invalidCall: call,
          },
          events: [],
        };
      }
      const sent = sentBlock(block, call);
      return {
        state: {
          ...state,
          blocks: replaceBlock(state.blocks, index),
          content: sent ? [...state.content, [index, sent]] : state.content,
        },
        events: call ? [{ tag: "tool_call", call: call }] : [],
      };
    }

    case "message_delta": {
      if (state.phase !== "streaming") {
        return invalidTransition("message_delta preceded message_start.");
      }
      const reason = requireRecord(raw.delta, "delta").stop_reason;
      if (reason === undefined || reason === null) {
        return { state: state, events: [] };
      }
      const stop = stopOf(requireString(reason, "delta.stop_reason"));
      return { state: { ...state, stop: stop }, events: [] };
    }

    case "message_stop": {
      if (state.phase !== "streaming") {
        return invalidTransition("message_stop preceded message_start.");
      }
      if (state.blocks.size > 0) {
        return invalidTransition("message_stop preceded content_block_stop.");
      }
      if (state.invalidCall && !state.stop) {
        return invalidArguments(state.invalidCall);
      }
      const content = state.content.toSorted((a, b) => a[0] - b[0])
        .map((entry) => entry[1]);
      // The API accepts a reply with thinking only as it sent it.
      const thought = content.some((block) =>
        block.type === "thinking" || block.type === "redacted_thinking"
      );
      const done: StreamEvent = thought
        ? { tag: "done", native: { provider: "anthropic", content: content } }
        : { tag: "done" };
      return {
        state: { ...state, phase: "stopped" },
        events: [state.stop ? { ...done, stop: state.stop } : done],
      };
    }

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
