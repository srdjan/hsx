// @light-fp adapter -- HTTP routes and views
/** GenUI routes for sending, watching and stopping a turn. */

import { hsxComponent, HsxHttpError, limitBody } from "@srdjan/hsx/components";
import {
  createSSEResponse,
  encodeSSEFrame,
  renderHtml,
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
   * Origins whose pages may send or stop a turn. The page's own origin needs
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
  /** Starts a turn. With `stop_turn`, it stops one that this server runs. */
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
.genui-chat { display:flex; flex-direction:column; height:100%; max-width:48rem; margin:0 auto; font-family:var(--font-family-base,system-ui,sans-serif); }
.genui-messages { flex:1; overflow-y:auto; padding:1rem; display:flex; flex-direction:column; gap:.75rem; }
.genui-input-form { display:flex; gap:.5rem; padding:1rem; border-top:1px solid var(--border,#e5e7eb); }
.genui-input { flex:1; padding:.625rem .875rem; border:1px solid var(--border,#e5e7eb); border-radius:.5rem; }
.genui-submit { padding:.625rem 1.25rem; border:0; border-radius:.5rem; background:var(--primary,#4f46e5); color:var(--color-on-primary,#fff); }
.genui-user-message { align-self:flex-end; background:var(--primary,#4f46e5); color:var(--color-on-primary,#fff); padding:.5rem .875rem; border-radius:1rem 1rem .25rem 1rem; max-width:80%; }
.genui-notice { color:var(--text-muted,#6b7280); text-align:center; }
.genui-error { color:var(--color-error,#dc2626); }
`;

const stopId = (turnId: TurnId): string => `genui-stop-${turnId}`;

// The bus moves focus to the new status if the Stop button had focus.
const statusFrame = (
  turnId: TurnId,
  status?: Renderable,
): FrameDraft => ({
  event: "message",
  data: renderHtml(
    <div id={stopId(turnId)} swapOob="innerMorph">
      <span role={status ? "status" : undefined} tabindex={-1} autofocus>
        {status}
      </span>
    </div>,
  ),
});

const closeFrame = { event: SSE_CLOSE_EVENT, data: "" };

const appendFailure = async (
  repository: ConversationRepository,
  conversationId: ConversationId,
  turnId: TurnId,
  publicMessage: string,
): Promise<void> => {
  await repository.failTurn(conversationId, turnId, [
    statusFrame(
      turnId,
      <span class="genui-error" data-tone="danger">
        Error: {publicMessage}
      </span>,
    ),
    closeFrame,
  ]);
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
  controller: AbortController,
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

  // Race each step against both Stop and the deadline. A tool can ignore abort.
  const { signal } = controller;
  const timeout = new DOMException(
    "Agent turn exceeded its timeout.",
    "TimeoutError",
  );
  const timer = setTimeout(() => controller.abort(timeout), turnTimeoutMs);
  const aborted = Promise.withResolvers<undefined>();
  const onAbort = () => aborted.resolve(undefined);
  signal.addEventListener("abort", onAbort);
  let iterator: AsyncIterator<RenderedTurnEvent> | undefined;
  let openCallIds: ReadonlyArray<string> = [];
  // A provider rejects a history with a tool call that has no result.
  const closeCalls = async (content: string): Promise<void> => {
    for (const toolCallId of openCallIds) {
      await repository.appendTranscript(conversationId, turnId, {
        role: "tool_result",
        toolCallId,
        content,
        isError: true,
      });
    }
    openCallIds = [];
  };
  const failTurn = async (publicMessage: string): Promise<void> => {
    await closeCalls("Tool call failed.");
    await appendFailure(repository, conversationId, turnId, publicMessage);
  };
  const completeTurn = async (status?: string): Promise<void> => {
    await repository.appendFrame(
      conversationId,
      turnId,
      statusFrame(turnId, status),
    );
    await repository.appendFrame(conversationId, turnId, closeFrame);
    await repository.completeTurn(conversationId, turnId);
  };
  try {
    iterator = handler.handleTurn({
      turnId,
      message: userMessage.content,
      history: messages.slice(0, userMessageIndex),
      sourceRequest,
      signal,
    })[Symbol.asyncIterator]();
    while (!signal.aborted) {
      const next = await Promise.race([aborted.promise, iterator.next()]);
      if (!next || next.done || signal.aborted) break;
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
          await completeTurn();
          return;
        case "failed":
          await failTurn(event.error.message);
          return;
      }
    }
    if (!signal.aborted) {
      await failTurn("Agent turn failed.");
    } else if (signal.reason === timeout) {
      report(reporter, timeout);
      await failTurn("Agent turn timed out.");
    } else {
      await closeCalls("Stopped. The action may have taken effect.");
      await repository.appendTranscript(conversationId, turnId, {
        role: "assistant",
        content: "The user stopped this turn.",
      });
      await completeTurn("Stopped.");
    }
  } catch (cause) {
    report(reporter, cause);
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
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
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
  const controllers = new Map<string, AbortController>();

  const claimAndStart = async (
    conversationId: ConversationId,
    turnId: TurnId,
    sourceRequest: Request,
    controller: AbortController,
  ): Promise<void> => {
    let uncertainClaim = false;
    for (let attempt = 1; attempt <= maxClaimAttempts; attempt++) {
      try {
        const claim = await repository.claimTurn(conversationId, turnId);
        const recoverAmbiguousClaim = claim.tag === "existing" &&
          uncertainClaim && claim.turn.state.tag === "running";
        if (claim.tag === "claimed" || recoverAmbiguousClaim) {
          return executeTurn(
            repository,
            handler,
            conversationId,
            turnId,
            claim.turn.userMessageIndex,
            claim.conversation.messages,
            sourceRequest,
            reportError,
            turnTimeoutMs,
            controller,
          );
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

  const stopTurn = async (key: string, caller?: string): Promise<void> => {
    const [conversation = "", turn = ""] = key.split("/");
    const conversationId = parseConversationId(conversation);
    const turnId = parseTurnId(turn);
    const lookup = conversationId && turnId &&
      await repository.getTurn(conversationId, turnId);
    if (!lookup || (options.owner && lookup.conversation.owner !== caller)) {
      throw new HsxHttpError(404, "Conversation turn not found");
    }
    const { tag } = lookup.turn.state;
    if (tag !== "pending" && tag !== "running") return;
    const controller = controllers.get(key);
    if (!controller) {
      throw new HsxHttpError(409, "This server is not running this turn.");
    }
    controller.abort();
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
      const stopKey = form.get("stop_turn");
      if (typeof stopKey === "string") {
        await stopTurn(stopKey, caller);
        return undefined;
      }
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
      // Stop can arrive while this turn waits for its predecessor.
      const key = `${conversation.id}/${created.turn.id}`;
      const controller = new AbortController();
      controllers.set(key, controller);
      void claimAndStart(conversation.id, created.turn.id, request, controller)
        .finally(() => controllers.delete(key));
      return {
        message,
        conversationId: conversation.id,
        turnId: created.turn.id,
        restarted: requestedId !== undefined && conversation !== existing,
      };
    },
    status: (sent) => sent ? 200 : 204,
    render(sent): Renderable {
      if (!sent) return null;
      const { message, conversationId, turnId, restarted } = sent;
      const address = streamTemplate.bind({ conversationId, turnId }).path;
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
          <div id={stopId(turnId)}>
            <button
              type="button"
              post={`${basePath}/send`}
              vals={{ stop_turn: `${conversationId}/${turnId}` }}
            >
              Stop
            </button>
          </div>
          <div
            class="genui-stream"
            sseConnect={address}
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
