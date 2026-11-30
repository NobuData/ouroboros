/**
 * Runner alerts — the pure half of FG.3 ([#1846](https://github.com/NobuData/ouroboros/issues/1846)).
 *
 * ```
 * queued pool rows ─ planAlerts ─▶ emissions  (runner_pool_offline · job_waiting_no_runner)
 * ```
 *
 * Two Needs-You kinds, both keyed **per pool and per episode** (`pool:<id>:<kind>:<epoch>` where
 * the epoch is when the oldest still-queued job was queued), so a pool raises one card however
 * often it is swept, and a later queue — a new oldest job — raises a new one.
 *
 * The pool-offline key also names the **outage**: when the pool's offline runners were last heard
 * from. That instant stands still while they stay offline and moves once one returns, so a runner
 * that comes back and dies again raises a new card even if the same job is still queued. Without
 * it the second outage would reuse the key of an already closed card and raise nothing.
 */

import type { DecisionEmission } from "../../decisions/decision.types";

/** A pool with no online runner while jobs are queued in it. */
export const POOL_OFFLINE_KIND = "runner_pool_offline";

/** A job that has waited past {@link JOB_WAIT_ALERT_MINUTES} with no runner. */
export const JOB_WAITING_KIND = "job_waiting_no_runner";

/** The plane's name in the idempotency key. */
export const RUNNER_ALERT_PLANE = "farm";

/** How long a job may wait for a runner before it is worth a card. */
export const JOB_WAIT_ALERT_MINUTES = 10;

/** {@link JOB_WAIT_ALERT_MINUTES} in milliseconds. */
export const JOB_WAIT_ALERT_MS = JOB_WAIT_ALERT_MINUTES * 60_000;

/** One pool's unplaced queue, as the sweep reads it. */
export interface QueuedPoolRow {
  readonly organizationId: string;
  readonly poolId: string;
  readonly pool: string;
  /** Jobs `queued` with no runner. */
  readonly queued: number;
  /** When the oldest of them was queued. */
  readonly oldestQueuedAt: Date;
  /** Runners of the pool that are active and `online` or `building`. */
  readonly onlineRunners: number;
  /**
   * The latest heartbeat of any active runner of the pool that is `offline`, or `null` when there
   * is none (a pool with no runners, or only draining ones).
   */
  readonly lastOfflineSeenAt: Date | null;
  /** How many of the queued jobs have waited longer than the alert window. */
  readonly overdue: number;
}

/** An instant as whole epoch seconds, the unit the source references carry. */
function epochSeconds(at: Date): string {
  return String(Math.floor(at.getTime() / 1000));
}

/**
 * The idempotency key's source reference.
 *
 * @param row - The pool's queue.
 * @param kindId - The kind.
 * @returns `pool:<id>:<kind>:<epoch seconds>`, followed for {@link POOL_OFFLINE_KIND} by
 *   `:<epoch seconds>` of {@link QueuedPoolRow.lastOfflineSeenAt} when there is one.
 */
export function alertSourceRef(row: QueuedPoolRow, kindId: string): string {
  const queue = `pool:${row.poolId}:${kindId}:${epochSeconds(row.oldestQueuedAt)}`;

  return kindId === POOL_OFFLINE_KIND && row.lastOfflineSeenAt !== null
    ? `${queue}:${epochSeconds(row.lastOfflineSeenAt)}`
    : queue;
}

/**
 * The emissions the current queue calls for.
 *
 * @param rows - Every pool that has an unplaced queued job.
 * @returns A `runner_pool_offline` for each pool with no online runner, and a
 *   `job_waiting_no_runner` for each pool with a job past the window. A pool can raise both.
 */
export function planAlerts(rows: readonly QueuedPoolRow[]): DecisionEmission[] {
  const emissions: DecisionEmission[] = [];

  for (const row of rows) {
    if (row.queued > 0 && row.onlineRunners === 0) {
      emissions.push({
        organizationId: row.organizationId,
        kindId: POOL_OFFLINE_KIND,
        payload: { pool: row.pool, queued: row.queued },
        refs: [],
        key: { plane: RUNNER_ALERT_PLANE, sourceRef: alertSourceRef(row, POOL_OFFLINE_KIND) },
      });
    }

    if (row.overdue > 0) {
      emissions.push({
        organizationId: row.organizationId,
        kindId: JOB_WAITING_KIND,
        payload: { pool: row.pool, waiting: row.overdue, minutes: JOB_WAIT_ALERT_MINUTES },
        refs: [],
        key: { plane: RUNNER_ALERT_PLANE, sourceRef: alertSourceRef(row, JOB_WAITING_KIND) },
      });
    }
  }

  return emissions;
}
