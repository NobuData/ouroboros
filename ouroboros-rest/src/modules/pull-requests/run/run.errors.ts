/**
 * Why a workflow could not be queued against a pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 *
 * These are the refusals of the *request* — the pull request or the workflow is not one a run
 * can be queued on. Everything about whether the queued item may **start** (the deployment's
 * live switch, a paused workspace, the concurrency ceiling, the dry-run policy, a missing
 * confirmation) is admission's, answered on the item as `waiting` in the vocabulary a queued
 * issue uses; none of it is repeated here.
 *
 * ```
 * code                                status   when
 * pull_request_reference_invalid      422      the body names neither `pullRequestId` nor both of
 *                                              `repositoryId` and `number`, or names both forms
 * pull_request_not_found              404      no such pull request in this workspace
 * pull_request_repository_not_found   404      no such repository in this workspace, or no GitHub
 *                                              ticket source mirrors it
 * queue_workflow_unknown              422      the workspace has no such workflow (the backlog
 *                                              queue's own refusal, reused)
 * workflow_subject_mismatch           422      the workflow has nothing published, or its trigger
 *                                              does not declare `subject: pull_request`
 * pull_request_not_open               409      the pull request has merged or closed
 * pull_request_already_queued         409      the queue already holds an item for it
 * ```
 */

import { ConflictError, InvalidRequestError, NotFoundError } from "../../errors/error.envelope";

/** The codes, as the envelope spells them. */
export const PULL_REQUEST_RUN_ERRORS = {
  referenceInvalid: "pull_request_reference_invalid",
  notFound: "pull_request_not_found",
  repositoryNotFound: "pull_request_repository_not_found",
  workflowSubjectMismatch: "workflow_subject_mismatch",
  notOpen: "pull_request_not_open",
  alreadyQueued: "pull_request_already_queued",
} as const;

/**
 * `422` — the body does not name one pull request in exactly one way.
 *
 * @returns The error to throw.
 */
export function pullRequestReferenceInvalid(): InvalidRequestError {
  return new InvalidRequestError(
    PULL_REQUEST_RUN_ERRORS.referenceInvalid,
    "Name the pull request by pullRequestId, or by repositoryId and number — one or the other.",
    {},
  );
}

/**
 * `404` — this workspace has no such pull request.
 *
 * @param reference - How the request named it.
 * @returns The error to throw. It does not say whether one exists elsewhere.
 */
export function pullRequestNotFound(
  reference: { readonly pullRequestId: string } | { readonly number: number },
): NotFoundError {
  return new NotFoundError(
    PULL_REQUEST_RUN_ERRORS.notFound,
    "No such pull request in this workspace.",
    reference,
  );
}

/**
 * `404` — the repository is not this workspace's, or no GitHub ticket source mirrors it, so its
 * pull requests cannot be read.
 *
 * @param repositoryId - The repository the request named, or the one the pull request targets.
 * @returns The error to throw.
 */
export function pullRequestRepositoryNotFound(repositoryId: string | null): NotFoundError {
  return new NotFoundError(
    PULL_REQUEST_RUN_ERRORS.repositoryNotFound,
    "No connected repository of this workspace holds that pull request. A run is queued on a " +
      "pull request of a repository a GitHub ticket source mirrors.",
    { repositoryId: repositoryId ?? "" },
  );
}

/**
 * `422` — the workflow cannot run on a pull request.
 *
 * @param workflow - The slug the request named.
 * @param subject - The subject its published trigger declares, or null when it has nothing
 *   published.
 * @returns The error to throw.
 */
export function workflowSubjectMismatch(
  workflow: string,
  subject: string | null,
): InvalidRequestError {
  return new InvalidRequestError(
    PULL_REQUEST_RUN_ERRORS.workflowSubjectMismatch,
    subject === null
      ? `${workflow} has no published version, so it cannot be queued on a pull request.`
      : `${workflow} runs on an ${subject}, not on a pull request. Queue a workflow whose trigger declares the pull_request subject.`,
    { workflow, subject: subject ?? "", required: "pull_request" },
  );
}

/**
 * `409` — the pull request has merged or closed.
 *
 * @param number - The host's number.
 * @param state - Where it stands.
 * @returns The error to throw.
 */
export function pullRequestNotOpen(number: number, state: string): ConflictError {
  return new ConflictError(
    PULL_REQUEST_RUN_ERRORS.notOpen,
    `Pull request #${String(number)} is ${state}; a workflow runs only on an open pull request.`,
    { number, state },
  );
}

/**
 * `409` — the queue already holds an item for this pull request.
 *
 * @param number - The host's number.
 * @returns The error to throw.
 */
export function pullRequestAlreadyQueued(number: number): ConflictError {
  return new ConflictError(
    PULL_REQUEST_RUN_ERRORS.alreadyQueued,
    `Pull request #${String(number)} is already queued. It runs once that item starts.`,
    { number },
  );
}
