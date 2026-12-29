// @light-fp adapter -- stores HTTP form keys in memory
/**
 * Apply a form one time, also when the browser sends it again.
 *
 * @module once
 */

import { ONCE_FIELD } from "./hsx-types.ts";
import { fail, ok, type Result } from "./result.ts";

const MAX_ENTRIES = 10_000;
const LIFETIME_MS = 10 * 60_000;
const MAX_KEY_LENGTH = 64;

/** The store of {@link once}. */
export type Once<T> = {
  /** The attributes of a hidden input with a new random key. */
  readonly field: () => {
    readonly type: "hidden";
    readonly name: string;
    readonly value: string;
  };
  /**
   * Run `effect` one time for each key. The same form again gets the first
   * result, also while the first call still runs. `payload` is the data that
   * the effect uses, with the ID of the person. It must work with
   * `JSON.stringify`. A key that comes again with another payload gives
   * `conflict`: the earlier form had its effect, or has it now.
   *
   * An effect that throws leaves no entry. A form without a key, for example
   * from an agent, always runs.
   */
  readonly run: (
    form: FormData | URLSearchParams,
    payload: unknown,
    effect: () => T | Promise<T>,
  ) => Promise<Result<T, { readonly tag: "conflict" }>>;
};

type Entry<T> = {
  readonly payload: string;
  readonly expires: number;
  readonly result: Promise<T>;
};

/**
 * Create a store for the results of one kind of form. It keeps each result for
 * ten minutes in the memory of this process, and at most 10,000 results.
 *
 * @example
 * ```tsx
 * const payouts = once<Receipt>();
 *
 * <form post={Pay.bind()}>
 *   <input {...payouts.field()} />
 * </form>;
 *
 * const paid = await payouts.run(form, { user, amount }, () => pay(user, amount));
 * ```
 */
export const once = <T>(): Once<T> => {
  // The oldest entry is always the first one.
  const entries = new Map<string, Entry<T>>();

  const removeOld = (now: number): void => {
    for (const [key, { expires }] of entries) {
      if (expires > now && entries.size < MAX_ENTRIES) return;
      entries.delete(key);
    }
  };

  return {
    field: () => ({
      type: "hidden",
      name: ONCE_FIELD,
      value: crypto.randomUUID(),
    }),
    run: async (form, payload, effect) => {
      const [key, ...others] = form.getAll(ONCE_FIELD);
      if (key === undefined) return ok(await effect());
      if (
        others.length > 0 || typeof key !== "string" ||
        key.length > MAX_KEY_LENGTH
      ) {
        return fail({ tag: "conflict" });
      }
      const now = Date.now();
      const sent = JSON.stringify(payload);
      const known = entries.get(key);
      if (known && known.expires > now) {
        return known.payload === sent
          ? ok(await known.result)
          : fail({ tag: "conflict" });
      }
      removeOld(now);
      const result = (async () => await effect())();
      entries.set(key, { payload: sent, expires: now + LIFETIME_MS, result });
      try {
        return ok(await result);
      } catch (cause) {
        entries.delete(key);
        throw cause;
      }
    },
  };
};
