/**
 * Whether a run's branch may be pushed — the push grant's refusals, as one pure function (DI.2,
 * [#1310](https://github.com/NobuData/ouroboros/issues/1310)).
 *
 * Pure so that every refusal is table-tested without a database, and so the order is a fact of
 * one function rather than of a service's control flow. Everything here is decided from rows the
 * control plane already holds; **nothing here opens the credential or calls GitHub**. The one
 * refusal that needs the network — a protected branch — is the service's, and it runs only after
 * this function has let the request through.
 *
 * ```
 * 1  force_push_refused     the request asked for force
 * 2  branch_mismatch        branch ≠ the run's one branch (below)
 * 3  not_a_run_branch       an issue run's branch is not ouro/run-…
 *    fork_pull_request      a pull-request run's pull request comes from a fork
 *    dry_run_push           the repository is in dry-run and the pull request is not a draft
 * 4  default_branch         branch = github_repos.default_branch
 * 5  changes_not_evaluated  the change-set is not the run's latest, or a check is missing or pending
 * 6  guardrail_blocking     a latest check failed in block mode
 * 7  github_not_configured  the workspace has no GitHub token
 * ```
 *
 * **A run has exactly one branch it may push, and which one depends on its subject** (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)). A run about an issue pushes the
 * branch it cut — `runs.branch_name`, which must be `ouro/run-…`. A run about a pull request
 * pushes that pull request's head branch, **read from the mirror row the run links**, never from
 * `runs.branch_name` alone: the pattern cannot vouch for a branch a person named, so the mirror
 * has to. Such a run whose mirror row is gone has no branch at all, and a pull request from a
 * fork has one it may not write to. Force and every other ref stay refused for both.
 *
 * **A run about a pull request has one more branch: its own** (FQ.3,
 * [#2116](https://github.com/NobuData/ouroboros/issues/2116)). The farm builds what the host
 * holds, and a commit pushed to a pull request's head branch to be built would put unverified code
 * on that pull request. So such a run may also push {@link verificationBranchOf} — an `ouro/run-…`
 * branch named after the run itself, which no other run is granted — build there, and push the
 * pull request's branch once, with the commits that passed. It is refused for a fork and held back
 * by dry-run exactly as the head branch is: a branch built for a pull request that cannot receive
 * it is a write with no purpose.
 *
 * **"Evaluated" means every check has judged this change-set.** The guardrail service (#305)
 * writes all four checks together on each non-empty change-set report, stamping the three
 * diff checks with the report's `change_set_seq`; `review_required` judges the policy, not the
 * diff, and carries no number. So a change-set is evaluated when the latest row of each of the
 * four exists, the three diff checks carry this change-set's number, and none is `pending`. A
 * `warn`-mode fail is shown and does not refuse (#315, AR.1 decision 1).
 */

import type { DomainError } from "../errors/error.envelope";
import type { GuardrailCheck, GuardrailMode, GuardrailVerdict, RunSubjectType } from "../db/schema";
import { GUARDRAIL_CHECKS } from "../db/schema";
import {
  branchMismatch,
  changesNotEvaluated,
  defaultBranch,
  dryRunPush,
  forcePushRefused,
  forkPullRequest,
  githubNotConfigured,
  guardrailBlocking,
  notARunBranch,
} from "./run-push.errors";
import { isForkPullRequest } from "./run-subject";

/** The only branches Ouroboros pushes: `ouro/run-<run id>-<issue>` and its kin. */
export const RUN_BRANCH_PATTERN = /^ouro\/run-[A-Za-z0-9_-]+$/;

/** The one check that judges the policy rather than the diff, and so carries no change-set. */
const POLICY_CHECK: GuardrailCheck = "review_required";

/** One latest guardrail verdict, as `v_run_guardrails_latest` holds it. */
export interface LatestGuardrail {
  readonly check: GuardrailCheck;
  readonly verdict: GuardrailVerdict;
  readonly mode: GuardrailMode;
  /** The change-set the verdict judged; null for `review_required`. */
  readonly changeSetSeq: number | null;
}

/**
 * The branch a run about a pull request builds on before anything reaches that pull request
 * (#2116) — the name an issue run's branch has (`run-execution.repository.ts`), so one pattern
 * covers both.
 *
 * @param runId - `runs.id`.
 * @param number - The pull request's number — `runs.issue_number` for such a run.
 * @returns `ouro/run-<run id>-<number>`.
 */
export function verificationBranchOf(runId: string, number: number): string {
  return `ouro/run-${runId}-${String(number)}`;
}

/** The pull request a run is about, as the push grant reads it (#2114). */
export interface PushPullRequest {
  /** `pull_requests.head_branch` — the one branch such a run may push. */
  readonly headBranch: string;
  /** `pull_requests.head_repository` — `owner/name`, or null when the mirror does not say. */
  readonly headRepository: string | null;
  /** The repository the pull request targets — the run's own — as `owner/name`. */
  readonly repository: string;
  /** `pull_requests.draft` — whether the host holds it as a draft. Absent reads as not one. */
  readonly draft?: boolean;
}

/** Everything the refusals are decided from. */
export interface PushFacts {
  /** The branch the engine asked to push. */
  readonly branch: string;
  /** Whether the request asked for a force push. */
  readonly force: boolean;
  /** The change-set the engine says it is publishing. */
  readonly changeSetSeq: number;
  /** `runs.branch_name`. */
  readonly runBranch: string | null;
  /**
   * What the run is about — `runs.subject_type`. Absent means an issue, which is every run
   * before #2114.
   */
  readonly subject?: RunSubjectType;
  /**
   * The pull request a `pull_request` run links, or null when it links none (its mirror row was
   * deleted). Not read for an issue run.
   */
  readonly pullRequest?: PushPullRequest | null;
  /**
   * The run's own verification branch (#2116) — {@link verificationBranchOf}. Read only for a
   * pull-request run; absent, such a run has its pull request's head branch and no other.
   */
  readonly verificationBranch?: string;
  /**
   * Whether the run's repository is in dry-run now (#2116). Read only for a pull-request run:
   * under it such a run may push to a **draft** pull request and to no other. Absent reads as not
   * in dry-run, which is what an issue run — whose own draft dry-run already forces — passes.
   */
  readonly dryRun?: boolean;
  /** `runs.change_set_seq` — the run's latest reported change-set. */
  readonly runChangeSetSeq: number;
  /** `github_repos.default_branch`, when known. */
  readonly defaultBranch: string | null;
  /** The run's latest verdict per check. */
  readonly guardrails: readonly LatestGuardrail[];
  /** Whether the workspace holds a GitHub token — asked, never opened. */
  readonly githubConfigured: boolean;
}

/**
 * The first refusal that applies, in the order above.
 *
 * @param facts - The request and the rows it is judged against.
 * @returns The error to throw, or `undefined` when nothing here refuses the push.
 */
export function pushRefusal(facts: PushFacts): DomainError | undefined {
  const { branch } = facts;

  if (facts.force) {
    return forcePushRefused(branch);
  }

  if (facts.subject === "pull_request") {
    const pullRequest = facts.pullRequest ?? null;
    // Both must agree: the mirror says which branch, and the run was opened on that branch.
    const allowed =
      pullRequest !== null && pullRequest.headBranch === facts.runBranch
        ? pullRequest.headBranch
        : null;

    // Its own verification branch, when the request names exactly that and the pull request
    // is still mirrored; the pattern must hold as it does for any run branch.
    const verifying =
      pullRequest !== null &&
      facts.verificationBranch !== undefined &&
      branch === facts.verificationBranch &&
      RUN_BRANCH_PATTERN.test(branch);

    if (pullRequest === null || allowed === null || (branch !== allowed && !verifying)) {
      return branchMismatch(branch, allowed);
    }

    if (isForkPullRequest(pullRequest.headRepository, pullRequest.repository)) {
      return forkPullRequest(branch, pullRequest.headRepository);
    }

    if (facts.dryRun === true && pullRequest.draft !== true) {
      return dryRunPush(branch);
    }
  } else {
    if (facts.runBranch === null || branch !== facts.runBranch) {
      return branchMismatch(branch, facts.runBranch);
    }

    if (!RUN_BRANCH_PATTERN.test(branch)) {
      return notARunBranch(branch);
    }
  }

  if (facts.defaultBranch !== null && branch === facts.defaultBranch) {
    return defaultBranch(branch);
  }

  if (!evaluated(facts)) {
    return changesNotEvaluated(branch, facts.changeSetSeq, facts.runChangeSetSeq);
  }

  const blocking = GUARDRAIL_CHECKS.filter((check) =>
    facts.guardrails.some(
      (row) => row.check === check && row.verdict === "fail" && row.mode === "block",
    ),
  );

  if (blocking.length > 0) {
    return guardrailBlocking(branch, blocking);
  }

  if (!facts.githubConfigured) {
    return githubNotConfigured(branch);
  }

  return undefined;
}

/**
 * Whether every check has judged the change-set the push would publish.
 *
 * @param facts - The request and the verdicts.
 * @returns True when the change-set is the run's latest, at least one has been reported, and
 *   every check's latest verdict is present, settled and — for a diff check — about it.
 */
function evaluated(facts: PushFacts): boolean {
  if (facts.changeSetSeq < 1 || facts.changeSetSeq !== facts.runChangeSetSeq) {
    return false;
  }

  return GUARDRAIL_CHECKS.every((check) => {
    const row = facts.guardrails.find((candidate) => candidate.check === check);

    if (row === undefined || row.verdict === "pending") {
      return false;
    }

    return check === POLICY_CHECK || row.changeSetSeq === facts.changeSetSeq;
  });
}
