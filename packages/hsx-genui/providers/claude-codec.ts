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
  readonly start: Readonly<Record<string, unknown>>;
  readonly text: string;
};
type ToolBlock = {
  readonly tag: "tool";
  readonly start: Readonly<Record<string, unknown>>;
  readonly id: string;
  readonly name: string;
  readonly initialInput: Readonly<Record<string, unknown>>;
  readonly json: string;
};
type ThinkingBlock = {
  readonly tag: "thinking";
  readonly start: Readonly<Record<string, unknown>>;
  readonly thinking: string;
  readonly signature: string;
};
type RedactedBlock = {
  readonly tag: "redacted";
  readonly start: Readonly<Record<string, unknown>>;
};
type UnknownBlock = { readonly tag: "unknown" };
type ContentBlock =
  | TextBlock
  | ToolBlock
  | ThinkingBlock
  | RedactedBlock
  | UnknownBlock;

export type ClaudeCodecState = {
  readonly lineBuffer: string;
  readonly dataLines: ReadonlyArray<string>;
  readonly phase: "awaiting_message" | "streaming" | "stopped";
  readonly blocks: ReadonlyMap<number, ContentBlock>;
  /** Stopped blocks with their index, as a later request sends them back. */
  readonly content:
    readonly (readonly [number, Readonly<Record<string, unknown>>])[];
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

const andThen = <From, To>(
  result: Decoded<From>,
  next: (value: From) => Decoded<To>,
): Decoded<To> => result.ok ? next(result.value) : result;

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

const parseToolCall = (block: ToolBlock): Decoded<ToolCall> =>
  andThen(
    block.json === "" ? decoded(block.initialInput) : parseJson(
      block.json,
      invalidArguments("Tool arguments are not valid JSON."),
    ),
    (args) =>
      isRecord(args)
        ? decoded({ id: block.id, name: block.name, arguments: args })
        : invalidArguments("Tool arguments must be an object."),
  );

const openBlock = (start: Record<string, unknown>): Decoded<ContentBlock> => {
  const text = (name: string): Decoded<string> =>
    readString(start[name], `content_block.${name}`);
  return andThen(text("type"), (type): Decoded<ContentBlock> => {
    switch (type) {
      case "text":
        return andThen(
          text("text"),
          (value) => decoded({ tag: "text", start: start, text: value }),
        );
      case "tool_use":
        return andThen(
          text("id"),
          (id) =>
            andThen(text("name"), (name) =>
              andThen(
                readRecord(start.input, "content_block.input"),
                (input) =>
                  decoded({
                    tag: "tool",
                    start: start,
                    id: id,
                    name: name,
                    initialInput: input,
                    json: "",
                  }),
              )),
        );
      case "thinking":
        return andThen(
          text("thinking"),
          (thinking) =>
            andThen(text("signature"), (signature) =>
              decoded({
                tag: "thinking",
                start: start,
                thinking: thinking,
                signature: signature,
              })),
        );
      case "redacted_thinking":
        return decoded({ tag: "redacted", start: start });
      // The API can add block types.
      default:
        return decoded({ tag: "unknown" });
    }
  });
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

const startBlock = (
  state: ClaudeCodecState,
  raw: Record<string, unknown>,
): Decoded<ClaudeCodecResult> =>
  andThen(
    readIndex(raw.index),
    (index) =>
      state.blocks.has(index)
        ? invalidTransition(`Content block ${index} was already started.`)
        : andThen(readRecord(raw.content_block, "content_block"), (start) =>
          andThen(openBlock(start), (block) =>
            putBlock(
              state,
              index,
              block,
              block.tag === "text" && block.text !== ""
                ? [{ tag: "text", content: block.text }]
                : [],
            ))),
  );

/** The block that an event names, which must be open. */
const openBlockAt = (
  state: ClaudeCodecState,
  raw: Record<string, unknown>,
): Decoded<readonly [number, ContentBlock]> =>
  andThen(readIndex(raw.index), (index) => {
    const block = state.blocks.get(index);
    return block
      ? decoded([index, block])
      : invalidTransition(`Content block ${index} was not started.`);
  });

const extendBlock = (
  state: ClaudeCodecState,
  index: number,
  block: ContentBlock,
  delta: Record<string, unknown>,
): Decoded<ClaudeCodecResult> => {
  const text = (name: string): Decoded<string> =>
    readString(delta[name], `delta.${name}`);
  return andThen(text("type"), (type) => {
    const mismatch = invalidTransition(
      `Delta ${type} does not match content block ${index}.`,
    );
    if (block.tag === "unknown") return step(state, []);
    switch (type) {
      case "text_delta":
        return block.tag !== "text"
          ? mismatch
          : andThen(text("text"), (more) =>
            putBlock(state, index, { ...block, text: block.text + more }, [
              { tag: "text", content: more },
            ]));
      case "input_json_delta":
        return block.tag !== "tool"
          ? mismatch
          : andThen(text("partial_json"), (more) =>
            putBlock(state, index, { ...block, json: block.json + more }, []));
      case "thinking_delta":
        return block.tag !== "thinking"
          ? mismatch
          : andThen(text("thinking"), (more) =>
            putBlock(
              state,
              index,
              { ...block, thinking: block.thinking + more },
              [],
            ));
      case "signature_delta":
        return block.tag !== "thinking"
          ? mismatch
          : andThen(text("signature"), (more) =>
            putBlock(
              state,
              index,
              { ...block, signature: block.signature + more },
              [],
            ));
      // The API can add delta types.
      default:
        return step(state, []);
    }
  });
};

const stopBlock = (
  state: ClaudeCodecState,
  index: number,
  block: ContentBlock,
): Ok<ClaudeCodecResult> => {
  const blocks = replaceBlock(state.blocks, index);
  const call = block.tag === "tool" ? parseToolCall(block) : undefined;
  // The API can cut a reply inside the arguments. The stop reason, which comes
  // later, tells whether it did.
  if (call && !call.ok) {
    return step({ ...state, blocks: blocks, invalidCall: call }, []);
  }
  const sent = sentBlock(block, call?.value);
  return step({
    ...state,
    blocks: blocks,
    content: sent ? [...state.content, [index, sent]] : state.content,
  }, call ? [{ tag: "tool_call", call: call.value }] : []);
};

const stopMessage = (state: ClaudeCodecState): Decoded<ClaudeCodecResult> => {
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
};

/** The events that are legal only after message_start. */
const STREAMING_EVENTS: readonly string[] = [
  "content_block_start",
  "content_block_delta",
  "content_block_stop",
  "message_delta",
  "message_stop",
];

const transition = (
  state: ClaudeCodecState,
  type: string,
  raw: Record<string, unknown>,
): Decoded<ClaudeCodecResult> => {
  if (state.phase === "stopped") {
    return invalidTransition("An event followed message_stop.");
  }
  if (STREAMING_EVENTS.includes(type) && state.phase !== "streaming") {
    return invalidTransition(`${type} preceded message_start.`);
  }
  switch (type) {
    case "message_start":
      return state.phase === "streaming"
        ? invalidTransition("message_start was repeated.")
        : andThen(
          readRecord(raw.message, "message"),
          () => step({ ...state, phase: "streaming" }, []),
        );
    case "error":
      return andThen(
        readRecord(raw.error, "error"),
        (error) =>
          andThen(readString(error.type, "error.type"), (errorType) => ({
            ok: false,
            error: {
              code: "api_error",
              message: `Anthropic reported an error: ${errorType}.`,
              errorType: errorType,
            },
          })),
      );
    case "content_block_start":
      return startBlock(state, raw);
    case "content_block_delta":
      return andThen(
        openBlockAt(state, raw),
        ([index, block]) =>
          andThen(
            readRecord(raw.delta, "delta"),
            (delta) => extendBlock(state, index, block, delta),
          ),
      );
    case "content_block_stop":
      return andThen(
        openBlockAt(state, raw),
        ([index, block]) => stopBlock(state, index, block),
      );
    case "message_delta":
      return andThen(
        readRecord(raw.delta, "delta"),
        (delta) =>
          delta.stop_reason === undefined || delta.stop_reason === null
            ? step(state, [])
            : andThen(
              readString(delta.stop_reason, "delta.stop_reason"),
              (reason) => step({ ...state, stop: stopOf(reason) }, []),
            ),
      );
    case "message_stop":
      return stopMessage(state);
    // A ping has no effect, and the API can add event types.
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
  return andThen(
    parsed,
    (json) =>
      andThen(
        readRecord(json, "event"),
        (raw) =>
          andThen(readString(raw.type, "type"), (type) =>
            transition({ ...state, dataLines: [] }, type, raw)),
      ),
  );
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
