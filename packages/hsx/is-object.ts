/** Narrow a value to an object whose fields are still unknown. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
