import { describe, expect, it } from "vitest";

import type { QueuedPullRequest } from "@/app/api/pull-requests";
import { DASHBOARD_PATH } from "@/app/paths";
import {
  MAX_WORKFLOW_SLUG_LENGTH,
  RUN_FORK_NOTE,
  RUN_NO_WORKFLOWS,
  RUN_RECEIPT_LINK,
  RUN_WORKFLOWS_UNREAD,
  RUN_WORKFLOW_LABEL,
  isWorkflowSlug,
  runWorkflowAction,
  runWorkflowConfirmLabel,
  runWorkflowReceipt,
  runWorkflowTitle,
} from "@/app/prs/run-workflow";
import { waitingCopy } from "@/app/queue/waiting-copy";

import { PR_514_ID } from "../helpers/pull-requests";

/**
 * *Run workflow* on a pull request (#2114): what the action, its dialog and its receipt say. The
 * receipt's waiting sentence is the queue's own, so a pull request waits in the same words a
 * queued issue does.
 */

/**
 * What the service answers for a workflow queued on PR #514.
 *
 * @param over The item's waiting reason and whether the pull request is a fork.
 * @returns The answer.
 */
function queued(
  over: {
    waiting?: QueuedPullRequest["item"]["waiting"];
    fork?: boolean;
  } = {},
): QueuedPullRequest {
  return {
    item: {
      id: "7a1c0b90-0000-4000-8000-000000000514",
      issueNumber: 514,
      subject: { type: "pull_request", number: 514, pullRequestId: PR_514_ID },
      issueTitle: "can: fix flaky telemetry frame order under ISR load",
      effort: "m",
      workflowTag: "code-review",
      workflowVersion: 3,
      workflowPinReason: "explicit",
      position: 4,
      estMinutes: null,
      enqueuedAt: "2026-12-06T15:41:12.000Z",
      playbookId: null,
      claimed: null,
      confirmedAt: null,
      waiting: over.waiting ?? null,
    },
    pullRequest: { id: PR_514_ID, number: 514, fork: over.fork ?? false },
  };
}

describe("the action", () => {
  it("is on when there is a workflow to choose", () => {
    expect(runWorkflowAction([{ slug: "code-review", name: "Code review" }])).toEqual({
      label: RUN_WORKFLOW_LABEL,
      reason: null,
    });
  });

  it("is off, and says the workspace has none, when nothing is published", () => {
    expect(runWorkflowAction([]).reason).toBe(RUN_NO_WORKFLOWS);
  });

  it("is off, and says the read failed, rather than claiming the workspace has none", () => {
    expect(runWorkflowAction(null).reason).toBe(RUN_WORKFLOWS_UNREAD);
  });
});

describe("the dialog's words", () => {
  it("names the pull request in its title and the workflow on its button", () => {
    expect(runWorkflowTitle(514)).toBe("Run a workflow on PR #514");
    expect(runWorkflowConfirmLabel("code-review")).toBe("Queue code-review");
    expect(runWorkflowConfirmLabel(null)).toBe(RUN_WORKFLOW_LABEL);
  });
});

describe("a slug the dialog could have sent", () => {
  it.each(["code-review", "fix-code", "a", "v2-loop"])("accepts %s", (slug) => {
    expect(isWorkflowSlug(slug)).toBe(true);
  });

  it.each([
    "",
    "Code Review",
    "code_review",
    "-code",
    "code-",
    "code--review",
    "a".repeat(MAX_WORKFLOW_SLUG_LENGTH + 1),
    514,
    null,
    undefined,
  ])("refuses %p", (slug) => {
    expect(isWorkflowSlug(slug)).toBe(false);
  });
});

describe("the receipt", () => {
  it("says what was queued on which pull request, and links the queue", () => {
    expect(runWorkflowReceipt(queued())).toEqual({
      text: "code-review is queued on PR #514.",
      failed: false,
      link: { label: RUN_RECEIPT_LINK, href: DASHBOARD_PATH },
    });
  });

  it.each([
    "needs_confirmation",
    "workspace_paused",
    "concurrency_ceiling",
    "policy_not_dry_run",
    "deployment_disabled",
  ] as const)("says why the item waits for %s, in the queue's own sentence", (reason) => {
    const waiting = { reason, scope: "item" } as NonNullable<QueuedPullRequest["item"]["waiting"]>;

    const receipt = runWorkflowReceipt(queued({ waiting }));

    expect(receipt.text).toBe(
      `code-review is queued on PR #514. ${waitingCopy(waiting).sentence}`,
    );
    expect(receipt.failed).toBe(false);
  });

  it("says a fork's pull request can be reviewed and not pushed to", () => {
    expect(runWorkflowReceipt(queued({ fork: true })).text).toBe(
      `code-review is queued on PR #514. ${RUN_FORK_NOTE}`,
    );
  });
});
