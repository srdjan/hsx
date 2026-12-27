// @light-fp adapter -- reads the source tree and runs the lint plugin
/// <reference lib="deno.unstable" />
import { assertEquals } from "@std/assert";
import baselineJson from "./light_fp_baseline.json" with { type: "json" };

async function loadLightFp(): Promise<Deno.lint.Plugin> {
  try {
    const mod = await import("../../light-fp-lint/src/mod.ts");
    return mod.default;
  } catch (cause) {
    throw new Error(
      "Missing sibling checkout ../light-fp-lint. Run: git clone https://github.com/srdjan/light-fp-lint ../light-fp-lint",
      { cause },
    );
  }
}

type Counts = Readonly<Record<string, Readonly<Record<string, number>>>>;

const baseline: Counts = baselineJson;
const SKIPPED = new Set(["dist", "node_modules", "vendor"]);

async function* sources(directory: string): AsyncGenerator<string> {
  for await (const entry of Deno.readDir(directory)) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory && !SKIPPED.has(entry.name)) yield* sources(path);
    else if (entry.isFile && /\.[jt]sx?$/.test(entry.name)) yield path;
  }
}

Deno.test("Light FP findings match the reviewed baseline", async () => {
  const lightFp = await loadLightFp();
  const current: Record<string, Record<string, number>> = {};
  let measured = 0;
  for (const root of ["examples", "packages", "tools"]) {
    for await (const path of sources(root)) {
      measured++;
      const source = await Deno.readTextFile(path);
      for (const { id } of Deno.lint.runPlugin(lightFp, path, source)) {
        const byRule = current[path] ??= {};
        byRule[id] = (byRule[id] ?? 0) + 1;
      }
    }
  }

  const changes: string[] = [];
  for (const path of Object.keys({ ...baseline, ...current }).toSorted()) {
    const was = baseline[path] ?? {};
    const now = current[path] ?? {};
    for (const rule of Object.keys({ ...was, ...now }).toSorted()) {
      if (was[rule] !== now[rule]) {
        changes.push(`${path} ${rule}: ${was[rule] ?? 0} -> ${now[rule] ?? 0}`);
      }
    }
  }

  assertEquals(measured > 0, true, "No source file was measured.");
  assertEquals(
    changes,
    [],
    "Fix each new finding. Lower the baseline for each removed finding.",
  );
});
