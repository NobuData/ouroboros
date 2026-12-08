import { Logger } from "@nestjs/common";

import { TicketSourceError } from "../ticket-sources/ticket-source.errors";
import type { PrSyncOutcome } from "./pr-sync.repository";
import type { PrSweepStore, SweepPr } from "./pr-sweep.repository";
import { MAX_PRS_PER_SWEEP, PrSweepService, type PrSweepSyncer } from "./pr-sweep.service";

/**
 * The pull-request sweep (FS.3, [#2159](https://github.com/NobuData/ouroboros/issues/2159)) over a
 * fake store and a fake sync: which PRs a sweep asks about, how one source's trouble stays its own,
 * and what the report counts. The database half is `pr-sweep.integration-spec.ts`.
 */

/** An open PR on a source, numbered by its place in the store. */
function pr(index: number, sourceId: string): SweepPr {
  return {
    id: `pr-${String(index).padStart(4, "0")}`,
    organizationId: "org-1",
    sourceId,
    number: index,
  };
}

/** The store, holding open PRs in id order and answering pages of them as the repository does. */
class Store implements PrSweepStore {
  /** Every call, for the paging cases. */
  readonly calls: [string | null, number][] = [];

  /**
   * @param prs - The open PRs, in id order.
   */
  constructor(public prs: SweepPr[]) {}

  /** @inheritdoc */
  openPrs(afterId: string | null, limit: number): Promise<SweepPr[]> {
    this.calls.push([afterId, limit]);

    return Promise.resolve(
      this.prs.filter((row) => afterId === null || row.id > afterId).slice(0, limit),
    );
  }
}

/** The outcome of a sync that found the PR still open. */
const OPEN: PrSyncOutcome = {
  prId: "pr",
  state: "verifying",
  revisionSeq: 1,
  newRevision: false,
  created: false,
  newlyMerged: false,
  runMerged: false,
};

/** A sync whose answer per PR number is given, an open outcome otherwise. */
function syncer(answers: Record<number, PrSyncOutcome | Error> = {}) {
  const sync = jest.fn((_org: string, _source: string, number: number) => {
    const answer = answers[number] ?? OPEN;

    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });

  return { sync } satisfies PrSweepSyncer;
}

describe("PrSweepService", () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("syncs every open PR on the page, with its own workspace and source", async () => {
    const store = new Store([pr(1, "s-a"), pr(2, "s-b")]);
    const prs = syncer();

    await expect(new PrSweepService(store, prs).sweep()).resolves.toEqual({
      synced: 2,
      merged: 0,
      closed: 0,
      runsMerged: 0,
      failed: 0,
      skipped: 0,
      pending: false,
    });
    expect(prs.sync.mock.calls).toEqual([
      ["org-1", "s-a", 1],
      ["org-1", "s-b", 2],
    ]);
  });

  it("counts a merge, the run it finished, and a close", async () => {
    const store = new Store([pr(1, "s-a"), pr(2, "s-a"), pr(3, "s-a")]);
    const prs = syncer({
      1: { ...OPEN, state: "merged", newlyMerged: true, runMerged: true },
      2: { ...OPEN, state: "closed" },
    });

    await expect(new PrSweepService(store, prs).sweep()).resolves.toMatchObject({
      synced: 3,
      merged: 1,
      runsMerged: 1,
      closed: 1,
    });
  });

  it("is bounded per sweep and resumes after the last PR of a full page", async () => {
    const all = Array.from({ length: MAX_PRS_PER_SWEEP + 5 }, (_, index) => pr(index + 1, "s-a"));
    const store = new Store(all);
    const prs = syncer();
    const sweep = new PrSweepService(store, prs);

    await expect(sweep.sweep()).resolves.toMatchObject({
      synced: MAX_PRS_PER_SWEEP,
      pending: true,
    });
    await expect(sweep.sweep()).resolves.toMatchObject({ synced: 5, pending: false });
    // A short page ends the pass: the next sweep starts from the first open PR again.
    await sweep.sweep();

    expect(store.calls).toEqual([
      [null, MAX_PRS_PER_SWEEP],
      [all[MAX_PRS_PER_SWEEP - 1].id, MAX_PRS_PER_SWEEP],
      [null, MAX_PRS_PER_SWEEP],
    ]);
    expect(prs.sync).toHaveBeenCalledTimes(MAX_PRS_PER_SWEEP + 5 + MAX_PRS_PER_SWEEP);
  });

  it.each(["rate_limit", "auth", "permission"] as const)(
    "stops a source refused with %s, and sweeps the others",
    async (errorClass) => {
      const store = new Store([
        pr(1, "s-limited"),
        pr(2, "s-fine"),
        pr(3, "s-limited"),
        pr(4, "s-limited"),
        pr(5, "s-fine"),
      ]);
      const prs = syncer({ 1: new TicketSourceError(errorClass, "the host said no") });

      await expect(new PrSweepService(store, prs).sweep()).resolves.toMatchObject({
        synced: 2,
        failed: 1,
        skipped: 2,
      });
      expect(prs.sync.mock.calls.map(([, , number]) => number).sort()).toEqual([1, 2, 5]);
    },
  );

  it("counts a PR whose sync failed otherwise, and carries on with its source", async () => {
    const store = new Store([pr(1, "s-a"), pr(2, "s-a"), pr(3, "s-a")]);
    const prs = syncer({
      1: new TicketSourceError("not_found", "gone"),
      2: new Error("deadlock detected"),
    });

    await expect(new PrSweepService(store, prs).sweep()).resolves.toMatchObject({
      synced: 1,
      failed: 2,
      skipped: 0,
    });
    expect(prs.sync).toHaveBeenCalledTimes(3);
  });

  it("does nothing when no PR is open", async () => {
    const prs = syncer();

    await expect(new PrSweepService(new Store([]), prs).sweep()).resolves.toMatchObject({
      synced: 0,
      pending: false,
    });
    expect(prs.sync).not.toHaveBeenCalled();
  });

  it("lets a failure to read the page reach the scheduler", async () => {
    const store = new Store([]);

    jest.spyOn(store, "openPrs").mockRejectedValue(new Error("database down"));

    await expect(new PrSweepService(store, syncer()).sweep()).rejects.toThrow("database down");
  });
});
