/**
 * What `POST /api/v1/pull-requests/queue` answers (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 */

import type { QueueItemSummary } from "../../dashboard/resources";

/** The pull request a workflow was queued against. */
export interface QueuedPullRequestRef {
  /** `pull_requests.id` — what `/prs/{id}` addresses. */
  readonly id: string;
  /** The host's number. */
  readonly number: number;
  /**
   * Whether its head branch lives in a fork. A run on a fork pull request can review it and
   * cannot push to it — said here so the person queueing is told before the run finds out.
   */
  readonly fork: boolean;
}

/** `POST /api/v1/pull-requests/queue` → `201`. */
export interface QueuedPullRequest {
  /**
   * The queue item, exactly as the queue and the dashboard publish it — `waiting` says why it is
   * not starting, in the same vocabulary as a queued issue.
   */
  readonly item: QueueItemSummary;
  /** The pull request. */
  readonly pullRequest: QueuedPullRequestRef;
}
