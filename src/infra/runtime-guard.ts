// Validates the current runtime against OpenClaw's Node engine floor.
import process from "node:process";
import { defaultRuntime, type RuntimeEnv } from "../runtime.js";

type RuntimeKind = "node" | "unknown";

type Semver = {
  major: number;
  minor: number;
  patch: number;
};

const SUPPORTED_NODE_RANGE = ">=22.24.0 <23 || >=24.24.0 <25 || >=26.15.0 <27";
const MINIMUM_ENGINE_RE = /^\s*>=\s*v?(\d+\.\d+\.\d+)\s*$/i;
const ENGINE_CLAUSE_RE = /^\s*>=\s*v?(\d+\.\d+\.\d+)(?:\s+<\s*v?(\d+)(?:\.(\d+)\.(\d+))?)?\s*$/i;

/** Runtime facts included in startup/runtime-version diagnostics. */
export type RuntimeDetails = {
  kind: RuntimeKind;
  version: string | null;
  execPath: string | null;
  pathEnv: string;
};

const SEMVER_RE = /(\d+)\.(\d+)\.(\d+)/;

/** Parses the first major/minor/patch triple from a runtime or package version label. */
export function parseSemver(version: string | null): Semver | null {
  if (!version) {
    return null;
  }
  const match = version.match(SEMVER_RE);
  if (!match) {
    return null;
  }
  const [, major, minor, patch] = match;
  return {
    major: Number.parseInt(major, 10),
    minor: Number.parseInt(minor, 10),
    patch: Number.parseInt(patch, 10),
  };
}

/** Compares parsed semver triples against an inclusive minimum version. */
export function isAtLeast(version: Semver | null, minimum: Semver): boolean {
  if (!version) {
    return false;
  }
  if (version.major !== minimum.major) {
    return version.major > minimum.major;
  }
  if (version.minor !== minimum.minor) {
    return version.minor > minimum.minor;
  }
  return version.patch >= minimum.patch;
}

/** Reads current process runtime metadata for startup support checks. */
export function detectRuntime(): RuntimeDetails {
  const kind: RuntimeKind = process.versions?.node ? "node" : "unknown";
  const version = process.versions?.node ?? null;

  return {
    kind,
    version,
    execPath: process.execPath ?? null,
    pathEnv: process.env.PATH ?? "(not set)",
  };
}

/** Returns whether a detected runtime meets OpenClaw's minimum runtime contract. */
export function runtimeSatisfies(details: RuntimeDetails): boolean {
  if (details.kind === "node") {
    return isSupportedNodeVersion(details.version);
  }
  return false;
}

/** Checks a Node version label against OpenClaw's supported Node version range. */
export function isSupportedNodeVersion(version: string | null): boolean {
  return nodeVersionSatisfiesEngine(version, SUPPORTED_NODE_RANGE) === true;
}

/** Parses simple package `engines.node` ranges of the form `>=x.y.z`. */
export function parseMinimumNodeEngine(engine: string | null): Semver | null {
  if (!engine) {
    return null;
  }
  const match = engine.match(MINIMUM_ENGINE_RE);
  if (!match) {
    return null;
  }
  return parseSemver(match[1] ?? null);
}

/** Returns whether a Node version satisfies a supported engine range, or null if unsupported. */
export function nodeVersionSatisfiesEngine(
  version: string | null,
  engine: string | null,
): boolean | null {
  const clauses = engine?.split("||").map((clause) => clause.match(ENGINE_CLAUSE_RE));
  if (!clauses || !clauses.every((clause) => clause !== null)) return null;
  if (!version || !/^v?\d+\.\d+\.\d+$/.test(version)) return false;
  const parsed = parseSemver(version);
  return clauses.some(([, floor, major, minor, patch]) => {
    const minimum = parseSemver(floor ?? null);
    if (!minimum || !isAtLeast(parsed, minimum)) return false;
    return (
      !major ||
      !isAtLeast(parsed, {
        major: Number(major),
        minor: Number(minor ?? 0),
        patch: Number(patch ?? 0),
      })
    );
  });
}

/** Exits through the provided runtime when the current Node runtime is unsupported. */
export function assertSupportedRuntime(
  runtime: RuntimeEnv = defaultRuntime,
  details: RuntimeDetails = detectRuntime(),
): void {
  if (runtimeSatisfies(details)) {
    return;
  }

  const versionLabel = details.version ?? "unknown";
  const runtimeLabel =
    details.kind === "unknown" ? "unknown runtime" : `${details.kind} ${versionLabel}`;
  const execLabel = details.execPath ?? "unknown";

  runtime.error(
    [
      `openclaw requires Node ${SUPPORTED_NODE_RANGE.replaceAll(" || ", " or ")}.`,
      `Detected: ${runtimeLabel} (exec: ${execLabel}).`,
      `PATH searched: ${details.pathEnv}`,
      "Install Node: https://nodejs.org/en/download",
      "Upgrade Node and re-run openclaw.",
    ].join("\n"),
  );
  runtime.exit(1);
}
