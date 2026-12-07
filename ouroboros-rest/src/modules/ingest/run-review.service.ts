/**
 * Publishing a review run's findings — FQ.2
 * ([#2115](https://github.com/NobuData/ouroboros/issues/2115)).
 *
 * ```
 * POST /internal/runs/{id}/review   {idempotency_key, epoch, head_sha, model, findings[], dropped}
 *   → {published, reason, review, summary, url}
 *
 * tx    lock the run ─▶ fence the epoch ─▶ still executable?
 *       ─▶ a pull-request run?          no → 409 not_a_pull_request_run
 *       ─▶ its pull request mirrored?   no → 409 pr_source_unavailable
 * host  PrSyncService.publishReview
 *         dry-run?                      yes → {published: false, reason: "dry_run"}   nothing sent
 *         inline reviews declared?      no  → {published: false, reason: "reviews_unsupported"}
 *         createReview  key code-review:<head_sha>     once per head commit, always a COMMENT
 *         commentPR     key code-review.summary        one summary, edited in place
 * ```
 *
 * **Never approves, never merges.** Nothing here names a review event: the DTO has no field for
 * one, `createReview`'s input has none, and the provider posts the SPI's one constant.
 * `ticket-sources/review.event.spec.ts` reads this directory to hold that.
 *
 * **Idempotent without a receipt.** The dedupe is on the host — the review's marker is keyed by
 * the head commit, the summary's is fixed — so a resumed terminal, a second run on the same head,
 * and a retried request all converge on one review and one summary, whichever worker sent them.
 * The run row is locked only for the checks: a host call is never made inside the transaction.
 *
 * **What the summary says about who reviewed is the run's**: the workflow tag and version are the
 * run row's pin, read here, and the model is the id the run recorded — never text from a prompt or
 * from the pull request.
 */

import { Injectable } from "@nestjs/common";

import type { Run } from "../db/schema";
import { DomainError } from "../errors/error.envelope";
import { PR_SYNC_ERRORS } from "../pull-requests/pr-sync.errors";
import { PrSyncService } from "../pull-requests/pr-sync.service";
import { TicketSourceError } from "../ticket-sources/ticket-source.errors";
import { runNotExecutable, runNotFound } from "./ingest.errors";
import { assertEpoch } from "./ingest.fence";
import { IngestRepository, type Writer } from "./ingest.repository";
import { EXECUTABLE_RUN_STATUSES, RunExecutionRepository } from "./run-execution.repository";
import type { PublishReviewDto } from "./run-review.dto";
import { notAPullRequestRun, reviewFailed, reviewSourceUnavailable } from "./run-review.errors";
import {
  REVIEW_SUMMARY_KEY,
  inlineCommentBody,
  reviewBody,
  reviewKey,
  summaryBody,
  type ReviewFacts,
} from "./run-review.format";
import type { ReviewPublishedResource } from "./run-review.resources";

/** What the transaction established: the run, and where its pull request lives. */
interface ReviewTarget {
  /** The run, as locked. */
  readonly run: Run;
  /** The git-host source the pull request is mirrored from. */
  readonly sourceId: string;
  /** The host's number. */
  readonly number: number;
}

@Injectable()
export class RunReviewService {
  /**
   * @param runs - The run's lock and the transaction.
   * @param execution - Where the run's pull request lives.
   * @param prs - The PR plane — the only way to the SPI's `createReview` and `commentPR`, and where
   *   dry-run is decided.
   */
  constructor(
    private readonly runs: IngestRepository,
    private readonly execution: RunExecutionRepository,
    private readonly prs: PrSyncService,
  ) {}

  /**
   * Publish the run's findings on the pull request it is about — or answer why nothing was posted.
   *
   * @param runId - The run.
   * @param request - The epoch, the head commit, the model and the findings.
   * @returns Whether the host holds the review and the summary now, and how each landed.
   * @throws {NotFoundError} `404 run_not_found`.
   * @throws {ConflictError} `409 fenced`, `409 run_not_executable`, `409 not_a_pull_request_run`,
   *   `409 pr_source_unavailable`.
   * @throws {UpstreamError} `502 review_failed`.
   */
  async publish(runId: string, request: PublishReviewDto): Promise<ReviewPublishedResource> {
    const target = await this.runs.transaction((trx) => this.target(trx, runId, request));
    const { run } = target;
    const facts: ReviewFacts = {
      headSha: request.head_sha,
      findings: request.findings,
      dropped: request.dropped,
      workflowTag: run.workflow_tag,
      workflowVersion: run.workflow_version_pin,
      model: request.model,
    };

    try {
      const outcome = await this.prs.publishReview(
        run.organization_id,
        target.sourceId,
        target.number,
        {
          review: {
            key: reviewKey(request.head_sha),
            commitSha: request.head_sha,
            body: reviewBody(facts),
            comments: request.findings.map((finding) => ({
              path: finding.path,
              line: finding.line,
              body: inlineCommentBody(finding),
            })),
          },
          summary: { key: REVIEW_SUMMARY_KEY, body: summaryBody(facts) },
        },
        run.github_repo_id,
      );

      return outcome.published
        ? {
            published: true,
            reason: null,
            review: outcome.review,
            summary: outcome.summary.mode,
            url: outcome.summary.url,
          }
        : { published: false, reason: outcome.reason, review: null, summary: null, url: null };
    } catch (error) {
      throw hostRefusal(error);
    }
  }

  /**
   * The checks that need only the database, under the run's lock.
   *
   * @param trx - The transaction.
   * @param runId - The run.
   * @param request - The epoch.
   * @returns The run and where its pull request lives.
   */
  private async target(
    trx: Writer,
    runId: string,
    request: Pick<PublishReviewDto, "epoch">,
  ): Promise<ReviewTarget> {
    const run = await this.runs.lockRun(trx, runId);

    if (run === undefined) {
      throw runNotFound(runId);
    }

    assertEpoch(run, request.epoch);

    if (!(EXECUTABLE_RUN_STATUSES as readonly string[]).includes(run.status)) {
      throw runNotExecutable(run.id, run.status);
    }

    if (run.subject_type !== "pull_request") {
      throw notAPullRequestRun(run.id);
    }

    const pullRequest = await this.execution.reviewTargetOf(trx, run);

    if (pullRequest === undefined) {
      throw reviewSourceUnavailable("not_mirrored");
    }

    return { run, ...pullRequest };
  }
}

/**
 * A refusal from the PR plane or the host, as this route's codes.
 *
 * @param error - What was thrown.
 * @returns The error to throw — the original when it is none of these.
 */
function hostRefusal(error: unknown): unknown {
  if (
    error instanceof DomainError &&
    (error.code === PR_SYNC_ERRORS.sourceNotFound || error.code === PR_SYNC_ERRORS.noPullRequests)
  ) {
    return reviewSourceUnavailable("no_pull_requests");
  }

  if (TicketSourceError.is(error)) {
    return reviewFailed(error.errorClass, error.detail);
  }

  return error;
}
