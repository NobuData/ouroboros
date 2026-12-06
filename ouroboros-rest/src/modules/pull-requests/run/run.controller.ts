/**
 * `POST /api/v1/pull-requests/queue` — queue a workflow against an existing pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 *
 * The pull-request twin of `POST /api/v1/backlog/queue`, behind the same guards and the same
 * role: a contributor queues, and a person holding `can_approve_loops` confirms their own item
 * for a live run as they queue it. Everyone else's waits as `needs_confirmation` until
 * `POST /api/v1/queue/{id}/confirm` — the confirmation route is the queue's, unchanged.
 *
 * `queue` is a literal segment under a prefix whose other routes are `:id/...`; it is a `POST`
 * with no further segment, which none of them is, so registration order carries no rule here.
 */

import { Body, Controller, Post } from "@nestjs/common";

import { CONTRIBUTORS, Roles } from "../../tenancy/roles.guard";
import { currentService, currentUser, type ActiveMembership } from "../../tenancy/tenant.context";
import { CurrentMember } from "../../tenancy/tenant.decorators";
import { QueuePullRequestBody } from "./run.dto";
import type { QueuedPullRequest } from "./run.resources";
import { PullRequestRunService } from "./run.service";

@Controller("pull-requests")
export class PullRequestRunController {
  /** @param runs - The checks, the sync and the queue write. */
  constructor(private readonly runs: PullRequestRunService) {}

  /**
   * Queue a workflow against a pull request, named by id or by repository and number.
   *
   * Answers `201`: a queue item was created, and the body is that item. The run itself starts
   * when admission lets the item through — `item.waiting` says why it has not.
   *
   * @param member - The membership, established by the tenant guard.
   * @param body - The pull request and the workflow.
   * @returns The queue item, with why it is waiting, and the pull request.
   * @throws {NotFoundError} `pull_request_not_found`, `pull_request_repository_not_found`.
   * @throws {InvalidRequestError} `pull_request_reference_invalid`, `queue_workflow_unknown`,
   *   `workflow_subject_mismatch`.
   * @throws {ConflictError} `pull_request_not_open`, `pull_request_already_queued`.
   */
  @Post("queue")
  @Roles(...CONTRIBUTORS)
  queuePullRequest(
    @CurrentMember() member: ActiveMembership,
    @Body() body: QueuePullRequestBody,
  ): Promise<QueuedPullRequest> {
    const user = currentUser();
    const caller =
      user === undefined || currentService() !== undefined
        ? undefined
        : { userId: user.id, roles: member.roles };

    return this.runs.queuePullRequest(member.tenant.id, body, caller);
  }
}
