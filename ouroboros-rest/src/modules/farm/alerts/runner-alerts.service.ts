/**
 * `RunnerAlertsService` — files and settles the FG.3 Needs-You cards.
 *
 * ```
 * every RUNNER_ALERT_SWEEP_INTERVAL_MS:
 *   queuedPools() ─ planAlerts ─▶ registry.emit(each)        one card per pool and episode
 *   watcher detector: an asking card whose key is no longer planned ─▶ source_resolved
 * ```
 *
 * The presence sweeper marks a silent runner `offline` within {@link PRESENCE_THRESHOLD_MS}; this
 * sweep runs every {@link RUNNER_ALERT_SWEEP_INTERVAL_MS}, so a pool that loses its last runner
 * raises its card within one presence timeout plus one interval. Cards go through the ordinary
 * inbox, so notification routes (Slack included) deliver them like any Needs-You item.
 */

import {
  Injectable,
  Logger,
  Optional,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { sql, type Kysely } from "kysely";

import { DecisionKindRegistry } from "../../decisions/decision-kind.registry";
import {
  DecisionSourceWatcher,
  settledOf,
  type DecisionSourceDetector,
} from "../../decisions/decision.watchers";
import type { Database } from "../../db/schema";
import { DatabaseService } from "../../db/db.service";
import { describeForLog } from "../../errors/failure";
import { jittered } from "../../scheduling/cadence";
import {
  JOB_WAIT_ALERT_MS,
  JOB_WAITING_KIND,
  POOL_OFFLINE_KIND,
  RUNNER_ALERT_PLANE,
  alertSourceRef,
  planAlerts,
  type QueuedPoolRow,
} from "./runner-alerts";

/** How often the farm is checked. */
export const RUNNER_ALERT_SWEEP_INTERVAL_MS = 15_000;

/** The timer's name in `SchedulerRegistry`. */
export const RUNNER_ALERT_SWEEP = "farm-runner-alert-sweep";

/**
 * Every pool with a queued job that no runner holds, with the facts the alerts are decided from.
 *
 * @param db - The query builder.
 * @param at - Now, for the wait window.
 * @param organizationIds - Restrict to these workspaces; omitted reads every workspace.
 * @returns One row per pool.
 */
export async function queuedPools(
  db: Kysely<Database>,
  at: Date,
  organizationIds?: readonly string[],
): Promise<QueuedPoolRow[]> {
  const cutoff = new Date(at.getTime() - JOB_WAIT_ALERT_MS);
  const scope =
    organizationIds === undefined
      ? sql``
      : sql`and j.organization_id = any(${[...organizationIds]}::text[])`;
  const { rows } = await sql<{
    organization_id: string;
    pool_id: string;
    pool: string;
    queued: number;
    oldest: Date;
    online: number;
    last_offline: Date | null;
    overdue: number;
  }>`
    select j.organization_id, j.pool_id, p.name as pool, count(*)::integer as queued,
           min(j.queued_at) as oldest,
           (select count(*)::integer
              from ouroboros.runners r
             where r.organization_id = j.organization_id
               and r.pool_id = j.pool_id
               and r.desired_state = 'active'
               and r.status in ('online', 'building')) as online,
           (select max(r.last_seen_at)
              from ouroboros.runners r
             where r.organization_id = j.organization_id
               and r.pool_id = j.pool_id
               and r.desired_state = 'active'
               and r.status = 'offline') as last_offline,
           (count(*) filter (where j.queued_at <= ${cutoff}))::integer as overdue
      from ouroboros.build_jobs j
      join ouroboros.runner_pools p
        on p.id = j.pool_id and p.organization_id = j.organization_id
     where j.status = 'queued' and j.runner_id is null ${scope}
     group by j.organization_id, j.pool_id, p.name`.execute(db);

  return rows.map((row) => ({
    organizationId: row.organization_id,
    poolId: row.pool_id,
    pool: row.pool,
    queued: row.queued,
    oldestQueuedAt: new Date(row.oldest),
    onlineRunners: row.online,
    lastOfflineSeenAt: row.last_offline === null ? null : new Date(row.last_offline),
    overdue: row.overdue,
  }));
}

/**
 * The detector that closes a runner alert whose condition no longer holds — a runner is back, or
 * the jobs started, were canceled or aged out of the episode.
 *
 * @param now - The clock.
 * @returns The detector.
 */
export function runnerAlertDetector(now: () => Date): DecisionSourceDetector {
  return {
    name: "runner-alert-cleared",
    kinds: [POOL_OFFLINE_KIND, JOB_WAITING_KIND],
    async settled(items, db) {
      const rows = await queuedPools(db, now(), [...new Set(items.map((i) => i.organizationId))]);
      const live = new Set(
        planAlerts(rows).map((emission) => `${emission.organizationId}|${emission.key.sourceRef}`),
      );

      return items
        .filter((item) => !live.has(`${item.organizationId}|${item.sourceRef}`))
        .map((item) => settledOf(item, "runner_recovered", "web"));
    },
  };
}

@Injectable()
export class RunnerAlertsService
  implements OnModuleInit, OnModuleDestroy, OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RunnerAlertsService.name);

  private stopped = false;

  private unsubscribe: (() => void) | undefined;

  /**
   * @param database - The pool.
   * @param registry - Where the cards are filed.
   * @param scheduler - Nest's registry, so the timer has a name.
   * @param watcher - Where the clearing detector registers. Optional so a suite can omit it.
   */
  constructor(
    private readonly database: DatabaseService,
    private readonly registry: DecisionKindRegistry,
    private readonly scheduler: SchedulerRegistry,
    @Optional() private readonly watcher?: DecisionSourceWatcher,
  ) {}

  /** The clock; a suite replaces it. */
  now: () => Date = () => new Date();

  /** Register how an alert closes itself. */
  onModuleInit(): void {
    this.unsubscribe = this.watcher?.register(runnerAlertDetector(() => this.now()));
  }

  /** Unregister. */
  onModuleDestroy(): void {
    this.unsubscribe?.();
  }

  /** Start the loop. */
  onApplicationBootstrap(): void {
    this.schedule();
  }

  /** Stop the loop. */
  onApplicationShutdown(): void {
    this.stopped = true;

    if (this.scheduler.doesExist("timeout", RUNNER_ALERT_SWEEP)) {
      this.scheduler.deleteTimeout(RUNNER_ALERT_SWEEP);
    }
  }

  /**
   * One sweep: file or refresh every alert the queue calls for.
   *
   * @returns How many emissions were made.
   */
  async sweep(): Promise<number> {
    const rows = await queuedPools(this.database.db, this.now());
    const emissions = planAlerts(rows);

    for (const emission of emissions) {
      try {
        await this.registry.emit(emission);
      } catch (error) {
        this.logger.error(
          `Could not file ${emission.kindId} for ${emission.key.sourceRef}; the next sweep will.`,
          describeForLog(error),
        );
      }
    }

    return emissions.length;
  }

  /** Run one sweep and book the next, whatever this one did. */
  async tick(): Promise<void> {
    if (this.scheduler.doesExist("timeout", RUNNER_ALERT_SWEEP)) {
      this.scheduler.deleteTimeout(RUNNER_ALERT_SWEEP);
    }

    try {
      await this.sweep();
    } catch (error) {
      this.logger.error("Runner alert sweep failed; retrying next tick.", describeForLog(error));
    }

    this.schedule();
  }

  /** Book the next tick, unless the application is going away. */
  private schedule(): void {
    if (this.stopped) return;

    const timer = setTimeout(() => {
      void this.tick();
    }, jittered(RUNNER_ALERT_SWEEP_INTERVAL_MS));

    timer.unref();
    this.scheduler.addTimeout(RUNNER_ALERT_SWEEP, timer);
  }
}

export { alertSourceRef, RUNNER_ALERT_PLANE };
