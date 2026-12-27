// @light-fp adapter -- calls application code
/** Report a cause. A reporter that throws or rejects cannot change the caller. */
export const reportFailure = (
  reporter: (cause: unknown) => void | Promise<void>,
  cause: unknown,
): void => {
  void Promise.try(() => reporter(cause)).catch(() => {});
};
