// @light-fp adapter -- command-line tool
/** Complete-source, per-package LCOV coverage gate. */

import * as path from "@std/path";

export type CoverageMetrics = {
  readonly linesFound: number;
  readonly linesHit: number;
  readonly branchesFound: number;
  readonly branchesHit: number;
};

export type CoverageValidationOptions = {
  readonly root: string;
  readonly records: ReadonlyMap<string, CoverageMetrics>;
  readonly sources: ReadonlyArray<string>;
  readonly branchThreshold?: number;
  readonly lineThreshold?: number;
};

const emptyMetrics = (): CoverageMetrics => ({
  linesFound: 0,
  linesHit: 0,
  branchesFound: 0,
  branchesHit: 0,
});

const missingMetrics = (): CoverageMetrics => ({
  linesFound: Number.NaN,
  linesHit: Number.NaN,
  branchesFound: Number.NaN,
  branchesHit: Number.NaN,
});

const parseMetric = (value: string): number =>
  /^\d+$/.test(value) ? Number(value) : Number.NaN;

export function parseLcov(text: string): ReadonlyMap<string, CoverageMetrics> {
  const records = new Map<string, CoverageMetrics>();
  let source: string | undefined;
  let metrics = missingMetrics();
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      source = path.normalize(line.slice(3));
      metrics = missingMetrics();
    } else if (line.startsWith("LF:")) {
      metrics = { ...metrics, linesFound: parseMetric(line.slice(3)) };
    } else if (line.startsWith("LH:")) {
      metrics = { ...metrics, linesHit: parseMetric(line.slice(3)) };
    } else if (line.startsWith("BRF:")) {
      metrics = { ...metrics, branchesFound: parseMetric(line.slice(4)) };
    } else if (line.startsWith("BRH:")) {
      metrics = { ...metrics, branchesHit: parseMetric(line.slice(4)) };
    } else if (line === "end_of_record" && source) {
      records.set(source, Object.freeze(metrics));
      source = undefined;
    }
  }
  return records;
}

const percentage = (hit: number, found: number): number =>
  found === 0 ? 100 : hit / found * 100;

const validMetrics = (metrics: CoverageMetrics): boolean =>
  [
    metrics.linesFound,
    metrics.linesHit,
    metrics.branchesFound,
    metrics.branchesHit,
  ].every((value) => Number.isSafeInteger(value) && value >= 0) &&
  metrics.linesHit <= metrics.linesFound &&
  metrics.branchesHit <= metrics.branchesFound;

export function validatePackageCoverage(
  options: CoverageValidationOptions,
): ReadonlyArray<string> {
  const branchThreshold = options.branchThreshold ?? 90;
  const lineThreshold = options.lineThreshold ?? 95;
  const failures: string[] = [];
  const totals = new Map<string, CoverageMetrics>();

  for (const source of options.sources) {
    const normalized = path.normalize(source);
    const relative = path.relative(options.root, normalized);
    const parts = relative.split(path.SEPARATOR);
    const packageName = parts.length >= 2 && parts[0] === "packages"
      ? parts[1]
      : undefined;
    if (!packageName) {
      failures.push(`source is outside packages/: ${relative}`);
      continue;
    }
    const metrics = options.records.get(normalized);
    if (!metrics) {
      failures.push(`${packageName}: unloaded source ${relative}`);
      continue;
    }
    if (!validMetrics(metrics)) {
      failures.push(`${packageName}: invalid coverage metrics for ${relative}`);
      continue;
    }
    const current = totals.get(packageName) ?? emptyMetrics();
    totals.set(packageName, {
      linesFound: current.linesFound + metrics.linesFound,
      linesHit: current.linesHit + metrics.linesHit,
      branchesFound: current.branchesFound + metrics.branchesFound,
      branchesHit: current.branchesHit + metrics.branchesHit,
    });
  }

  for (const [packageName, metrics] of [...totals].sort()) {
    const branches = percentage(metrics.branchesHit, metrics.branchesFound);
    const lines = percentage(metrics.linesHit, metrics.linesFound);
    console.log(
      `${packageName}: branch ${branches.toFixed(1)}%, line ${
        lines.toFixed(1)
      }%`,
    );
    if (branches < branchThreshold) {
      failures.push(
        `${packageName}: branch coverage ${
          branches.toFixed(1)
        }% is below ${branchThreshold}%.`,
      );
    }
    if (lines < lineThreshold) {
      failures.push(
        `${packageName}: line coverage ${
          lines.toFixed(1)
        }% is below ${lineThreshold}%.`,
      );
    }
  }
  return failures.sort();
}

const typeOnlySources = new Set([
  "packages/hsx-agent/types.ts",
  "packages/hsx-genui/provider.ts",
  "packages/hsx-mcp/types.ts",
  "packages/hsx-widgets/genui-widget.ts",
  "packages/hsx-widgets/widget.ts",
]);
const nonPublishedSourcePrefixes = [
  `packages${path.SEPARATOR}hsx-widgets${path.SEPARATOR}build${path.SEPARATOR}`,
  `packages${path.SEPARATOR}hsx-widgets${path.SEPARATOR}examples${path.SEPARATOR}`,
];

const discoverSources = async (
  root: string,
): Promise<ReadonlyArray<string>> => {
  const sources: string[] = [];
  const visit = async (directory: string): Promise<void> => {
    for await (const entry of Deno.readDir(directory)) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory) {
        await visit(absolute);
        continue;
      }
      const source = /\.(?:ts|tsx|js)$/.test(entry.name) &&
        !/\.test\.(?:ts|tsx|js)$/.test(entry.name) &&
        !/_test\.(?:ts|tsx|js)$/.test(entry.name) &&
        !entry.name.endsWith(".d.ts");
      const relative = path.relative(root, absolute);
      const published = !nonPublishedSourcePrefixes.some((prefix) =>
        relative.startsWith(prefix)
      );
      if (source && published && !typeOnlySources.has(relative)) {
        sources.push(absolute);
      }
    }
  };
  await visit(path.join(root, "packages"));
  return sources.sort();
};

const run = async (
  root: string,
  args: ReadonlyArray<string>,
): Promise<void> => {
  const result = await new Deno.Command(Deno.execPath(), {
    args: [...args],
    cwd: root,
    stdin: "null",
    stdout: "inherit",
    stderr: "inherit",
  }).output();
  if (!result.success) {
    throw new Error(`deno ${args.join(" ")} failed with code ${result.code}.`);
  }
};

const main = async (): Promise<void> => {
  const root = path.normalize(
    path.fromFileUrl(new URL("../", import.meta.url)),
  );
  const temporary = await Deno.makeTempDir({ prefix: "hsx-coverage-" });
  const mainCoverage = path.join(temporary, "main");
  const buildCoverage = path.join(temporary, "build");
  const lcov = path.join(temporary, "combined.lcov");
  try {
    await run(root, [
      "test",
      `--coverage=${mainCoverage}`,
      "--allow-read",
      "--allow-net",
      "--ignore=packages/hsx-widgets/build/",
      "packages/",
      "tools/",
    ]);
    await run(root, [
      "test",
      `--coverage=${buildCoverage}`,
      "--allow-all",
      "packages/hsx-widgets/build/",
    ]);
    await run(root, [
      "coverage",
      mainCoverage,
      buildCoverage,
      "--lcov",
      `--output=${lcov}`,
    ]);
    const failures = validatePackageCoverage({
      root,
      records: parseLcov(await Deno.readTextFile(lcov)),
      sources: await discoverSources(root),
    });
    if (failures.length > 0) {
      for (const failure of failures) console.error(`coverage: ${failure}`);
      throw new Error(
        `Coverage gate failed with ${failures.length} violation(s).`,
      );
    }
  } finally {
    await Deno.remove(temporary, { recursive: true });
  }
};

if (import.meta.main) await main();
