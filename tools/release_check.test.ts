import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import {
  expectedPackages,
  selectBaselineVersionTag,
  selectHeadReleaseTag,
  validateChangedPackageVersions,
  validatePublishedVersions,
  validateReleaseManifests,
  validateWorkspaceManifest,
} from "./release_check.ts";

const validManifests = (): ReadonlyMap<string, unknown> =>
  new Map(expectedPackages.map((pkg) => [pkg.directory, {
    name: pkg.name,
    version: pkg.version,
    exports: { ".": "./mod.ts" },
    imports: pkg.name === "@srdjan/hsx-agent"
      ? { hsx: "jsr:@srdjan/hsx@3.0.0/core" }
      : {},
    publish: {
      exclude: [
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/*_test.ts",
        "**/*_test.tsx",
      ],
    },
  }]));

const allDirectories: ReadonlySet<string> = new Set(
  expectedPackages.map((pkg) => pkg.directory),
);

Deno.test("release manifest validator accepts exact versions and recursive excludes", () => {
  assertEquals(validateReleaseManifests(validManifests()), []);
});

Deno.test("release manifest validator rejects ranges and shallow test excludes", () => {
  const manifests = new Map(validManifests());
  const agent = structuredClone(manifests.get("packages/hsx-agent")) as Record<
    string,
    unknown
  >;
  agent.imports = { hsx: "jsr:@srdjan/hsx@^3.0.0/core" };
  agent.publish = { exclude: ["*.test.ts"] };
  manifests.set("packages/hsx-agent", agent);

  const failures = validateReleaseManifests(manifests).join("\n");
  assertStringIncludes(failures, "must pin @srdjan/hsx to 3.0.0");
  assertStringIncludes(failures, "must recursively exclude **/*.test.ts");
});

Deno.test("release manifest validator rejects local internal dependencies", () => {
  const manifests = new Map(validManifests());
  const agent = structuredClone(manifests.get("packages/hsx-agent")) as Record<
    string,
    unknown
  >;
  agent.imports = { "@srdjan/hsx": "../hsx/mod.ts" };
  manifests.set("packages/hsx-agent", agent);

  assertStringIncludes(
    validateReleaseManifests(manifests).join("\n"),
    "must pin @srdjan/hsx to 3.0.0",
  );
});

Deno.test("release manifest validator rejects alias identity substitution", () => {
  const manifests = new Map(validManifests());
  const agent = structuredClone(manifests.get("packages/hsx-agent")) as Record<
    string,
    unknown
  >;
  agent.imports = { hsx: "jsr:@srdjan/hsx-widgets@0.3.0" };
  manifests.set("packages/hsx-agent", agent);

  assertStringIncludes(
    validateReleaseManifests(manifests).join("\n"),
    "import hsx must resolve to @srdjan/hsx, not @srdjan/hsx-widgets",
  );
});

Deno.test("release workspace validator requires exactly the published packages", () => {
  const workspace = expectedPackages.map((pkg) => `./${pkg.directory}`);

  assertEquals(validateWorkspaceManifest({ workspace }), []);
  assertStringIncludes(
    validateWorkspaceManifest({ workspace: workspace.slice(1) }).join("\n"),
    "must contain exactly",
  );
  assertStringIncludes(
    validateWorkspaceManifest({ workspace: [...workspace, "./packages/extra"] })
      .join("\n"),
    "must contain exactly",
  );
});

Deno.test("release tag selection compares a tag at HEAD with its predecessor", () => {
  assertEquals(
    selectBaselineVersionTag(["v2.0.0", "v1.5.2"], "v2.0.0"),
    "v1.5.2",
  );
  assertEquals(selectBaselineVersionTag(["v1.5.2"]), "v1.5.2");
  assertEquals(selectHeadReleaseTag([]), undefined);
  assertEquals(selectHeadReleaseTag(["v2.0.0"]), "v2.0.0");
  assertThrows(
    () => selectHeadReleaseTag(["v2.0.0", "v1.5.2"]),
    Error,
    "Multiple v* release tags point at HEAD",
  );
});

Deno.test("changed packages require a version greater than the release tag", () => {
  const manifests = new Map(validManifests());
  const agent = structuredClone(manifests.get("packages/hsx-agent")) as Record<
    string,
    unknown
  >;
  agent.version = "0.1.0";
  manifests.set("packages/hsx-agent", agent);
  const failures = validateChangedPackageVersions(
    manifests,
    new Map([
      ["packages/hsx-agent", "0.1.0"],
      ["packages/hsx-genui", "0.1.1"],
    ]),
    new Set(["packages/hsx-agent", "packages/hsx-genui", "packages/new"]),
  ).join("\n");

  assertStringIncludes(
    failures,
    "@srdjan/hsx-agent: changed package version 0.1.0 must be greater than 0.1.0",
  );
  assertStringIncludes(failures, "packages/new: changed package is not in");
  assertEquals(failures.includes("hsx-genui"), false);
});

Deno.test("published version validator rejects immutable target collisions", async () => {
  const failures = await validatePublishedVersions((input) => {
    const url = String(input);
    const version = url.includes("hsx-agent") ? "0.3.0" : "older";
    return Promise.resolve(
      new Response(JSON.stringify({ versions: { [version]: {} } })),
    );
  }, allDirectories);

  assertEquals(failures, [
    "@srdjan/hsx-agent@0.3.0 is already published and immutable.",
  ]);
});

Deno.test("a release may leave an unchanged package at its published version", async () => {
  const everythingPublished: typeof fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({
        versions: Object.fromEntries(
          expectedPackages.map((pkg) => [pkg.version, {}]),
        ),
      })),
    );

  assertEquals(
    await validatePublishedVersions(
      everythingPublished,
      new Set(["packages/hsx"]),
    ),
    ["@srdjan/hsx@3.0.0 is already published and immutable."],
  );
  assertEquals(
    await validatePublishedVersions(everythingPublished, new Set()),
    [],
  );
});

Deno.test("a rerun of a release tag accepts only the versions that the tag published", async () => {
  const publishedAt = (createdAt?: string): typeof fetch => () =>
    Promise.resolve(
      new Response(JSON.stringify({ versions: { "3.0.0": { createdAt } } })),
    );
  const rerun = (createdAt?: string) =>
    validatePublishedVersions(
      publishedAt(createdAt),
      new Set(["packages/hsx"]),
      new Date("2026-12-26T16:24:41-05:00"),
    );
  const collision = ["@srdjan/hsx@3.0.0 is already published and immutable."];

  assertEquals(await rerun("2026-12-26T21:30:00.000000Z"), []);
  assertEquals(await rerun("2026-12-26T21:20:00.000000Z"), collision);
  assertEquals(await rerun("not a date"), collision);
  assertEquals(await rerun(), collision);
});

Deno.test("published version validator fails closed on malformed metadata", async () => {
  const failures = await validatePublishedVersions(
    () => Promise.resolve(new Response("{}")),
    allDirectories,
  );
  assertEquals(failures.length, expectedPackages.length);
  assertStringIncludes(failures[0], "invalid JSR metadata");
});
