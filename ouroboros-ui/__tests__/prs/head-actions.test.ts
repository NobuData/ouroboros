import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/app/api/errors";
import type {
  ApprovalDecisionRequest,
  QueuePullRequestRequest,
  ReturnToLoopRequest,
} from "@/app/api/pull-requests";
import {
  ACTION_INVALID,
  ACTION_INVALID_CODE,
  ACTION_UNREACHABLE,
  ACTION_UNREACHABLE_CODE,
  MAX_APPROVAL_NOTE_LENGTH,
  MAX_REPLAY_KEY_LENGTH,
  MAX_RETURNED_GATES,
  type ApprovalAnswer,
  type ReturnSelection,
} from "@/app/prs/outcomes";

import { PR_514_ID, REV_2_ID, returned, review } from "../helpers/pull-requests";

/**
 * The head actions' server hop (#363). The role gate and whether a gate is red are the service's:
 * this sends only ids, gate keys and a bounded replay key, and hands a refusal back as a value
 * the page can draw.
 */

const requestReview = vi.fn();
const sendReturn = vi.fn();
const decide = vi.fn();
const queueRun = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/app/api/pull-requests", async (original) => ({
  ...(await original<typeof import("@/app/api/pull-requests")>()),
  pullRequests: {
    decideApproval: (id: string, request: ApprovalDecisionRequest) => decide(id, request),
    requestReview: (id: string) => requestReview(id),
    returnToLoop: (id: string, request: ReturnToLoopRequest) => sendReturn(id, request),
    queueRun: (request: QueuePullRequestRequest) => queueRun(request),
  },
}));

const { decideApproval, requestHumanReview, returnToLoop, runWorkflow } = await import(
  "@/app/prs/head-actions"
);

/** The refusal made before calling out. */
const REFUSED = { ok: false, status: 422, code: ACTION_INVALID_CODE, reason: ACTION_INVALID };

/** A selection the dialog could have sent. */
const SELECTION: ReturnSelection = {
  gates: ["test_suite", "physical_hil"],
  revisionId: REV_2_ID,
  replayKey: "press-1",
};

beforeEach(() => {
  requestReview.mockReset();
  sendReturn.mockReset();
  decide.mockReset();
  queueRun.mockReset();
});

describe("runWorkflow (#2114)", () => {
  /** What the service answers — the action hands it on untouched. */
  const QUEUED = { item: { id: "q-514" }, pullRequest: { id: PR_514_ID, number: 514, fork: false } };

  it("queues the workflow on the PR, named by id, and returns the service's answer", async () => {
    queueRun.mockResolvedValue(QUEUED);

    expect(await runWorkflow(PR_514_ID, "code-review")).toEqual({ ok: true, queued: QUEUED });
    expect(queueRun).toHaveBeenCalledExactlyOnceWith({
      pullRequestId: PR_514_ID,
      workflow: "code-review",
    });
  });

  it.each([
    ["an id that is not a uuid", "514", "code-review"],
    ["a workflow that is not a slug", PR_514_ID, "Code Review"],
    ["an empty workflow", PR_514_ID, ""],
  ])("refuses %s before calling out", async (_what, prId, workflow) => {
    expect(await runWorkflow(prId, workflow)).toEqual(REFUSED);
    expect(queueRun).not.toHaveBeenCalled();
  });

  it.each([
    [422, "workflow_subject_mismatch", "code-review runs on an issue, not on a pull request."],
    [409, "pull_request_not_open", "Pull request #514 is merged."],
    [409, "pull_request_already_queued", "Pull request #514 is already queued."],
    [403, "forbidden", "Your role does not permit this."],
  ])("hands back the service's %i %s as a value, in its words", async (status, code, message) => {
    queueRun.mockRejectedValue(new ApiError(status, code, message));

    expect(await runWorkflow(PR_514_ID, "code-review")).toEqual({
      ok: false,
      status,
      code,
      reason: message,
    });
  });

  it("answers a dropped connection as unreachable", async () => {
    queueRun.mockRejectedValue(new TypeError("fetch failed"));

    expect(await runWorkflow(PR_514_ID, "code-review")).toEqual({
      ok: false,
      status: 502,
      code: ACTION_UNREACHABLE_CODE,
      reason: ACTION_UNREACHABLE,
    });
  });
});

describe("requestHumanReview", () => {
  it("asks for the review and returns the service's answer", async () => {
    const outcome = { review: review(), created: true, humanApproval: null, aggregate: null };
    requestReview.mockResolvedValue(outcome);

    expect(await requestHumanReview(PR_514_ID)).toEqual({ ok: true, outcome });
    expect(requestReview).toHaveBeenCalledExactlyOnceWith(PR_514_ID);
  });

  it("refuses an id that is not a uuid before calling out", async () => {
    for (const id of ["514", "..", `${PR_514_ID}/../x`]) {
      expect(await requestHumanReview(id)).toEqual(REFUSED);
    }
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("hands the service's refusal back in its own words — a viewer's 403 included", async () => {
    requestReview.mockRejectedValue(
      new ApiError(403, "forbidden", "A viewer may not request a review."),
    );

    expect(await requestHumanReview(PR_514_ID)).toEqual({
      ok: false,
      status: 403,
      code: "forbidden",
      reason: "A viewer may not request a review.",
    });
  });

  it("says a dropped connection as unreachable, and rethrows anything else", async () => {
    requestReview.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await requestHumanReview(PR_514_ID)).toEqual({
      ok: false,
      status: 502,
      code: ACTION_UNREACHABLE_CODE,
      reason: ACTION_UNREACHABLE,
    });

    const redirect = new Error("NEXT_REDIRECT");
    requestReview.mockRejectedValueOnce(redirect);
    await expect(requestHumanReview(PR_514_ID)).rejects.toBe(redirect);
  });
});

describe("returnToLoop", () => {
  it("sends the gates, the revision and the replay key, and returns the service's answer", async () => {
    sendReturn.mockResolvedValue(returned());

    expect(await returnToLoop(PR_514_ID, SELECTION)).toEqual({ ok: true, answer: returned() });
    expect(sendReturn).toHaveBeenCalledExactlyOnceWith(PR_514_ID, {
      gates: ["test_suite", "physical_hil"],
      revisionId: REV_2_ID,
      idempotencyKey: "press-1",
    });
  });

  it("sends no key when the press had none", async () => {
    sendReturn.mockResolvedValue(returned());

    await returnToLoop(PR_514_ID, { gates: ["custom:lint"], revisionId: REV_2_ID });

    expect(sendReturn).toHaveBeenCalledExactlyOnceWith(PR_514_ID, {
      gates: ["custom:lint"],
      revisionId: REV_2_ID,
    });
  });

  it("refuses what could not have come from the dialog, before calling out", async () => {
    const forged: unknown[] = [
      { ...SELECTION, gates: [] },
      { ...SELECTION, gates: ["test_suite", "test_suite"] },
      { ...SELECTION, gates: ["not a gate"] },
      { ...SELECTION, gates: ["../../admin"] },
      { ...SELECTION, gates: [7] },
      { ...SELECTION, gates: "test_suite" },
      { ...SELECTION, gates: Array.from({ length: MAX_RETURNED_GATES + 1 }, (_, n) => `custom:g${n}`) },
      { ...SELECTION, revisionId: "2" },
      { ...SELECTION, replayKey: "" },
      { ...SELECTION, replayKey: " padded " },
      { ...SELECTION, replayKey: "k".repeat(MAX_REPLAY_KEY_LENGTH + 1) },
      { ...SELECTION, replayKey: 7 },
      null,
      "selection",
    ];

    for (const selection of forged) {
      expect(await returnToLoop(PR_514_ID, selection as ReturnSelection)).toEqual(REFUSED);
    }
    expect(await returnToLoop("514", SELECTION)).toEqual(REFUSED);
    expect(sendReturn).not.toHaveBeenCalled();
  });

  it("hands back the service's refusal of a gate that is not red, and of a viewer", async () => {
    sendReturn.mockRejectedValueOnce(new ApiError(422, "pr_gate_not_red", "Build is not red."));
    expect(await returnToLoop(PR_514_ID, SELECTION)).toEqual({
      ok: false,
      status: 422,
      code: "pr_gate_not_red",
      reason: "Build is not red.",
    });

    sendReturn.mockRejectedValueOnce(new ApiError(403, "forbidden", "A viewer may not steer."));
    expect(await returnToLoop(PR_514_ID, SELECTION)).toMatchObject({ ok: false, status: 403 });
  });

  it("says a dropped connection as unreachable, and rethrows anything else", async () => {
    sendReturn.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await returnToLoop(PR_514_ID, SELECTION)).toMatchObject({
      ok: false,
      code: ACTION_UNREACHABLE_CODE,
    });

    const redirect = new Error("NEXT_REDIRECT");
    sendReturn.mockRejectedValueOnce(redirect);
    await expect(returnToLoop(PR_514_ID, SELECTION)).rejects.toBe(redirect);
  });
});

describe("decideApproval (#365)", () => {
  /** What the service answers an approval with. */
  const answered = {
    review: review({ state: "approved" }),
    created: false,
    humanApproval: null,
    aggregate: null,
  };

  it("sends an approval without a note, and returns the service's answer", async () => {
    decide.mockResolvedValue(answered);

    expect(await decideApproval(PR_514_ID, { decision: "approve" })).toEqual({
      ok: true,
      outcome: answered,
    });
    expect(decide).toHaveBeenCalledExactlyOnceWith(PR_514_ID, { decision: "approve" });
  });

  it("sends a decline with its note, and an approval's note when it has one", async () => {
    decide.mockResolvedValue(answered);

    await decideApproval(PR_514_ID, { decision: "decline", note: "Overshoot is still 2.4%." });
    await decideApproval(PR_514_ID, { decision: "approve", note: "Checked on the rig." });

    expect(decide.mock.calls).toEqual([
      [PR_514_ID, { decision: "decline", note: "Overshoot is still 2.4%." }],
      [PR_514_ID, { decision: "approve", note: "Checked on the rig." }],
    ]);
  });

  it("refuses what could not have come from the card, before calling out", async () => {
    const bad: unknown[] = [
      null,
      "approve",
      {},
      { decision: "merge" },
      { decision: "decline" },
      { decision: "decline", note: "" },
      { decision: "decline", note: " padded " },
      { decision: "decline", note: 7 },
      { decision: "approve", note: "x".repeat(MAX_APPROVAL_NOTE_LENGTH + 1) },
    ];

    for (const answer of bad) {
      expect(await decideApproval(PR_514_ID, answer as ApprovalAnswer), JSON.stringify(answer)).toEqual(
        REFUSED,
      );
    }
    expect(await decideApproval("514", { decision: "approve" })).toEqual(REFUSED);
    expect(decide).not.toHaveBeenCalled();
  });

  it("takes a note of exactly the longest length", async () => {
    decide.mockResolvedValue(answered);

    const note = "x".repeat(MAX_APPROVAL_NOTE_LENGTH);

    expect(await decideApproval(PR_514_ID, { decision: "decline", note })).toMatchObject({
      ok: true,
    });
  });

  it("hands the service's refusal back in its own words — a viewer's 403 included", async () => {
    decide.mockRejectedValue(new ApiError(403, "forbidden", "Only a contributor may answer."));

    expect(await decideApproval(PR_514_ID, { decision: "approve" })).toEqual({
      ok: false,
      status: 403,
      code: "forbidden",
      reason: "Only a contributor may answer.",
    });
  });

  it("says a dropped connection as unreachable, and rethrows anything else", async () => {
    decide.mockRejectedValueOnce(new TypeError("fetch failed"));

    expect(await decideApproval(PR_514_ID, { decision: "approve" })).toEqual({
      ok: false,
      status: 502,
      code: ACTION_UNREACHABLE_CODE,
      reason: ACTION_UNREACHABLE,
    });

    decide.mockRejectedValueOnce(new Error("NEXT_REDIRECT"));
    await expect(decideApproval(PR_514_ID, { decision: "approve" })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
  });
});
