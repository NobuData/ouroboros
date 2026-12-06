/**
 * Rows → the one payload that paints mockup 02, and the definitions of every number in it.
 *
 * The same seam `tenancy/resources.ts` keeps, at the size the dashboard needs: the rows are
 * the database's — snake_case, `Date`s, `numeric` as text — and the resource is the
 * contract's, camelCase and JSON-safe. What is unusual here is how much of the file is
 * *prose*, and that is the point of the ticket: six of these fields are aggregates whose
 * definition is a choice, and a number whose definition is not written down is a number a
 * screen will eventually render under the wrong label.
 *
 * ## Two rules the whole payload keeps
 *
 *   * **Aggregates are computed by the service; per-row durations are not.** *Cycle time* is
 *     a median over a window of loops (read from `MetricsService`, #437) and no client can
 *     compute it from what it was sent, so it is a field. A single run's *Elapsed* and *Cycle* are `now − startedAt` and
 *     `finishedAt − startedAt`, which a client can compute from two timestamps it already
 *     has — and *must*, because elapsed is a number that moves while nobody is asking. So
 *     the rows carry instants and the payload carries no per-row duration.
 *   * **Absence is a zero or an empty list, never a null.** An organization with nothing in
 *     it answers `{total: 0, byStatus: {coding: 0, …}}` and `[]`, not `null` and not an
 *     absent key. A card is then rendered from the payload without a fallback branch, and
 *     the empty state is a design decision (#86) rather than a crash. The exceptions are
 *     inside a *row*, where a null is a fact about that row — a run in flight has no
 *     `finishedAt`, a queue item may carry no estimate — and each is documented where it is
 *     declared.
 */

import type { OriginFilter } from "../insights/metrics/metrics.origin";
import type {
  ActiveRunStatus,
  DataOrigin,
  QueueEffort,
  QueueItem,
  QueueWorkflowPinReason,
  Run,
  RunStatus,
  RunSubjectType,
} from "../db/schema";
import { ACTIVE_RUN_STATUSES } from "../db/schema";
import type { QueueWaiting } from "../admission/admission";

/**
 * What a run or a queue item is about (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)): an issue, or an existing pull
 * request the run checks out and may push to.
 */
export interface RunSubject {
  /** `issue` for every run and item before FQ.1, or `pull_request`. */
  readonly type: RunSubjectType;
  /** The subject's number on its host — the same number `issueNumber` carries. */
  readonly number: number;
  /**
   * The mirrored pull request, which `/prs/{id}` addresses — set for a `pull_request` subject
   * while its mirror row exists, and `null` for an issue.
   */
  readonly pullRequestId: string | null;
}

/**
 * A row's subject, as the API publishes it.
 *
 * @param row - A run or a queue item.
 * @returns The subject.
 */
export function runSubject(
  row: Pick<Run | QueueItem, "subject_type" | "issue_number" | "pull_request_id">,
): RunSubject {
  return { type: row.subject_type, number: row.issue_number, pullRequestId: row.pull_request_id };
}

/**
 * One run of the loop, as every card that draws a run draws it.
 *
 * **One shape for both lists**, which is decision F2 read forwards: *Active loops* and
 * *Recently closed* are two queries over one table, so two resource shapes would be this
 * module claiming a distinction the schema deliberately does not make. The columns a
 * terminal run has and a live one does not — `finishedAt`, `prNumber`, the check counts —
 * are nullable here for exactly the reason they are nullable in V008.
 *
 * [#71](https://github.com/NobuData/ouroboros/issues/71) publishes the paged runs
 * endpoints and takes this shape with it: the aggregate's `activeRuns` is a page of that
 * listing, so the two agreeing is a contract rather than a coincidence.
 */
export interface RunSummary {
  /** The run's id — what `GET /api/v1/runs/{id}` will address, and what the card links to. */
  readonly id: string;
  /** The subject's number: an issue's, or a pull request's when {@link subject} says so. */
  readonly issueNumber: number;
  /** The title as it was when the run started. A closed run reads as the work it did. */
  readonly issueTitle: string;
  /** Workflow label, opaque. Renders as the card's tag; nothing here interprets it. */
  readonly workflowTag: string;
  /** Model identifier as recorded, opaque — `claude-fable-5`, `ollama/qwen3-coder`. */
  readonly model: string;
  readonly status: RunStatus;
  /** The workflow's word for the current step, captioning the stage meter. */
  readonly stageLabel: string;
  /** Where the run is in its workflow, out of {@link RunSummary.stageTotal}. */
  readonly stageIndex: number;
  /** How many steps the workflow has. At least 1, so a meter never divides by zero. */
  readonly stageTotal: number;
  /** When the loop started on this issue. *Elapsed* is `now −` this, computed by the client. */
  readonly startedAt: string;
  /** When it reached a terminal status, or `null` exactly while it has not. */
  readonly finishedAt: string | null;
  /** The pull request, or `null` — a run may fail, or stop for a human, before it opens one. */
  readonly prNumber: number | null;
  /** Checks that passed, or `null` when the run has none to report. Paired with the total. */
  readonly checksPassed: number | null;
  /** Total checks. `0/0` is a repository with no checks, which is not "not known yet". */
  readonly checksTotal: number | null;
  /**
   * Where the run came from (V141, DJ.1): a real loop, the run simulator, or demo seed data — what
   * the UI's origin badge reads (DJ.3, [#1316](https://github.com/NobuData/ouroboros/issues/1316)).
   */
  readonly origin: DataOrigin;
  /** What the run is about — an issue, or the pull request it was started on (#2114). */
  readonly subject: RunSubject;
}

/** One queued issue, as the *Up next in queue* card draws it. */
export interface QueueItemSummary {
  readonly id: string;
  /** The subject's number: an issue's, or a pull request's when {@link subject} says so. */
  readonly issueNumber: number;
  /** What is queued — an issue, or a pull request a workflow was queued against (#2114). */
  readonly subject: RunSubject;
  readonly issueTitle: string;
  /** The size chip — one of the five, lower-case, which is the class the UI stamps. */
  readonly effort: QueueEffort;
  readonly workflowTag: string;
  /**
   * The version of {@link QueueItemSummary.workflowTag} pinned when the issue was queued — what a
   * run of it will execute ([#143](https://github.com/NobuData/ouroboros/issues/143)).
   *
   * `null` when that workflow had nothing published to pin, or the row predates pinning. A
   * publish after queueing does not move it.
   */
  readonly workflowVersion: number | null;
  /**
   * Why that workflow claimed the issue — `explicit`, `predicate`, `most_specific`,
   * `alphabetical` or `suggested` — or `null` for a row queued before pinning existed.
   */
  readonly workflowPinReason: QueueWorkflowPinReason | null;
  /** Place in the queue; `1` is next. Dense by the writer's convention, not by constraint. */
  readonly position: number;
  /**
   * Expected minutes of autonomous work, or `null` for **not estimated**.
   *
   * Not zero, and the distinction is load-bearing: the *Queued issues* stat sums the
   * estimates and skips the nulls, so a card rendering a null as `0m` would be inventing a
   * claim about how long the work takes.
   */
  readonly estMinutes: number | null;
  readonly enqueuedAt: string;
  /**
   * The playbook the issue was queued under — *Run on issue…* on a recipe (BF.6,
   * [#415](https://github.com/NobuData/ouroboros/issues/415)) — or `null` for an issue queued any
   * other way. The run that opens under the same pin inherits it, which is what a playbook's
   * `run 9×` counts; here it says which recipe's context the run will be given, before there is a
   * run to ask (BG.6, [#422](https://github.com/NobuData/ouroboros/issues/422)).
   */
  readonly playbookId: string | null;
  /**
   * The engine worker that has claimed the item and until when (#91), or `null` for an item
   * nobody holds — including one whose lease has run out, which is claimable again. A claimed
   * item keeps its place in the queue until the run opened from it removes it.
   */
  readonly claimed: { readonly by: string; readonly until: string } | null;
  /**
   * When a member holding `can_approve_loops` confirmed the item for a live run (DI.4,
   * [#1312](https://github.com/NobuData/ouroboros/issues/1312)), or `null` while nobody has.
   */
  readonly confirmedAt: string | null;
  /**
   * Why the item is not starting, or `null` when live-run admission would take it now — or a
   * worker already holds it (DI.4). `scope: "workspace"` holds every item alike (the switch, a
   * pause, the ceiling); `scope: "item"` is this item's own (`needs_confirmation`, …). The
   * same evaluator decides the engine's claim, so the reason shown is the reason acted on.
   */
  readonly waiting: QueueWaiting | null;
}

/** *Loops live* — how many runs are in flight, and in which stage. */
export interface LoopsLiveStat {
  /** The card's big number. The sum of {@link LoopsLiveStat.byStatus}. */
  readonly total: number;
  /**
   * The same runs split by status, for the subline.
   *
   * **Every active status is a key, zeros included** — a subline reading "2 coding · 1 in
   * review" is composed from this, and a client should not have to know which statuses exist
   * to render one. The three keys are the lifecycle's, in order.
   */
  readonly byStatus: Readonly<Record<ActiveRunStatus, number>>;
}

/** *Queued issues* — how many, and how long they are expected to take. */
export interface QueuedStat {
  readonly count: number;
  /**
   * The sum of the queue's estimates, in minutes — the card's `est. 9h 40m`.
   *
   * A **sum, not a count**, and it skips items with no estimate rather than counting them as
   * zero. So `count` may exceed the number of items this total speaks for; that is the
   * honest shape of a queue where something has not been sized yet.
   */
  readonly estMinutes: number;
}

/** *PRs merged · 7d* — the count, and how it compares with the week before. */
export interface MergedSevenDaysStat {
  /**
   * Loop PRs merged over the last seven UTC days, today included — the registry's `merged_prs`,
   * read through `MetricsService` (#437). Null — no data — when the window holds no loop PR of
   * the asked origin (DJ.2).
   */
  readonly count: number | null;
  /**
   * This window's count less the seven UTC days before it — the card's `▲ 8 vs last week`.
   *
   * Signed: negative is a week that merged less than the one before, and the card renders
   * the direction from the sign rather than from a separate flag. Null when either week has no
   * data.
   */
  readonly deltaVsPrior: number | null;
}

/** *Token spend · today* — the day's ledger, rolled up. */
export interface TokensTodayStat {
  /**
   * Input plus output tokens across every provider — the card's `4.2M`. Null — no data — when the
   * day holds no usage of the asked origin (DJ.2); `costCents` is then null too.
   */
  readonly tokens: number | null;
  /**
   * What the day's **priced** events cost, in cents.
   *
   * Cents rather than a decimal currency amount, so nothing rounds on the way through JSON.
   * It is a **lower bound** whenever {@link TokensTodayStat.unpricedEvents} is non-zero.
   */
  readonly costCents: number | null;
  /** How many distinct providers were paid — the `across 4 providers` in the subline. */
  readonly providers: number;
  /**
   * How many of the day's events have no recorded cost.
   *
   * This is the `≈` on the card. V010 makes `cost_cents` nullable so that "nobody has priced
   * this" has a value that is not zero — local inference on a workstation is the honest case
   * of it — and a total that silently omitted those events would read as exact. Non-zero
   * means the cost above is a floor; equal to the day's event count means it is unknown
   * rather than zero, which is the *cost unavailable* the card renders.
   */
  readonly unpricedEvents: number;
}

/** The four numbers of the stat row. */
export interface DashboardStats {
  readonly loopsLive: LoopsLiveStat;
  readonly queued: QueuedStat;
  readonly merged7d: MergedSevenDaysStat;
  readonly tokensToday: TokensTodayStat;
}

/**
 * *Loop pulse* — three windowed meters and the one switch the dashboard can write.
 *
 * **The meters are the registry's metrics, not the dashboard's own** (BJ.1,
 * [#437](https://github.com/NobuData/ouroboros/issues/437), decision I1, amending #72). Each is a
 * `MetricsService` window over the last seven UTC days, today included, so the dashboard and the
 * Insights page cannot show two different numbers for one metric. The definitions below are the
 * registry's (`metric_definitions`), restated so the field says what it carries.
 */
export interface LoopPulse {
  /**
   * The **autonomous merge rate** (`merge_rate`): loop PRs merged with no human handoff and no
   * failed guardrail ÷ every loop PR that closed, merged or not, over seven UTC days, as a
   * fraction between 0 and 1. Recomposed from the days' components — Σ autonomous ÷ Σ closed —
   * never an average of daily rates.
   *
   * Null — no data — when no PR of the asked origin closed in the window (DJ.2,
   * [#1315](https://github.com/NobuData/ouroboros/issues/1315)): never a zero floor, so a
   * workspace with no history cannot read as one that merged nothing.
   */
  readonly mergeRate: number | null;
  /**
   * **Cycle time** (`cycle_time`): the **median** of `finishedAt − startedAt` over loops that
   * finished `merged` in the window, in seconds. The field keeps its name for compatibility; the
   * figure is the registry's median, pooled across the window's days.
   *
   * Null when nothing of the asked origin merged in the window — no data, as
   * {@link LoopPulse.mergeRate}.
   */
  readonly avgCycleSeconds: number | null;
  /**
   * **Human interventions** (`human_interventions`): every moment a person stepped into a loop
   * in the window — a needs-human handoff, a human failure classification, a waiver, a failed
   * gate, a blocking vote (V079's events), across every cause. Null when the window holds no
   * intervention of the asked origin.
   */
  readonly interventions7d: number | null;
  /**
   * Whether this workspace merges on green checks without asking — V011's
   * `auto_merge_on_checks`, read through `workspace_settings_effective`.
   *
   * `false` for a workspace that has never answered, resolved by the view rather than by a
   * default written here, so "answered no" and "never asked" read the same to the switch and
   * differently to anything that needs to know (#74, #86).
   */
  readonly autoMerge: boolean;
}

/**
 * The page head's subline — decision F7.
 *
 * The greeting beside it is the client's: it is composed from the session user's name and
 * the reader's own clock, and a server that rendered it would be rendering somebody's
 * afternoon in the wrong hemisphere. These three are the half of that sentence that is data.
 */
export interface DashboardActivity {
  /** Runs in flight — the same number as `stats.loopsLive.total`, under the name the sentence uses. */
  readonly inFlight: number;
  /** Issues waiting — the same number as `stats.queued.count`. */
  readonly queued: number;
  /**
   * Loop PRs merged since midnight UTC — *"merged 6 pull requests since this morning"*.
   *
   * Today's point of the same `merged_prs` window `stats.merged7d` counts, so the subline and the
   * card cannot disagree. The morning is UTC's; `windows.ts` and `metrics.window.ts` are where
   * that is decided and the OpenAPI description is where it is published, because a reader in
   * another zone is entitled to know whose morning is meant. Null exactly when
   * `stats.merged7d.count` is.
   */
  readonly mergedSinceMorning: number | null;
}

/** What `GET /api/v1/dashboard` answers with — the whole page, in one round trip. */
export interface DashboardResource {
  /**
   * The data origin every aggregate in the payload was computed from (DJ.2): `live` unless the
   * request asked otherwise. The two run lists are filtered by it too (DJ.3,
   * [#1316](https://github.com/NobuData/ouroboros/issues/1316)) — each run carries its own
   * `origin` — and the queue, which holds issues rather than runs, is not.
   */
  readonly origin: OriginFilter;
  /** Every origin with a row behind any aggregate here, whichever was asked for. */
  readonly originsPresent: readonly DataOrigin[];
  /** True only when `origin` is `all` and some aggregate sums more than one origin. */
  readonly mixed: boolean;
  readonly stats: DashboardStats;
  readonly pulse: LoopPulse;
  /** Runs in flight, in lifecycle order, longest-running first within a stage. At most ten. */
  readonly activeRuns: readonly RunSummary[];
  /** Runs that have stopped, newest first. At most eight — the card draws four. */
  readonly recentRuns: readonly RunSummary[];
  /** The head of the queue in queue order. At most five, which is what the card draws. */
  readonly queueHead: readonly QueueItemSummary[];
  readonly activity: DashboardActivity;
}

/**
 * Render a timestamp for the wire.
 *
 * @param instant - The instant, as `pg` parsed it.
 * @returns ISO-8601 with a `Z` offset — `2026-08-11T10:20:23.000Z`.
 */
function at(instant: Date): string {
  return instant.toISOString();
}

/**
 * Render a timestamp that may not have happened.
 *
 * @param instant - The instant, or `null`.
 * @returns ISO-8601, or `null` — preserved rather than defaulted, because a run that has not
 *   finished and a run that finished at the epoch are different runs.
 */
function atOrNull(instant: Date | null): string | null {
  return instant === null ? null : at(instant);
}

/**
 * One run, as a card draws it.
 *
 * @param row - The row, from either list — the mapping does not branch on status, which is
 *   what makes the two lists one shape.
 * @returns The resource.
 */
export function runSummary(row: Run): RunSummary {
  return {
    id: row.id,
    issueNumber: row.issue_number,
    issueTitle: row.issue_title,
    workflowTag: row.workflow_tag,
    model: row.model,
    status: row.status,
    stageLabel: row.stage_label,
    stageIndex: row.stage_index,
    stageTotal: row.stage_total,
    startedAt: at(row.started_at),
    finishedAt: atOrNull(row.finished_at),
    prNumber: row.pr_number,
    checksPassed: row.checks_passed,
    checksTotal: row.checks_total,
    origin: row.origin,
    subject: runSubject(row),
  };
}

/**
 * One queued issue, as the card draws it.
 *
 * @param row - The row.
 * @param waiting - Why it is not starting, from `AdmissionService.waiting` (#1312).
 * @param now - The instant a lease is measured against (#91).
 * @returns The resource. `estMinutes` is passed through rather than coalesced — see
 *   {@link QueueItemSummary.estMinutes}.
 */
export function queueItemSummary(
  row: QueueItem,
  waiting: QueueWaiting | null,
  now: Date = new Date(),
): QueueItemSummary {
  const held =
    row.claimed_by !== null && row.claim_expires_at !== null && row.claim_expires_at > now;

  return {
    id: row.id,
    issueNumber: row.issue_number,
    subject: runSubject(row),
    issueTitle: row.issue_title,
    effort: row.effort,
    workflowTag: row.workflow_tag,
    workflowVersion: row.workflow_version,
    workflowPinReason: row.workflow_pin_reason,
    position: row.position,
    estMinutes: row.est_minutes,
    enqueuedAt: at(row.enqueued_at),
    playbookId: row.playbook_id,
    claimed:
      held && row.claimed_by !== null && row.claim_expires_at !== null
        ? { by: row.claimed_by, until: at(row.claim_expires_at) }
        : null,
    confirmedAt: row.confirmed_at === null ? null : at(row.confirmed_at),
    waiting,
  };
}

/**
 * The live-loops split, with every active status present.
 *
 * Built from {@link ACTIVE_RUN_STATUSES} rather than from the rows, which is the whole
 * difference between this and a `group by` handed to the client: a status nothing is
 * currently in is `0` here, and absent there.
 *
 * @param counts - How many runs hold each active status. Every status is required rather
 *   than optional, which is what makes widening the lifecycle a compile error here and in
 *   the repository rather than a status that quietly reports zero.
 * @returns The stat, with `total` summed from the parts rather than counted separately —
 *   two counts of one thing are two things that can disagree.
 */
export function loopsLive(counts: Readonly<Record<ActiveRunStatus, number>>): LoopsLiveStat {
  // Rebuilt through the list rather than passed through, so the keys are in lifecycle order
  // whatever order the caller's object literal happened to be written in.
  const byStatus = Object.fromEntries(
    ACTIVE_RUN_STATUSES.map((status) => [status, counts[status]]),
  ) as Record<ActiveRunStatus, number>;

  return {
    total: ACTIVE_RUN_STATUSES.reduce((sum, status) => sum + byStatus[status], 0),
    byStatus,
  };
}
