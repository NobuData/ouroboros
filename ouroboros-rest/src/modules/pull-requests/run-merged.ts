/**
 * Finalise the run that opened a pull request as `merged`: the one write both paths that see a
 * merge make.
 *
 * The merge executor (AX.4, [#360](https://github.com/NobuData/ouroboros/issues/360)) makes it
 * inside the merge's transaction. Since FS.3 ([#2159](https://github.com/NobuData/ouroboros/issues/2159))
 * the PR sync also makes it, in the transaction that first mirrors a merge, so a person who
 * merges on the host finalises the run too. Sharing the statement keeps the two the same:
 *
 * ```
 * runs.status → merged · finished_at · pr_number      only while the run is unfinished
 *   └─ run.merged + pr.merged webhook events · the loop-finished chat card   same transaction
 * ```
 *
 * **Once.** A run that has already finished keeps its outcome, and the events are queued only
 * when this write moved it. So whichever path comes second (the executor's own post-merge sync,
 * or a sweep after a hand merge) changes nothing.
 */

import { sql, type Transaction } from "kysely";

import { enqueueLoopFinished } from "../chat/chat.outbox";
import type { Database } from "../db/schema";
import { RUN_EVENT_COLUMNS, enqueueRunEvent } from "../webhooks/webhook.run-events";

/**
 * Move a run to `merged`, with its events, inside the caller's transaction.
 *
 * @param trx - The transaction the merge is recorded in.
 * @param organizationId - The PR's workspace; a run in another workspace is never touched.
 * @param runId - The run that opened the PR.
 * @param prNumber - The PR's number, for the *Issue → PR* column.
 * @returns Whether the run moved: false when it had already finished or is not the workspace's.
 */
export async function finalizeMergedRun(
  trx: Transaction<Database>,
  organizationId: string,
  runId: string,
  prNumber: number,
): Promise<boolean> {
  const merged = await trx
    .updateTable("runs")
    .set({ status: "merged", finished_at: sql<Date>`now()`, pr_number: prNumber })
    .where("id", "=", runId)
    .where("organization_id", "=", organizationId)
    // A run that already finished keeps its outcome.
    .where("finished_at", "is", null)
    .returning(RUN_EVENT_COLUMNS)
    .executeTakeFirst();

  if (merged === undefined) return false;

  // `run.merged` and `pr.merged` for the webhook pipeline (#487), in the merge's transaction.
  await enqueueRunEvent(trx, "merged", merged);
  // And the *loop finished* card, wherever the workspace routes it (#536): the same
  // transaction, so the card is intended exactly when the run is merged.
  await enqueueLoopFinished(trx, organizationId, runId);

  return true;
}
