/**
 * The body of `POST /api/v1/pull-requests/queue` (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 *
 * A pull request is named in one of two ways and the service holds the body to exactly one of
 * them: by the mirror row's id — what the pull request page has — or **by number** within a
 * repository, which is how a person or a script names a pull request Ouroboros has never opened.
 */

import { IsInt, IsOptional, IsUUID, Matches, Max, MaxLength, Min } from "class-validator";

import { MAX_WORKFLOW_SLUG_LENGTH, WORKFLOW_SLUG_PATTERN } from "../../backlog/queue.dto";

/** Queue a workflow against one pull request. */
export class QueuePullRequestBody {
  /** `pull_requests.id` — the mirrored pull request. Instead of `repositoryId` and `number`. */
  @IsUUID()
  @IsOptional()
  pullRequestId?: string;

  /** `github_repos.id` — the repository the pull request targets. Sent with `number`. */
  @IsUUID()
  @IsOptional()
  repositoryId?: string;

  /**
   * The pull request's number on its host. Sent with `repositoryId`. A number the mirror has not
   * seen is fetched from the host and mirrored before it is queued.
   */
  @Max(2_147_483_647)
  @Min(1)
  @IsInt()
  @IsOptional()
  number?: number;

  /**
   * The workflow to run — a slug of one of this workspace's active workflows, whose published
   * trigger declares `subject: pull_request`. Required: a pull request has no estimate to
   * suggest one.
   */
  @MaxLength(MAX_WORKFLOW_SLUG_LENGTH)
  @Matches(WORKFLOW_SLUG_PATTERN)
  workflow!: string;
}
