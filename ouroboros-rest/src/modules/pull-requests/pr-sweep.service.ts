/**
 * `PrSweepService`: every open mirrored pull request brought up to date with its host, a bounded
 * page at a time, so a merge or close made on the host reaches Ouroboros with nobody pressing
 * anything.
 *
 * FS.3 ([#2159](https://github.com/NobuData/ouroboros/issues/2159)). Before it, `PrSyncService.sync`
 * ran only when Ouroboros itself did something to a PR (opened it, pushed a fix, merged it) or when
 * a person asked. Under dry-run a person merges on the host, so the mirror never saw the merge and
 * the run never reached `merged`.
 *
 * ```
 * sweep()
 *   ├─ store.openPrs(cursor, MAX_PRS_PER_SWEEP)   open PRs of active sources, by id after the cursor
 *   ├─ grouped by source, SOURCE_CONCURRENCY sources at once, one source's PRs one after another
 *   │    └─ PrSyncService.sync(org, source, #n)   merged → mirror merged · run merged (once)
 *   │         ├─ source-wide refusal (rate limit, auth, permission) → rest of that source skipped
 *   │         └─ anything else → that PR counted failed, the next one tried
 *   └─ a full page leaves the cursor at its last id (pending); a short one starts over next time
 * ```
 *
 * **Everything a sync does, the sweep does**, because it is the same call: a new head is a revision,
 * the gate engine is told, a merge reaches the fact, calibration and farm observers, and the run is
 * finalised by the shared statement in `run-merged.ts` in the transaction that first sees the
 * merge. A close leaves the run as it is.
 *
 * **One source's trouble is its own.** A rate limit, a revoked token or a missing scope would fail
 * every remaining call to that host the same way, so the sweep stops asking that source until the
 * next tick, and the other sources carry on. Any other failure costs only the one PR.
 *
 * **Reviews.** A review a person submits on the host is not stored by the sweep: there is no
 * review mirror yet. It is read live when a fix run starts, and the sync's `pr_synced` notification
 * lets the gate engine re-evaluate the PR.
 */

import { Inject, Injectable, Logger } from "@nestjs/common";

import { describeForLog } from "../errors/failure";
import { chunked } from "../scheduling/cadence";
import {
  TicketSourceError,
  type TicketSourceErrorClass,
} from "../ticket-sources/ticket-source.errors";
import type { PrSyncOutcome } from "./pr-sync.repository";
import { PrSyncService } from "./pr-sync.service";
import { PrSweepRepository, type PrSweepStore, type SweepPr } from "./pr-sweep.repository";

/**
 * The most PRs one sweep syncs. Each is two or three host requests, so a hundred keeps a tick well
 * inside a token's hourly budget; a workspace with more is covered over the next ticks, which the
 * scheduler books a second apart while the cursor says more are waiting.
 */
export const MAX_PRS_PER_SWEEP = 100;

/** How many sources are swept at once: the backlog sync's bound, for the same reason. */
export const SOURCE_CONCURRENCY = 3;

/**
 * The refusals that would fail every other call to the same host: the sweep stops asking that
 * source until the next tick.
 */
const SOURCE_WIDE: readonly TicketSourceErrorClass[] = ["rate_limit", "auth", "permission"];

/** What one PR sync needs: `PrSyncService.sync`. */
export interface PrSweepSyncer {
  /**
   * @param organizationId - The PR's workspace.
   * @param sourceId - Its source.
   * @param prNumber - Its number.
   * @returns What was written.
   */
  sync(organizationId: string, sourceId: string, prNumber: number): Promise<PrSyncOutcome>;
}

/** What one sweep did. */
export interface PrSweepReport {
  /** PRs synced without an error. */
  readonly synced: number;
  /** Of those, PRs the sweep was the first to see merged. */
  readonly merged: number;
  /** Of those, PRs that are now closed without a merge. */
  readonly closed: number;
  /** Runs this sweep moved to `merged`. */
  readonly runsMerged: number;
  /** PRs whose sync threw. */
  readonly failed: number;
  /** PRs left for the next tick because their source refused source-wide. */
  readonly skipped: number;
  /** Whether the page was full, so more open PRs may be waiting after the cursor. */
  readonly pending: boolean;
}

/** One source's share of a sweep. */
interface SourceTally {
  synced: number;
  merged: number;
  closed: number;
  runsMerged: number;
  failed: number;
  skipped: number;
}

@Injectable()
export class PrSweepService {
  /** Where a failed PR or a stopped source is reported. */
  private readonly logger = new Logger(PrSweepService.name);

  /**
   * The id the last full page ended at, or null to start from the first open PR. Held in memory:
   * a restart starts over, which costs one extra pass and loses nothing.
   */
  private cursor: string | null = null;

  /**
   * @param store - Reads the open PRs.
   * @param prs - Syncs one PR.
   */
  constructor(
    @Inject(PrSweepRepository) private readonly store: PrSweepStore,
    @Inject(PrSyncService) private readonly prs: PrSweepSyncer,
  ) {}

  /**
   * Sync the next page of open mirrored PRs.
   *
   * @returns What it did. Never rejects for anything a host or one PR did; only the page read
   *   itself (this deployment's database) can throw, which the scheduler logs and survives.
   */
  async sweep(): Promise<PrSweepReport> {
    const page = await this.store.openPrs(this.cursor, MAX_PRS_PER_SWEEP);
    const pending = page.length === MAX_PRS_PER_SWEEP;

    this.cursor = pending ? page[page.length - 1].id : null;

    const tallies: SourceTally[] = [];

    for (const sources of chunked(bySource(page), SOURCE_CONCURRENCY)) {
      tallies.push(...(await Promise.all(sources.map((prs) => this.sweepSource(prs)))));
    }

    return {
      synced: total(tallies, "synced"),
      merged: total(tallies, "merged"),
      closed: total(tallies, "closed"),
      runsMerged: total(tallies, "runsMerged"),
      failed: total(tallies, "failed"),
      skipped: total(tallies, "skipped"),
      pending,
    };
  }

  /**
   * Sync one source's PRs one after another, stopping at a source-wide refusal.
   *
   * @param prs - The source's PRs from this page, in page order.
   * @returns What happened to them. Never rejects.
   */
  private async sweepSource(prs: readonly SweepPr[]): Promise<SourceTally> {
    const tally: SourceTally = {
      synced: 0,
      merged: 0,
      closed: 0,
      runsMerged: 0,
      failed: 0,
      skipped: 0,
    };

    for (const [index, pr] of prs.entries()) {
      try {
        const outcome = await this.prs.sync(pr.organizationId, pr.sourceId, pr.number);

        tally.synced += 1;
        tally.merged += outcome.newlyMerged ? 1 : 0;
        tally.closed += outcome.state === "closed" ? 1 : 0;
        tally.runsMerged += outcome.runMerged ? 1 : 0;
      } catch (error) {
        tally.failed += 1;

        if (TicketSourceError.is(error) && SOURCE_WIDE.includes(error.errorClass)) {
          tally.skipped = prs.length - index - 1;
          this.logger.warn(
            `PR sweep: source ${pr.sourceId} refused (${error.errorClass}); ` +
              `${String(tally.skipped)} of its pull requests wait for the next sweep.`,
          );
          break;
        }

        this.logger.warn(
          `PR sweep: pull request #${String(pr.number)} of source ${pr.sourceId} could not be synced.`,
          describeForLog(error),
        );
      }
    }

    return tally;
  }
}

/**
 * A page's PRs grouped by source, sources in the order they first appear.
 *
 * @param page - The page.
 * @returns One list per source.
 */
function bySource(page: readonly SweepPr[]): SweepPr[][] {
  const groups = new Map<string, SweepPr[]>();

  for (const pr of page) {
    const group = groups.get(pr.sourceId) ?? [];

    group.push(pr);
    groups.set(pr.sourceId, group);
  }

  return [...groups.values()];
}

/**
 * One count summed over the sources.
 *
 * @param tallies - Each source's share.
 * @param key - Which count.
 * @returns The sum.
 */
function total(tallies: readonly SourceTally[], key: keyof SourceTally): number {
  return tallies.reduce((sum, tally) => sum + tally[key], 0);
}
