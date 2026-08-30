import { assertEquals, assertStringIncludes } from "@std/assert";
import { parseLcov, validatePackageCoverage } from "./coverage.ts";

Deno.test("LCOV parser aggregates line and branch metrics by source", () => {
  const records = parseLcov([
    "SF:/repo/packages/one/a.ts",
    "LF:100",
    "LH:95",
    "BRF:20",
    "BRH:18",
    "end_of_record",
    "",
  ].join("\n"));
  assertEquals(records.get("/repo/packages/one/a.ts"), {
    linesFound: 100,
    linesHit: 95,
    branchesFound: 20,
    branchesHit: 18,
  });
});

Deno.test("coverage validation is per-package and fails on missing source", () => {
  const records = parseLcov([
    "SF:/repo/packages/one/a.ts",
    "LF:100",
    "LH:95",
    "BRF:20",
    "BRH:18",
    "end_of_record",
  ].join("\n"));
  const failures = validatePackageCoverage({
    root: "/repo",
    records,
    sources: [
      "/repo/packages/one/a.ts",
      "/repo/packages/one/unloaded.ts",
    ],
  });
  assertStringIncludes(failures.join("\n"), "unloaded source");
});

Deno.test("coverage validation enforces 90 branch and 95 line per package", () => {
  const records = parseLcov([
    "SF:/repo/packages/one/a.ts",
    "LF:100",
    "LH:94",
    "BRF:100",
    "BRH:89",
    "end_of_record",
  ].join("\n"));
  const failures = validatePackageCoverage({
    root: "/repo",
    records,
    sources: ["/repo/packages/one/a.ts"],
  }).join("\n");
  assertStringIncludes(failures, "branch coverage 89.0% is below 90%");
  assertStringIncludes(failures, "line coverage 94.0% is below 95%");
});

Deno.test("coverage validation rejects incomplete, malformed, and impossible metrics", () => {
  const records = parseLcov([
    "SF:/repo/packages/one/incomplete.ts",
    "LF:10",
    "LH:10",
    "end_of_record",
    "SF:/repo/packages/one/not-a-number.ts",
    "LF:not-a-number",
    "LH:0",
    "BRF:0",
    "BRH:0",
    "end_of_record",
    "SF:/repo/packages/one/impossible.ts",
    "LF:2",
    "LH:3",
    "BRF:1",
    "BRH:2",
    "end_of_record",
  ].join("\n"));

  const failures = validatePackageCoverage({
    root: "/repo",
    records,
    sources: [
      "/repo/packages/one/incomplete.ts",
      "/repo/packages/one/not-a-number.ts",
      "/repo/packages/one/impossible.ts",
    ],
  });

  assertEquals(failures.length, 3);
  assertEquals(
    failures.every((failure) => failure.includes("invalid coverage metrics")),
    true,
  );

  const emptyFields = parseLcov([
    "SF:/repo/packages/one/empty.ts",
    "LF:",
    "LH:",
    "BRF:",
    "BRH:",
    "end_of_record",
  ].join("\n"));
  assertStringIncludes(
    validatePackageCoverage({
      root: "/repo",
      records: emptyFields,
      sources: ["/repo/packages/one/empty.ts"],
    }).join("\n"),
    "invalid coverage metrics",
  );
});
