/**
 * *Run workflow* on a pull request ([#2114](https://github.com/NobuData/ouroboros/issues/2114),
 * FQ.1) — what the head's action, its dialog and its receipt say. Pure, so the tests name the
 * same sentences the page draws.
 *
 * Every other run starts from a queued issue and cuts a branch of its own. This action queues a
 * workflow against **this pull request**: its run checks out the pull request's head branch and
 * may push to that branch and no other. Queueing is the same write as queueing an issue, so
 * whether the run then starts is said in the queue's own words (`app/queue/waiting-copy.ts`).
 */

import type { QueuedPullRequest } from "@/app/api/pull-requests";
import { DASHBOARD_PATH } from "@/app/paths";
import { waitingCopy } from "@/app/queue/waiting-copy";

import type { ActionView, OutcomeView } from "./view";

/** One workflow the dialog offers: an active workflow with a published version. */
export interface RunWorkflowOption {
  /** The workflow's slug — what is queued. */
  readonly slug: string;
  /** Its name, as the studio's rail shows it. */
  readonly name: string;
}

/** A workflow slug, as the service accepts one — `backlog/queue.dto.ts`' pattern. */
export const WORKFLOW_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The longest slug the service accepts. */
export const MAX_WORKFLOW_SLUG_LENGTH = 64;

/** *Run workflow*. */
export const RUN_WORKFLOW_LABEL = "Run workflow";

/** Why the action is off when the workspace's workflows could not be read. */
export const RUN_WORKFLOWS_UNREAD = "The workspace's workflows could not be read.";

/** Why the action is off when the workspace has no published workflow. */
export const RUN_NO_WORKFLOWS = "This workspace has no published workflow to run.";

/** The dialog's workflow list, named. */
export const RUN_WORKFLOWS_LABEL = "Workflow to run on this pull request";

/** What the dialog says the run does, before anything can be pressed. */
export const RUN_EXPLAINS =
  "The run checks out this pull request's head branch instead of cutting a new one, and can " +
  "push to that branch only.";

/** Which workflows can be chosen — said under the list, because the service decides. */
export const RUN_SUBJECT_NOTE =
  "Only a workflow whose trigger declares the pull_request subject can run here; any other is " +
  "refused with the reason.";

/** Why the dialog's button waits while the request is being sent. */
export const RUN_SENDING = "The workflow is being queued.";

/** The dialog's cancel. */
export const RUN_CANCEL = "Keep on this page";

/** Where the receipt links: the queue card. */
export const RUN_RECEIPT_LINK = "Open the queue →";

/** What the receipt adds for a pull request from a fork. */
export const RUN_FORK_NOTE =
  "This pull request comes from a fork, so the run can review it and cannot push to it.";

/**
 * The dialog's title.
 *
 * @param number The host's number for the pull request.
 * @returns `Run a workflow on PR #514`.
 */
export function runWorkflowTitle(number: number): string {
  return `Run a workflow on PR #${number}`;
}

/**
 * The dialog's confirm label.
 *
 * @param workflow The slug selected, or `null` when the list is empty.
 * @returns `Queue code-review`.
 */
export function runWorkflowConfirmLabel(workflow: string | null): string {
  return workflow === null ? RUN_WORKFLOW_LABEL : `Queue ${workflow}`;
}

/**
 * Whether a value could be a workflow the dialog sent.
 *
 * @param value What arrived.
 * @returns `true` for a slug the service's own pattern accepts.
 */
export function isWorkflowSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_WORKFLOW_SLUG_LENGTH &&
    WORKFLOW_SLUG_PATTERN.test(value)
  );
}

/**
 * The head's *Run workflow* action.
 *
 * @param workflows The workflows the dialog would offer; `null` when they could not be read.
 * @returns The button — inert, with the reason, when there is nothing to choose from.
 */
export function runWorkflowAction(workflows: readonly RunWorkflowOption[] | null): ActionView {
  return {
    label: RUN_WORKFLOW_LABEL,
    reason:
      workflows === null ? RUN_WORKFLOWS_UNREAD : workflows.length === 0 ? RUN_NO_WORKFLOWS : null,
  };
}

/**
 * What queueing did, said under the buttons.
 *
 * @param queued The service's answer: the queue item, and the pull request.
 * @returns The workflow and pull request that were queued, why the item is not starting when it
 *   is waiting — in the queue's own sentence — and, for a fork, that the run cannot push.
 */
export function runWorkflowReceipt(queued: QueuedPullRequest): OutcomeView {
  const { item, pullRequest } = queued;
  const sentences = [`${item.workflowTag} is queued on PR #${pullRequest.number}.`];

  if (item.waiting !== null) sentences.push(waitingCopy(item.waiting).sentence);
  if (pullRequest.fork) sentences.push(RUN_FORK_NOTE);

  return {
    text: sentences.join(" "),
    failed: false,
    link: { label: RUN_RECEIPT_LINK, href: DASHBOARD_PATH },
  };
}
