/**
 * What a run or a queued item is about — an issue, or an existing pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)) — and how every surface names it.
 *
 * A module of its own because the run console and the dashboard both name a subject, and
 * neither's view module should import the other's.
 */

import type { RunSummary } from "@/app/api/dashboard";

/** What a run is about — `issue`, or `pull_request` (FQ.1, #2114). */
export type RunSubjectKind = NonNullable<RunSummary["subject"]>["type"];

/**
 * What a run is about, from its summary.
 *
 * @param run The run, or a queue item — anything carrying the contract's `subject`.
 * @returns `pull_request` for a run started on a pull request; `issue` otherwise, which is also
 *   what an answer without a `subject` means.
 */
export function subjectKind(run: Pick<RunSummary, "subject">): RunSubjectKind {
  return run.subject?.type ?? "issue";
}

/**
 * A subject's key, as every surface that names one writes it.
 *
 * @param number The subject's number.
 * @param kind What it is.
 * @returns `#482` for an issue, `PR #514` for a pull request — the two share a number space on
 *   their host, so the prefix is what tells a reader which they are looking at.
 */
export function subjectKey(number: number, kind: RunSubjectKind = "issue"): string {
  return kind === "pull_request" ? `PR #${number}` : `#${number}`;
}
