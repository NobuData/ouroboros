/**
 * What one preflight check reports (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)).
 *
 * Every check returns {@link CheckResult}s and nothing else: no check prints, and no check
 * decides the exit code. `report.ts` renders them and `preflight.ts` counts them, so a check is a
 * function a spec can call and read the answer of.
 */

/** A check's outcome. `skip` is a check that could not run here, and says why. */
export type CheckStatus = "pass" | "fail" | "skip";

/**
 * The stable name of each check — its `id` in `--json` output, and the anchor of its section on
 * the documentation page `cli/preflight`.
 */
export const CHECK_IDS = [
  "configuration",
  "node-env",
  "auth-origin",
  "published-secrets",
  "custody",
  "smtp",
  "artifact-store",
  "artifact-replicas",
  "database",
  "schema-version",
  "development-seed",
  "internal-paths",
  "closed-ports",
  "farm-certificate",
  "farm-client-certificate",
] as const;

/** One of {@link CHECK_IDS}. */
export type CheckId = (typeof CHECK_IDS)[number];

/** The documentation page every check's link points into. */
export const PREFLIGHT_DOCS_PAGE = "cli/preflight";

/** One line of the report. */
export interface CheckResult {
  /** Which check. Several results may share one, such as one per published secret. */
  readonly id: CheckId;
  /** The outcome. */
  readonly status: CheckStatus;
  /** What was found, in one sentence. Never contains a secret value. */
  readonly message: string;
  /** What to do about it. Present on every failure. */
  readonly remedy?: string;
  /** The documentation section that explains the check: `cli/preflight#<id>`. */
  readonly docs: string;
}

/**
 * The documentation link of a check.
 *
 * @param id - The check.
 * @returns `cli/preflight#<id>`.
 */
export function docsFor(id: CheckId): string {
  return `${PREFLIGHT_DOCS_PAGE}#${id}`;
}

/**
 * A passing result.
 *
 * @param id - The check.
 * @param message - What was found.
 * @returns The result.
 */
export function passed(id: CheckId, message: string): CheckResult {
  return { id, status: "pass", message, docs: docsFor(id) };
}

/**
 * A failing result.
 *
 * @param id - The check.
 * @param message - What was found.
 * @param remedy - What to do about it.
 * @returns The result.
 */
export function failed(id: CheckId, message: string, remedy: string): CheckResult {
  return { id, status: "fail", message, remedy, docs: docsFor(id) };
}

/**
 * A skipped result: the check could not run here.
 *
 * @param id - The check.
 * @param message - Why it did not run.
 * @returns The result.
 */
export function skipped(id: CheckId, message: string): CheckResult {
  return { id, status: "skip", message, docs: docsFor(id) };
}

/**
 * The message of an error, whatever was thrown.
 *
 * @param error - What was caught.
 * @returns Its message, or its string form.
 */
export function reasonOf(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : "";
    const message = error.message || code || error.name;
    return `${message}${cause}`;
  }
  return String(error);
}
