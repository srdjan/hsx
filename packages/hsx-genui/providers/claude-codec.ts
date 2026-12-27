/** Pure SSE and Anthropic stream protocol codec. */

import type { Fail, Ok, Result } from "@srdjan/hsx-widgets";
import type { StreamEvent, ToolCall } from "../provider.ts";

export type ClaudeProtocolFailureCode =
  | "malformed_sse"
  | "invalid_event"
  | "invalid_transition"
  | "invalid_tool_arguments"
  | "truncated_stream"
  | "api_error";

export type ClaudeProtocolFailure = {
  readonly code: ClaudeProtocolFailureCode;
  readonly message: string;
  /** Error type that the API reports, for the code `api_error`. */
  readonly errorType: string | undefined;
};

type Decoded<Value> = Result<Value, ClaudeProtocolFailure>;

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
  readonly invalidCall: Fail<ClaudeProtocolFailure> | undefined;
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

const decoded = <Value>(value: Value): Ok<Value> => ({
  ok: true,
  value: value,
});

const step = (
  state: ClaudeCodecState,
  events: readonly StreamEvent[],
): Ok<ClaudeCodecResult> => decoded({ state: state, events: events });

const failure = (
  code: ClaudeProtocolFailureCode,
  message: string,
): Fail<ClaudeProtocolFailure> => ({
  ok: false,
  error: { code: code, message: message, errorType: undefined },
});

const invalidEvent = (message: string): Fail<ClaudeProtocolFailure> =>
  failure("invalid_event", message);

const invalidTransition = (message: string): Fail<ClaudeProtocolFailure> =>
  failure("invalid_transition", message);

const readRecord = (
  value: unknown,
  field: string,
): Decoded<Record<string, unknown>> =>
  isRecord(value)
    ? decoded(value)
    : invalidEvent(`${field} must be an object.`);

const readString = (value: unknown, field: string): Decoded<string> =>
  typeof value === "string"
    ? decoded(value)
    : invalidEvent(`${field} must be a string.`);

const readIndex = (value: unknown): Decoded<number> =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? decoded(value)
    : invalidEvent("index must be a non-negative integer.");

const parseJson = (
  text: string,
  invalid: Fail<ClaudeProtocolFailure>,
): Decoded<unknown> => {
  try {
    return decoded(JSON.parse(text));
  } catch {
    return invalid;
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

/** Store the block that an event opens or extends. */
const putBlock = (
  state: ClaudeCodecState,
  index: number,
  block: ContentBlock,
  events: readonly StreamEvent[],
): Ok<ClaudeCodecResult> =>
  step({ ...state, blocks: replaceBlock(state.blocks, index, block) }, events);

const invalidArguments = (message: string): Fail<ClaudeProtocolFailure> =>
  failure("invalid_tool_arguments", message);

const parseToolCall = (block: ToolBlock): Decoded<ToolCall> => {
  const json = block.jsonChunks.join("");
  const args = json === ""
    ? decoded(block.initialInput)
    : parseJson(json, invalidArguments("Tool arguments are not valid JSON."));
  if (!args.ok) return args;
  return isRecord(args.value)
    ? decoded({ id: block.id, name: block.name, arguments: args.value })
    : invalidArguments("Tool arguments must be an object.");
};

/** A content block that is not text or a tool call. */
const openBlock = (
  blockType: string,
  content: Record<string, unknown>,
): Decoded<ContentBlock> => {
  if (blockType === "thinking") {
    const thinking = readString(content.thinking, "content_block.thinking");
    if (!thinking.ok) return thinking;
    const signature = readString(content.signature, "content_block.signature");
    if (!signature.ok) return signature;
    return decoded({
      tag: "thinking",
      start: content,
      thinking: thinking.value,
      signature: signature.value,
    });
  }
  if (blockType === "redacted_thinking") {
    return decoded({ tag: "redacted", start: content });
  }
  return decoded({ tag: "unknown" });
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
): Decoded<ClaudeCodecResult> => {
  const type = readString(raw.type, "type");
  if (!type.ok) return type;
  if (state.phase === "stopped") {
    return invalidTransition("An event followed message_stop.");
  }

  switch (type.value) {
    case "message_start": {
      if (state.phase !== "awaiting_message") {
        return invalidTransition("message_start was repeated.");
      }
      const message = readRecord(raw.message, "message");
      if (!message.ok) return message;
      return step({ ...state, phase: "streaming" }, []);
    }

    case "ping":
      return step(state, []);

    case "error": {
      const error = readRecord(raw.error, "error");
      if (!error.ok) return error;
      const errorType = readString(error.value.type, "error.type");
      if (!errorType.ok) return errorType;
      return {
        ok: false,
        error: {
          code: "api_error",
          message: `Anthropic reported an error: ${errorType.value}.`,
          errorType: errorType.value,
        },
      };
    }

    case "content_block_start": {
      if (state.phase !== "streaming") {
        return invalidTransition("content_block_start preceded message_start.");
      }
      const at = readIndex(raw.index);
      if (!at.ok) return at;
      const index = at.value;
      if (state.blocks.has(index)) {
        return invalidTransition(`Content block ${index} was already started.`);
      }
      const content = readRecord(raw.content_block, "content_block");
      if (!content.ok) return content;
      const start = content.value;
      const blockType = readString(start.type, "content_block.type");
      if (!blockType.ok) return blockType;
      if (blockType.value === "text") {
        const text = readString(start.text, "content_block.text");
        if (!text.ok) return text;
        return putBlock(
          state,
          index,
          { tag: "text", start: start, text: text.value },
          text.value === "" ? [] : [{ tag: "text", content: text.value }],
        );
      }
      if (blockType.value === "tool_use") {
        const id = readString(start.id, "content_block.id");
        if (!id.ok) return id;
        const name = readString(start.name, "content_block.name");
        if (!name.ok) return name;
        const input = readRecord(start.input, "content_block.input");
        if (!input.ok) return input;
        return putBlock(state, index, {
          tag: "tool",
          start: start,
          id: id.value,
          name: name.value,
          initialInput: input.value,
          jsonChunks: [],
        }, []);
      }
      const block = openBlock(blockType.value, start);
      return block.ok ? putBlock(state, index, block.value, []) : block;
    }

    case "content_block_delta": {
      if (state.phase !== "streaming") {
        return invalidTransition("content_block_delta preceded message_start.");
      }
      const at = readIndex(raw.index);
      if (!at.ok) return at;
      const index = at.value;
      const block = state.blocks.get(index);
      if (!block) {
        return invalidTransition(`Content block ${index} was not started.`);
      }
      const delta = readRecord(raw.delta, "delta");
      if (!delta.ok) return delta;
      const typed = readString(delta.value.type, "delta.type");
      if (!typed.ok) return typed;
      const deltaType = typed.value;
      if (block.tag === "unknown") return step(state, []);
      if (block.tag === "text" && deltaType === "text_delta") {
        const text = readString(delta.value.text, "delta.text");
        if (!text.ok) return text;
        return putBlock(
          state,
          index,
          { ...block, text: block.text + text.value },
          [{ tag: "text", content: text.value }],
        );
      }
      if (block.tag === "tool" && deltaType === "input_json_delta") {
        const json = readString(delta.value.partial_json, "delta.partial_json");
        if (!json.ok) return json;
        return putBlock(
          state,
          index,
          { ...block, jsonChunks: [...block.jsonChunks, json.value] },
          [],
        );
      }
      if (block.tag === "thinking" && deltaType === "thinking_delta") {
        const thinking = readString(delta.value.thinking, "delta.thinking");
        if (!thinking.ok) return thinking;
        return putBlock(
          state,
          index,
          { ...block, thinking: block.thinking + thinking.value },
          [],
        );
      }
      if (block.tag === "thinking" && deltaType === "signature_delta") {
        const signature = readString(delta.value.signature, "delta.signature");
        if (!signature.ok) return signature;
        return putBlock(
          state,
          index,
          { ...block, signature: block.signature + signature.value },
          [],
        );
      }
      if (!KNOWN_DELTA_TYPES.includes(deltaType)) return step(state, []);
      return invalidTransition(
        `Delta ${deltaType} does not match content block ${index}.`,
      );
    }

    case "content_block_stop": {
      if (state.phase !== "streaming") {
        return invalidTransition("content_block_stop preceded message_start.");
      }
      const at = readIndex(raw.index);
      if (!at.ok) return at;
      const index = at.value;
      const block = state.blocks.get(index);
      if (!block) {
        return invalidTransition(`Content block ${index} was not started.`);
      }
      const call = block.tag === "tool" ? parseToolCall(block) : undefined;
      if (call && !call.ok) {
        // The API can cut a reply inside the arguments. The stop reason, which
        // comes later, tells whether it did.
        return step({
          ...state,
          blocks: replaceBlock(state.blocks, index),
          invalidCall: call,
        }, []);
      }
      const sent = sentBlock(block, call?.value);
      return step({
        ...state,
        blocks: replaceBlock(state.blocks, index),
        content: sent ? [...state.content, [index, sent]] : state.content,
      }, call ? [{ tag: "tool_call", call: call.value }] : []);
    }

    case "message_delta": {
      if (state.phase !== "streaming") {
        return invalidTransition("message_delta preceded message_start.");
      }
      const delta = readRecord(raw.delta, "delta");
      if (!delta.ok) return delta;
      const given = delta.value.stop_reason;
      if (given === undefined || given === null) return step(state, []);
      const reason = readString(given, "delta.stop_reason");
      if (!reason.ok) return reason;
      return step({ ...state, stop: stopOf(reason.value) }, []);
    }

    case "message_stop": {
      if (state.phase !== "streaming") {
        return invalidTransition("message_stop preceded message_start.");
      }
      if (state.blocks.size > 0) {
        return invalidTransition("message_stop preceded content_block_stop.");
      }
      if (state.invalidCall && !state.stop) return state.invalidCall;
      const content = state.content.toSorted((a, b) => a[0] - b[0])
        .map((entry) => entry[1]);
      // The API accepts a reply with thinking only as it sent it.
      const thought = content.some((block) =>
        block.type === "thinking" || block.type === "redacted_thinking"
      );
      const done: StreamEvent = thought
        ? { tag: "done", native: { provider: "anthropic", content: content } }
        : { tag: "done" };
      return step(
        { ...state, phase: "stopped" },
        [state.stop ? { ...done, stop: state.stop } : done],
      );
    }

    // The API can add event types.
    default:
      return step(state, []);
  }
};

const consumeLine = (
  state: ClaudeCodecState,
  line: string,
): Decoded<ClaudeCodecResult> => {
  if (line !== "") {
    if (!line.startsWith("data:")) return step(state, []);
    const value = line.slice(5).replace(/^ /, "");
    return step({ ...state, dataLines: [...state.dataLines, value] }, []);
  }
  if (state.dataLines.length === 0) return step(state, []);
  const parsed = parseJson(
    state.dataLines.join("\n"),
    failure("malformed_sse", "SSE data is not valid JSON."),
  );
  if (!parsed.ok) return parsed;
  const event = readRecord(parsed.value, "event");
  if (!event.ok) return event;
  return consumeEvent({ ...state, dataLines: [] }, event.value);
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
  eof: boolean,
): Decoded<ClaudeCodecResult> => {
  const { lines, rest } = splitLines(previous.lineBuffer + text, eof);
  let state: ClaudeCodecState = { ...previous, lineBuffer: rest };
  let events: ReadonlyArray<StreamEvent> = [];
  // The empty line ends an event that the stream left open.
  for (const line of eof ? [...lines, ""] : lines) {
    const result = consumeLine(state, line);
    if (!result.ok) return result;
    state = result.value.state;
    events = [...events, ...result.value.events];
  }

  if (eof && (state.phase !== "stopped" || state.blocks.size > 0)) {
    return failure(
      "truncated_stream",
      "Anthropic stream ended before message_stop.",
    );
  }
  return step(state, events);
};
