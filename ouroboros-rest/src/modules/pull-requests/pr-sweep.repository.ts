/**
 * What the pull-request sweep reads: the next page of open mirrored PRs, across every workspace.
 *
 * FS.3 ([#2159](https://github.com/NobuData/ouroboros/issues/2159)). Like
 * `ticket-sources.repository.ts`'s `activeSources`, this takes no workspace: the caller is a timer,
 * not a request, and the work is every workspace's open PRs. What keeps that safe is that the rows
 * carry only ids and a number, and each is handed to `PrSyncService.sync` with its own workspace,
 * which reads its source inside that workspace again.
 *
 * **Open** is the host's open and the verification plane's three words for it (`verifying`,
 * `blocked`, `armed`). **Connected** is a source whose status is `active`: a paused source or one
 * in error is not polled, as the intake loop does not poll it.
 *
 * **Paged by id**, so a sweep resumes where the last one stopped, and a PR that leaves the open
 * states (merged or closed by the sync) drops out of the next page without moving anyone's place.
 */

import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../db/db.service";
import type { PullRequestState } from "../db/schema";

/** The states a PR is open in: the host's `open` and the plane's refinements of it. */
export const OPEN_PR_STATES: readonly PullRequestState[] = [
  "open",
  "verifying",
  "blocked",
  "armed",
];

/** One open mirrored PR, as much as a sync needs to find it. */
export interface SweepPr {
  /** `pull_requests.id`, the page's key. */
  readonly id: string;
  /** The PR's workspace. */
  readonly organizationId: string;
  /** The git-host source it lives on. */
  readonly sourceId: string;
  /** The host's number. */
  readonly number: number;
}

/** What the sweep reads: what its unit suite stands in for. */
export interface PrSweepStore {
  /**
   * The next open mirrored PRs of active sources, oldest id first.
   *
   * @param afterId - The last id the previous page ended at, or null to start from the beginning.
   * @param limit - The most rows to answer.
   * @returns Up to `limit` PRs whose id sorts after `afterId`.
   */
  openPrs(afterId: string | null, limit: number): Promise<SweepPr[]>;
}

/** The PostgreSQL {@link PrSweepStore}. */
@Injectable()
export class PrSweepRepository implements PrSweepStore {
  /**
   * @param database - The pool.
   */
  constructor(private readonly database: DatabaseService) {}

  /** @inheritdoc */
  async openPrs(afterId: string | null, limit: number): Promise<SweepPr[]> {
    let query = this.database.db
      .selectFrom("pull_requests as pr")
      // Through the view without the credential: the sweep never needs it here.
      .innerJoin("ticket_sources_public as source", "source.id", "pr.source_id")
      .select(["pr.id", "pr.organization_id", "pr.source_id", "pr.external_number"])
      .where("source.status", "=", "active")
      .where("pr.state", "in", OPEN_PR_STATES)
      .orderBy("pr.id", "asc")
      .limit(limit);

    if (afterId !== null) {
      query = query.where("pr.id", ">", afterId);
    }

    const rows = await query.execute();

    return rows.map((row) => ({
      id: row.id,
      organizationId: row.organization_id,
      sourceId: row.source_id,
      number: row.external_number,
    }));
  }
}
