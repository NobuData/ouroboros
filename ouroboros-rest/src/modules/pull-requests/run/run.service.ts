/**
 * Queue a workflow against an existing pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 *
 * ```
 * POST /api/v1/pull-requests/queue {pullRequestId | repositoryId + number, workflow}
 *   1  the workflow        active in this workspace, published, trigger.subject = pull_request
 *   2  the pull request    found by id, or by number in a connected repository
 *   3  sync                the host's word, now — mirrors a number the mirror has never seen,
 *                          and records where the head branch lives (fork or not)
 *   4  still open          merged and closed pull requests are refused
 *   5  the queue write     BacklogQueueService.queuePullRequest — the same confirmation
 *                          (`can_approve_loops`) and the same waiting reasons as a queued issue
 * ```
 *
 * **Nothing here decides whether the run may start.** That is admission's, at the claim, for
 * this item exactly as for an issue's: the deployment's live switch, a paused workspace, the
 * concurrency ceiling, the repository's dry-run policy and a missing confirmation all refuse it
 * in the vocabulary the queue already shows. This service answers only *can this be queued*.
 */

import { Injectable } from "@nestjs/common";

import { queueWorkflowUnknown } from "../../backlog/queue.errors";
import { BacklogQueueService, type ChainCaller } from "../../backlog/queue.service";
import { isForkPullRequest, isOpenPullRequest } from "../../ingest/run-subject";
import { TriggerSchema } from "../../workflows/dsl.schema";
import { WorkflowRegistryService } from "../../workflows/registry.service";
import { triggerSubject } from "../../workflows/trigger.evaluation";
import { PrSyncService } from "../pr-sync.service";
import type { QueuePullRequestBody } from "./run.dto";
import {
  pullRequestAlreadyQueued,
  pullRequestNotFound,
  pullRequestNotOpen,
  pullRequestReferenceInvalid,
  pullRequestRepositoryNotFound,
  workflowSubjectMismatch,
} from "./run.errors";
import { PullRequestRunRepository, type PullRequestHome } from "./run.repository";
import type { QueuedPullRequest } from "./run.resources";

/** The signed-in person queueing, when one is — what decides who confirms the item. */
export interface QueueCaller {
  readonly userId: string;
  readonly roles: readonly string[];
}

/**
 * A run queueing the next workflow of its chain (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)) — see {@link ChainCaller} in
 * `backlog/queue.service.ts` for who confirms such an item.
 */
export type { ChainCaller };

@Injectable()
export class PullRequestRunService {
  /**
   * @param store - Where a pull request lives, and a workflow's published trigger.
   * @param workflows - The workspace's offered workflows — the vocabulary a queue write accepts.
   * @param sync - The PR plane's mirror sync.
   * @param queue - The queue write shared with queued issues.
   */
  constructor(
    private readonly store: PullRequestRunRepository,
    private readonly workflows: WorkflowRegistryService,
    private readonly sync: PrSyncService,
    private readonly queue: BacklogQueueService,
  ) {}

  /**
   * Queue a workflow against one pull request.
   *
   * @param organizationId - The workspace, established by the tenant guard.
   * @param body - The pull request, by id or by repository and number, and the workflow.
   * @param caller - The signed-in person queueing; a run queueing the next workflow of its chain
   *   (FQ.2, #2115); or undefined for a service account.
   * @returns The queue item with why it is waiting, and the pull request.
   * @throws {InvalidRequestError} `pull_request_reference_invalid`, `queue_workflow_unknown`,
   *   `workflow_subject_mismatch`.
   * @throws {NotFoundError} `pull_request_not_found`, `pull_request_repository_not_found`.
   * @throws {ConflictError} `pull_request_not_open`, `pull_request_already_queued`.
   * @throws {TicketSourceError} The host's refusal of the sync, classified by the provider — a
   *   number the host does not have among them.
   */
  async queuePullRequest(
    organizationId: string,
    body: QueuePullRequestBody,
    caller?: QueueCaller | ChainCaller,
  ): Promise<QueuedPullRequest> {
    const version = await this.pullRequestWorkflow(organizationId, body.workflow);
    const { home, number } = await this.locate(organizationId, body);

    // Always, not only for a number the mirror lacks: the state and the head repository the
    // refusals below read must be the host's word now, not whatever the last poll left.
    const { prId } = await this.sync.sync(organizationId, home.sourceId, number);
    const pullRequest = await this.store.pullRequest(organizationId, prId);

    if (pullRequest === undefined) {
      throw pullRequestNotFound({ number });
    }

    if (!isOpenPullRequest(pullRequest.state)) {
      throw pullRequestNotOpen(pullRequest.number, pullRequest.state);
    }

    const item = await this.queue.queuePullRequest(
      organizationId,
      {
        pullRequestId: pullRequest.id,
        githubRepoId: home.githubRepoId,
        number: pullRequest.number,
        title: pullRequest.title,
        workflow: body.workflow,
        workflowVersion: version,
      },
      caller,
    );

    if (item === undefined) {
      throw pullRequestAlreadyQueued(pullRequest.number);
    }

    return {
      item,
      pullRequest: {
        id: pullRequest.id,
        number: pullRequest.number,
        fork: isForkPullRequest(pullRequest.headRepository, home.repository),
      },
    };
  }

  /**
   * The published version of a workflow that may run on a pull request.
   *
   * @param organizationId - The workspace.
   * @param workflow - The slug the request named.
   * @returns The version in force — what the queue item pins.
   * @throws {InvalidRequestError} `queue_workflow_unknown` — not one of the workspace's active
   *   workflows; `workflow_subject_mismatch` — nothing published, or a trigger that does not
   *   declare the `pull_request` subject.
   */
  private async pullRequestWorkflow(organizationId: string, workflow: string): Promise<number> {
    const { slugs } = await this.workflows.offered(organizationId);

    if (!slugs.includes(workflow)) {
      throw queueWorkflowUnknown(workflow, slugs);
    }

    const row = await this.store.workflowTrigger(organizationId, workflow);
    const trigger = TriggerSchema.safeParse(row?.trigger);

    if (row === undefined || row.version === null || !trigger.success) {
      throw workflowSubjectMismatch(workflow, null);
    }

    const subject = triggerSubject(trigger.data);

    if (subject !== "pull_request") {
      throw workflowSubjectMismatch(workflow, subject);
    }

    return row.version;
  }

  /**
   * Where the named pull request lives, and its number.
   *
   * @param organizationId - The workspace.
   * @param body - The request.
   * @returns The source and repository, and the host's number.
   * @throws {InvalidRequestError} `pull_request_reference_invalid`.
   * @throws {NotFoundError} `pull_request_not_found`, `pull_request_repository_not_found`.
   */
  private async locate(
    organizationId: string,
    body: QueuePullRequestBody,
  ): Promise<{ home: PullRequestHome; number: number }> {
    const byId = body.pullRequestId !== undefined;
    const byNumber = body.repositoryId !== undefined && body.number !== undefined;
    const partial = body.repositoryId !== undefined || body.number !== undefined;

    if (byId === byNumber || (byId && partial)) {
      throw pullRequestReferenceInvalid();
    }

    if (body.pullRequestId !== undefined) {
      const mirrored = await this.store.pullRequest(organizationId, body.pullRequestId);

      if (mirrored === undefined) {
        throw pullRequestNotFound({ pullRequestId: body.pullRequestId });
      }

      const home = await this.store.homeOfSource(organizationId, mirrored.sourceId);

      if (home === undefined) {
        throw pullRequestRepositoryNotFound(null);
      }

      return { home, number: mirrored.number };
    }

    // Narrowed by `byNumber` above; restated for the compiler.
    const repositoryId = body.repositoryId ?? "";
    const home = await this.store.homeOfRepository(organizationId, repositoryId);

    if (home === undefined) {
      throw pullRequestRepositoryNotFound(repositoryId);
    }

    return { home, number: body.number ?? 0 };
  }
}
