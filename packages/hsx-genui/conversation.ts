/** Durable conversation repository port and in-memory adapter. */

import type { Message, ToolCall } from "./provider.ts";

export type ConversationId = string & {
  readonly __conversationIdBrand: unique symbol;
};
export type TurnId = string & { readonly __turnIdBrand: unique symbol };

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

const invalidId = (label: string): never => {
  throw new TypeError(`Invalid ${label}.`);
};

export const parseConversationId = (
  value: string,
): ConversationId | undefined =>
  ID_PATTERN.test(value) ? value as ConversationId : undefined;

export const parseTurnId = (value: string): TurnId | undefined =>
  ID_PATTERN.test(value) ? value as TurnId : undefined;

export const asConversationId = (value: string): ConversationId =>
  parseConversationId(value) ?? invalidId("conversation ID");

export const asTurnId = (value: string): TurnId =>
  parseTurnId(value) ?? invalidId("turn ID");

export type TurnState =
  | { readonly tag: "pending" }
  | { readonly tag: "running"; readonly claimedAt: number }
  | { readonly tag: "completed"; readonly completedAt: number }
  | { readonly tag: "failed"; readonly failedAt: number };

export type StoredFrame = {
  readonly id: string;
  readonly sequence: number;
  readonly event: string;
  readonly data: string;
  readonly createdAt: number;
};

export type Turn = {
  readonly id: TurnId;
  readonly conversationId: ConversationId;
  readonly userMessageIndex: number;
  readonly state: TurnState;
  readonly frames: ReadonlyArray<StoredFrame>;
  readonly createdAt: number;
  readonly updatedAt: number;
};

export type Conversation = {
  readonly id: ConversationId;
  /** Owner that started the conversation. A repository must keep it. */
  readonly owner?: string;
  readonly messages: ReadonlyArray<Message>;
  readonly turns: ReadonlyArray<Turn>;
  readonly createdAt: number;
  readonly updatedAt: number;
};

export type TurnLookup = {
  readonly conversation: Conversation;
  readonly turn: Turn;
};

export type TurnClaim =
  | ({ readonly tag: "claimed" } & TurnLookup)
  | ({ readonly tag: "existing" } & TurnLookup)
  | { readonly tag: "not_found" };

export type FrameDraft = {
  readonly event: string;
  readonly data: string;
};

export type ConversationRepository = {
  readonly createConversation: (owner?: string) => Promise<Conversation>;
  readonly getConversation: (
    id: ConversationId,
  ) => Promise<Conversation | undefined>;
  readonly createTurn: (
    conversationId: ConversationId,
    userMessage: string,
  ) => Promise<TurnLookup>;
  readonly getTurn: (
    conversationId: ConversationId,
    turnId: TurnId,
  ) => Promise<TurnLookup | undefined>;
  readonly claimTurn: (
    conversationId: ConversationId,
    turnId: TurnId,
  ) => Promise<TurnClaim>;
  readonly appendTranscript: (
    conversationId: ConversationId,
    turnId: TurnId,
    message: Message,
  ) => Promise<TurnLookup>;
  readonly appendFrame: (
    conversationId: ConversationId,
    turnId: TurnId,
    frame: FrameDraft,
  ) => Promise<StoredFrame>;
  readonly completeTurn: (
    conversationId: ConversationId,
    turnId: TurnId,
  ) => Promise<TurnLookup>;
  readonly failTurn: (
    conversationId: ConversationId,
    turnId: TurnId,
    frames?: ReadonlyArray<FrameDraft>,
  ) => Promise<TurnLookup>;
  readonly subscribe: (
    conversationId: ConversationId,
    turnId: TurnId,
    afterSequence: number,
  ) => Promise<AsyncIterable<StoredFrame>>;
};

export type ConversationIdCapabilities = {
  readonly conversation: () => string;
  readonly turn: () => string;
};

export type InMemoryConversationRepositoryOptions = {
  readonly clock?: () => number;
  readonly ids?: ConversationIdCapabilities;
  readonly replayMaxBytes?: number;
  readonly replayTtlMs?: number;
  readonly subscriberQueueSize?: number;
};

export class SlowSubscriberError extends Error {
  readonly tag = "slow_subscriber";

  constructor(
    readonly conversationId: ConversationId,
    readonly turnId: TurnId,
  ) {
    super("Conversation frame subscriber fell behind.");
    this.name = "SlowSubscriberError";
  }
}

export class ReplayGapError extends Error {
  readonly tag = "replay_gap";

  constructor(
    readonly conversationId: ConversationId,
    readonly turnId: TurnId,
    readonly oldestAvailableSequence: number,
  ) {
    super("Conversation replay cursor is outside the retained window.");
    this.name = "ReplayGapError";
  }
}

export class ReplayCapacityError extends Error {
  readonly tag = "replay_capacity";

  constructor(
    readonly conversationId: ConversationId,
    readonly turnId: TurnId,
  ) {
    super("Conversation frame exceeds the replay byte budget.");
    this.name = "ReplayCapacityError";
  }
}

export class FutureReplayCursorError extends Error {
  readonly tag = "future_replay_cursor";

  constructor(
    readonly conversationId: ConversationId,
    readonly turnId: TurnId,
    readonly newestSequence: number,
  ) {
    super("Conversation replay cursor is newer than the stored turn.");
    this.name = "FutureReplayCursorError";
  }
}

type ReplayFrame = {
  readonly frame: StoredFrame;
  readonly byteSize: number;
};

type TurnEntry = {
  readonly id: TurnId;
  readonly conversationId: ConversationId;
  readonly messages: Message[];
  state: TurnState;
  readonly frames: ReplayFrame[];
  frameBytes: number;
  nextSequence: number;
  readonly subscribers: Set<Subscriber>;
  readonly createdAt: number;
  updatedAt: number;
};

type ConversationEntry = {
  readonly id: ConversationId;
  readonly owner: string | undefined;
  readonly turns: Map<TurnId, TurnEntry>;
  readonly claimWaiters: Set<() => void>;
  readonly createdAt: number;
  updatedAt: number;
};

type Subscriber = {
  readonly replay: ReadonlyArray<ReplayFrame>;
  replayIndex: number;
  readonly queue: StoredFrame[];
  terminal: boolean;
  closed: boolean;
  failure?: SlowSubscriberError;
  wake?: () => void;
};

const DEFAULT_REPLAY_MAX_BYTES = 1024 * 1024;
const MIN_REPLAY_MAX_BYTES = 1024;
const DEFAULT_REPLAY_TTL_MS = 30 * 60 * 1000;
const DEFAULT_SUBSCRIBER_QUEUE_SIZE = 64;
const encoder = new TextEncoder();

const deepFreeze = <Value>(
  value: Value,
  seen: WeakSet<object>,
): Value => {
  if (typeof value !== "object" || value === null || seen.has(value)) {
    return value;
  }
  seen.add(value);
  for (const nested of Object.values(value)) deepFreeze(nested, seen);
  return Object.freeze(value);
};

const frozenCopy = <Value>(value: Value): Value =>
  deepFreeze(structuredClone(value), new WeakSet());

const freezeToolCall = (call: ToolCall): ToolCall =>
  Object.freeze({
    ...call,
    arguments: frozenCopy(call.arguments),
  });

const freezeMessage = (message: Message): Message => {
  if (message.role !== "assistant") return Object.freeze({ ...message });
  return Object.freeze({
    ...message,
    ...(message.toolCalls
      ? { toolCalls: Object.freeze(message.toolCalls.map(freezeToolCall)) }
      : {}),
    ...(message.native ? { native: frozenCopy(message.native) } : {}),
  });
};

const freezeState = (state: TurnState): TurnState =>
  Object.freeze({ ...state });

const snapshotTurn = (entry: TurnEntry, userMessageIndex: number): Turn =>
  Object.freeze({
    id: entry.id,
    conversationId: entry.conversationId,
    userMessageIndex,
    state: freezeState(entry.state),
    frames: Object.freeze(
      entry.frames.map((stored) => Object.freeze({ ...stored.frame })),
    ),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  });

const snapshotConversation = (entry: ConversationEntry): Conversation => {
  let userMessageIndex = 0;
  const turns = [...entry.turns.values()].map((turn) => {
    const snapshot = snapshotTurn(turn, userMessageIndex);
    userMessageIndex += turn.messages.length;
    return snapshot;
  });
  return Object.freeze({
    id: entry.id,
    owner: entry.owner,
    messages: Object.freeze(
      [...entry.turns.values()].flatMap((turn) =>
        turn.messages.map(freezeMessage)
      ),
    ),
    turns: Object.freeze(turns),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  });
};

const lookupSnapshot = (
  conversation: ConversationEntry,
  turn: TurnEntry,
): TurnLookup => {
  const snapshot = snapshotConversation(conversation);
  const index = [...conversation.turns.values()].indexOf(turn);
  return Object.freeze({
    conversation: snapshot,
    turn: snapshot.turns[index],
  });
};

const terminal = (state: TurnState): boolean =>
  state.tag === "completed" || state.tag === "failed";

const positiveInteger = (value: number, name: string): number => {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer.`);
  }
  return value;
};

const integerAtLeast = (
  value: number,
  minimum: number,
  name: string,
): number => {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new TypeError(`${name} must be at least ${minimum}.`);
  }
  return value;
};

export function buildInMemoryConversationRepository(
  options: InMemoryConversationRepositoryOptions & {
    readonly clock: () => number;
    readonly ids: ConversationIdCapabilities;
  },
): ConversationRepository {
  const clock = options.clock;
  const ids = options.ids;
  const replayMaxBytes = integerAtLeast(
    options.replayMaxBytes ?? DEFAULT_REPLAY_MAX_BYTES,
    MIN_REPLAY_MAX_BYTES,
    "replayMaxBytes",
  );
  const replayTtlMs = positiveInteger(
    options.replayTtlMs ?? DEFAULT_REPLAY_TTL_MS,
    "replayTtlMs",
  );
  const subscriberQueueSize = positiveInteger(
    options.subscriberQueueSize ?? DEFAULT_SUBSCRIBER_QUEUE_SIZE,
    "subscriberQueueSize",
  );
  const entries = new Map<ConversationId, ConversationEntry>();

  const cleanup = (now: number): void => {
    for (const [id, entry] of entries) {
      const hasRunningTurn = [...entry.turns.values()].some((turn) =>
        turn.state.tag === "running"
      );
      if (
        !hasRunningTurn && entry.claimWaiters.size === 0 &&
        now - entry.updatedAt > replayTtlMs
      ) {
        entries.delete(id);
      }
    }
  };

  const find = (
    conversationId: ConversationId,
    turnId: TurnId,
  ): { readonly conversation: ConversationEntry; readonly turn: TurnEntry } => {
    const conversation = entries.get(conversationId);
    const turn = conversation?.turns.get(turnId);
    if (!conversation || !turn) {
      throw new TypeError("Conversation turn not found.");
    }
    return { conversation, turn };
  };

  const trimFrames = (turn: TurnEntry, now: number): void => {
    const cutoff = now - replayTtlMs;
    while (
      turn.frames.length > 0 &&
      (turn.frames[0].frame.createdAt < cutoff ||
        turn.frameBytes > replayMaxBytes)
    ) {
      const removed = turn.frames.shift();
      if (removed) turn.frameBytes -= removed.byteSize;
    }
  };

  const notifyFrame = (turn: TurnEntry, frame: StoredFrame): void => {
    for (const subscriber of turn.subscribers) {
      if (subscriber.closed) continue;
      if (subscriber.queue.length >= subscriberQueueSize) {
        subscriber.failure = new SlowSubscriberError(
          turn.conversationId,
          turn.id,
        );
        subscriber.closed = true;
        turn.subscribers.delete(subscriber);
        subscriber.wake?.();
        continue;
      }
      subscriber.queue.push(frame);
      subscriber.wake?.();
    }
  };

  const notifyTerminal = (turn: TurnEntry): void => {
    for (const subscriber of turn.subscribers) {
      subscriber.terminal = true;
      subscriber.wake?.();
    }
  };

  const prepareFrames = (
    turn: TurnEntry,
    drafts: ReadonlyArray<FrameDraft>,
    now: number,
  ): ReadonlyArray<ReplayFrame> =>
    drafts.map((draft, index) => {
      const sequence = turn.nextSequence + index;
      const frame = Object.freeze({
        id: `${turn.id}:${sequence}`,
        sequence,
        event: draft.event,
        data: draft.data,
        createdAt: now,
      });
      const byteSize =
        encoder.encode(`${frame.id}\n${frame.event}\n${frame.data}`).byteLength;
      if (byteSize > replayMaxBytes) {
        throw new ReplayCapacityError(turn.conversationId, turn.id);
      }
      return { frame: frame, byteSize: byteSize };
    });

  const storeFrames = (
    turn: TurnEntry,
    frames: ReadonlyArray<ReplayFrame>,
    now: number,
  ): void => {
    for (const entry of frames) {
      turn.nextSequence++;
      turn.frames.push(entry);
      turn.frameBytes += entry.byteSize;
      trimFrames(turn, now);
      notifyFrame(turn, entry.frame);
    }
  };

  const wakeClaimers = (conversation: ConversationEntry): void => {
    for (const wake of conversation.claimWaiters) wake();
    conversation.claimWaiters.clear();
  };

  const hasNonterminalPredecessor = (
    conversation: ConversationEntry,
    target: TurnEntry,
  ): boolean => {
    for (const turn of conversation.turns.values()) {
      if (turn === target) return false;
      if (!terminal(turn.state)) return true;
    }
    return false;
  };

  // Promise.try runs the body at once and turns a throw into a rejection.
  return {
    createConversation: (owner) =>
      Promise.try((): Conversation => {
        const now = clock();
        cleanup(now);
        const id = asConversationId(ids.conversation());
        if (entries.has(id)) throw new TypeError("Duplicate conversation ID.");
        const entry: ConversationEntry = {
          id,
          owner: owner,
          turns: new Map(),
          claimWaiters: new Set(),
          createdAt: now,
          updatedAt: now,
        };
        entries.set(id, entry);
        return snapshotConversation(entry);
      }),

    getConversation: (id) =>
      Promise.try((): Conversation | undefined => {
        cleanup(clock());
        const entry = entries.get(id);
        return entry ? snapshotConversation(entry) : undefined;
      }),

    createTurn: (conversationId, userMessage) =>
      Promise.try((): TurnLookup => {
        const now = clock();
        cleanup(now);
        const conversation = entries.get(conversationId);
        if (!conversation) throw new TypeError("Conversation not found.");
        const id = asTurnId(ids.turn());
        if (conversation.turns.has(id)) {
          throw new TypeError("Duplicate turn ID.");
        }
        const turn: TurnEntry = {
          id,
          conversationId,
          messages: [freezeMessage({ role: "user", content: userMessage })],
          state: { tag: "pending" },
          frames: [],
          frameBytes: 0,
          nextSequence: 1,
          subscribers: new Set(),
          createdAt: now,
          updatedAt: now,
        };
        conversation.turns.set(id, turn);
        conversation.updatedAt = now;
        return lookupSnapshot(conversation, turn);
      }),

    getTurn: (conversationId, turnId) =>
      Promise.try((): TurnLookup | undefined => {
        cleanup(clock());
        const conversation = entries.get(conversationId);
        const turn = conversation?.turns.get(turnId);
        return conversation && turn
          ? lookupSnapshot(conversation, turn)
          : undefined;
      }),

    async claimTurn(conversationId, turnId): Promise<TurnClaim> {
      while (true) {
        const now = clock();
        cleanup(now);
        const conversation = entries.get(conversationId);
        const turn = conversation?.turns.get(turnId);
        if (!conversation || !turn) return { tag: "not_found" };
        if (turn.state.tag !== "pending") {
          return {
            tag: "existing",
            ...lookupSnapshot(conversation, turn),
          };
        }
        if (!hasNonterminalPredecessor(conversation, turn)) {
          turn.state = { tag: "running", claimedAt: now };
          turn.updatedAt = now;
          conversation.updatedAt = now;
          return {
            tag: "claimed",
            ...lookupSnapshot(conversation, turn),
          };
        }
        await new Promise<void>((resolve) =>
          conversation.claimWaiters.add(resolve)
        );
      }
    },

    appendTranscript: (conversationId, turnId, message) =>
      Promise.try((): TurnLookup => {
        const now = clock();
        const { conversation, turn } = find(conversationId, turnId);
        if (turn.state.tag !== "running") {
          throw new TypeError(
            "Transcript can only be appended to a running turn.",
          );
        }
        turn.messages.push(freezeMessage(message));
        conversation.updatedAt = now;
        turn.updatedAt = now;
        return lookupSnapshot(conversation, turn);
      }),

    appendFrame: (conversationId, turnId, draft) =>
      Promise.try((): StoredFrame => {
        const now = clock();
        const { conversation, turn } = find(conversationId, turnId);
        if (turn.state.tag !== "running") {
          throw new TypeError("Frames can only be appended to a running turn.");
        }
        const frames = prepareFrames(turn, [draft], now);
        storeFrames(turn, frames, now);
        turn.updatedAt = now;
        conversation.updatedAt = now;
        return frames[0].frame;
      }),

    completeTurn: (conversationId, turnId) =>
      Promise.try((): TurnLookup => {
        const now = clock();
        const { conversation, turn } = find(conversationId, turnId);
        if (turn.state.tag !== "running") {
          throw new TypeError("Only a running turn can complete.");
        }
        turn.state = { tag: "completed", completedAt: now };
        turn.updatedAt = now;
        conversation.updatedAt = now;
        notifyTerminal(turn);
        wakeClaimers(conversation);
        return lookupSnapshot(conversation, turn);
      }),

    failTurn: (conversationId, turnId, drafts = []) =>
      Promise.try((): TurnLookup => {
        const now = clock();
        const { conversation, turn } = find(conversationId, turnId);
        if (terminal(turn.state)) {
          throw new TypeError("Only a pending or running turn can fail.");
        }
        const frames = prepareFrames(turn, drafts, now);
        storeFrames(turn, frames, now);
        turn.state = { tag: "failed", failedAt: now };
        turn.updatedAt = now;
        conversation.updatedAt = now;
        notifyTerminal(turn);
        wakeClaimers(conversation);
        return lookupSnapshot(conversation, turn);
      }),

    subscribe: (conversationId, turnId, afterSequence) =>
      Promise.try((): AsyncIterable<StoredFrame> => {
        if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) {
          throw new TypeError("Invalid frame cursor.");
        }
        const now = clock();
        const { turn } = find(conversationId, turnId);
        trimFrames(turn, now);
        const newestSequence = turn.nextSequence - 1;
        if (afterSequence > newestSequence) {
          throw new FutureReplayCursorError(
            conversationId,
            turnId,
            newestSequence,
          );
        }
        const oldestAvailableSequence = turn.frames[0]?.frame.sequence ??
          turn.nextSequence;
        if (afterSequence < oldestAvailableSequence - 1) {
          throw new ReplayGapError(
            conversationId,
            turnId,
            oldestAvailableSequence,
          );
        }
        const subscriber: Subscriber = {
          replay: turn.frames.filter((entry) =>
            entry.frame.sequence > afterSequence
          ),
          replayIndex: 0,
          queue: [],
          terminal: terminal(turn.state),
          closed: false,
        };
        if (!subscriber.terminal) turn.subscribers.add(subscriber);

        const iterator: AsyncIterator<StoredFrame> = {
          async next(): Promise<IteratorResult<StoredFrame>> {
            while (true) {
              if (subscriber.failure) throw subscriber.failure;
              const replay = subscriber.replay[subscriber.replayIndex];
              if (replay) {
                subscriber.replayIndex++;
                return { value: replay.frame, done: false };
              }
              const live = subscriber.queue.shift();
              if (live) return { value: live, done: false };
              if (subscriber.terminal || subscriber.closed) {
                turn.subscribers.delete(subscriber);
                return { value: undefined, done: true };
              }
              await new Promise<void>((resolve) => subscriber.wake = resolve);
              subscriber.wake = undefined;
            }
          },
          return(): Promise<IteratorResult<StoredFrame>> {
            subscriber.closed = true;
            turn.subscribers.delete(subscriber);
            subscriber.wake?.();
            return Promise.resolve({ value: undefined, done: true });
          },
        };
        return {
          [Symbol.asyncIterator]: () => iterator,
        };
      }),
  };
}
