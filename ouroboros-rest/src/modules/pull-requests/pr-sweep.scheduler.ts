/**
 * What makes the pull-request sweep periodic.
 *
 * FS.3 ([#2159](https://github.com/NobuData/ouroboros/issues/2159)). The same shape as
 * `backlog-sync/backlog-sync.scheduler.ts`, for the same reasons, which that file argues in full:
 *
 *   * **A jittered, self-rescheduling timeout**, registered with `SchedulerRegistry` under
 *     {@link PR_SWEEP_TIMEOUT}, so a fleet does not reach its hosts in the same second.
 *   * **A sweep never overlaps itself**: a {@link PrSweepScheduler.tick} that arrives mid-sweep
 *     joins the one running.
 *   * **A failed sweep is logged and the loop continues.** Anything a host or one PR did is
 *     already counted in the report; what reaches the `catch` is this deployment's own database.
 *   * **The timer is unreferenced**, so it never holds a process open.
 *
 * **The cadence is the backlog sync's** (`OURO_BACKLOG_SYNC_INTERVAL_SECONDS`), as the ticket-source
 * sync's is: one number for *how often Ouroboros asks a host what changed*. A sweep whose page was
 * full books the next one a second later, so a workspace with more open PRs than one page is
 * covered in consecutive ticks rather than one page an interval.
 */

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";

import { CONTINUATION_DELAY_MS } from "../backlog-sync/cadence";
import { AppConfigService } from "../config/config.service";
import { describeForLog } from "../errors/failure";
import { jittered } from "../scheduling/cadence";
import { PrSweepService, type PrSweepReport } from "./pr-sweep.service";

/** How the timer names itself in `SchedulerRegistry`. */
export const PR_SWEEP_TIMEOUT = "pull-request-sweep";

@Injectable()
export class PrSweepScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  /** Where a sweep that could not run, or one that did something, is reported. */
  private readonly logger = new Logger(PrSweepScheduler.name);

  /** Set once the application is shutting down, so a sweep in flight books nothing after it. */
  private stopped = false;

  /** The sweep in flight, or `undefined` when none is. */
  private running?: Promise<void>;

  /**
   * @param sweeper - The sweep.
   * @param config - The interval, from the environment.
   * @param scheduler - Nest's registry, which holds the one timer.
   */
  constructor(
    private readonly sweeper: PrSweepService,
    private readonly config: AppConfigService,
    private readonly scheduler: SchedulerRegistry,
  ) {}

  /** Start the loop once the application is up; the first sweep waits a full jittered interval. */
  onApplicationBootstrap(): void {
    this.schedule(this.interval());
  }

  /** Stop the loop and clear a pending timer. */
  onApplicationShutdown(): void {
    this.stopped = true;

    if (this.scheduler.doesExist("timeout", PR_SWEEP_TIMEOUT)) {
      this.scheduler.deleteTimeout(PR_SWEEP_TIMEOUT);
    }
  }

  /**
   * Run one sweep and book the next. A call made while a sweep is running joins it.
   *
   * @returns When the sweep has settled and the next tick is booked. Never rejects.
   */
  async tick(): Promise<void> {
    if (this.running !== undefined) {
      await this.running;
      return;
    }

    const started = this.run();

    this.running = started;

    try {
      await started;
    } finally {
      this.running = undefined;
    }
  }

  /**
   * One sweep, and the next tick booked whatever it did.
   *
   * @returns When the sweep has settled. Never rejects.
   */
  private async run(): Promise<void> {
    if (this.scheduler.doesExist("timeout", PR_SWEEP_TIMEOUT)) {
      this.scheduler.deleteTimeout(PR_SWEEP_TIMEOUT);
    }

    let delay = this.interval();

    try {
      const report = await this.sweeper.sweep();

      this.announce(report);

      if (report.pending) {
        delay = CONTINUATION_DELAY_MS;
      }
    } catch (error) {
      this.logger.error("Pull-request sweep failed; retrying next sweep.", describeForLog(error));
    }

    this.schedule(delay);
  }

  /**
   * Say what a sweep did, when it changed something or something failed. A quiet sweep is silent.
   *
   * @param report - The sweep.
   */
  private announce(report: PrSweepReport): void {
    if (report.merged + report.closed + report.failed + report.skipped === 0) {
      return;
    }

    this.logger.log(
      `Pull-request sweep: ${String(report.synced)} synced, ${String(report.merged)} merged ` +
        `(${String(report.runsMerged)} runs finished), ${String(report.closed)} closed, ` +
        `${String(report.failed)} failed, ${String(report.skipped)} left for the next sweep.`,
    );
  }

  /**
   * The backlog sync's interval, jittered.
   *
   * @returns Milliseconds.
   */
  private interval(): number {
    return jittered(this.config.backlogSyncIntervalSeconds * 1000);
  }

  /**
   * Book the next tick, unless the application is going away.
   *
   * @param delayMs - How long to wait.
   */
  private schedule(delayMs: number): void {
    if (this.stopped) {
      return;
    }

    const timer = setTimeout(() => {
      void this.tick();
    }, delayMs);

    timer.unref();

    this.scheduler.addTimeout(PR_SWEEP_TIMEOUT, timer);
  }
}
