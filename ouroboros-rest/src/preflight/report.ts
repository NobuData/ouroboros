/**
 * How the preflight prints its results (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)):
 * one line per check, or with `--json` one document for CI and for EQ.3's evidence log (#1612).
 *
 * Both renderings pass through {@link scrub} last. No check puts a secret in a message on
 * purpose, but a message can quote an error from a library — a driver, a mailer — and this is
 * the one place every byte of output goes through, so it is where the guarantee is kept.
 */

import { REDACTED } from "../modules/config/redaction";
import type { CheckResult, CheckStatus } from "./check";

/** The shortest secret {@link scrub} looks for. Anything shorter would redact ordinary words. */
export const MIN_SCRUBBED_LENGTH = 6;

/** What `--json` prints. */
export interface PreflightReport {
  /** The document's own version; incremented on any breaking change to its shape. */
  readonly reportVersion: 1;
  /** When the preflight ran, ISO 8601. */
  readonly generatedAt: string;
  /** The stack release the deployment names (`OURO_VERSION`), or `unreleased`. */
  readonly release: string;
  /** Whether no check failed. */
  readonly ok: boolean;
  /** How many results had each status. */
  readonly counts: Readonly<Record<CheckStatus, number>>;
  /** Every result, in report order. */
  readonly checks: readonly CheckResult[];
}

/** The mark each status prints with. */
const MARKS: Readonly<Record<CheckStatus, string>> = { pass: "✓", fail: "✗", skip: "–" };

/**
 * Count results by status.
 *
 * @param results - The results.
 * @returns The counts.
 */
export function countResults(results: readonly CheckResult[]): Record<CheckStatus, number> {
  const counts: Record<CheckStatus, number> = { pass: 0, fail: 0, skip: 0 };
  for (const result of results) counts[result.status] += 1;
  return counts;
}

/**
 * Build the `--json` document.
 *
 * @param results - The results.
 * @param release - `OURO_VERSION`, or `undefined` when it names no release.
 * @param now - The time to stamp it with.
 * @returns The document.
 */
export function buildReport(
  results: readonly CheckResult[],
  release: string | undefined,
  now: Date = new Date(),
): PreflightReport {
  const counts = countResults(results);
  return {
    reportVersion: 1,
    generatedAt: now.toISOString(),
    release: release ?? "unreleased",
    ok: counts.fail === 0,
    counts,
    checks: results,
  };
}

/**
 * Render the results as lines: the mark, the message, the remedy after an em dash, the docs
 * link after an arrow, then a summary line.
 *
 * @param results - The results.
 * @returns The text, ending in a newline.
 */
export function renderText(results: readonly CheckResult[]): string {
  const lines = results.map((result) => {
    const remedy = result.remedy ? ` — ${result.remedy}` : "";
    const docs = result.status === "pass" ? "" : `   → ${result.docs}`;
    return `${MARKS[result.status]} ${result.message}${remedy}${docs}`;
  });
  const counts = countResults(results);
  const summary = [`${counts.fail} failed`, `${counts.pass} passed`];
  if (counts.skip > 0) summary.push(`${counts.skip} skipped`);
  lines.push(summary.join(" · "));
  return `${lines.join("\n")}\n`;
}

/**
 * Replace every occurrence of any secret in a text with the redaction marker.
 *
 * Longest secrets first, so a secret that contains another is replaced whole. Secrets shorter
 * than {@link MIN_SCRUBBED_LENGTH} are ignored — the configuration refuses secrets that short.
 *
 * @param text - The output.
 * @param secrets - Every secret value the configuration holds.
 * @returns The text, with none of them in it.
 */
export function scrub(text: string, secrets: readonly string[]): string {
  return [...secrets]
    .filter((secret) => secret.length >= MIN_SCRUBBED_LENGTH)
    .sort((left, right) => right.length - left.length)
    .reduce((output, secret) => output.split(secret).join(REDACTED), text);
}
