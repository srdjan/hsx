// @light-fp adapter -- connects the Deno tests to the Bun test runner
/**
 * Runs the tests of the core package in Bun, to show that the core does not
 * need Deno:
 *
 * bun test --preload ./tools/bun_preload.ts packages/hsx/*.test.ts*
 */
import assert from "node:assert/strict";
import { plugin } from "bun";
import { test } from "bun:test";
import * as jsxRuntime from "../packages/hsx/jsx-runtime.ts";
import * as plainRuntime from "../packages/hsx/plain-jsx-runtime.ts";
import * as routes from "../packages/hsx/routes.ts";

type ErrorClass = new (...args: never[]) => Error;

const matches = (kind?: ErrorClass, text = "") => (error: unknown): boolean =>
  error instanceof (kind ?? Error) && error.message.includes(text);

/** The functions of @std/assert that the tests use. */
const stdAssert = {
  assert: assert.ok,
  assertEquals: assert.deepEqual,
  assertNotEquals: assert.notDeepEqual,
  assertExists: (value: unknown) => assert.ok(value != null),
  assertStringIncludes: (text: string, part: string) =>
    assert.ok(text.includes(part), `"${text}" does not include "${part}"`),
  assertThrows: (run: () => unknown, kind?: ErrorClass, text?: string) => {
    let thrown: unknown;
    assert.throws(run, (error: unknown) => {
      thrown = error;
      return matches(kind, text)(error);
    });
    return thrown;
  },
  assertRejects: (
    run: () => Promise<unknown>,
    kind?: ErrorClass,
    text?: string,
  ) => assert.rejects(run, matches(kind, text)),
};

plugin({
  name: "deno-test-imports",
  setup(build) {
    const modules = {
      "@std/assert": stdAssert,
      "hsx/jsx-runtime": jsxRuntime,
      // Bun does not read the JSX settings in deno.json.
      "react/jsx-dev-runtime": jsxRuntime,
      "@srdjan/hsx/plain/jsx-dev-runtime": plainRuntime,
      "@srdjan/hsx/routes": routes,
      "@b-fuze/deno-dom": { DOMParser: undefined },
    };
    for (const [name, exports] of Object.entries(modules)) {
      build.module(name, () => ({ exports, loader: "object" }));
    }
  },
});

/** Skips a test that needs the HTTP server or the HTML parser of Deno. */
const denoTest = (name: string, run: () => void | Promise<void>): void =>
  test.skipIf(/Deno\.serve|DOMParser/.test(String(run)))(name, run);

Object.assign(globalThis, {
  Deno: { test: denoTest, readTextFile: (url: URL) => Bun.file(url).text() },
});
