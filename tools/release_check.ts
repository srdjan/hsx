// @light-fp adapter -- command-line tool
/** Fail-closed package metadata and immutable JSR release validation. */

export type ExpectedPackage = {
  readonly directory: string;
  readonly name: `@srdjan/${string}`;
};

export const expectedPackages: ReadonlyArray<ExpectedPackage> = Object.freeze(
  [
    "hsx",
    "hsx-agent",
    "hsx-genui",
    "hsx-lens",
    "hsx-mcp",
    "hsx-widgets",
    "hsx-styles",
  ].map((name): ExpectedPackage => ({
    directory: `packages/${name}`,
    name: `@srdjan/${name}`,
  })),
);

const expectedWorkspace = expectedPackages.map((pkg) => `./${pkg.directory}`)
  .sort();

type Semver = readonly [major: number, minor: number, patch: number];

const parseStableSemver = (value: unknown): Semver | undefined => {
  if (typeof value !== "string") return undefined;
  const match = value.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  return match
    ? [Number(match[1]), Number(match[2]), Number(match[3])]
    : undefined;
};

const isGreaterSemver = (candidate: Semver, baseline: Semver): boolean => {
  for (let index = 0; index < candidate.length; index++) {
    if (candidate[index] !== baseline[index]) {
      return candidate[index] > baseline[index];
    }
  }
  return false;
};

/** Whether `^floor` accepts the version. */
const caretAccepts = (floor: Semver, version: Semver): boolean => {
  const fixed = floor.findIndex((part) => part > 0) + 1;
  return floor.slice(0, fixed).every((part, index) =>
    part === version[index]
  ) && !isGreaterSemver(floor, version);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const internalSpecifier = /^jsr:(@srdjan\/[^@/]+)(?:@([^/]+))?(\/.*)?$/;

const versionOf = (
  manifests: ReadonlyMap<string, unknown>,
  name: string,
): string | undefined => {
  const directory = expectedPackages.find((pkg) => pkg.name === name)
    ?.directory;
  const manifest = directory && manifests.get(directory);
  return isRecord(manifest) && typeof manifest.version === "string"
    ? manifest.version
    : undefined;
};

const dependencyForAlias = (alias: string): string | undefined => {
  if (alias === "hsx" || alias.startsWith("hsx/")) return "@srdjan/hsx";
  return alias.match(/^(@srdjan\/[^/]+)/)?.[1];
};

const canonicalAlias = (
  alias: string,
): { readonly pkg: string; readonly subpath: string } | undefined => {
  if (alias === "hsx/jsx-runtime") {
    return { pkg: "@srdjan/hsx", subpath: "/jsx-runtime" };
  }
  const match = alias.match(/^(@srdjan\/[^/]+)(\/.*)?$/);
  return match ? { pkg: match[1], subpath: match[2] ?? "" } : undefined;
};

/**
 * Ensures every exported entry of every workspace package has a matching local
 * alias in root `deno.json` and that internal JSR imports reference existing
 * exports with matching canonical subpaths.
 */
export function validateWorkspaceExports(
  rootManifest: unknown,
  manifests: ReadonlyMap<string, unknown>,
): ReadonlyArray<string> {
  const failures: string[] = [];
  if (!isRecord(rootManifest) || !isRecord(rootManifest.imports)) {
    return ["Root deno.json must declare an imports map."];
  }
  const rootImports = rootManifest.imports;
  const exportsByPackage = new Map<string, ReadonlySet<string>>();

  for (const expected of expectedPackages) {
    const manifest = manifests.get(expected.directory);
    if (!isRecord(manifest)) continue;
    if (!isRecord(manifest.exports)) {
      failures.push(`${expected.name} must declare an exports record.`);
      continue;
    }
    const keys = new Set<string>();
    for (const [exportKey, target] of Object.entries(manifest.exports)) {
      if (typeof target !== "string") {
        failures.push(
          `${expected.name} export ${exportKey} must be a string path.`,
        );
        continue;
      }
      if (exportKey !== "." && !exportKey.startsWith("./")) {
        failures.push(
          `${expected.name} export key ${exportKey} must be "." or start with "./".`,
        );
        continue;
      }
      keys.add(exportKey);
      const subpath = exportKey === "." ? "" : exportKey.slice(1);
      const expectedTarget = `./${expected.directory}/${
        target.replace(/^\.\//, "")
      }`;
      const isJsxRuntime = expected.name === "@srdjan/hsx" &&
        exportKey === "./jsx-runtime";
      const rootAlias = isJsxRuntime
        ? "hsx/jsx-runtime"
        : `${expected.name}${subpath}`;
      if (rootImports[rootAlias] !== expectedTarget) {
        failures.push(
          `Root import ${rootAlias} must map to ${expectedTarget}, found ${
            String(rootImports[rootAlias])
          }.`,
        );
      }
      if (
        isJsxRuntime &&
        Object.hasOwn(rootImports, "@srdjan/hsx/jsx-runtime") &&
        rootImports["@srdjan/hsx/jsx-runtime"] !== expectedTarget
      ) {
        failures.push(
          `Root import @srdjan/hsx/jsx-runtime must map to ${expectedTarget}, found ${
            String(rootImports["@srdjan/hsx/jsx-runtime"])
          }.`,
        );
      }
    }
    exportsByPackage.set(expected.name, keys);
  }

  for (const expected of expectedPackages) {
    const manifest = manifests.get(expected.directory);
    if (!isRecord(manifest) || !isRecord(manifest.imports)) continue;
    for (const [alias, value] of Object.entries(manifest.imports)) {
      const match = typeof value === "string"
        ? value.match(internalSpecifier)
        : null;
      if (!match) continue;
      const targetPkg = match[1];
      const jsrSubpath = match[3] ?? "";
      const exportKey = jsrSubpath === "" ? "." : `.${jsrSubpath}`;
      const targetExports = exportsByPackage.get(targetPkg);
      if (targetExports && !targetExports.has(exportKey)) {
        failures.push(
          `${expected.name} import ${alias} references nonexistent export ${exportKey} of ${targetPkg}.`,
        );
      }
      const canonical = canonicalAlias(alias);
      if (
        canonical &&
        canonical.pkg === targetPkg &&
        canonical.subpath !== jsrSubpath
      ) {
        failures.push(
          `${expected.name} import ${alias} subpath "${
            canonical.subpath || "."
          }" does not match JSR subpath "${jsrSubpath || "."}".`,
        );
      }
    }
  }

  return failures;
}

export function validateWorkspaceManifest(
  manifest: unknown,
): ReadonlyArray<string> {
  if (!isRecord(manifest) || !Array.isArray(manifest.workspace)) {
    return ["Root deno.json must declare the release workspace."];
  }
  const actual = manifest.workspace.filter((member): member is string =>
    typeof member === "string"
  ).sort();
  if (
    actual.length !== manifest.workspace.length ||
    actual.length !== expectedWorkspace.length ||
    actual.some((member, index) => member !== expectedWorkspace[index])
  ) {
    return [
      `Root workspace must contain exactly: ${expectedWorkspace.join(", ")}.`,
    ];
  }
  return [];
}

/**
 * Each import of another workspace package must be a caret range that accepts
 * its workspace version, or publishing would use an older copy from JSR.
 *
 * A changed package must start the range at that version, because its tests ran
 * with it. An unchanged package keeps its range and needs no release.
 */
export function validateReleaseManifests(
  manifests: ReadonlyMap<string, unknown>,
  changedDirectories: ReadonlySet<string>,
): ReadonlyArray<string> {
  const failures: string[] = [];
  for (const expected of expectedPackages) {
    const manifest = manifests.get(expected.directory);
    if (!isRecord(manifest)) {
      failures.push(`${expected.directory}/deno.json is missing or invalid.`);
      continue;
    }
    if (manifest.name !== expected.name) {
      failures.push(`${expected.directory} must be named ${expected.name}.`);
    }
    if (!parseStableSemver(manifest.version)) {
      failures.push(
        `${expected.name} must have a stable semver version, found ${
          String(manifest.version)
        }.`,
      );
    }

    const publish = manifest.publish;
    const excludes = isRecord(publish) && Array.isArray(publish.exclude)
      ? publish.exclude
      : [];
    for (
      const pattern of [
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/*_test.ts",
        "**/*_test.tsx",
      ]
    ) {
      if (!excludes.includes(pattern)) {
        failures.push(`${expected.name} must recursively exclude ${pattern}.`);
      }
    }

    if (!isRecord(manifest.imports)) continue;
    for (const [alias, value] of Object.entries(manifest.imports)) {
      const match = typeof value === "string"
        ? value.match(internalSpecifier)
        : null;
      const dependency = dependencyForAlias(alias) ?? match?.[1];
      const version = dependency && versionOf(manifests, dependency);
      if (!dependency || !version) continue;
      if (match && match[1] !== dependency) {
        failures.push(
          `${expected.name} import ${alias} must resolve to ${dependency}, not ${
            match[1]
          }.`,
        );
        continue;
      }
      const floor = match?.[2]?.startsWith("^")
        ? parseStableSemver(match[2].slice(1))
        : undefined;
      const target = parseStableSemver(version);
      if (!floor || !target || !caretAccepts(floor, target)) {
        failures.push(
          `${expected.name} import ${alias} must be a caret range that accepts ${dependency} ${version}.`,
        );
        continue;
      }
      if (
        changedDirectories.has(expected.directory) &&
        isGreaterSemver(target, floor)
      ) {
        failures.push(
          `${expected.name} import ${alias} must be ^${version}, because ${expected.name} changed.`,
        );
      }
    }
  }
  return failures;
}

/**
 * JSR requires a license file at the root of each package. `deno publish` adds
 * the workspace LICENSE only to a package that has no license file in any
 * folder, and its dry run does not report the missing file.
 */
export function validateLicenseFiles(
  files: ReadonlyArray<string>,
): ReadonlyArray<string> {
  return files
    .filter((file) => /^packages\/[^/]+\/.+\/licen[cs]e(\.\w+)?$/i.test(file))
    .map((file) =>
      `${file} keeps the workspace LICENSE out of the package. Rename it.`
    );
}

export function validateChangedPackageVersions(
  manifests: ReadonlyMap<string, unknown>,
  baselineVersions: ReadonlyMap<string, string>,
  changedDirectories: ReadonlySet<string>,
): ReadonlyArray<string> {
  const failures: string[] = [];
  for (const directory of [...changedDirectories].sort()) {
    const expected = expectedPackages.find((pkg) =>
      pkg.directory === directory
    );
    if (!expected) {
      failures.push(
        `${directory}: changed package is not in the release manifest.`,
      );
      continue;
    }
    const manifest = manifests.get(directory);
    const currentValue = isRecord(manifest) ? manifest.version : undefined;
    const current = parseStableSemver(currentValue);
    if (!current) {
      failures.push(
        `${expected.name}: changed package needs a stable semver version.`,
      );
      continue;
    }
    const baselineValue = baselineVersions.get(directory);
    if (baselineValue === undefined) continue;
    const baseline = parseStableSemver(baselineValue);
    if (!baseline) {
      failures.push(
        `${expected.name}: baseline version ${baselineValue} is not stable semver.`,
      );
      continue;
    }
    if (!isGreaterSemver(current, baseline)) {
      failures.push(
        `${expected.name}: changed package version ${
          String(currentValue)
        } must be greater than ${baselineValue}.`,
      );
    }
  }
  return failures;
}

const isFromRelease = (published: unknown, commitDate?: Date): boolean =>
  commitDate !== undefined && isRecord(published) &&
  typeof published.createdAt === "string" &&
  Date.parse(published.createdAt) > commitDate.getTime();

/**
 * Reject a changed package whose target version is already on JSR. An unchanged
 * package keeps its published version, and `deno publish` skips it.
 *
 * `releaseCommitDate` lets a release tag run again after a partial publish. A
 * version that is newer than the tagged commit counts as part of that release.
 * An older version cannot come from that commit, so it is still a collision.
 */
export async function validatePublishedVersions(
  manifests: ReadonlyMap<string, unknown>,
  fetchCapability: typeof fetch,
  changedDirectories: ReadonlySet<string>,
  releaseCommitDate?: Date,
): Promise<ReadonlyArray<string>> {
  const failures: string[] = [];
  for (const expected of expectedPackages) {
    if (!changedDirectories.has(expected.directory)) continue;
    const version = versionOf(manifests, expected.name);
    // validateReleaseManifests reports a missing version.
    if (version === undefined) continue;
    let response: Response;
    try {
      response = await fetchCapability(
        `https://jsr.io/${expected.name}/meta.json`,
      );
    } catch {
      failures.push(`${expected.name}: unable to query JSR metadata.`);
      continue;
    }
    if (response.status === 404) continue;
    if (!response.ok) {
      failures.push(
        `${expected.name}: JSR metadata request failed with status ${response.status}.`,
      );
      continue;
    }
    let metadata: unknown;
    try {
      metadata = await response.json();
    } catch {
      failures.push(`${expected.name}: invalid JSR metadata.`);
      continue;
    }
    if (!isRecord(metadata) || !isRecord(metadata.versions)) {
      failures.push(`${expected.name}: invalid JSR metadata.`);
      continue;
    }
    if (
      Object.hasOwn(metadata.versions, version) &&
      !isFromRelease(metadata.versions[version], releaseCommitDate)
    ) {
      failures.push(
        `${expected.name}@${version} is already published and immutable.`,
      );
    }
  }
  return failures;
}

const readManifests = async (): Promise<ReadonlyMap<string, unknown>> => {
  const root = new URL("../", import.meta.url);
  const manifests = new Map<string, unknown>();
  for (const expected of expectedPackages) {
    try {
      const text = await Deno.readTextFile(
        new URL(`${expected.directory}/deno.json`, root),
      );
      manifests.set(expected.directory, JSON.parse(text));
    } catch {
      manifests.set(expected.directory, undefined);
    }
  }
  return manifests;
};

const readRootManifest = async (): Promise<unknown> => {
  try {
    return JSON.parse(
      await Deno.readTextFile(new URL("../deno.json", import.meta.url)),
    );
  } catch {
    return undefined;
  }
};

const git = async (args: ReadonlyArray<string>): Promise<string> => {
  const result = await new Deno.Command("git", {
    args: [...args],
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!result.success) {
    throw new Error(
      `git ${args.join(" ")} failed: ${
        new TextDecoder().decode(result.stderr).trim()
      }`,
    );
  }
  return new TextDecoder().decode(result.stdout).trim();
};

const reachableVersionTags = async (): Promise<ReadonlyArray<string>> => {
  const tags = await git([
    "tag",
    "--merged",
    "HEAD",
    "--list",
    "v*",
    "--sort=-version:refname",
  ]);
  return tags.split("\n").filter(Boolean);
};

export function selectBaselineVersionTag(
  reachableTags: ReadonlyArray<string>,
  releaseTag?: string,
): string {
  const baseline = reachableTags.find((tag) => tag !== releaseTag);
  if (!baseline) {
    throw new Error("No prior reachable v* release tag was found.");
  }
  return baseline;
}

export function selectHeadReleaseTag(
  tagsAtHead: ReadonlyArray<string>,
): string | undefined {
  if (tagsAtHead.length > 1) {
    throw new Error(
      `Multiple v* release tags point at HEAD: ${tagsAtHead.join(", ")}.`,
    );
  }
  return tagsAtHead[0];
}

const versionTagsAtHead = async (): Promise<ReadonlyArray<string>> => {
  const tags = await git([
    "tag",
    "--points-at",
    "HEAD",
    "--list",
    "v*",
    "--sort=-version:refname",
  ]);
  return tags.split("\n").filter(Boolean);
};

const validateReleaseTag = async (
  tag: string,
  manifests: ReadonlyMap<string, unknown>,
): Promise<ReadonlyArray<string>> => {
  const failures: string[] = [];
  const match = tag.match(
    /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/,
  );
  if (!match) {
    return [`Release tag ${tag} must have the form vMAJOR.MINOR.PATCH.`];
  }
  try {
    const [tagCommit, headCommit] = await Promise.all([
      git(["rev-parse", `${tag}^{commit}`]),
      git(["rev-parse", "HEAD^{commit}"]),
    ]);
    if (tagCommit !== headCommit) {
      failures.push(`Release tag ${tag} must point at HEAD.`);
    }
  } catch {
    failures.push(`Release tag ${tag} is unavailable in this checkout.`);
  }
  const hsx = manifests.get("packages/hsx");
  if (!isRecord(hsx) || hsx.version !== match[1]) {
    failures.push(
      `Release tag ${tag} must match @srdjan/hsx version ${
        String(hsx && isRecord(hsx) ? hsx.version : "unknown")
      }.`,
    );
  }
  return failures;
};

const packageDirectoryFromPath = (file: string): string | undefined => {
  const match = file.match(/^(packages\/[^/]+)\//);
  return match?.[1];
};

const changedPackageDirectories = async (
  tag: string,
): Promise<ReadonlySet<string>> => {
  const [changed, untracked] = await Promise.all([
    git(["diff", "--name-only", tag, "--", "packages"]),
    git(["ls-files", "--others", "--exclude-standard", "--", "packages"]),
  ]);
  return new Set(
    `${changed}\n${untracked}`.split("\n").flatMap((file) => {
      const directory = packageDirectoryFromPath(file);
      return directory ? [directory] : [];
    }),
  );
};

const baselineVersions = async (
  tag: string,
): Promise<ReadonlyMap<string, string>> => {
  const versions = new Map<string, string>();
  for (const expected of expectedPackages) {
    try {
      const manifest = JSON.parse(
        await git(["show", `${tag}:${expected.directory}/deno.json`]),
      ) as unknown;
      if (isRecord(manifest) && typeof manifest.version === "string") {
        versions.set(expected.directory, manifest.version);
      }
    } catch {
      // A package added after the release tag has no baseline to increment.
    }
  }
  return versions;
};

if (import.meta.main) {
  const rootManifest = await readRootManifest();
  const manifests = await readManifests();
  const configuredReleaseTag = Deno.env.get("HSX_RELEASE_TAG") || undefined;
  const releaseTag = configuredReleaseTag ??
    selectHeadReleaseTag(await versionTagsAtHead());
  const reachableTags = await reachableVersionTags();
  const tag = selectBaselineVersionTag(reachableTags, releaseTag);
  const changedDirectories = await changedPackageDirectories(tag);
  // Only the publish workflow names its tag, and its checkout is clean. A local
  // run at a tagged commit can have edits, so it stays strict.
  const releaseCommitDate = configuredReleaseTag
    ? new Date(await git(["log", "-1", "--format=%cI", "HEAD"]))
    : undefined;
  const failures = [
    ...validateWorkspaceManifest(rootManifest),
    ...validateReleaseManifests(manifests, changedDirectories),
    ...validateWorkspaceExports(rootManifest, manifests),
    ...validateLicenseFiles((await git(["ls-files", "packages"])).split("\n")),
    ...(releaseTag ? await validateReleaseTag(releaseTag, manifests) : []),
    ...validateChangedPackageVersions(
      manifests,
      await baselineVersions(tag),
      changedDirectories,
    ),
    ...await validatePublishedVersions(
      manifests,
      fetch,
      changedDirectories,
      releaseCommitDate,
    ),
  ];
  if (failures.length > 0) {
    for (const failure of failures) console.error(`release check: ${failure}`);
    Deno.exit(1);
  }
  console.log(
    `Release manifests, changes since ${tag}, and target versions are valid.`,
  );
}
