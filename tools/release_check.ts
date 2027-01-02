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

const manifestOf = (
  manifests: ReadonlyMap<string, unknown>,
  name: string,
): Record<string, unknown> | undefined => {
  const pkg = expectedPackages.find((pkg) => pkg.name === name);
  const manifest = pkg && manifests.get(pkg.directory);
  return isRecord(manifest) ? manifest : undefined;
};

const versionOf = (
  manifests: ReadonlyMap<string, unknown>,
  name: string,
): string | undefined => {
  const version = manifestOf(manifests, name)?.version;
  return typeof version === "string" ? version : undefined;
};

type Entry = {
  readonly pkg: string;
  /** Empty for the main entry. The alias `hsx` can name each entry. */
  readonly subpath: string | undefined;
};

/** The package entry that an import name stands for. `hsx` is `@srdjan/hsx`. */
const entryOf = (alias: string): Entry | undefined => {
  const match = alias.replace(/^hsx(?=\/|$)/, "@srdjan/hsx")
    .match(/^(@srdjan\/[^/]+)(\/.*)?$/);
  return match
    ? { pkg: match[1], subpath: alias === "hsx" ? undefined : match[2] ?? "" }
    : undefined;
};

type InternalImport = {
  readonly alias: string;
  readonly named: Entry | undefined;
  /** What the JSR specifier says, if the import has one. */
  readonly jsr: {
    readonly pkg: string;
    readonly range: string;
    readonly subpath: string;
  } | undefined;
};

const internalImports = (manifest: unknown): ReadonlyArray<InternalImport> => {
  const imports = isRecord(manifest) && isRecord(manifest.imports)
    ? manifest.imports
    : {};
  return Object.entries(imports).map(([alias, value]) => {
    const match = String(value).match(internalSpecifier);
    return {
      alias,
      named: entryOf(alias),
      jsr: match
        ? { pkg: match[1], range: match[2] ?? "", subpath: match[3] ?? "" }
        : undefined,
    };
  });
};

/** Each export needs a root alias that maps to the same file. */
const exportFailures = (
  { name, directory }: ExpectedPackage,
  manifest: unknown,
  rootImports: Record<string, unknown>,
): ReadonlyArray<string> => {
  if (!isRecord(manifest)) return [];
  if (!isRecord(manifest.exports)) {
    return [`${name} must declare an exports record.`];
  }
  return Object.entries(manifest.exports).flatMap(([key, target]) => {
    if (typeof target !== "string") {
      return [`${name} export ${key} must be a string path.`];
    }
    if (!/^\.(?:\/|$)/.test(key)) {
      return [
        `${name} export key ${key} must be "." or start with "./".`,
      ];
    }
    const path = `./${directory}/${target.replace(/^\.\//, "")}`;
    const alias = `${name}${key.slice(1)}`;
    // JSX needs `hsx/jsx-runtime`. The long name is optional there.
    const required = alias === "@srdjan/hsx/jsx-runtime"
      ? "hsx/jsx-runtime"
      : alias;
    return [...new Set([required, alias])]
      .filter((entry) =>
        rootImports[entry] !== path &&
        (entry === required || Object.hasOwn(rootImports, entry))
      )
      .map((entry) =>
        `Root import ${entry} must map to ${path}, found ${
          String(rootImports[entry])
        }.`
      );
  });
};

/** A JSR import names an entry that exists, with the same subpath as its alias. */
const subpathFailures = (
  importer: string,
  { alias, named, jsr }: InternalImport,
  manifests: ReadonlyMap<string, unknown>,
): ReadonlyArray<string> => {
  if (!jsr) return [];
  const target = manifestOf(manifests, jsr.pkg);
  const isMissing = isRecord(target?.exports) &&
    !Object.hasOwn(target.exports, `.${jsr.subpath}`);
  const isOther = named?.pkg === jsr.pkg &&
    named.subpath !== undefined && named.subpath !== jsr.subpath;
  return [
    ...isMissing
      ? [
        `${importer} import ${alias} references nonexistent export .${jsr.subpath} of ${jsr.pkg}.`,
      ]
      : [],
    ...isOther
      ? [
        `${importer} import ${alias} subpath "${
          named.subpath || "."
        }" does not match JSR subpath "${jsr.subpath || "."}".`,
      ]
      : [],
  ];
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
  if (!isRecord(rootManifest) || !isRecord(rootManifest.imports)) {
    return ["Root deno.json must declare an imports map."];
  }
  const rootImports = rootManifest.imports;
  return [
    ...expectedPackages.flatMap((pkg) =>
      exportFailures(pkg, manifests.get(pkg.directory), rootImports)
    ),
    ...expectedPackages.flatMap(({ name, directory }) =>
      internalImports(manifests.get(directory)).flatMap((entry) =>
        subpathFailures(name, entry, manifests)
      )
    ),
  ];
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

const TEST_FILES = [
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*_test.ts",
  "**/*_test.tsx",
];

/** The range of one import, or nothing when the import is correct. */
const rangeFailure = (
  importer: string,
  { alias, named, jsr }: InternalImport,
  manifests: ReadonlyMap<string, unknown>,
  hasChanged: boolean,
): string | undefined => {
  const dependency = named?.pkg ?? jsr?.pkg;
  const version = dependency && versionOf(manifests, dependency);
  if (!version) return undefined;
  if (jsr && jsr.pkg !== dependency) {
    return `${importer} import ${alias} must resolve to ${dependency}, not ${jsr.pkg}.`;
  }
  const floor = parseStableSemver(jsr?.range.match(/^\^(.*)$/)?.[1]);
  const target = parseStableSemver(version);
  if (!floor || !target || !caretAccepts(floor, target)) {
    return `${importer} import ${alias} must be a caret range that accepts ${dependency} ${version}.`;
  }
  return hasChanged && isGreaterSemver(target, floor)
    ? `${importer} import ${alias} must be ^${version}, because ${importer} changed.`
    : undefined;
};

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
  return expectedPackages.flatMap(({ name, directory }) => {
    const manifest = manifests.get(directory);
    if (!isRecord(manifest)) {
      return [`${directory}/deno.json is missing or invalid.`];
    }
    const { publish, version } = manifest;
    const excludes = isRecord(publish) && Array.isArray(publish.exclude)
      ? publish.exclude
      : [];
    return [
      manifest.name !== name && `${directory} must be named ${name}.`,
      !parseStableSemver(version) &&
      `${name} must have a stable semver version, found ${String(version)}.`,
      ...TEST_FILES.map((pattern) =>
        !excludes.includes(pattern) &&
        `${name} must recursively exclude ${pattern}.`
      ),
      ...internalImports(manifest).map((entry) =>
        rangeFailure(name, entry, manifests, changedDirectories.has(directory))
      ),
    ].filter((failure) => typeof failure === "string");
  });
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

/** A release tag names the version of `@srdjan/hsx` and points at HEAD. */
export const validateReleaseTag = (
  tag: string,
  tagCommit: string | undefined,
  headCommit: string,
  manifests: ReadonlyMap<string, unknown>,
): ReadonlyArray<string> => {
  if (!/^v\d/.test(tag) || !parseStableSemver(tag.slice(1))) {
    return [`Release tag ${tag} must have the form vMAJOR.MINOR.PATCH.`];
  }
  const version = versionOf(manifests, "@srdjan/hsx");
  return [
    tagCommit === undefined
      ? `Release tag ${tag} is unavailable in this checkout.`
      : tagCommit !== headCommit && `Release tag ${tag} must point at HEAD.`,
    tag !== `v${version}` &&
    `Release tag ${tag} must match @srdjan/hsx version ${version}.`,
  ].filter((failure) => typeof failure === "string");
};

const commitOf = (ref: string): Promise<string> =>
  git(["rev-parse", `${ref}^{commit}`]);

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
    ...(releaseTag
      ? validateReleaseTag(
        releaseTag,
        await commitOf(releaseTag).catch(() => undefined),
        await commitOf("HEAD"),
        manifests,
      )
      : []),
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
