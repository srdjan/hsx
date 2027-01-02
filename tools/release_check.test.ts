import {
  assertArrayIncludes,
  assertEquals,
  assertStringIncludes,
  assertThrows,
} from "@std/assert";
import {
  expectedPackages,
  selectBaselineVersionTag,
  selectHeadReleaseTag,
  validateChangedPackageVersions,
  validateLicenseFiles,
  validatePublishedVersions,
  validateReleaseManifests,
  validateReleaseTag,
  validateWorkspaceExports,
  validateWorkspaceManifest,
} from "./release_check.ts";

const validManifests = (): ReadonlyMap<string, unknown> =>
  new Map(expectedPackages.map((pkg) => [pkg.directory, {
    name: pkg.name,
    version: pkg.name === "@srdjan/hsx" ? "3.1.2" : "0.3.4",
    exports: { ".": "./mod.ts" },
    imports: pkg.name === "@srdjan/hsx-agent"
      ? { hsx: "jsr:@srdjan/hsx@^3.1.2/core" }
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

/** Failures for hsx-agent with the given imports and version. */
const agentFailures = (
  imports: Readonly<Record<string, string>>,
  changed: ReadonlySet<string>,
): string => {
  const manifests = new Map(validManifests());
  const agent = manifests.get("packages/hsx-agent") as Record<string, unknown>;
  manifests.set("packages/hsx-agent", { ...agent, imports });
  return validateReleaseManifests(manifests, changed).join("\n");
};

Deno.test("release manifest validator accepts caret ranges and recursive excludes", () => {
  assertEquals(validateReleaseManifests(validManifests(), allDirectories), []);
});

Deno.test("release manifest validator rejects shallow test excludes and unstable versions", () => {
  const manifests = new Map(validManifests());
  const agent = manifests.get("packages/hsx-agent") as Record<string, unknown>;
  manifests.set("packages/hsx-agent", {
    ...agent,
    version: "0.4.0-beta.1",
    publish: { exclude: ["*.test.ts"] },
  });

  const failures = validateReleaseManifests(manifests, allDirectories)
    .join("\n");
  assertStringIncludes(failures, "must recursively exclude **/*.test.ts");
  assertStringIncludes(failures, "must have a stable semver version");
});

Deno.test("an internal range must accept the workspace version", () => {
  const unchanged = new Set<string>();
  const hsx = (range: string) =>
    agentFailures({ hsx: `jsr:@srdjan/hsx@${range}/core` }, unchanged);
  const widgets = (range: string) =>
    agentFailures({
      "@srdjan/hsx-widgets": `jsr:@srdjan/hsx-widgets@${range}`,
    }, unchanged);

  assertEquals(hsx("^3.0.0"), "");
  assertEquals(hsx("^3.1.2"), "");
  assertEquals(widgets("^0.3.0"), "");
  for (const range of ["3.1.2", "^2.9.0", "^3.1.3", "^4.0.0", "~3.1.2", "*"]) {
    assertStringIncludes(
      hsx(range),
      "import hsx must be a caret range that accepts @srdjan/hsx 3.1.2",
    );
  }
  assertStringIncludes(widgets("^0.2.9"), "accepts @srdjan/hsx-widgets 0.3.4");
  assertStringIncludes(
    agentFailures({ renderer: "jsr:@srdjan/hsx" }, unchanged),
    "import renderer must be a caret range that accepts @srdjan/hsx 3.1.2",
  );
});

Deno.test("a changed package starts its ranges at the workspace versions", () => {
  const changed = new Set(["packages/hsx-agent"]);

  assertStringIncludes(
    agentFailures({ hsx: "jsr:@srdjan/hsx@^3.1.0/core" }, changed),
    "import hsx must be ^3.1.2",
  );
  assertEquals(
    agentFailures({ hsx: "jsr:@srdjan/hsx@^3.1.2/core" }, changed),
    "",
  );
});

Deno.test("release manifest validator rejects local internal dependencies", () => {
  assertStringIncludes(
    agentFailures({ "@srdjan/hsx": "../hsx/mod.ts" }, allDirectories),
    "import @srdjan/hsx must be a caret range that accepts @srdjan/hsx 3.1.2",
  );
});

Deno.test("release manifest validator rejects alias identity substitution", () => {
  assertStringIncludes(
    agentFailures({ hsx: "jsr:@srdjan/hsx-widgets@^0.3.4" }, allDirectories),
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

Deno.test("a vendored license must not replace the license of the package", () => {
  assertEquals(
    validateLicenseFiles([
      "packages/hsx/LICENSE",
      "packages/hsx-styles/vendor/kit-LICENSE",
    ]),
    [],
  );
  const failures = validateLicenseFiles(["packages/hsx-styles/vendor/LICENSE"]);
  assertEquals(failures.length, 1);
  assertStringIncludes(failures[0], "packages/hsx-styles/vendor/LICENSE");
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
  const failures = await validatePublishedVersions(
    validManifests(),
    (input) => {
      const url = String(input);
      const version = url.includes("hsx-agent") ? "0.3.4" : "older";
      return Promise.resolve(
        new Response(JSON.stringify({ versions: { [version]: {} } })),
      );
    },
    allDirectories,
  );

  assertEquals(failures, [
    "@srdjan/hsx-agent@0.3.4 is already published and immutable.",
  ]);
});

Deno.test("a release may leave an unchanged package at its published version", async () => {
  const everythingPublished: typeof fetch = () =>
    Promise.resolve(
      new Response(JSON.stringify({
        versions: { "3.1.2": {}, "0.3.4": {} },
      })),
    );

  assertEquals(
    await validatePublishedVersions(
      validManifests(),
      everythingPublished,
      new Set(["packages/hsx"]),
    ),
    ["@srdjan/hsx@3.1.2 is already published and immutable."],
  );
  assertEquals(
    await validatePublishedVersions(
      validManifests(),
      everythingPublished,
      new Set(),
    ),
    [],
  );
});

Deno.test("a rerun of a release tag accepts only the versions that the tag published", async () => {
  const publishedAt = (createdAt?: string): typeof fetch => () =>
    Promise.resolve(
      new Response(JSON.stringify({ versions: { "3.1.2": { createdAt } } })),
    );
  const rerun = (createdAt?: string) =>
    validatePublishedVersions(
      validManifests(),
      publishedAt(createdAt),
      new Set(["packages/hsx"]),
      new Date("2026-12-26T16:24:41-05:00"),
    );
  const collision = ["@srdjan/hsx@3.1.2 is already published and immutable."];

  assertEquals(await rerun("2026-12-26T21:30:00.000000Z"), []);
  assertEquals(await rerun("2026-12-26T21:20:00.000000Z"), collision);
  assertEquals(await rerun("not a date"), collision);
  assertEquals(await rerun(), collision);
});

Deno.test("published version validator fails closed on malformed metadata", async () => {
  const failures = await validatePublishedVersions(
    validManifests(),
    () => Promise.resolve(new Response("{}")),
    allDirectories,
  );
  assertEquals(failures.length, expectedPackages.length);
  assertStringIncludes(failures[0], "invalid JSR metadata");
});

const exportCensusFixture = (): {
  rootManifest: Record<string, unknown>;
  manifests: Map<string, unknown>;
} => ({
  rootManifest: {
    imports: {
      "@srdjan/hsx": "./packages/hsx/mod.ts",
      "@srdjan/hsx/core": "./packages/hsx/core.ts",
      "hsx/jsx-runtime": "./packages/hsx/jsx-runtime.ts",
      "@srdjan/hsx-agent": "./packages/hsx-agent/mod.ts",
      "@srdjan/hsx-agent/registry": "./packages/hsx-agent/registry-entry.ts",
      "@srdjan/hsx-mcp": "./packages/hsx-mcp/mod.ts",
    },
  },
  manifests: new Map<string, unknown>([
    ["packages/hsx", {
      name: "@srdjan/hsx",
      version: "3.1.2",
      exports: {
        ".": "./mod.ts",
        "./core": "./core.ts",
        "./jsx-runtime": "./jsx-runtime.ts",
      },
    }],
    ["packages/hsx-agent", {
      name: "@srdjan/hsx-agent",
      version: "0.7.2",
      exports: {
        ".": "./mod.ts",
        "./registry": "./registry-entry.ts",
      },
      imports: {
        hsx: "jsr:@srdjan/hsx@^3.1.2/core",
        "hsx/jsx-runtime": "jsr:@srdjan/hsx@^3.1.2/jsx-runtime",
      },
    }],
    ["packages/hsx-mcp", {
      name: "@srdjan/hsx-mcp",
      version: "0.5.2",
      exports: { ".": "./mod.ts" },
      imports: {
        "@srdjan/hsx-agent/registry": "jsr:@srdjan/hsx-agent@^0.7.2/registry",
      },
    }],
  ]),
});

Deno.test("workspace export census passes for matching root aliases and internal JSR subpaths", () => {
  const { rootManifest, manifests } = exportCensusFixture();
  assertEquals(validateWorkspaceExports(rootManifest, manifests), []);
});

Deno.test("workspace export census rejects dropped JSR subpaths and mispointed local aliases", () => {
  // (a) Dropped JSR subpath on canonical alias
  const dropped = exportCensusFixture();
  dropped.manifests.set("packages/hsx-mcp", {
    name: "@srdjan/hsx-mcp",
    version: "0.5.2",
    exports: { ".": "./mod.ts" },
    imports: {
      "@srdjan/hsx-agent/registry": "jsr:@srdjan/hsx-agent@^0.7.2",
    },
  });
  assertStringIncludes(
    validateWorkspaceExports(dropped.rootManifest, dropped.manifests).join(
      "\n",
    ),
    "subpath",
  );

  // (b) Nonexistent export subpath in JSR specifier
  const wrongExport = exportCensusFixture();
  wrongExport.manifests.set("packages/hsx-mcp", {
    name: "@srdjan/hsx-mcp",
    version: "0.5.2",
    exports: { ".": "./mod.ts" },
    imports: {
      "@srdjan/hsx-agent/registry": "jsr:@srdjan/hsx-agent@^0.7.2/wrong",
    },
  });
  assertStringIncludes(
    validateWorkspaceExports(wrongExport.rootManifest, wrongExport.manifests)
      .join("\n"),
    "./wrong",
  );

  // (c) Mispointed root local alias
  const mispointed = exportCensusFixture();
  mispointed.rootManifest = {
    imports: {
      ...(mispointed.rootManifest.imports as Record<string, string>),
      "@srdjan/hsx-agent/registry": "./packages/hsx-agent/mod.ts",
    },
  };
  assertStringIncludes(
    validateWorkspaceExports(mispointed.rootManifest, mispointed.manifests)
      .join("\n"),
    "./packages/hsx-agent/registry-entry.ts",
  );
});

Deno.test("workspace export census passes on the live repository manifests", async () => {
  const root = new URL("../", import.meta.url);
  const rootManifest = JSON.parse(
    await Deno.readTextFile(new URL("deno.json", root)),
  ) as unknown;
  const manifests = new Map<string, unknown>();
  for (const pkg of expectedPackages) {
    manifests.set(
      pkg.directory,
      JSON.parse(
        await Deno.readTextFile(new URL(`${pkg.directory}/deno.json`, root)),
      ),
    );
  }
  assertEquals(validateWorkspaceExports(rootManifest, manifests), []);
  const hsx = manifests.get("packages/hsx") as { exports: object };
  assertArrayIncludes(Object.keys(hsx.exports), [
    "./jsx-runtime",
    "./plain/jsx-runtime",
  ]);
});

Deno.test("workspace export census rejects each malformed export and root alias", () => {
  const failuresWith = (
    exports: unknown,
    rootImports: Record<string, unknown> = {},
  ): ReadonlyArray<string> => {
    const { rootManifest, manifests } = exportCensusFixture();
    const hsx = manifests.get("packages/hsx") as Record<string, unknown>;
    manifests.set("packages/hsx", { ...hsx, exports });
    manifests.delete("packages/hsx-agent");
    manifests.delete("packages/hsx-mcp");
    return validateWorkspaceExports({
      imports: {
        ...rootManifest.imports as Record<string, string>,
        ...rootImports,
      },
    }, manifests);
  };

  assertEquals(failuresWith({ ".": "./mod.ts" }), []);
  assertEquals(failuresWith(undefined), [
    "@srdjan/hsx must declare an exports record.",
  ]);
  assertEquals(failuresWith({ ".": { default: "./mod.ts" } }), [
    "@srdjan/hsx export . must be a string path.",
  ]);
  assertEquals(failuresWith({ core: "./core.ts" }), [
    '@srdjan/hsx export key core must be "." or start with "./".',
  ]);
  const jsx = { "./jsx-runtime": "./jsx-runtime.ts" };
  assertEquals(
    failuresWith(jsx, { "@srdjan/hsx/jsx-runtime": "./other.ts" }),
    [
      "Root import @srdjan/hsx/jsx-runtime must map to ./packages/hsx/jsx-runtime.ts, found ./other.ts.",
    ],
  );
  assertEquals(validateWorkspaceExports({}, new Map()), [
    "Root deno.json must declare an imports map.",
  ]);
});

Deno.test("release manifest validator rejects a missing manifest and another name", () => {
  const manifests = new Map(validManifests());
  const lens = manifests.get("packages/hsx-lens") as Record<string, unknown>;
  manifests.set("packages/hsx-lens", { ...lens, name: "@srdjan/lens" });
  manifests.set("packages/hsx-mcp", undefined);
  assertEquals(validateReleaseManifests(manifests, allDirectories), [
    "packages/hsx-lens must be named @srdjan/hsx-lens.",
    "packages/hsx-mcp/deno.json is missing or invalid.",
  ]);
});

Deno.test("a release tag names the version of hsx and points at HEAD", () => {
  const check = (tag: string, tagCommit: string | undefined) =>
    validateReleaseTag(tag, tagCommit, "head", validManifests());
  assertEquals(check("v3.1.2", "head"), []);
  assertEquals(check("v3.1.2", "older"), [
    "Release tag v3.1.2 must point at HEAD.",
  ]);
  assertEquals(check("v3.1.2", undefined), [
    "Release tag v3.1.2 is unavailable in this checkout.",
  ]);
  assertEquals(check("v3.1.3", "head"), [
    "Release tag v3.1.3 must match @srdjan/hsx version 3.1.2.",
  ]);
  assertEquals(check("v3.1", "head"), [
    "Release tag v3.1 must have the form vMAJOR.MINOR.PATCH.",
  ]);
});

Deno.test("a changed package needs a stable version, and a new package needs no older one", () => {
  const manifests = new Map(validManifests());
  const lens = manifests.get("packages/hsx-lens") as Record<string, unknown>;
  manifests.set("packages/hsx-lens", { ...lens, version: "1.0" });
  assertEquals(
    validateChangedPackageVersions(
      manifests,
      new Map([["packages/hsx-mcp", "next"]]),
      new Set(["packages/hsx", "packages/hsx-lens", "packages/hsx-mcp"]),
    ),
    [
      "@srdjan/hsx-lens: changed package needs a stable semver version.",
      "@srdjan/hsx-mcp: baseline version next is not stable semver.",
    ],
  );
});
