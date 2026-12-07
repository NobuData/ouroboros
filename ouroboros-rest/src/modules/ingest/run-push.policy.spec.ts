import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { DomainError } from "../errors/error.envelope";
import { RUN_PUSH_ERRORS } from "./run-push.errors";
import {
  RUN_BRANCH_PATTERN,
  pushRefusal,
  verificationBranchOf,
  type LatestGuardrail,
  type PushFacts,
} from "./run-push.policy";

/**
 * The push grant's database refusals (DI.2, #1310), in order — every one decided from rows,
 * none from the network.
 */

const BRANCH = "ouro/run-5eed0051-0000-4000-8000-000000000001-1";

/** Every check judged change-set 3, all passing. */
const EVALUATED: readonly LatestGuardrail[] = [
  { check: "allowed_paths", verdict: "pass", mode: "block", changeSetSeq: 3 },
  { check: "ci_config", verdict: "not_applicable", mode: "block", changeSetSeq: 3 },
  { check: "secrets", verdict: "pass", mode: "warn", changeSetSeq: 3 },
  { check: "review_required", verdict: "pass", mode: "block", changeSetSeq: null },
];

/** A push every rule lets through. */
function facts(overrides: Partial<PushFacts> = {}): PushFacts {
  return {
    branch: BRANCH,
    force: false,
    changeSetSeq: 3,
    runBranch: BRANCH,
    runChangeSetSeq: 3,
    defaultBranch: "main",
    guardrails: EVALUATED,
    githubConfigured: true,
    ...overrides,
  };
}

/** The same verdicts with one check replaced. */
function withCheck(row: LatestGuardrail): LatestGuardrail[] {
  return EVALUATED.map((existing) => (existing.check === row.check ? row : existing));
}

/** The code a refusal carries, or undefined. */
function codeOf(input: PushFacts): string | undefined {
  const refusal = pushRefusal(input);
  return refusal instanceof DomainError ? refusal.code : undefined;
}

describe("the push grant's refusals", () => {
  it("lets through a run branch whose evaluated change-set nothing blocks", () => {
    expect(pushRefusal(facts())).toBeUndefined();
  });

  it.each<[string, Partial<PushFacts>, string]>([
    ["a force push", { force: true }, RUN_PUSH_ERRORS.forcePushRefused],
    [
      "another branch than the run's",
      { branch: "ouro/run-other-1" },
      RUN_PUSH_ERRORS.branchMismatch,
    ],
    ["a run with no branch", { runBranch: null }, RUN_PUSH_ERRORS.branchMismatch],
    [
      "a run branch outside ouro/run-*",
      { branch: "loop/482-fix", runBranch: "loop/482-fix" },
      RUN_PUSH_ERRORS.notARunBranch,
    ],
    [
      "the default branch, even named as the run's",
      { branch: "main", runBranch: "main" },
      RUN_PUSH_ERRORS.notARunBranch,
    ],
    [
      "a default branch that is itself under ouro/run-*",
      { defaultBranch: BRANCH },
      RUN_PUSH_ERRORS.defaultBranch,
    ],
    [
      "a change-set older than the run's latest",
      { changeSetSeq: 2 },
      RUN_PUSH_ERRORS.changesNotEvaluated,
    ],
    [
      "a run that never reported a change-set",
      { changeSetSeq: 0, runChangeSetSeq: 0 },
      RUN_PUSH_ERRORS.changesNotEvaluated,
    ],
    [
      "a check never evaluated",
      { guardrails: EVALUATED.slice(1) },
      RUN_PUSH_ERRORS.changesNotEvaluated,
    ],
    [
      "a check still pending",
      {
        guardrails: withCheck({
          check: "secrets",
          verdict: "pending",
          mode: "warn",
          changeSetSeq: 3,
        }),
      },
      RUN_PUSH_ERRORS.changesNotEvaluated,
    ],
    [
      "a diff check that judged an earlier change-set",
      {
        guardrails: withCheck({
          check: "allowed_paths",
          verdict: "pass",
          mode: "block",
          changeSetSeq: 2,
        }),
      },
      RUN_PUSH_ERRORS.changesNotEvaluated,
    ],
    [
      "a block-mode fail",
      {
        guardrails: withCheck({
          check: "ci_config",
          verdict: "fail",
          mode: "block",
          changeSetSeq: 3,
        }),
      },
      RUN_PUSH_ERRORS.guardrailBlocking,
    ],
    [
      "a workspace with no GitHub token",
      { githubConfigured: false },
      RUN_PUSH_ERRORS.githubNotConfigured,
    ],
  ])("refuses %s", (_name, overrides, code) => {
    expect(codeOf(facts(overrides))).toBe(code);
  });

  it("shows a warn-mode fail and does not refuse for it (#315)", () => {
    const warned = withCheck({ check: "secrets", verdict: "fail", mode: "warn", changeSetSeq: 3 });

    expect(pushRefusal(facts({ guardrails: warned }))).toBeUndefined();
  });

  it("refuses in the documented order: force before everything else", () => {
    expect(
      codeOf(facts({ force: true, branch: "main", runBranch: null, githubConfigured: false })),
    ).toBe(RUN_PUSH_ERRORS.forcePushRefused);
    expect(codeOf(facts({ changeSetSeq: 1, githubConfigured: false }))).toBe(
      RUN_PUSH_ERRORS.changesNotEvaluated,
    );
  });

  it("names every blocking check, in the card's order", () => {
    const refusal = pushRefusal(
      facts({
        guardrails: [
          { check: "allowed_paths", verdict: "fail", mode: "block", changeSetSeq: 3 },
          { check: "ci_config", verdict: "pass", mode: "block", changeSetSeq: 3 },
          { check: "secrets", verdict: "fail", mode: "block", changeSetSeq: 3 },
          { check: "review_required", verdict: "pass", mode: "block", changeSetSeq: null },
        ],
      }),
    );

    expect(refusal?.message).toContain("allowed_paths, secrets guardrail checks block it");
  });

  it("names the branch in every refusal's sentence", () => {
    expect(pushRefusal(facts({ force: true }))?.message).toContain(BRANCH);
    expect(pushRefusal(facts({ githubConfigured: false }))?.message).toContain(BRANCH);
  });
});

/**
 * FQ.1 (#2114): a run about a pull request pushes that pull request's head branch — and nothing
 * else. The branch is the mirror's word, and the run must have been opened on it.
 */
describe("the push grant for a run about a pull request", () => {
  const HEAD = "feature/watchdog";
  const REPOSITORY = "acme-robotics/helios-firmware";

  /** A pull-request run pushing its pull request's head branch — let through. */
  function onPullRequest(overrides: Partial<PushFacts> = {}): PushFacts {
    return facts({
      branch: HEAD,
      runBranch: HEAD,
      subject: "pull_request",
      pullRequest: { headBranch: HEAD, headRepository: REPOSITORY, repository: REPOSITORY },
      ...overrides,
    });
  }

  it("lets through the pull request's own head branch, though it is not ouro/run-*", () => {
    expect(RUN_BRANCH_PATTERN.test(HEAD)).toBe(false);
    expect(pushRefusal(onPullRequest())).toBeUndefined();
  });

  it("compares the head repository without case, as a git host does", () => {
    expect(
      pushRefusal(
        onPullRequest({
          pullRequest: {
            headBranch: HEAD,
            headRepository: "Acme-Robotics/Helios-Firmware",
            repository: REPOSITORY,
          },
        }),
      ),
    ).toBeUndefined();
  });

  it.each<[string, Partial<PushFacts>, string]>([
    ["a force push", { force: true }, RUN_PUSH_ERRORS.forcePushRefused],
    [
      "another branch of the repository",
      { branch: "feature/other" },
      RUN_PUSH_ERRORS.branchMismatch,
    ],
    ["a run branch it did not cut", { branch: BRANCH }, RUN_PUSH_ERRORS.branchMismatch],
    ["the default branch", { branch: "main" }, RUN_PUSH_ERRORS.branchMismatch],
    ["a tag-shaped name", { branch: "v1.2.3" }, RUN_PUSH_ERRORS.branchMismatch],
    [
      "a branch the engine named for the run that the mirror does not hold",
      { branch: "feature/engine-chose", runBranch: "feature/engine-chose" },
      RUN_PUSH_ERRORS.branchMismatch,
    ],
    [
      "a run opened on another branch than the mirror now names",
      { runBranch: "feature/renamed" },
      RUN_PUSH_ERRORS.branchMismatch,
    ],
    ["a run with no branch", { runBranch: null }, RUN_PUSH_ERRORS.branchMismatch],
    ["a run whose mirror row is gone", { pullRequest: null }, RUN_PUSH_ERRORS.branchMismatch],
    [
      "a run whose pull request was never read",
      { pullRequest: undefined },
      RUN_PUSH_ERRORS.branchMismatch,
    ],
    [
      "a pull request from a fork",
      {
        pullRequest: {
          headBranch: HEAD,
          headRepository: "a-contributor/helios-firmware",
          repository: REPOSITORY,
        },
      },
      RUN_PUSH_ERRORS.forkPullRequest,
    ],
    [
      "a pull request whose head repository the mirror cannot name",
      { pullRequest: { headBranch: HEAD, headRepository: null, repository: REPOSITORY } },
      RUN_PUSH_ERRORS.forkPullRequest,
    ],
    [
      "a pull request whose head branch is the default branch",
      {
        branch: "main",
        runBranch: "main",
        pullRequest: { headBranch: "main", headRepository: REPOSITORY, repository: REPOSITORY },
      },
      RUN_PUSH_ERRORS.defaultBranch,
    ],
    ["changes no guardrail has judged", { changeSetSeq: 4 }, RUN_PUSH_ERRORS.changesNotEvaluated],
    [
      "a workspace with no GitHub token",
      { githubConfigured: false },
      RUN_PUSH_ERRORS.githubNotConfigured,
    ],
  ])("refuses %s", (_what, overrides, code) => {
    expect(codeOf(onPullRequest(overrides))).toBe(code);
  });

  it("says which fork, and that the pull request is read-only", () => {
    const refusal = pushRefusal(
      onPullRequest({
        pullRequest: {
          headBranch: HEAD,
          headRepository: "a-contributor/helios-firmware",
          repository: REPOSITORY,
        },
      }),
    );

    expect(refusal?.message).toContain("a-contributor/helios-firmware");
    expect(refusal?.message).toContain("read-only");
    expect(refusal?.message).toContain(HEAD);
  });

  /**
   * FQ.3 (#2116): *"the run does not push a red branch."* A fix run builds on a branch of its
   * own and pushes the pull request's branch once, after its gate is green.
   */
  describe("the run's own verification branch", () => {
    const RUN_ID = "5eed0009-0000-4000-8000-000000000482";
    const OWN = verificationBranchOf(RUN_ID, 514);
    const pull = { headBranch: HEAD, headRepository: REPOSITORY, repository: REPOSITORY };

    it("is named like any run branch, after the run and the pull request", () => {
      expect(OWN).toBe(`ouro/run-${RUN_ID}-514`);
      expect(RUN_BRANCH_PATTERN.test(OWN)).toBe(true);
    });

    it("is let through beside the pull request's head branch", () => {
      expect(pushRefusal(onPullRequest({ branch: OWN, verificationBranch: OWN }))).toBeUndefined();
      expect(pushRefusal(onPullRequest({ verificationBranch: OWN }))).toBeUndefined();
    });

    it.each([
      ["another run's branch", "ouro/run-5eed0009-0000-4000-8000-000000000999-514"],
      ["any other branch", "feature/other"],
      ["the default branch", "main"],
    ])("does not let through %s", (_what, branch) => {
      expect(codeOf(onPullRequest({ branch, verificationBranch: OWN }))).toBe(
        RUN_PUSH_ERRORS.branchMismatch,
      );
    });

    it("is not granted to a run that was not given one", () => {
      expect(codeOf(onPullRequest({ branch: OWN }))).toBe(RUN_PUSH_ERRORS.branchMismatch);
    });

    it("is not granted once the pull request is no longer mirrored", () => {
      expect(
        codeOf(onPullRequest({ branch: OWN, verificationBranch: OWN, pullRequest: null })),
      ).toBe(RUN_PUSH_ERRORS.branchMismatch);
    });

    it("is refused for a fork, whose pull request could never receive what was built", () => {
      expect(
        codeOf(
          onPullRequest({
            branch: OWN,
            verificationBranch: OWN,
            pullRequest: { ...pull, headRepository: "a-contributor/helios-firmware" },
          }),
        ),
      ).toBe(RUN_PUSH_ERRORS.forkPullRequest);
    });

    it("is held back by dry-run exactly as the head branch is", () => {
      const asked = { branch: OWN, verificationBranch: OWN, dryRun: true };

      expect(codeOf(onPullRequest({ ...asked, pullRequest: { ...pull, draft: false } }))).toBe(
        RUN_PUSH_ERRORS.dryRunPush,
      );
      expect(
        pushRefusal(onPullRequest({ ...asked, pullRequest: { ...pull, draft: true } })),
      ).toBeUndefined();
    });

    it("is not lent to an issue run", () => {
      expect(codeOf(facts({ branch: OWN, verificationBranch: OWN }))).toBe(
        RUN_PUSH_ERRORS.branchMismatch,
      );
    });

    it("is still held to the guardrails", () => {
      expect(codeOf(onPullRequest({ branch: OWN, verificationBranch: OWN, guardrails: [] }))).toBe(
        RUN_PUSH_ERRORS.changesNotEvaluated,
      );
    });
  });

  /**
   * FQ.3 (#2116): *"under dry-run policy the branch is pushed only when policy allows a draft
   * push."* Dry-run lets a loop write to the host only as a draft.
   */
  describe("under dry-run", () => {
    const pull = { headBranch: HEAD, headRepository: REPOSITORY, repository: REPOSITORY };

    it("lets a push through to a draft pull request", () => {
      expect(
        pushRefusal(onPullRequest({ dryRun: true, pullRequest: { ...pull, draft: true } })),
      ).toBeUndefined();
    });

    it.each([
      ["one that is ready for review", { ...pull, draft: false }],
      ["one the mirror does not call a draft", pull],
    ])("holds back a push to %s", (_what, pullRequest) => {
      const refusal = pushRefusal(onPullRequest({ dryRun: true, pullRequest }));

      expect(refusal?.code).toBe(RUN_PUSH_ERRORS.dryRunPush);
      expect(refusal?.message).toContain("dry-run");
      expect(refusal?.message).toContain(HEAD);
    });

    it("does not hold back anything outside dry-run, draft or not", () => {
      expect(
        pushRefusal(onPullRequest({ dryRun: false, pullRequest: { ...pull, draft: false } })),
      ).toBeUndefined();
      expect(
        pushRefusal(onPullRequest({ pullRequest: { ...pull, draft: false } })),
      ).toBeUndefined();
    });

    it("still refuses a fork first: a draft from a fork is read-only all the same", () => {
      expect(
        codeOf(
          onPullRequest({
            dryRun: true,
            pullRequest: { ...pull, headRepository: "a-contributor/helios-firmware", draft: true },
          }),
        ),
      ).toBe(RUN_PUSH_ERRORS.forkPullRequest);
    });

    it("is not asked of an issue run, whose own draft dry-run already forces", () => {
      expect(pushRefusal(facts({ dryRun: true }))).toBeUndefined();
    });
  });

  it("does not lend an issue run the pull request's branch", () => {
    // The same facts with the subject left an issue: the pattern is back in force.
    expect(codeOf(onPullRequest({ subject: "issue" }))).toBe(RUN_PUSH_ERRORS.notARunBranch);
    expect(codeOf(onPullRequest({ subject: undefined }))).toBe(RUN_PUSH_ERRORS.notARunBranch);
  });
});

describe("what a run branch is", () => {
  it.each([BRANCH, "ouro/run-1-482", "ouro/run-abc_DEF-1"])("accepts %s", (branch) => {
    expect(RUN_BRANCH_PATTERN.test(branch)).toBe(true);
  });

  it.each([
    "main",
    "ouro/run-",
    "ouro/run-x/y",
    "refs/heads/ouro/run-1",
    "ouro/runner-1",
    "+ouro/run-1",
  ])("refuses %s", (branch) => {
    expect(RUN_BRANCH_PATTERN.test(branch)).toBe(false);
  });
});

describe("the published contract", () => {
  it("names every push refusal in the internal document's push route", () => {
    const document = readFileSync(resolve(__dirname, "../../../openapi.internal.yaml"), "utf8");
    const push = document.slice(
      document.indexOf("  /internal/runs/{id}/push:"),
      document.indexOf("  /internal/runs/{id}/push/result:"),
    );

    for (const code of Object.values(RUN_PUSH_ERRORS)) {
      expect(push).toContain(code);
    }
  });
});
