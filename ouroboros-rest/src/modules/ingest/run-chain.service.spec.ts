import { Logger } from "@nestjs/common";

import type { Run } from "../db/schema";
import { ConflictError, InvalidRequestError } from "../errors/error.envelope";
import { TicketSourceError } from "../ticket-sources/ticket-source.errors";
import { MAX_FIX_ROUNDS } from "./fix-round-limit.emitter";
import { RunChainService } from "./run-chain.service";

/**
 * Chained workflows (FQ.2, [#2115](https://github.com/NobuData/ouroboros/issues/2115)): the
 * acceptance criterion *"an `implement` run that opens a pull request is followed by a
 * `code-review` run with no human action, and a review with findings is followed by a `fix-code`
 * run."*
 *
 * A terminal's `options.chain` is read from the version a run is pinned to; it queues through the
 * same service a person's *Run workflow* uses, confirmed on behalf of the run's starter; and
 * whatever a chain does — or cannot do — is said on the originating run's transcript and never
 * thrown.
 *
 * And FQ.3's ([#2116](https://github.com/NobuData/ouroboros/issues/2116)): *"a `code-review` run
 * that posts findings is followed by a `fix-code` run on the same pull request with no human
 * action; a clean review is not"*, and *"the round limit stops a fourth automatic round and raises
 * a decision."*
 */

const ORG = "org-acme";
const RUN = "5eed0009-0000-4000-8000-000000000482";
const OPENED = "5eed003a-0000-4000-8000-000000000514";
const REVIEWED = "5eed003a-0000-4000-8000-000000000007";

/** One terminal node. */
function term(id: string, action: string, options: Record<string, unknown> = {}) {
  return { id, type: "term", config: { action, options } };
}

/** An `implement` document: its terminal opens a draft PR and chains `code-review`. */
const IMPLEMENT = {
  nodes: [
    { id: "implement", type: "llm", config: {} },
    term("open-pr", "open_pr_automerge", {
      merge_method: "squash",
      delete_branch: true,
      chain: "code-review",
    }),
    term("give-up", "back_to_queue"),
  ],
};

/** A `code-review` document: its terminal posts the review and chains `fix-code`. */
const CODE_REVIEW = { nodes: [term("publish", "post_review", { chain: "fix-code" })] };

/** A `fix-code` document: its terminal pushes the fixes and chains `code-review` again. */
const FIX_CODE = { nodes: [term("publish", "push_fixes", { chain: "code-review" })] };

/** A run pinned to version 3 of its workflow, started by a person. */
function run(overrides: Partial<Run> = {}): Run {
  return {
    id: RUN,
    organization_id: ORG,
    workflow_tag: "implement",
    workflow_version_pin: 3,
    started_by: "user-mara",
    pull_request_id: null,
    ...overrides,
  } as Run;
}

/** A review run: about a pull request, pinned to `code-review`. */
const reviewRun = run({ workflow_tag: "code-review", pull_request_id: REVIEWED });

/**
 * The service over stand-ins.
 *
 * @param options - The pinned document, the pull request the run opened, and what the queue
 *   write does.
 * @returns The service and its stand-ins.
 */
function rig(
  options: {
    definition?: unknown;
    opened?: { id: string; number: number; url: string } | undefined;
    queue?: jest.Mock;
    /** How many runs the chained workflow has already had on the pull request. */
    rounds?: number;
  } = {},
) {
  const runs = {
    transaction: jest.fn((work: (trx: unknown) => Promise<unknown>) => work("trx")),
    pinnedDefinition: jest
      .fn()
      .mockResolvedValue(
        "definition" in options && options.definition === undefined
          ? undefined
          : { definition: options.definition ?? IMPLEMENT },
      ),
    lockRun: jest.fn().mockResolvedValue(run()),
  };
  const execution = {
    appendSystemEvent: jest.fn().mockResolvedValue(undefined),
    pullRequestRuns: jest.fn().mockResolvedValue(options.rounds ?? 0),
  };
  const roundLimit = { reached: jest.fn().mockResolvedValue({ outcome: "filed" }) };
  const pullRequests = {
    linked: jest
      .fn()
      .mockResolvedValue(
        "opened" in options ? options.opened : { id: OPENED, number: 514, url: "https://x/514" },
      ),
  };
  const pullRequestRuns = {
    queuePullRequest:
      options.queue ??
      jest.fn().mockResolvedValue({
        item: { id: "queue-item-9" },
        pullRequest: { id: OPENED, number: 514, fork: false },
      }),
  };

  return {
    service: new RunChainService(
      runs as never,
      execution as never,
      pullRequests as never,
      pullRequestRuns as never,
      roundLimit as never,
    ),
    roundLimit,
    runs,
    execution,
    pullRequests,
    pullRequestRuns,
  };
}

/** A finish at a terminal, with no findings. */
const AT_OPEN_PR = { stageKey: "open-pr", findings: undefined };

describe("a terminal's chain", () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  });

  describe("a terminal that opens a pull request — implement, then code-review", () => {
    it("queues the named workflow on the pull request the run opened, on behalf of its starter", async () => {
      const { service, pullRequestRuns, runs, pullRequests } = rig();

      await expect(service.finished(run(), AT_OPEN_PR)).resolves.toEqual({
        kind: "queued",
        workflow: "code-review",
        queueItemId: "queue-item-9",
      });

      expect(runs.pinnedDefinition).toHaveBeenCalledWith("trx", ORG, "implement", 3);
      expect(pullRequests.linked).toHaveBeenCalledWith("trx", expect.objectContaining({ id: RUN }));
      expect(pullRequestRuns.queuePullRequest).toHaveBeenCalledTimes(1);
      expect(pullRequestRuns.queuePullRequest).toHaveBeenCalledWith(
        ORG,
        { pullRequestId: OPENED, workflow: "code-review" },
        { onBehalfOf: "user-mara" },
      );
    });

    it("says on the run's transcript that it queued the next workflow", async () => {
      const { service, execution } = rig();

      await service.finished(run(), AT_OPEN_PR);

      expect(execution.appendSystemEvent).toHaveBeenCalledWith(
        "trx",
        RUN,
        "Queued `code-review` on this run's pull request: it opened pull request #514.",
        { chain: { terminal: "open-pr", workflow: "code-review", outcome: "queued" } },
      );
    });

    it("chains from a needs_review terminal the same way", async () => {
      const { service, pullRequestRuns } = rig({
        definition: { nodes: [term("ask", "needs_review", { chain: "code-review" })] },
      });

      await expect(
        service.finished(run(), { stageKey: "ask", findings: undefined }),
      ).resolves.toMatchObject({ kind: "queued", workflow: "code-review" });
      expect(pullRequestRuns.queuePullRequest).toHaveBeenCalledTimes(1);
    });

    it("hands the queue no person when nobody started the run, so nobody is confirmed for it", async () => {
      const { service, pullRequestRuns } = rig();

      await service.finished(run({ started_by: null }), AT_OPEN_PR);

      expect(pullRequestRuns.queuePullRequest).toHaveBeenCalledWith(
        ORG,
        { pullRequestId: OPENED, workflow: "code-review" },
        { onBehalfOf: null },
      );
    });

    it("queues nothing when the run opened no pull request — one it was started on is not its own", async () => {
      const { service, pullRequestRuns, execution } = rig({ opened: undefined });

      await expect(
        service.finished(run({ pull_request_id: REVIEWED }), AT_OPEN_PR),
      ).resolves.toEqual({ kind: "off" });
      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
      expect(execution.appendSystemEvent).not.toHaveBeenCalled();
    });
  });

  describe("post_review — code-review, then fix-code", () => {
    it.each([[{ critical: 1, suggestion: 0, nit: 0 }], [{ critical: 0, suggestion: 2, nit: 5 }]])(
      "queues fix-code on the reviewed pull request for %j",
      async (findings) => {
        const { service, pullRequestRuns, pullRequests } = rig({ definition: CODE_REVIEW });

        await expect(
          service.finished(reviewRun, { stageKey: "publish", findings }),
        ).resolves.toMatchObject({ kind: "queued", workflow: "fix-code" });
        expect(pullRequestRuns.queuePullRequest).toHaveBeenCalledWith(
          ORG,
          { pullRequestId: REVIEWED, workflow: "fix-code" },
          { onBehalfOf: "user-mara" },
        );
        expect(pullRequests.linked).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["a clean review", { critical: 0, suggestion: 0, nit: 0 }],
      ["nits only", { critical: 0, suggestion: 0, nit: 4 }],
      ["a finish that carried no findings", undefined],
    ])("queues nothing for %s", async (_what, findings) => {
      const { service, pullRequestRuns, execution } = rig({ definition: CODE_REVIEW });

      await expect(service.finished(reviewRun, { stageKey: "publish", findings })).resolves.toEqual(
        { kind: "off" },
      );
      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
      expect(execution.appendSystemEvent).not.toHaveBeenCalled();
    });

    it("queues nothing for a run that is about no pull request", async () => {
      const { service, pullRequestRuns } = rig({ definition: CODE_REVIEW });

      await expect(
        service.finished(run({ pull_request_id: null }), {
          stageKey: "publish",
          findings: { critical: 2, suggestion: 0, nit: 0 },
        }),
      ).resolves.toEqual({ kind: "off" });
      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
    });

    it("names the counts on the transcript", async () => {
      const { service, execution } = rig({ definition: CODE_REVIEW });

      await service.finished(reviewRun, {
        stageKey: "publish",
        findings: { critical: 1, suggestion: 2, nit: 0 },
      });

      expect(execution.appendSystemEvent).toHaveBeenCalledWith(
        "trx",
        RUN,
        "Queued `fix-code` on this run's pull request: the review found 1 critical, 2 suggestions, 0 nits.",
        { chain: { terminal: "publish", workflow: "fix-code", outcome: "queued" } },
      );
    });
  });

  describe("the round limit — code-review and fix-code cannot go round for ever", () => {
    const FOUND = { critical: 1, suggestion: 2, nit: 0 };

    it("is three fix rounds with no person in between", () => {
      expect(MAX_FIX_ROUNDS).toBe(3);
    });

    it.each([[0], [1], [2]])(
      "queues another round when fix-code has run %d times on the pull request",
      async (rounds) => {
        const { service, execution, roundLimit } = rig({ definition: CODE_REVIEW, rounds });

        await expect(
          service.finished(reviewRun, { stageKey: "publish", findings: FOUND }),
        ).resolves.toMatchObject({ kind: "queued", workflow: "fix-code" });
        expect(execution.pullRequestRuns).toHaveBeenCalledWith("trx", ORG, REVIEWED, "fix-code");
        expect(roundLimit.reached).not.toHaveBeenCalled();
      },
    );

    it("stops a fourth automatic round: nothing is queued and a decision is raised", async () => {
      const { service, pullRequestRuns, roundLimit, execution } = rig({
        definition: CODE_REVIEW,
        rounds: 3,
      });

      await expect(
        service.finished(reviewRun, { stageKey: "publish", findings: FOUND }),
      ).resolves.toEqual({ kind: "limited", workflow: "fix-code", rounds: 3 });

      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
      expect(roundLimit.reached).toHaveBeenCalledTimes(1);
      expect(roundLimit.reached).toHaveBeenCalledWith({
        organizationId: ORG,
        pullRequestId: REVIEWED,
        runId: RUN,
        workflow: "fix-code",
        rounds: 3,
        findings: "1 critical, 2 suggestions, 0 nits",
      });
      expect(execution.appendSystemEvent).toHaveBeenCalledWith(
        "trx",
        RUN,
        "`fix-code` was not queued on this run's pull request: it has already run 3 times " +
          "there, and the limit is 3 fix rounds with no person in between. A decision was raised.",
        {
          chain: {
            terminal: "publish",
            workflow: "fix-code",
            outcome: "limited",
            rounds: 3,
            limit: 3,
          },
        },
      );
    });

    it("keeps stopping past the limit — a round a person ran by hand does not reset it", async () => {
      const { service, pullRequestRuns } = rig({ definition: CODE_REVIEW, rounds: 5 });

      await expect(
        service.finished(reviewRun, { stageKey: "publish", findings: FOUND }),
      ).resolves.toMatchObject({ kind: "limited", rounds: 5 });
      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
    });

    it("counts nothing and raises nothing for a clean review at the limit", async () => {
      const { service, execution, roundLimit } = rig({ definition: CODE_REVIEW, rounds: 3 });

      await expect(
        service.finished(reviewRun, {
          stageKey: "publish",
          findings: { critical: 0, suggestion: 0, nit: 2 },
        }),
      ).resolves.toEqual({ kind: "off" });
      expect(execution.pullRequestRuns).not.toHaveBeenCalled();
      expect(roundLimit.reached).not.toHaveBeenCalled();
    });

    it("never throws when the decision cannot be raised", async () => {
      const { service, roundLimit } = rig({ definition: CODE_REVIEW, rounds: 3 });

      roundLimit.reached.mockRejectedValue(new Error("decision_emission_invalid"));

      await expect(
        service.finished(reviewRun, { stageKey: "publish", findings: FOUND }),
      ).resolves.toEqual({ kind: "off" });
    });
  });

  describe("push_fixes — fix-code, then code-review on the new head", () => {
    const fixRun = run({ workflow_tag: "fix-code", pull_request_id: REVIEWED });

    it("queues code-review on the pull request the run pushed to", async () => {
      const { service, pullRequestRuns, execution, pullRequests } = rig({ definition: FIX_CODE });

      await expect(
        service.finished(fixRun, { stageKey: "publish", findings: undefined, pushed: true }),
      ).resolves.toMatchObject({ kind: "queued", workflow: "code-review" });
      expect(pullRequestRuns.queuePullRequest).toHaveBeenCalledWith(
        ORG,
        { pullRequestId: REVIEWED, workflow: "code-review" },
        { onBehalfOf: "user-mara" },
      );
      expect(pullRequests.linked).not.toHaveBeenCalled();
      expect(execution.appendSystemEvent).toHaveBeenCalledWith(
        "trx",
        RUN,
        "Queued `code-review` on this run's pull request: it pushed fixes to the branch.",
        { chain: { terminal: "publish", workflow: "code-review", outcome: "queued" } },
      );
    });

    it.each([
      ["pushed nothing", false],
      ["did not say whether it pushed", undefined],
    ])(
      "queues nothing for a run that %s — there is no new head to review",
      async (_what, pushed) => {
        const { service, pullRequestRuns } = rig({ definition: FIX_CODE });

        await expect(
          service.finished(fixRun, { stageKey: "publish", findings: undefined, pushed }),
        ).resolves.toEqual({ kind: "off" });
        expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
      },
    );

    it("is not held to the round limit: the review after the last round still runs", async () => {
      const { service, execution, roundLimit } = rig({ definition: FIX_CODE, rounds: 9 });

      await expect(
        service.finished(fixRun, { stageKey: "publish", findings: undefined, pushed: true }),
      ).resolves.toMatchObject({ kind: "queued" });
      expect(execution.pullRequestRuns).not.toHaveBeenCalled();
      expect(roundLimit.reached).not.toHaveBeenCalled();
    });

    it("queues nothing for a run that is about no pull request", async () => {
      const { service, pullRequestRuns } = rig({ definition: FIX_CODE });

      await expect(
        service.finished(run({ pull_request_id: null }), {
          stageKey: "publish",
          findings: undefined,
          pushed: true,
        }),
      ).resolves.toEqual({ kind: "off" });
      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
    });
  });

  describe("a terminal with no chain to follow", () => {
    it.each([
      ["a terminal that names none", { nodes: [term("open-pr", "needs_review")] }],
      [
        "back_to_queue, whatever it carries",
        { nodes: [term("open-pr", "back_to_queue", { chain: "x" })] },
      ],
      [
        "a chain that is not a slug",
        { nodes: [term("open-pr", "needs_review", { chain: "Code Review" })] },
      ],
      ["a stage that is not a terminal", { nodes: [{ id: "open-pr", type: "llm", config: {} }] }],
      [
        "a terminal the document does not have",
        { nodes: [term("elsewhere", "needs_review", { chain: "x" })] },
      ],
      ["a document with no nodes", {}],
      ["a version that is gone", undefined],
    ])("does nothing for %s", async (_what, definition) => {
      const { service, pullRequestRuns, execution } = rig({ definition });

      await expect(service.finished(run(), AT_OPEN_PR)).resolves.toEqual({ kind: "off" });
      expect(pullRequestRuns.queuePullRequest).not.toHaveBeenCalled();
      expect(execution.appendSystemEvent).not.toHaveBeenCalled();
    });

    it.each([
      ["no pinned version", run({ workflow_version_pin: null }), AT_OPEN_PR],
      ["a finish that names no stage", run(), { stageKey: undefined, findings: undefined }],
    ])("reads nothing for a run with %s", async (_what, row, finish) => {
      const { service, runs } = rig();

      await expect(service.finished(row, finish)).resolves.toEqual({ kind: "off" });
      expect(runs.pinnedDefinition).not.toHaveBeenCalled();
    });
  });

  describe("a chain that cannot be followed", () => {
    it.each([
      [
        "the workflow is not one of the workspace's",
        new InvalidRequestError(
          "queue_workflow_unknown",
          "`code-review` is not a workflow of this workspace.",
        ),
        "`code-review` is not a workflow of this workspace.",
      ],
      [
        "the pull request already has an item waiting",
        new ConflictError("pull_request_already_queued", "Pull request #514 is already queued."),
        "Pull request #514 is already queued.",
      ],
      [
        "the host could not be read",
        new TicketSourceError("rate_limit", "API rate limit exceeded"),
        "the pull request could not be read from its host (rate_limit).",
      ],
    ])("is skipped with the reason on the transcript when %s", async (_what, error, reason) => {
      const { service, execution } = rig({ queue: jest.fn().mockRejectedValue(error) });

      await expect(service.finished(run(), AT_OPEN_PR)).resolves.toEqual({
        kind: "skipped",
        workflow: "code-review",
        reason,
      });
      expect(execution.appendSystemEvent).toHaveBeenCalledWith(
        "trx",
        RUN,
        `\`code-review\` was not queued on this run's pull request: ${reason}`,
        { chain: { terminal: "open-pr", workflow: "code-review", outcome: "skipped" } },
      );
    });

    it("never throws: an unexpected failure is logged and the caller carries on", async () => {
      const { service } = rig({ queue: jest.fn().mockRejectedValue(new Error("socket hang up")) });

      await expect(service.finished(run(), AT_OPEN_PR)).resolves.toEqual({ kind: "off" });
      expect(Logger.prototype.error).toHaveBeenCalled();
    });

    it("never throws when the transcript line cannot be written either", async () => {
      const { service, execution } = rig();

      execution.appendSystemEvent.mockRejectedValue(new Error("deadlock detected"));

      await expect(service.finished(run(), AT_OPEN_PR)).resolves.toEqual({ kind: "off" });
    });
  });
});
