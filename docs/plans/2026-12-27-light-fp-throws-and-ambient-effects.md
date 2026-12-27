# Light FP: exceptions and ambient effects

This plan covers two `light-fp-lint` rules: `no-throw` (70 findings) and
`no-ambient-effects` (7 findings). The public API does not change.

## Changes

1. The console, the clock, and the random IDs are supplied by the entry points
   (`mod.ts`) and the HTTP adapters. The domain files take them as parameters.
2. A failure reporter runs in an async function, so one `.catch` handles a throw
   and a rejection.
3. The renderer has no `try/finally`. Each `renderHtml` call owns its context,
   and nothing catches inside a render.
4. The Claude stream decoder returns a `Result`. The provider adapter turns a
   failure into a `ClaudeProtocolError`, as before.

## Exceptions that stay

Most of the other 55 findings report a mistake of the developer: an invalid
page, route, attribute, schema, or option. The exception is the documented
behavior. The rest catch a failure of code that the application supplies, or of
a platform function such as `JSON.parse`.

## Proposal: cursor failures as values

`ConversationRepository.subscribe` throws `FutureReplayCursorError` and
`ReplayGapError` when a browser reconnects with an old or wrong cursor. That is
an expected result. `subscribe` can return a tagged union, as `claimTurn` does:

- `{ tag: "subscribed", frames }`
- `{ tag: "future_cursor", newestSequence }`
- `{ tag: "replay_gap", oldestAvailableSequence }`

This breaks each application that has its own repository. It needs a new
breaking version of `hsx-genui`, and thus of `hsx-agent`. Status: deferred on
2026-12-27. Make this change in the next breaking version of `hsx-genui`.
