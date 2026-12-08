import { Logger } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";

import { CONTINUATION_DELAY_MS } from "../backlog-sync/cadence";
import type { AppConfigService } from "../config/config.service";
import { JITTER_SPREAD } from "../scheduling/cadence";
import { PR_SWEEP_TIMEOUT, PrSweepScheduler } from "./pr-sweep.scheduler";
import type { PrSweepReport, PrSweepService } from "./pr-sweep.service";

/**
 * The pull-request sweep's loop (FS.3, [#2159](https://github.com/NobuData/ouroboros/issues/2159)):
 * on the backlog sync's jittered cadence, never overlapping itself, never stopping on a failed
 * sweep, and back in a second while a full page says more PRs are waiting. Timers are faked.
 */

const FIVE_MINUTES = 300_000;

const CONFIG = { backlogSyncIntervalSeconds: 300 } as unknown as AppConfigService;

/** A sweep that found nothing to do. */
const QUIET: PrSweepReport = {
  synced: 0,
  merged: 0,
  closed: 0,
  runsMerged: 0,
  failed: 0,
  skipped: 0,
  pending: false,
};

/** A sweep stand-in that answers the given report. */
function sweeping(report: PrSweepReport = QUIET) {
  return { sweep: jest.fn<Promise<PrSweepReport>, unknown[]>().mockResolvedValue(report) };
}

describe("the pull-request sweep loop", () => {
  let registry: SchedulerRegistry;

  beforeEach(() => {
    jest.useFakeTimers();
    registry = new SchedulerRegistry();
    jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /**
   * @param sweeper - The stand-in for the service.
   * @returns A scheduler over it.
   */
  function scheduler(sweeper: { sweep: jest.Mock }): PrSweepScheduler {
    return new PrSweepScheduler(sweeper as unknown as PrSweepService, CONFIG, registry);
  }

  it("books a timer on boot and sweeps inside the backlog sync's jitter window", async () => {
    const sweeper = sweeping();

    scheduler(sweeper).onApplicationBootstrap();

    expect(sweeper.sweep).not.toHaveBeenCalled();
    expect(registry.doesExist("timeout", PR_SWEEP_TIMEOUT)).toBe(true);

    jest.advanceTimersByTime(FIVE_MINUTES * (1 - JITTER_SPREAD) - 1);
    expect(sweeper.sweep).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(FIVE_MINUTES * 2 * JITTER_SPREAD + 1);
    expect(sweeper.sweep).toHaveBeenCalledTimes(1);
  });

  it("joins a sweep already running rather than starting a second", async () => {
    let finish: (report: PrSweepReport) => void = () => undefined;
    const sweeper = {
      sweep: jest.fn(
        () =>
          new Promise<PrSweepReport>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const loop = scheduler(sweeper);
    const first = loop.tick();
    const second = loop.tick();

    finish(QUIET);
    await Promise.all([first, second]);

    expect(sweeper.sweep).toHaveBeenCalledTimes(1);
  });

  it("logs a failed sweep and books the next one", async () => {
    const sweeper = { sweep: jest.fn().mockRejectedValue(new Error("database down")) };

    await scheduler(sweeper).tick();

    expect(Logger.prototype.error).toHaveBeenCalled();
    expect(registry.doesExist("timeout", PR_SWEEP_TIMEOUT)).toBe(true);
  });

  it("comes back in a second while the page was full", async () => {
    const sweeper = sweeping({ ...QUIET, synced: 100, pending: true });

    await scheduler(sweeper).tick();
    await jest.advanceTimersByTimeAsync(CONTINUATION_DELAY_MS);

    expect(sweeper.sweep).toHaveBeenCalledTimes(2);
  });

  it("says what a sweep changed, and stays quiet when it changed nothing", async () => {
    await scheduler(sweeping()).tick();
    expect(Logger.prototype.log).not.toHaveBeenCalled();

    await scheduler(sweeping({ ...QUIET, synced: 1, merged: 1, runsMerged: 1 })).tick();
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      expect.stringContaining("1 merged (1 runs finished)"),
    );
  });

  it("clears its timer and books nothing after shutdown", async () => {
    const sweeper = sweeping();
    const loop = scheduler(sweeper);

    loop.onApplicationBootstrap();
    loop.onApplicationShutdown();

    expect(registry.doesExist("timeout", PR_SWEEP_TIMEOUT)).toBe(false);

    await loop.tick();
    expect(registry.doesExist("timeout", PR_SWEEP_TIMEOUT)).toBe(false);
  });
});
