/**
 * The fix routes' refusals (FQ.3, [#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * After the execution contract's own two (`409 fenced`, `409 run_not_executable`), in this order —
 * the first two before the host is asked anything:
 *
 * ```
 * code                     status   when
 * not_a_pull_request_run   409      the run is about an issue: there is no pull request to read
 * pr_source_unavailable    409      the run's pull request is no longer mirrored, or its source is
 *                                   gone or has no pull requests
 * feedback_failed          502      the host refused the read, by its class            (feedback)
 * fix_report_failed        502      the host refused the comment, by its class         (fix-report)
 * ```
 *
 * The first two are the review route's codes (`run-review.errors.ts`) with this route's own
 * sentences. **Dry-run is an answer, not a refusal** — `200` with `published: false` — because it
 * is no failure of the run: what it did is in its transcript either way.
 */

import { ConflictError, UpstreamError } from "../errors/error.envelope";
import { RUN_REVIEW_ERRORS } from "./run-review.errors";

/** The codes, as the envelope spells them. */
export const RUN_FIX_ERRORS = {
  notAPullRequestRun: RUN_REVIEW_ERRORS.notAPullRequestRun,
  prSourceUnavailable: RUN_REVIEW_ERRORS.prSourceUnavailable,
  feedbackFailed: "feedback_failed",
  fixReportFailed: "fix_report_failed",
} as const;

/** One of {@link RUN_FIX_ERRORS}' values. */
export type RunFixErrorCode = (typeof RUN_FIX_ERRORS)[keyof typeof RUN_FIX_ERRORS];

/**
 * `409` — the run is about an issue, so it has no pull request whose feedback it could fix.
 *
 * @param runId - The run.
 * @returns The error to throw.
 */
export function fixNotAPullRequestRun(runId: string): ConflictError {
  return new ConflictError(
    RUN_FIX_ERRORS.notAPullRequestRun,
    "There is no feedback to work through: this run is not about a pull request.",
    { run_id: runId },
  );
}

/**
 * `409` — the pull request the run is about cannot be reached through any source.
 *
 * @param reason - `not_mirrored` when the mirror row is gone, `no_pull_requests` when its source is
 *   gone or has none.
 * @returns The error to throw.
 */
export function fixSourceUnavailable(reason: "not_mirrored" | "no_pull_requests"): ConflictError {
  return new ConflictError(
    RUN_FIX_ERRORS.prSourceUnavailable,
    reason === "not_mirrored"
      ? "The run's pull request is no longer mirrored, so its feedback cannot be reached."
      : "The pull request's source cannot be asked about pull requests.",
    { reason },
  );
}

/**
 * `502` — the host refused the read of the pull request's feedback.
 *
 * @param errorClass - The provider's classification (`auth`, `permission`, `not_found`, …).
 * @param message - The provider's own words.
 * @returns The error to throw.
 */
export function feedbackFailed(errorClass: string, message: string): UpstreamError {
  return new UpstreamError(
    RUN_FIX_ERRORS.feedbackFailed,
    `The pull request's feedback was not read: the host refused (${errorClass}).`,
    { error_class: errorClass, host_message: message },
  );
}

/**
 * `502` — the host refused the report comment.
 *
 * @param errorClass - The provider's classification.
 * @param message - The provider's own words.
 * @returns The error to throw.
 */
export function fixReportFailed(errorClass: string, message: string): UpstreamError {
  return new UpstreamError(
    RUN_FIX_ERRORS.fixReportFailed,
    `The fix report was not posted: the host refused it (${errorClass}).`,
    { error_class: errorClass, host_message: message },
  );
}
