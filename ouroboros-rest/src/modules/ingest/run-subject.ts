/**
 * What a run is about — an issue, or an existing pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)) — and the two rules every part of
 * the ingest contract that handles a pull-request subject shares.
 *
 * Kept apart from the services so the queue claim, the open, the start and the push grant read
 * one definition of *still open* and one of *a fork*, rather than four.
 */

import type { PullRequestState } from "../db/schema";

/**
 * Whether a run may still be opened on a pull request.
 *
 * @param state - Where the mirror says the pull request stands.
 * @returns False once it has merged or closed — there is no head branch left to work on.
 */
export function isOpenPullRequest(state: PullRequestState): boolean {
  return state !== "merged" && state !== "closed";
}

/**
 * Whether a pull request's head branch lives outside the repository it targets.
 *
 * A run may review such a pull request and may never push to it: the branch is in somebody
 * else's repository. **Unknown is a fork** — a head repository the mirror does not have (a
 * deleted fork, or a row not synced since V161) is refused rather than guessed at.
 *
 * @param headRepository - `pull_requests.head_repository`, `owner/name` or null.
 * @param repository - The repository the pull request targets, as `owner/name`.
 * @returns True unless the head repository is known to be the target repository. Compared
 *   without case, as a git host compares owner and repository names.
 */
export function isForkPullRequest(headRepository: string | null, repository: string): boolean {
  return headRepository === null || headRepository.toLowerCase() !== repository.toLowerCase();
}
