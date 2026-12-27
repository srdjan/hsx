import {
  assertEquals,
  assertNotEquals,
  assertRejects,
  assertThrows,
} from "@std/assert";
import {
  asConversationId,
  asTurnId,
  createInMemoryConversationRepository,
  FutureReplayCursorError,
  ReplayCapacityError,
  ReplayGapError,
  SlowSubscriberError,
} from "./mod.ts";

const capabilities = () => {
  let now = 1_000;
  let conversationSequence = 0;
  let turnSequence = 0;
  return {
    options: {
      clock: () => now,
      ids: {
        conversation: () => `conversation-${++conversationSequence}`,
        turn: () => `turn-${++turnSequence}`,
      },
    },
    advance: (milliseconds: number) => now += milliseconds,
  };
};

Deno.test("repository uses injected IDs and clock and returns immutable snapshots", async () => {
  const caps = capabilities();
  const repository = createInMemoryConversationRepository(caps.options);
  const conversation = await repository.createConversation();
  const created = await repository.createTurn(conversation.id, "hello");

  assertEquals(conversation.id, asConversationId("conversation-1"));
  assertEquals(conversation.createdAt, 1_000);
  assertEquals(created.turn.id, asTurnId("turn-1"));
  assertEquals(created.turn.state, { tag: "pending" });
  assertEquals(created.conversation.messages, [{
    role: "user",
    content: "hello",
  }]);
  assertThrows(() => {
    (created.conversation.messages as Array<unknown>).push("mutation");
  }, TypeError);
  await repository.claimTurn(conversation.id, created.turn.id);
  const withArguments = await repository.appendTranscript(
    conversation.id,
    created.turn.id,
    {
      role: "assistant",
      content: "calling",
      toolCalls: [{
        id: "call",
        name: "tool",
        arguments: { nested: { value: 1 } },
      }],
    },
  );
  assertThrows(() => {
    const assistant = withArguments.conversation.messages[1];
    if (assistant.role === "assistant" && assistant.toolCalls) {
      const nested = assistant.toolCalls[0].arguments.nested as {
        value: number;
      };
      nested.value = 2;
    }
  }, TypeError);
  const again = await repository.getConversation(conversation.id);
  assertEquals(again?.messages[0], { role: "user", content: "hello" });
});

Deno.test("each read rejects when the clock fails", async () => {
  let broken = false;
  const repository = createInMemoryConversationRepository({
    clock: () => {
      if (broken) throw new Error("clock failure");
      return 1;
    },
  });
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  broken = true;

  await assertRejects(
    () => repository.getConversation(conversation.id),
    Error,
    "clock failure",
  );
  await assertRejects(
    () => repository.getTurn(conversation.id, turn.id),
    Error,
    "clock failure",
  );
});

Deno.test("claimTurn is atomic and has one claimant", async () => {
  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  const claims = await Promise.all([
    repository.claimTurn(conversation.id, turn.id),
    repository.claimTurn(conversation.id, turn.id),
  ]);

  assertEquals(claims.filter((claim) => claim.tag === "claimed").length, 1);
  assertEquals(claims.filter((claim) => claim.tag === "existing").length, 1);
});

Deno.test("repository rejects invalid retention limits and pre-claim frames", async () => {
  for (
    const options of [
      { replayMaxBytes: 0 },
      { replayMaxBytes: 1023 },
      { replayTtlMs: 0 },
      { subscriberQueueSize: 0 },
    ]
  ) {
    assertThrows(
      () => createInMemoryConversationRepository(options),
      TypeError,
    );
  }

  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await assertRejects(
    () =>
      repository.appendFrame(conversation.id, turn.id, {
        event: "message",
        data: "too early",
      }),
    TypeError,
    "running turn",
  );
});

Deno.test("repository replays numbered frames after a cursor and closes terminal subscriptions", async () => {
  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  const first = await repository.appendFrame(conversation.id, turn.id, {
    event: "message",
    data: "one",
  });
  const second = await repository.appendFrame(conversation.id, turn.id, {
    event: "message",
    data: "two",
  });
  await repository.completeTurn(conversation.id, turn.id);

  assertEquals(first.id, `${turn.id}:1`);
  assertEquals(second.id, `${turn.id}:2`);
  const replay = await repository.subscribe(conversation.id, turn.id, 1);
  const iterator = replay[Symbol.asyncIterator]();
  assertEquals(await iterator.next(), { value: second, done: false });
  assertEquals(await iterator.next(), { value: undefined, done: true });
});

Deno.test("repository rejects replay cursors newer than the stored turn", async () => {
  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  await repository.appendFrame(conversation.id, turn.id, {
    event: "message",
    data: "one",
  });
  await repository.completeTurn(conversation.id, turn.id);

  await assertRejects(
    () => repository.subscribe(conversation.id, turn.id, 2),
    FutureReplayCursorError,
    "newer than the stored turn",
  );
});

Deno.test("slow subscribers disconnect with a typed resumable error", async () => {
  const repository = createInMemoryConversationRepository({
    ...capabilities().options,
    subscriberQueueSize: 64,
  });
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  const subscription = await repository.subscribe(conversation.id, turn.id, 0);
  const iterator = subscription[Symbol.asyncIterator]();
  for (let index = 0; index < 65; index++) {
    await repository.appendFrame(conversation.id, turn.id, {
      event: "message",
      data: String(index),
    });
  }

  await assertRejects(() => iterator.next(), SlowSubscriberError);
  const resumed = await repository.subscribe(conversation.id, turn.id, 63);
  const resumedIterator = resumed[Symbol.asyncIterator]();
  assertEquals((await resumedIterator.next()).value?.sequence, 64);
  await resumedIterator.return?.();
});

Deno.test("TTL cleanup never evicts a running turn", async () => {
  const caps = capabilities();
  const repository = createInMemoryConversationRepository({
    ...caps.options,
    replayTtlMs: 10,
  });
  const runningConversation = await repository.createConversation();
  const { turn: running } = await repository.createTurn(
    runningConversation.id,
    "running",
  );
  await repository.claimTurn(runningConversation.id, running.id);
  const idleConversation = await repository.createConversation();
  caps.advance(11);

  assertNotEquals(
    await repository.getConversation(runningConversation.id),
    undefined,
  );
  assertEquals(
    await repository.getConversation(idleConversation.id),
    undefined,
  );
});

Deno.test("conversation IDs and cursors reject invalid public values", async () => {
  assertThrows(
    () => asConversationId("bad id"),
    TypeError,
    "Invalid conversation ID",
  );
  assertThrows(() => asTurnId(""), TypeError, "Invalid turn ID");

  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await assertRejects(
    () => repository.subscribe(conversation.id, turn.id, -1),
    TypeError,
    "Invalid frame cursor",
  );
});

Deno.test("repository rejects duplicate IDs and missing records", async () => {
  const duplicateConversation = createInMemoryConversationRepository({
    ids: { conversation: () => "same", turn: () => "turn" },
  });
  const conversation = await duplicateConversation.createConversation();
  await assertRejects(
    () => duplicateConversation.createConversation(),
    TypeError,
    "Duplicate conversation ID",
  );
  await duplicateConversation.createTurn(conversation.id, "one");
  await assertRejects(
    () => duplicateConversation.createTurn(conversation.id, "two"),
    TypeError,
    "Duplicate turn ID",
  );

  const missingConversation = asConversationId("missing");
  const missingTurn = asTurnId("missing");
  await assertRejects(
    () => duplicateConversation.createTurn(missingConversation, "none"),
    TypeError,
    "Conversation not found",
  );
  assertEquals(
    await duplicateConversation.getTurn(missingConversation, missingTurn),
    undefined,
  );
  assertEquals(
    await duplicateConversation.claimTurn(missingConversation, missingTurn),
    { tag: "not_found" },
  );
  await assertRejects(
    () =>
      duplicateConversation.appendFrame(missingConversation, missingTurn, {
        event: "message",
        data: "none",
      }),
    TypeError,
    "Conversation turn not found",
  );
});

Deno.test("repository rejects work before claim and can atomically fail a pending turn", async () => {
  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");

  await assertRejects(
    () =>
      repository.appendTranscript(conversation.id, turn.id, {
        role: "assistant",
        content: "too early",
      }),
    TypeError,
    "running turn",
  );
  await assertRejects(
    () => repository.completeTurn(conversation.id, turn.id),
    TypeError,
    "Only a running turn",
  );
  const failed = await repository.failTurn(conversation.id, turn.id, [{
    event: "message",
    data: "failed before claim",
  }]);
  assertEquals(failed.turn.state.tag, "failed");
  assertEquals(failed.turn.frames.map((frame) => frame.data), [
    "failed before claim",
  ]);
  await assertRejects(
    () => repository.failTurn(conversation.id, turn.id),
    TypeError,
    "Only a pending or running turn",
  );
});

Deno.test("repository rejects oversized frames before mutating replay state", async () => {
  const repository = createInMemoryConversationRepository({
    ...capabilities().options,
    replayMaxBytes: 1024,
  });
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  await assertRejects(
    () =>
      repository.appendFrame(conversation.id, turn.id, {
        event: "message",
        data: "x".repeat(2_000),
      }),
    ReplayCapacityError,
  );
  await repository.failTurn(conversation.id, turn.id);

  const subscription = await repository.subscribe(conversation.id, turn.id, 0);
  const iterator = subscription[Symbol.asyncIterator]();
  assertEquals(await iterator.next(), { value: undefined, done: true });
});

Deno.test("repository reports a replay gap instead of returning a suffix", async () => {
  const repository = createInMemoryConversationRepository({
    ...capabilities().options,
    replayMaxBytes: 1024,
  });
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  for (const data of ["a".repeat(700), "b".repeat(700)]) {
    await repository.appendFrame(conversation.id, turn.id, {
      event: "message",
      data,
    });
  }
  await repository.completeTurn(conversation.id, turn.id);

  await assertRejects(
    () => repository.subscribe(conversation.id, turn.id, 0),
    ReplayGapError,
    "outside the retained window",
  );
  const resumed = await repository.subscribe(conversation.id, turn.id, 1);
  assertEquals(
    (await resumed[Symbol.asyncIterator]().next()).value?.sequence,
    2,
  );
});

Deno.test("repository wakes live subscribers for frames, terminals, and cancellation", async () => {
  const repository = createInMemoryConversationRepository(
    capabilities().options,
  );
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  const subscription = await repository.subscribe(conversation.id, turn.id, 0);
  const iterator = subscription[Symbol.asyncIterator]();

  const waitingFrame = iterator.next();
  const frame = await repository.appendFrame(conversation.id, turn.id, {
    event: "message",
    data: "live",
  });
  assertEquals(await waitingFrame, { value: frame, done: false });

  const waitingTerminal = iterator.next();
  await repository.failTurn(conversation.id, turn.id);
  assertEquals(await waitingTerminal, { value: undefined, done: true });

  const secondConversation = await repository.createConversation();
  const { turn: secondTurn } = await repository.createTurn(
    secondConversation.id,
    "cancel",
  );
  await repository.claimTurn(secondConversation.id, secondTurn.id);
  const cancellable = await repository.subscribe(
    secondConversation.id,
    secondTurn.id,
    0,
  );
  const cancellableIterator = cancellable[Symbol.asyncIterator]();
  const waitingCancellation = cancellableIterator.next();
  assertEquals(await cancellableIterator.return?.(), {
    value: undefined,
    done: true,
  });
  assertEquals(await waitingCancellation, { value: undefined, done: true });
});

Deno.test("repository keeps the native content of a reply and freezes it", async () => {
  const caps = capabilities();
  const repository = createInMemoryConversationRepository(caps.options);
  const conversation = await repository.createConversation();
  const { turn } = await repository.createTurn(conversation.id, "hello");
  await repository.claimTurn(conversation.id, turn.id);
  const content = [{ type: "thinking", thinking: "a", signature: "s" }];
  await repository.appendTranscript(conversation.id, turn.id, {
    role: "assistant",
    content: "Hi.",
    native: { provider: "anthropic", content },
  });
  content[0].thinking = "changed";

  const stored = (await repository.getConversation(conversation.id))
    ?.messages[1];
  assertEquals(stored, {
    role: "assistant",
    content: "Hi.",
    native: {
      provider: "anthropic",
      content: [{ type: "thinking", thinking: "a", signature: "s" }],
    },
  });
  assertThrows(() => {
    if (stored?.role === "assistant") {
      (stored.native?.content[0] as { thinking: string }).thinking = "b";
    }
  }, TypeError);
});
