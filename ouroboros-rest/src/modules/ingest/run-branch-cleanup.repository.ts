/**
 * Which verification branches are still on the host
 * ([#2149](https://github.com/NobuData/ouroboros/issues/2149)) — one read.
 *
 * No table of its own: the audit trail already says it. `run.push_granted` and `run.branch_pushed`
 * name every branch a run was allowed to write, and `run.branch_deleted` says the clean-up dealt
 * with it.
 */

import { Injectable } from "@nestjs/common";
import { sql } from "kysely";

import {
  RUN_BRANCH_DELETED_EVENT,
  RUN_BRANCH_PUSHED_EVENT,
  RUN_PUSH_GRANTED_EVENT,
} from "../audit/audit.events";
import { DatabaseService } from "../db/db.service";
import { SCHEMA_NAME } from "../db/schema";
import { EXECUTABLE_RUN_STATUSES } from "./run-execution.repository";

/** An ended pull-request run whose verification branch may still be on the host. */
export interface PendingBranchRun {
  readonly id: string;
  readonly organization_id: string;
  readonly github_repo_id: string;
  /** The pull request's number — the second half of the branch's name. */
  readonly issue_number: number;
  readonly started_by: string | null;
}

@Injectable()
export class RunBranchCleanupRepository {
  /** @param database - The connection. */
  constructor(private readonly database: DatabaseService) {}

  /**
   * Pull-request runs that no longer execute (any status but `coding` and `building`), were
   * granted or reported a push of their own verification branch, and have no `run.branch_deleted`
   * row as new as the latest of those. So a push reported after a deletion — one in flight when
   * the run was cancelled — makes the run pending again.
   *
   * Newest push first, so runs GitHub cannot be asked about right now do not hold up fresh ones.
   *
   * @param limit - The most to answer.
   * @returns The runs.
   */
  async pending(limit: number): Promise<PendingBranchRun[]> {
    const schema = sql.id(SCHEMA_NAME);
    const { rows } = await sql<PendingBranchRun>`
      select r.id, r.organization_id, r.github_repo_id, r.issue_number, r.started_by
        from ${schema}.runs r
       cross join lateral (
             select max(e.occurred_at) as at
               from ${schema}.audit_events e
              where e.organization_id = r.organization_id
                and e.subject_id = r.id::text
                and e.subject_type = 'run'
                and e.action in (${RUN_PUSH_GRANTED_EVENT}, ${RUN_BRANCH_PUSHED_EVENT})
                and e.detail->>'branch' = 'ouro/run-' || r.id || '-' || r.issue_number
             ) pushed
       where r.subject_type = 'pull_request'
         and r.status not in (${sql.join([...EXECUTABLE_RUN_STATUSES])})
         and pushed.at is not null
         and not exists (
             select 1
               from ${schema}.audit_events d
              where d.organization_id = r.organization_id
                and d.subject_id = r.id::text
                and d.subject_type = 'run'
                and d.action = ${RUN_BRANCH_DELETED_EVENT}
                and d.occurred_at >= pushed.at)
       order by pushed.at desc
       limit ${limit}
    `.execute(this.database.db);

    return rows;
  }
}
