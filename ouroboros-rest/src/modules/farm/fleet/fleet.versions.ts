/**
 * Runner version skew (FG.2, [#1845](https://github.com/NobuData/ouroboros/issues/1845)).
 *
 * Three versions decide a runner's badge:
 *
 * - **minimum** — `OURO_FARM_MIN_AGENT_VERSION`, the floor `hello` enforces. Unset by default.
 * - **latest** — the newest stable release in `OURO_FARM_RELEASES_DIR`, which is what
 *   `install.sh` would install today.
 * - the runner's own `agentVersion`.
 *
 * ```
 * last hello refused .......... unsupported
 * agentVersion < minimum ...... unsupported   (the gateway refuses it at hello)
 * agentVersion < latest ....... outdated
 * otherwise ................... current
 * no agentVersion, or one that is not SemVer ... unknown
 * ```
 *
 * A runner whose last hello was refused is `unsupported` whatever its version says: the refusal
 * is the fact, and the floor may have been raised since.
 */

import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

import { compareVersions, parseVersion } from "../gateway/semver";
import { isReleaseVersion, newestRelease } from "../installer/installer.release";

/** A runner's place against the fleet's versions. */
export type RunnerVersionStatus = "current" | "outdated" | "unsupported" | "unknown";

/** The two reference versions the fleet read API publishes. */
export interface AgentVersions {
  /** The oldest agent build the gateway accepts, or `null` when no floor is set. */
  readonly minimum: string | null;
  /** The newest stable release this deployment serves, or `null` when it serves none. */
  readonly latest: string | null;
}

/**
 * Where a runner's build stands.
 *
 * @param agentVersion - The build that last connected, or `null`.
 * @param versions - The minimum and latest versions.
 * @param refused - Whether its last hello was refused.
 * @returns The status the badge is drawn from.
 */
export function runnerVersionStatus(
  agentVersion: string | null,
  versions: AgentVersions,
  refused: boolean,
): RunnerVersionStatus {
  if (refused) return "unsupported";

  const version = agentVersion === null ? undefined : parseVersion(agentVersion);
  if (!version) return "unknown";

  const minimum = versions.minimum === null ? undefined : parseVersion(versions.minimum);
  if (minimum && compareVersions(version, minimum) < 0) return "unsupported";

  const latest = versions.latest === null ? undefined : parseVersion(versions.latest);
  if (latest && compareVersions(version, latest) < 0) return "outdated";

  return "current";
}

/**
 * The newest release the deployment serves.
 *
 * @param releasesDir - `OURO_FARM_RELEASES_DIR`, or `undefined` when unset.
 * @returns The version, or `null` when the directory is unset, unreadable or holds no release.
 */
export async function latestRelease(releasesDir: string | undefined): Promise<string | null> {
  if (releasesDir === undefined) return null;

  try {
    const entries = await readdir(resolve(releasesDir), { withFileTypes: true });
    const names = entries
      .filter((entry) => entry.isDirectory() && isReleaseVersion(entry.name))
      .map((entry) => entry.name);

    return newestRelease(names) ?? null;
  } catch {
    return null;
  }
}
