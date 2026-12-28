// @light-fp adapter -- HTTP routes and views
/** Durable GenUI POST and replayable SSE route adapters. */

import { hsxComponent, HsxHttpError, limitBody } from "@srdjan/hsx/components";
import {
  createSSEResponse,
  encodeSSEFrame,
  escapeHtml,
  route,
  SSE_CLOSE_EVENT,
} from "@srdjan/hsx/core";
import type { Renderable } from "@srdjan/hsx/core";
import {
  type ConversationId,
  type ConversationRepository,
  type FrameDraft,
  FutureReplayCursorError,
  parseConversationId,
  parseTurnId,
  ReplayGapError,
  type StoredFrame,
  type TurnId,
} from "./conversation.ts";
import {
  assistantPlaceholderId,
  assistantTextId,
  type GenUIErrorReporter,
  type GenUIHandler,
  type RenderedTurnEvent,
  report,
} from "./handler.ts";
import type { Message } from "./provider.ts";

export type GenUIChatOptions = {
  readonly handler: GenUIHandler;
  readonly repository: ConversationRepository;
  readonly basePath?: string;
  readonly conversationFieldId?: string;
  /** Private sink for the cause of a failure. Default: `console.error`. */
  readonly reportError?: GenUIErrorReporter;
  readonly claimRetry?: GenUIClaimRetryOptions;
  /**
   * Origins whose pages may post to the send route. The page's own origin needs
   * no entry on a loopback host, or on any host when `owner` is set.
   */
  readonly allowedOrigins?: ReadonlyArray<string>;
  /** Largest accepted send body in bytes. Default: 1 MiB. */
  readonly maxBodyBytes?: number;
  /** Longest run of one turn in milliseconds. Default: 10 minutes. */
  readonly turnTimeoutMs?: number;
  /**
   * Name the user of a request. Each conversation then stays with the user who
   * started it. `undefined` answers 401. Without this option, the conversation
   * ID alone gives access.
   */
  readonly owner?: (
    request: Request,
  ) => string | undefined | Promise<string | undefined>;
};

export type GenUIClaimRetryOptions = {
  readonly maxAttempts?: number;
  readonly wait?: (failedAttempt: number) => Promise<void>;
};

export type GenUIRoute = {
  readonly handle: (request: Request) => Promise<Response>;
  readonly match: (pathname: string) => Record<string, string> | null;
};

export type GenUIRoutes = {
  readonly page: GenUIRoute;
  readonly send: GenUIRoute;
  readonly stream: GenUIRoute;
};

export type GenUIConversationFieldProps = {
  readonly conversationId?: ConversationId;
  readonly id?: string;
  readonly oob?: boolean;
};

export const DEFAULT_CONVERSATION_FIELD_ID = "genui-conversation-id";

/** Hidden field shared by built-in and custom GenUI forms. */
export function GenUIConversationField(
  props: GenUIConversationFieldProps = {},
): Renderable {
  return (
    <input
      id={props.id ?? DEFAULT_CONVERSATION_FIELD_ID}
      type="hidden"
      name="conversation_id"
      value={props.conversationId ?? ""}
      swapOob={props.oob ? "outerHTML" : undefined}
    />
  );
}

const CHAT_STYLES = `
.genui-chat { display:flex; flex-direction:column; height:100%; max-width:48rem; margin:0 auto; font-family:system-ui,-apple-system,sans-serif; }
.genui-messages { flex:1; overflow-y:auto; padding:1rem; display:flex; flex-direction:column; gap:.75rem; }
.genui-input-form { display:flex; gap:.5rem; padding:1rem; border-top:1px solid var(--border,#e5e7eb); }
.genui-input { flex:1; padding:.625rem .875rem; border:1px solid var(--border,#e5e7eb); border-radius:.5rem; }
.genui-submit { padding:.625rem 1.25rem; border:0; border-radius:.5rem; background:var(--primary,#4f46e5); color:#fff; }
.genui-user-message { align-self:flex-end; background:var(--primary,#4f46e5); color:#fff; padding:.5rem .875rem; border-radius:1rem 1rem .25rem 1rem; max-width:80%; }
.genui-notice { color:var(--text-muted,#6b7280); text-align:center; }
.genui-error { color:var(--color-error,#dc2626); }
`;

const failureFrames = (
  turnId: TurnId,
  publicMessage: string,
): ReadonlyArray<FrameDraft> => [{
  event: "message",
  data: `<div hx-swap-oob="beforeend:#${
    assistantPlaceholderId(turnId)
  }"><div class="genui-error"><p>Error: ${
    escapeHtml(publicMessage)
  }</p></div></div>`,
}, {
  event: SSE_CLOSE_EVENT,
  data: "",
}];

const appendFailure = async (
  repository: ConversationRepository,
  conversationId: ConversationId,
  turnId: TurnId,
  publicMessage: string,
): Promise<void> => {
  await repository.failTurn(
    conversationId,
    turnId,
    failureFrames(turnId, publicMessage),
  );
};

const executeTurn = async (
  repository: ConversationRepository,
  handler: GenUIHandler,
  conversationId: ConversationId,
  turnId: TurnId,
  userMessageIndex: number,
  messages: ReadonlyArray<Message>,
  sourceRequest: Request,
  reporter: GenUIErrorReporter,
  turnTimeoutMs: number,
): Promise<void> => {
  const userMessage = messages[userMessageIndex];
  if (!userMessage || userMessage.role !== "user") {
    await appendFailure(
      repository,
      conversationId,
      turnId,
      "Agent turn failed.",
    );
    return;
  }

  // One deadline covers the whole turn. It races each step, so a provider or a
  // tool that ignores the signal cannot hold the turn.
  const controller = new AbortController();
  let timer: number | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
      controller.abort(
        new DOMException("Agent turn exceeded its timeout.", "TimeoutError"),
      );
    }, turnTimeoutMs);
  });
  let iterator: AsyncIterator<RenderedTurnEvent> | undefined;
  let openCallIds: ReadonlyArray<string> = [];
  // A provider rejects a history with a tool call that has no result.
  const failTurn = async (publicMessage: string): Promise<void> => {
    for (const toolCallId of openCallIds) {
      await repository.appendTranscript(conversationId, turnId, {
        role: "tool_result",
        toolCallId,
        content: "Tool call failed.",
        isError: true,
      });
    }
    await appendFailure(repository, conversationId, turnId, publicMessage);
  };
  let terminal = false;
  try {
    iterator = handler.handleTurn({
      turnId,
      message: userMessage.content,
      history: messages.slice(0, userMessageIndex),
      sourceRequest,
      signal: controller.signal,
    })[Symbol.asyncIterator]();
    while (true) {
      const next = controller.signal.aborted
        ? undefined
        : await Promise.race([deadline, iterator.next()]);
      if (!next) {
        report(reporter, controller.signal.reason);
        await failTurn("Agent turn timed out.");
        terminal = true;
        return;
      }
      if (next.done) break;
      const event = next.value;
      switch (event.tag) {
        case "frame":
          await repository.appendFrame(conversationId, turnId, event.frame);
          break;
        case "transcript":
          await repository.appendTranscript(
            conversationId,
            turnId,
            event.message,
          );
          if (event.message.role === "assistant") {
            openCallIds = (event.message.toolCalls ?? []).map((call) =>
              call.id
            );
          } else if (event.message.role === "tool_result") {
            const { toolCallId } = event.message;
            openCallIds = openCallIds.filter((id) => id !== toolCallId);
          }
          break;
        case "completed":
          await repository.appendFrame(conversationId, turnId, {
            event: SSE_CLOSE_EVENT,
            data: "",
          });
          await repository.completeTurn(conversationId, turnId);
          terminal = true;
          return;
        case "failed":
          await failTurn(event.error.message);
          terminal = true;
          return;
      }
    }
    await failTurn("Agent turn failed.");
    terminal = true;
  } catch (cause) {
    report(reporter, cause);
    if (!terminal) {
      try {
        await failTurn("Agent turn failed.");
      } catch (failureCause) {
        report(reporter, failureCause);
        try {
          await repository.failTurn(conversationId, turnId);
        } catch (terminalCause) {
          report(reporter, terminalCause);
        }
      }
    }
  } finally {
    clearTimeout(timer);
    // Not awaited: a generator that waits on a hung step cannot return yet.
    void iterator?.return?.().catch((cause) => report(reporter, cause));
  }
};

const responseFromFrames = (
  frames: AsyncIterable<StoredFrame>,
  reporter: GenUIErrorReporter,
): Response => {
  const iterator = frames[Symbol.asyncIterator]();
  const finalize = (): void => {
    try {
      void Promise.resolve(iterator.return?.()).catch((cause) =>
        report(reporter, cause)
      );
    } catch (cause) {
      report(reporter, cause);
    }
  };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(encodeSSEFrame({
          id: next.value.id,
          event: next.value.event,
          data: next.value.data,
        }));
      } catch (cause) {
        finalize();
        report(reporter, cause);
        controller.error(new Error("SSE subscription failed."));
      }
    },
    cancel() {
      finalize();
    },
  }, { highWaterMark: 0 });
  return createSSEResponse(stream);
};

/** Host names that a browser never resolves through an attacker's DNS. */
const LOOPBACK_HOST_RE =
  /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

/**
 * A browser states the relation in Sec-Fetch-Site, which stays correct behind a
 * TLS proxy. Older browsers and plain-HTTP hosts send only Origin. A client that
 * sends neither header is not a browser.
 *
 * A rebound DNS name makes an attacker's page same-origin with a local server.
 * Same-origin thus counts only on a loopback host, or when `owner` identifies
 * the user, because the browser sends no cookies of the real host to that name.
 */
const originAllowed = (
  request: Request,
  allowedOrigins: ReadonlySet<string>,
  hasOwner: boolean,
): boolean => {
  const origin = request.headers.get("origin");
  if (origin !== null && allowedOrigins.has(origin)) return true;
  const site = request.headers.get("sec-fetch-site");
  if (origin === null && site === null) return true;
  const target = new URL(request.url);
  if (!hasOwner && !LOOPBACK_HOST_RE.test(target.hostname)) return false;
  if (site !== null) return site === "same-origin" || site === "none";
  return origin !== null && URL.canParse(origin) &&
    new URL(origin).host === target.host;
};

const readForm = async (request: Request): Promise<FormData> => {
  try {
    return await request.formData();
  } catch (cause) {
    if (cause instanceof HsxHttpError) throw cause;
    throw new HsxHttpError(400, "Send the message as form data.", { cause });
  }
};

const parseCursor = (request: Request, turnId: TurnId): number | undefined => {
  const value = request.headers.get("last-event-id");
  if (value === null || value === "") return 0;
  const prefix = `${turnId}:`;
  if (!value.startsWith(prefix)) return undefined;
  const sequence = Number(value.slice(prefix.length));
  return Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : undefined;
};

export function createGenUIRoutes(options: GenUIChatOptions): GenUIRoutes {
  const { handler, repository } = options;
  const reportError = options.reportError ??
    ((cause: unknown) => console.error(cause));
  const basePath = (options.basePath ?? "/genui").replace(/\/+$/, "");
  const fieldId = options.conversationFieldId ?? DEFAULT_CONVERSATION_FIELD_ID;
  const allowedOrigins = new Set(options.allowedOrigins ?? []);
  const maxClaimAttempts = options.claimRetry?.maxAttempts ?? 3;
  if (
    !Number.isSafeInteger(maxClaimAttempts) || maxClaimAttempts < 1 ||
    maxClaimAttempts > 10
  ) {
    throw new TypeError("claimRetry.maxAttempts must be between 1 and 10.");
  }
  const maxBodyBytes = options.maxBodyBytes ?? 1_048_576;
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1) {
    throw new TypeError("maxBodyBytes must be a positive safe integer.");
  }
  const turnTimeoutMs = options.turnTimeoutMs ?? 600_000;
  if (
    !Number.isSafeInteger(turnTimeoutMs) || turnTimeoutMs < 1 ||
    turnTimeoutMs > 2_147_483_647
  ) {
    throw new TypeError("turnTimeoutMs must be between 1 and 2147483647.");
  }
  const waitForClaimRetry = options.claimRetry?.wait ??
    ((failedAttempt: number) =>
      new Promise<void>((resolve) =>
        setTimeout(resolve, Math.min(250, 25 * 2 ** (failedAttempt - 1)))
      ));
  const streamTemplate = route(
    `${basePath}/stream/:conversationId/:turnId` as `${string}/stream/:conversationId/:turnId`,
  );

  const claimAndStart = async (
    conversationId: ConversationId,
    turnId: TurnId,
    sourceRequest: Request,
  ): Promise<void> => {
    let uncertainClaim = false;
    for (let attempt = 1; attempt <= maxClaimAttempts; attempt++) {
      try {
        const claim = await repository.claimTurn(conversationId, turnId);
        const recoverAmbiguousClaim = claim.tag === "existing" &&
          uncertainClaim && claim.turn.state.tag === "running";
        if (claim.tag === "claimed" || recoverAmbiguousClaim) {
          void executeTurn(
            repository,
            handler,
            conversationId,
            turnId,
            claim.turn.userMessageIndex,
            claim.conversation.messages,
            sourceRequest,
            reportError,
            turnTimeoutMs,
          );
          return;
        }
        if (claim.tag !== "existing" || claim.turn.state.tag !== "pending") {
          return;
        }
        throw new Error("Pending turn was not claimed.");
      } catch (cause) {
        uncertainClaim = true;
        report(reportError, cause);
        if (attempt === maxClaimAttempts) break;
        try {
          await waitForClaimRetry(attempt);
        } catch (waitCause) {
          report(reportError, waitCause);
        }
      }
    }

    try {
      await appendFailure(
        repository,
        conversationId,
        turnId,
        "Agent turn failed.",
      );
    } catch (cause) {
      report(reportError, cause);
      try {
        await repository.failTurn(conversationId, turnId);
      } catch (terminalCause) {
        report(reportError, terminalCause);
      }
    }
  };

  const page = hsxComponent(basePath || "/", {
    methods: ["GET"],
    reportError: options.reportError,
    handler: () => ({}),
    render: (): Renderable => (
      <div class="genui-chat">
        <style>{CHAT_STYLES}</style>
        <div id="genui-messages" class="genui-messages"></div>
        <form
          class="genui-input-form"
          post={`${basePath}/send`}
          target="#genui-messages"
          swap="beforeend"
        >
          <GenUIConversationField id={fieldId} />
          <input
            class="genui-input"
            type="text"
            name="message"
            aria-label="Message"
            placeholder="Ask something..."
            autocomplete="off"
          />
          <button class="genui-submit" type="submit">Send</button>
        </form>
      </div>
    ),
  });

  const send = hsxComponent(`${basePath}/send`, {
    methods: ["POST"],
    allowedOrigins: options.allowedOrigins,
    reportError: options.reportError,
    async handler(request) {
      if (
        !originAllowed(request, allowedOrigins, options.owner !== undefined)
      ) {
        throw new HsxHttpError(
          403,
          "Origin is not allowed. Check the allowedOrigins option.",
        );
      }
      const caller = await options.owner?.(request);
      if (options.owner && caller === undefined) {
        throw new HsxHttpError(401, "Authentication is required.");
      }
      const form = await readForm(limitBody(request, maxBodyBytes));
      const rawMessage = form.get("message");
      const message = typeof rawMessage === "string" ? rawMessage.trim() : "";
      if (message === "") throw new HsxHttpError(400, "Message is required.");

      const rawConversationId = form.get("conversation_id");
      const requestedId = typeof rawConversationId === "string"
        ? parseConversationId(rawConversationId)
        : undefined;
      const existing = requestedId
        ? await repository.getConversation(requestedId)
        : undefined;
      // Another owner's conversation counts as unknown.
      const conversation = existing &&
          (!options.owner || existing.owner === caller)
        ? existing
        : await repository.createConversation(caller);
      const created = await repository.createTurn(conversation.id, message);
      void claimAndStart(conversation.id, created.turn.id, request);
      return {
        message,
        conversationId: conversation.id,
        turnId: created.turn.id,
        restarted: requestedId !== undefined && conversation !== existing,
      };
    },
    render({ message, conversationId, turnId, restarted }): Renderable {
      return (
        <div class="genui-turn" id={`genui-turn-${turnId}`}>
          {restarted
            ? (
              <p class="genui-notice">
                The earlier conversation has ended. This is a new one.
              </p>
            )
            : null}
          <div class="genui-user-message">{message}</div>
          <div
            id={assistantPlaceholderId(turnId)}
            class="genui-assistant-placeholder"
          >
            <div id={assistantTextId(turnId)} class="genui-text"></div>
          </div>
          <div
            class="genui-stream"
            sseConnect={streamTemplate.bind({ conversationId, turnId }).path}
            sseSwap="message"
            sseResume
            swap="beforeend"
          >
          </div>
          <GenUIConversationField
            id={fieldId}
            conversationId={conversationId}
            oob
          />
        </div>
      );
    },
  });

  const streamRoute: GenUIRoute = {
    match(pathname) {
      return streamTemplate.match(pathname);
    },
    async handle(request) {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      try {
        const caller = await options.owner?.(request);
        if (options.owner && caller === undefined) {
          return new Response("Authentication is required.", { status: 401 });
        }
        const params = streamRoute.match(new URL(request.url).pathname);
        if (!params) return new Response("Not Found", { status: 404 });
        const conversationId = parseConversationId(params.conversationId);
        const turnId = parseTurnId(params.turnId);
        if (!conversationId || !turnId) {
          return new Response("Invalid conversation turn", { status: 400 });
        }
        const cursor = parseCursor(request, turnId);
        if (cursor === undefined) {
          return new Response("Invalid Last-Event-ID", { status: 400 });
        }

        const lookup = await repository.getTurn(conversationId, turnId);
        if (
          !lookup || (options.owner && lookup.conversation.owner !== caller)
        ) {
          return new Response("Conversation turn not found", { status: 404 });
        }
        const subscription = await repository.subscribe(
          conversationId,
          turnId,
          cursor,
        );
        return responseFromFrames(subscription, reportError);
      } catch (cause) {
        if (cause instanceof FutureReplayCursorError) {
          return new Response("Invalid Last-Event-ID", { status: 400 });
        }
        if (cause instanceof ReplayGapError) {
          return new Response("Replay window expired", {
            status: 409,
            headers: {
              "cache-control": "no-store",
              "x-hsx-oldest-event-id":
                `${cause.turnId}:${cause.oldestAvailableSequence}`,
            },
          });
        }
        report(reportError, cause);
        return new Response("Internal Server Error", {
          status: 500,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
    },
  };

  return { page, send, stream: streamRoute };
}
