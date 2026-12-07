/**
 * A fix run's two calls on the pull request it is about — FQ.3
 * ([#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * ```
 * POST /internal/runs/{id}/feedback     {idempotency_key, epoch}
 *   → {items[], omitted, round}                        the numbered list; a read of the host
 *
 * POST /internal/runs/{id}/fix-report   {idempotency_key, epoch, pushed_sha?, model, resolutions[], omitted}
 *   → {published, reason, comment, url, synced}
 *
 * tx    lock the run ─▶ fence the epoch ─▶ still executable?
 *       ─▶ a pull-request run?          no → 409 not_a_pull_request_run
 *       ─▶ its pull request mirrored?   no → 409 pr_source_unavailable
 * host  feedback    PrSyncService.readFeedback ─▶ consolidate (trust-tiered, bounded, numbered)
 *       fix-report  PrSyncService.publishFixReport
 *                     dry-run?           yes → {published: false, reason: "dry_run"}   nothing sent
 *                     commentPR  key fix-code:<run id>      one comment per run, edited in place
 *                   pushed_sha?          yes → PrSyncService.sync    the push becomes a revision
 * ```
 *
 * **The list is made here, where the trust rule is** (`run-fix.trust.ts`). The engine receives it
 * already tiered and already without the text of anybody who is not trusted, so the boundary
 * between *whose words may direct a change* and *whose may not* is one function in the control
 * plane, not a convention every prompt builder has to remember.
 *
 * **The report never closes the pull request and never deletes its branch**: this service reaches
 * the host through `listFeedback` and `commentPR` only.
 *
 * **A push is a revision.** Nothing polls a pull request yet (ES.5, #1639), so the report — the
 * one moment the control plane knows the head moved — syncs the mirror. A failed sync is logged and
 * does not fail the report: the next sync of the pull request records the same revision.
 *
 * **What the report says about who did the work is the run's**: the workflow tag and version are
 * the run row's pin, and the notes are the run's own — no commenter's text is echoed back.
 */

import { Injectable, Logger } from "@nestjs/common";

import type { Run } from "../db/schema";
import { DomainError } from "../errors/error.envelope";
import { describeForLog } from "../errors/failure";
import { PR_SYNC_ERRORS } from "../pull-requests/pr-sync.errors";
import { PrSyncService } from "../pull-requests/pr-sync.service";
import { TicketSourceError } from "../ticket-sources/ticket-source.errors";
import { runNotExecutable, runNotFound } from "./ingest.errors";
import { assertEpoch } from "./ingest.fence";
import { IngestRepository, type Writer } from "./ingest.repository";
import { EXECUTABLE_RUN_STATUSES, RunExecutionRepository } from "./run-execution.repository";
import type { CollectFeedbackDto, PublishFixReportDto } from "./run-fix.dto";
import {
  feedbackFailed,
  fixNotAPullRequestRun,
  fixReportFailed,
  fixSourceUnavailable,
} from "./run-fix.errors";
import { consolidate, fixReportKey, reportBody } from "./run-fix.format";
import type { FeedbackResource, FixReportResource } from "./run-fix.resources";

/** What the transaction established: the run, where its pull request lives, and its round. */
interface FixTarget {
  /** The run, as locked. */
  readonly run: Run;
  /** The git-host source the pull request is mirrored from. */
  readonly sourceId: string;
  /** The host's number. */
  readonly number: number;
  /** How many runs of this run's workflow the pull request has had, this one included. */
  readonly round: number;
}

@Injectable()
export class RunFixService {
  /** Where a failed sync after a push is logged. */
  private readonly logger = new Logger(RunFixService.name);

  /**
   * @param runs - The run's lock and the transaction.
   * @param execution - Where the run's pull request lives, and its round.
   * @param prs - The PR plane — the only way to the SPI's `listFeedback` and `commentPR`, and where
   *   dry-run is decided.
   */
  constructor(
    private readonly runs: IngestRepository,
    private readonly execution: RunExecutionRepository,
    private readonly prs: PrSyncService,
  ) {}

  /**
   * Collect what was written on the run's pull request, as the numbered list it works through.
   *
   * @param runId - The run.
   * @param request - The epoch.
   * @returns The items, each with its author's trust, how many did not fit, and the round.
   * @throws {NotFoundError} `404 run_not_found`.
   * @throws {ConflictError} `409 fenced`, `409 run_not_executable`, `409 not_a_pull_request_run`,
   *   `409 pr_source_unavailable`.
   * @throws {UpstreamError} `502 feedback_failed`.
   */
  async collect(runId: string, request: CollectFeedbackDto): Promise<FeedbackResource> {
    const target = await this.runs.transaction((trx) => this.target(trx, runId, request));

    try {
      const feedback = await this.prs.readFeedback(
        target.run.organization_id,
        target.sourceId,
        target.number,
      );

      return { ...consolidate(feedback.entries), round: target.round };
    } catch (error) {
      throw hostRefusal(error, feedbackFailed);
    }
  }

  /**
   * Leave the run's report on its pull request — or answer why nothing was posted — and bring the
   * mirror up to what the run pushed.
   *
   * @param runId - The run.
   * @param request - The epoch, the pushed commit, the model and every item's outcome.
   * @returns Whether the host holds the comment now, how it landed, and whether the push was
   *   recorded as a revision.
   * @throws {NotFoundError} `404 run_not_found`.
   * @throws {ConflictError} `409 fenced`, `409 run_not_executable`, `409 not_a_pull_request_run`,
   *   `409 pr_source_unavailable`.
   * @throws {UpstreamError} `502 fix_report_failed`.
   */
  async report(runId: string, request: PublishFixReportDto): Promise<FixReportResource> {
    const target = await this.runs.transaction((trx) => this.target(trx, runId, request));
    const { run } = target;
    const body = reportBody({
      resolutions: request.resolutions.map((resolution) => ({
        number: resolution.number,
        source: resolution.source,
        author: resolution.author ?? null,
        path: resolution.path ?? null,
        line: resolution.line ?? null,
        outcome: resolution.outcome,
        note: resolution.note,
      })),
      omitted: request.omitted,
      pushedSha: request.pushed_sha ?? null,
      workflowTag: run.workflow_tag,
      workflowVersion: run.workflow_version_pin,
      model: request.model,
    });

    try {
      const outcome = await this.prs.publishFixReport(
        run.organization_id,
        target.sourceId,
        target.number,
        { key: fixReportKey(run.id), body },
        run.github_repo_id,
      );
      const synced = request.pushed_sha !== undefined && (await this.synced(target));

      return outcome.published
        ? {
            published: true,
            reason: null,
            comment: outcome.comment.mode,
            url: outcome.comment.url,
            synced,
          }
        : { published: false, reason: outcome.reason, comment: null, url: null, synced };
    } catch (error) {
      throw hostRefusal(error, fixReportFailed);
    }
  }

  /**
   * Bring the pull request's mirror up to its head, so a push is recorded as a revision.
   *
   * @param target - The run and its pull request.
   * @returns `true` when the sync ran; `false` when it failed, which is logged and never thrown.
   */
  private async synced(target: FixTarget): Promise<boolean> {
    try {
      await this.prs.sync(target.run.organization_id, target.sourceId, target.number);

      return true;
    } catch (error) {
      this.logger.warn(
        `Run ${target.run.id}: pull request #${String(target.number)} was not synced after the ` +
          "push; the next sync records the revision.",
        describeForLog(error),
      );

      return false;
    }
  }

  /**
   * The checks that need only the database, under the run's lock.
   *
   * @param trx - The transaction.
   * @param runId - The run.
   * @param request - The epoch.
   * @returns The run, where its pull request lives, and its round.
   */
  private async target(
    trx: Writer,
    runId: string,
    request: Pick<CollectFeedbackDto, "epoch">,
  ): Promise<FixTarget> {
    const run = await this.runs.lockRun(trx, runId);

    if (run === undefined) {
      throw runNotFound(runId);
    }

    assertEpoch(run, request.epoch);

    if (!(EXECUTABLE_RUN_STATUSES as readonly string[]).includes(run.status)) {
      throw runNotExecutable(run.id, run.status);
    }

    if (run.subject_type !== "pull_request" || run.pull_request_id === null) {
      throw fixNotAPullRequestRun(run.id);
    }

    const pullRequest = await this.execution.reviewTargetOf(trx, run);

    if (pullRequest === undefined) {
      throw fixSourceUnavailable("not_mirrored");
    }

    const round = await this.execution.pullRequestRuns(
      trx,
      run.organization_id,
      run.pull_request_id,
      run.workflow_tag,
    );

    return { run, ...pullRequest, round: Math.max(1, round) };
  }
}

/**
 * A refusal from the PR plane or the host, as these routes' codes.
 *
 * @param error - What was thrown.
 * @param failed - The route's own `502`.
 * @returns The error to throw — the original when it is none of these.
 */
function hostRefusal(
  error: unknown,
  failed: (errorClass: string, message: string) => unknown,
): unknown {
  if (
    error instanceof DomainError &&
    (error.code === PR_SYNC_ERRORS.sourceNotFound || error.code === PR_SYNC_ERRORS.noPullRequests)
  ) {
    return fixSourceUnavailable("no_pull_requests");
  }

  if (TicketSourceError.is(error)) {
    return failed(error.errorClass, error.detail);
  }

  return error;
}
