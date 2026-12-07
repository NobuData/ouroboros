/**
 * The review publisher's refusals (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)).
 *
 * After the execution contract's own two (`409 fenced`, `409 run_not_executable`), in this order —
 * the first two before the host is asked anything:
 *
 * ```
 * code                     status   when
 * not_a_pull_request_run   409      the run is about an issue: there is no pull request to review
 * pr_source_unavailable    409      the run's pull request is no longer mirrored, or its source is
 *                                   gone or has no pull requests
 * review_failed            502      the host refused the review or the summary, by its class
 * ```
 *
 * **Dry-run and a host without inline reviews are answers, not refusals** — `200` with
 * `published: false` and a `reason` — because neither is a failure of the run: the findings are in
 * its transcript either way.
 */

import { ConflictError, UpstreamError } from "../errors/error.envelope";

/** The codes, as the envelope spells them. */
export const RUN_REVIEW_ERRORS = {
  notAPullRequestRun: "not_a_pull_request_run",
  prSourceUnavailable: "pr_source_unavailable",
  reviewFailed: "review_failed",
} as const;

/** One of {@link RUN_REVIEW_ERRORS}' values. */
export type RunReviewErrorCode = (typeof RUN_REVIEW_ERRORS)[keyof typeof RUN_REVIEW_ERRORS];

/**
 * `409` — the run is about an issue, so it has no pull request to review.
 *
 * @param runId - The run.
 * @returns The error to throw.
 */
export function notAPullRequestRun(runId: string): ConflictError {
  return new ConflictError(
    RUN_REVIEW_ERRORS.notAPullRequestRun,
    "No review was posted: this run is not about a pull request.",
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
export function reviewSourceUnavailable(
  reason: "not_mirrored" | "no_pull_requests",
): ConflictError {
  return new ConflictError(
    RUN_REVIEW_ERRORS.prSourceUnavailable,
    reason === "not_mirrored"
      ? "No review was posted: the run's pull request is no longer mirrored."
      : "No review was posted: the pull request's source cannot be asked about pull requests.",
    { reason },
  );
}

/**
 * `502` — the host refused the review or its summary.
 *
 * @param errorClass - The provider's classification (`auth`, `permission`, `validation`, …).
 * @param message - The provider's own words.
 * @returns The error to throw.
 */
export function reviewFailed(errorClass: string, message: string): UpstreamError {
  return new UpstreamError(
    RUN_REVIEW_ERRORS.reviewFailed,
    `The review was not posted: the host refused it (${errorClass}).`,
    { error_class: errorClass, host_message: message },
  );
}
