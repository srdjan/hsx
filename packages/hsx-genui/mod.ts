// @light-fp adapter -- package entry point
/**
 * HSX GenUI - Generative UI for HSX applications.
 *
 * Build chat interfaces where AI models render interactive widgets from a
 * pre-registered catalog with validated props.
 *
 * @example
 * ```ts
 * import { createGenUIHandler, createGenUIRoutes, createInMemoryConversationRepository } from "@srdjan/hsx-genui";
 * import { createCatalog } from "@srdjan/hsx-widgets";
 * import { claudeProvider } from "@srdjan/hsx-genui/claude";
 *
 * const catalog = createCatalog([weatherWidget, chartWidget]);
 * const handler = createGenUIHandler({
 *   catalog,
 *   provider: claudeProvider({ model: "claude-sonnet-4-6" }),
 * });
 * const repository = createInMemoryConversationRepository();
 * const { page, send, stream } = createGenUIRoutes({ handler, repository });
 *
 * Deno.serve((req) => {
 *   const { pathname } = new URL(req.url);
 *   if (page.match(pathname)) return page.handle(req);
 *   if (send.match(pathname)) return send.handle(req);
 *   if (stream.match(pathname)) return stream.handle(req);
 *   return new Response("Not Found", { status: 404 });
 * });
 * ```
 *
 * @module
 */

import {
  buildInMemoryConversationRepository,
  type ConversationRepository,
  type InMemoryConversationRepositoryOptions,
} from "./conversation.ts";
import {
  buildGenUIHandler,
  type GenUIHandler,
  type GenUIHandlerOptions,
} from "./handler.ts";

// AI Provider port
export type {
  AIProvider,
  Message,
  ProviderContent,
  StreamEvent,
  ToolCall,
} from "./provider.ts";

// GenUI handler
/** Create a handler that renders each turn of a provider with catalog widgets. */
export const createGenUIHandler = (
  options: GenUIHandlerOptions,
): GenUIHandler =>
  buildGenUIHandler({
    ...options,
    reportError: options.reportError ?? ((cause) => console.error(cause)),
  });
export {
  assistantPlaceholderId,
  assistantTextId,
  type GenUIErrorReporter,
  type GenUIHandler,
  type GenUIHandlerOptions,
  type GenUITurn,
  type RenderedFrame,
  type RenderedTurnEvent,
  type RenderedTurnFailure,
} from "./handler.ts";

// Conversation state
/** Create a repository that keeps conversations in the memory of this process. */
export const createInMemoryConversationRepository = (
  options: InMemoryConversationRepositoryOptions = {},
): ConversationRepository =>
  buildInMemoryConversationRepository({
    ...options,
    clock: options.clock ?? Date.now,
    ids: options.ids ?? {
      conversation: () => crypto.randomUUID(),
      turn: () => crypto.randomUUID(),
    },
  });
export {
  asConversationId,
  asTurnId,
  type Conversation,
  type ConversationId,
  type ConversationIdCapabilities,
  type ConversationRepository,
  type FrameDraft,
  FutureReplayCursorError,
  type InMemoryConversationRepositoryOptions,
  parseConversationId,
  parseTurnId,
  ReplayCapacityError,
  ReplayGapError,
  SlowSubscriberError,
  type StoredFrame,
  type Turn,
  type TurnClaim,
  type TurnId,
  type TurnLookup,
  type TurnState,
} from "./conversation.ts";

// Pre-built chat components
export {
  createGenUIRoutes,
  DEFAULT_CONVERSATION_FIELD_ID,
  type GenUIChatOptions,
  type GenUIClaimRetryOptions,
  GenUIConversationField,
  type GenUIConversationFieldProps,
  type GenUIRoute,
  type GenUIRoutes,
} from "./components.tsx";
