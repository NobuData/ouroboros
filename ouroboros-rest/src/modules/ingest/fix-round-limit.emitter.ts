/**
 * The Needs-You card for a pull request that reached its fix-round limit — FQ.3
 * ([#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * `code-review` queues `fix-code` when it finds something, and `fix-code` queues `code-review` on
 * what it pushed. {@link MAX_FIX_ROUNDS} is what stops the two from going round for ever: when a
 * review would start one round more than that, `RunChainService` queues nothing and calls
 * {@link FixRoundLimitEmitter.reached} instead.
 *
 * ```
 * kind   fix_round_limit (V162)        severity  warn
 * key    plane pr.rounds · pr:<pull request id>      one card per pull request, refreshed
 * refs   PR #n (required) · loop #N — the review run that stopped (optional)
 * ```
 *
 * **One card per pull request**, not per review: a person who runs another round by hand and gets
 * the same answer has the same question in front of them, with the round count brought up to date.
 *
 * **Out-of-band settlement**: the pull request merged or closed on its host closes the card as
 * `policy(source_resolved)` — there is nothing left to decide about it.
 *
 * **The limit is a constant.** The ticket fixes it — *the round limit stops a fourth automatic
 * round* — and a loop guard that a workflow document could raise is a loop guard a document could
 * remove.
 */

import { Injectable, Optional, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { DatabaseService } from "../db/db.service";
import { DecisionKindRegistry } from "../decisions/decision-kind.registry";
import { clipFact, runCardFacts } from "../decisions/decision.refs";
import type {
  DecisionEmission,
  DecisionEmitOutcome,
  DecisionRef,
} from "../decisions/decision.types";
import { DecisionSourceWatcher, prSettledDetector } from "../decisions/decision.watchers";

/** The kind. */
export const FIX_ROUND_LIMIT_KIND = "fix_round_limit";

/** The plane's name in the idempotency key. */
export const FIX_ROUND_LIMIT_PLANE = "pr.rounds";

/**
 * How many fix rounds a pull request gets with no person in between. A review that would start
 * one more is stopped and raises a decision.
 */
export const MAX_FIX_ROUNDS = 3;

/** What a round-limit card is composed from. */
export interface FixRoundLimitFacts {
  /** The workspace. */
  readonly organizationId: string;
  /** `pull_requests.id`. */
  readonly pullRequestId: string;
  /** The host's number. */
  readonly pullRequestNumber: number;
  /** The pull request's title. */
  readonly title: string;
  /** The slug of the workflow that was not queued again. */
  readonly workflow: string;
  /** How many runs of that workflow the pull request has had. */
  readonly rounds: number;
  /** What the review that stopped found, as a phrase. */
  readonly findings: string;
  /** The review run's ref, when the run is still there. */
  readonly run: DecisionRef | undefined;
}

/**
 * The emission for one pull request at its limit.
 *
 * @param facts - The pull request, the workflow, its rounds and the findings.
 * @returns The emission.
 */
export function fixRoundLimitEmission(facts: FixRoundLimitFacts): DecisionEmission {
  const pullRequest: DecisionRef = {
    type: "pr",
    id: facts.pullRequestId,
    label: `PR #${String(facts.pullRequestNumber)}`,
  };

  return {
    organizationId: facts.organizationId,
    kindId: FIX_ROUND_LIMIT_KIND,
    payload: {
      subject: clipFact(facts.title, 120),
      workflow: clipFact(facts.workflow, 64),
      rounds: facts.rounds,
      limit: MAX_FIX_ROUNDS,
      findings: clipFact(facts.findings, 120),
    },
    // The pull request, then the run — the tag row reads PR · loop.
    refs: facts.run === undefined ? [pullRequest] : [pullRequest, facts.run],
    key: { plane: FIX_ROUND_LIMIT_PLANE, sourceRef: `pr:${facts.pullRequestId}` },
  };
}

@Injectable()
export class FixRoundLimitEmitter implements OnModuleInit, OnModuleDestroy {
  private readonly unsubscribe: (() => void)[] = [];

  /**
   * @param database - The pool, for the pull request and the run.
   * @param registry - Where the card is filed.
   * @param watcher - Where the pull-request-settled detector registers. Optional so a suite can
   *   omit it.
   */
  constructor(
    private readonly database: DatabaseService,
    private readonly registry: DecisionKindRegistry,
    @Optional() private readonly watcher?: DecisionSourceWatcher,
  ) {}

  /** Register how a round-limit card settles out of band. */
  onModuleInit(): void {
    if (this.watcher !== undefined) {
      this.unsubscribe.push(this.watcher.register(prSettledDetector([FIX_ROUND_LIMIT_KIND])));
    }
  }

  /** Unregister. */
  onModuleDestroy(): void {
    for (const stop of this.unsubscribe.splice(0)) {
      stop();
    }
  }

  /**
   * A review found more to fix on a pull request that has had its rounds: file (or refresh) the
   * card.
   *
   * @param limited - The workspace, the pull request, the review run, the workflow that was not
   *   queued, how many times it has run, and what the review found.
   * @param limited.organizationId - The workspace.
   * @param limited.pullRequestId - `pull_requests.id`.
   * @param limited.runId - The review run that stopped.
   * @param limited.workflow - The chained workflow's slug.
   * @param limited.rounds - Its runs on the pull request so far.
   * @param limited.findings - The review's findings, as a phrase.
   * @returns What the emission did, or null when the pull request is no longer mirrored.
   */
  async reached(limited: {
    readonly organizationId: string;
    readonly pullRequestId: string;
    readonly runId: string;
    readonly workflow: string;
    readonly rounds: number;
    readonly findings: string;
  }): Promise<DecisionEmitOutcome | null> {
    const db = this.database.db;
    const pullRequest = await db
      .selectFrom("pull_requests")
      .select(["external_number", "title"])
      .where("id", "=", limited.pullRequestId)
      .where("organization_id", "=", limited.organizationId)
      .executeTakeFirst();

    if (pullRequest === undefined) {
      return null;
    }

    const run = await runCardFacts(db, limited.runId);

    return this.registry.emit(
      fixRoundLimitEmission({
        organizationId: limited.organizationId,
        pullRequestId: limited.pullRequestId,
        pullRequestNumber: pullRequest.external_number,
        title: pullRequest.title,
        workflow: limited.workflow,
        rounds: limited.rounds,
        findings: limited.findings,
        run: run?.refs.find((ref) => ref.type === "run"),
      }),
    );
  }
}
