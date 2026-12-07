/**
 * The rows a push grant is decided from (DI.2,
 * [#1310](https://github.com/NobuData/ouroboros/issues/1310)) — reads only; a push writes no row
 * of its own beyond its audit trail and, for the result, an ingestion receipt.
 */

import { Injectable } from "@nestjs/common";

import type { Run } from "../db/schema";
import type { Writer } from "./ingest.repository";
import type { LatestGuardrail, PushPullRequest } from "./run-push.policy";

@Injectable()
export class RunPushRepository {
  /**
   * The run's latest verdict per guardrail check (`v_run_guardrails_latest`, V048/V148).
   *
   * @param writer - The connection or the open transaction.
   * @param run - The run.
   * @returns One row per check that has been evaluated, in no particular order.
   */
  async latestGuardrails(writer: Writer, run: string): Promise<LatestGuardrail[]> {
    const rows = await writer
      .selectFrom("v_run_guardrails_latest")
      .select(["check", "verdict", "mode", "change_set_seq"])
      .where("run_id", "=", run)
      .execute();

    return rows.map((row) => ({
      check: row.check,
      verdict: row.verdict,
      mode: row.mode,
      changeSetSeq: row.change_set_seq,
    }));
  }

  /**
   * The pull request a run is about, as the mirror holds it now (FQ.1,
   * [#2114](https://github.com/NobuData/ouroboros/issues/2114)) — read at grant time, so the
   * branch a pull-request run may push is the mirror's word rather than a value stored at open.
   *
   * @param writer - The connection or the open transaction.
   * @param run - The run.
   * @returns The head branch, the repository it lives in and whether it is a draft, or `undefined` when the run links
   *   no pull request — an issue run, or one whose mirror row was deleted.
   */
  async pullRequestOf(
    writer: Writer,
    run: Pick<Run, "organization_id" | "pull_request_id">,
  ): Promise<Omit<PushPullRequest, "repository"> | undefined> {
    if (run.pull_request_id === null) {
      return undefined;
    }

    const row = await writer
      .selectFrom("pull_requests")
      .select(["head_branch", "head_repository", "draft"])
      .where("id", "=", run.pull_request_id)
      .where("organization_id", "=", run.organization_id)
      .executeTakeFirst();

    return row === undefined
      ? undefined
      : { headBranch: row.head_branch, headRepository: row.head_repository, draft: row.draft };
  }
}
