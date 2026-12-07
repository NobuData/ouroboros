/**
 * Deleting a pull-request run's verification branch once the run has ended
 * ([#2149](https://github.com/NobuData/ouroboros/issues/2149)).
 *
 * Such a run pushes `ouro/run-<run id>-<pull request number>` so the farm can build its commits
 * before anything reaches the pull request (#2116). The branch is scaffolding and may hold commits
 * that failed the build, so it is removed however the run ends.
 *
 * **A sweep, not a hook.** A run ends in several places — a finish, an abort, a budget stop, a
 * merge — so the run supervisor asks each tick which ended runs still have a branch, and a failure
 * to reach GitHub is simply asked again on a later tick.
 *
 * **Only that one branch is ever named.** It is built here from the run's own id and number,
 * never from a stored branch name, so no input can point the delete at a pull request's head or
 * the default branch.
 *
 * A host that refuses for good — permissions, a repository rule, no credential — is recorded
 * once as `run.branch_deleted` with outcome `failed` and not asked again; the branch is then a
 * person's to remove.
 */

import { Injectable, Logger } from "@nestjs/common";

import { AuditService } from "../audit/audit.service";
import { RUN_BRANCH_DELETED_EVENT } from "../audit/audit.events";
import { describeForLog } from "../errors/failure";
import type { GithubClient } from "../github/github.client";
import { GithubClientFactory } from "../github/github.client.factory";
import { GITHUB_FAILURES, GithubApiError } from "../github/github.errors";
import { RunBranchCleanupRepository, type PendingBranchRun } from "./run-branch-cleanup.repository";
import { RunExecutionRepository } from "./run-execution.repository";
import { verificationBranchOf } from "./run-push.policy";
import { BRANCH_ROUTE } from "./run-push.service";

/** GitHub's branch delete. */
export const DELETE_BRANCH_ROUTE = "DELETE /repos/{owner}/{repo}/git/refs/{ref}";

/** The most branches one sweep deals with; the rest wait for the next tick. */
export const BRANCH_CLEANUP_BATCH = 20;

/** GitHub's status for a ref that does not exist — and for a delete a repository rule refuses. */
const UNPROCESSABLE = 422;

/** The first status that is GitHub's own failure, worth asking again. */
const SERVER_ERROR_FLOOR = 500;

/** How one branch's deletion ended, or `retry` when GitHub could not answer. */
type Deletion =
  | { readonly outcome: "deleted" }
  | { readonly outcome: "failed"; readonly reason: string }
  | { readonly outcome: "retry" };

@Injectable()
export class RunBranchCleanupService {
  /** Where a refusal or a lost call is reported. */
  private readonly logger = new Logger(RunBranchCleanupService.name);

  /**
   * @param branches - Which ended runs still have a branch.
   * @param execution - A run's repository.
   * @param github - The workspace's GitHub client.
   * @param audit - The trail, which is also the record of what has been dealt with.
   */
  constructor(
    private readonly branches: RunBranchCleanupRepository,
    private readonly execution: RunExecutionRepository,
    private readonly github: GithubClientFactory,
    private readonly audit: AuditService,
  ) {}

  /**
   * Delete the verification branches of ended runs, one after another. One run's failure costs
   * that run only.
   *
   * @returns How many branches are now gone from their host.
   */
  async sweep(): Promise<number> {
    let deleted = 0;

    for (const run of await this.branches.pending(BRANCH_CLEANUP_BATCH)) {
      try {
        if (await this.clean(run)) {
          deleted += 1;
        }
      } catch (error) {
        this.logger.warn(
          `Run ${run.id}'s verification branch could not be cleaned up.`,
          describeForLog(error),
        );
      }
    }

    return deleted;
  }

  /**
   * Delete one run's branch and record how it ended.
   *
   * The record is stamped with the instant **before** GitHub was asked, so a push reported while
   * the call was in flight is newer than it and the branch is deleted again.
   *
   * @param run - The ended run.
   * @returns Whether the branch is gone.
   */
  private async clean(run: PendingBranchRun): Promise<boolean> {
    const at = new Date();
    const branch = verificationBranchOf(run.id, run.issue_number);
    const repository = await this.execution.repositoryOf(this.execution.db, run);
    const deletion: Deletion =
      repository === undefined
        ? { outcome: "failed", reason: "repository_not_found" }
        : await this.remove(run.organization_id, repository.slug, branch);

    if (deletion.outcome === "retry") {
      return false;
    }

    if (deletion.outcome === "failed") {
      this.logger.warn(`Run ${run.id}'s branch ${branch} was not deleted: ${deletion.reason}.`);
    }

    await this.audit.record({
      organizationId: run.organization_id,
      actorId: run.started_by,
      action: RUN_BRANCH_DELETED_EVENT,
      subjectType: "run",
      subjectId: run.id,
      at,
      detail: {
        branch,
        outcome: deletion.outcome,
        ...(deletion.outcome === "failed" ? { reason: deletion.reason } : {}),
      },
    });

    return deletion.outcome === "deleted";
  }

  /**
   * Ask GitHub to delete the branch.
   *
   * @param organizationId - The workspace whose client asks.
   * @param slug - `owner/name`.
   * @param branch - The verification branch.
   * @returns `deleted` (also for a branch already gone), `failed` with GitHub's reason, or
   *   `retry` for a rate limit, a server error or a call that got no answer.
   * @throws Anything that is not a GitHub failure.
   */
  private async remove(organizationId: string, slug: string, branch: string): Promise<Deletion> {
    const [owner, repo] = slug.split("/") as [string, string];

    try {
      const client = await this.github.forOrganization(organizationId);

      try {
        await client.request<unknown>(DELETE_BRANCH_ROUTE, {
          owner,
          repo,
          ref: `heads/${branch}`,
        });
      } catch (error) {
        // A 422 is "no such ref" or a repository rule refusing: only a read tells them apart.
        const gone =
          error instanceof GithubApiError &&
          error.httpStatus === UNPROCESSABLE &&
          (await isGone(client, { owner, repo, branch }));

        if (!gone) {
          throw error;
        }
      }

      return { outcome: "deleted" };
    } catch (error) {
      if (!(error instanceof GithubApiError)) {
        throw error;
      }

      return isTransient(error)
        ? { outcome: "retry" }
        : { outcome: "failed", reason: error.failure };
    }
  }
}

/**
 * Whether GitHub no longer has a branch.
 *
 * @param client - The workspace's client.
 * @param address - The repository and the branch.
 * @returns True when the branch read answers `404`.
 * @throws {GithubApiError} The read failed some other way.
 */
async function isGone(
  client: GithubClient,
  address: { readonly owner: string; readonly repo: string; readonly branch: string },
): Promise<boolean> {
  try {
    await client.request<unknown>(BRANCH_ROUTE, { ...address });

    return false;
  } catch (error) {
    if (error instanceof GithubApiError && error.failure === GITHUB_FAILURES.notFound) {
      return true;
    }

    throw error;
  }
}

/**
 * Whether asking again later may get a different answer.
 *
 * @param error - The failure.
 * @returns True for a rate limit, a server error, or a call that got no answer.
 */
function isTransient(error: GithubApiError): boolean {
  return (
    error.failure === GITHUB_FAILURES.rateLimited ||
    (error.failure === GITHUB_FAILURES.upstreamError &&
      (error.httpStatus === undefined || error.httpStatus >= SERVER_ERROR_FLOOR))
  );
}
