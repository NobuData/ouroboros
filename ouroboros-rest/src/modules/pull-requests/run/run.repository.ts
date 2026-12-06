/**
 * The reads behind queueing a workflow on a pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 *
 * **A pull request and a repository meet through a ticket source.** `pull_requests` is keyed by
 * its source (V052) and `queue_items` by a `github_repos` row (V009); nothing joins the two but
 * the source's own configuration — a GitHub source names its owner as `config.login` and its
 * push target as the first of `config.repos`, which is the repository its pull requests are
 * opened in (`facts.repository.ts` reads the same pair). Both directions of that match live
 * here, in one fragment, so *which repository is this pull request in* has one answer.
 */

import { Injectable } from "@nestjs/common";
import { sql } from "kysely";

import { DatabaseService } from "../../db/db.service";
import type { PullRequestState, WorkflowStatus } from "../../db/schema";

/** Where a pull request lives: the source that mirrors it and the repository it targets. */
export interface PullRequestHome {
  /** `ticket_sources.id`. */
  readonly sourceId: string;
  /** `github_repos.id`. */
  readonly githubRepoId: string;
  /** The repository as `owner/name`. */
  readonly repository: string;
}

/** A mirrored pull request, as queueing reads it. */
export interface QueueablePullRequest {
  readonly id: string;
  readonly sourceId: string;
  readonly number: number;
  readonly title: string;
  readonly state: PullRequestState;
  /** `owner/name` of the repository the head branch lives in, or null when not known. */
  readonly headRepository: string | null;
}

/** One workflow, with the trigger of its version in force. */
export interface WorkflowTrigger {
  readonly status: WorkflowStatus;
  /** The published version in force, or null for a workflow with only a draft. */
  readonly version: number | null;
  /** `definition -> 'trigger'` of that version, unvalidated; null when nothing is in force. */
  readonly trigger: unknown;
}

/** The source ↔ repository match, written once. Aliases: `source`, `repo`, `org`. */
const SOURCE_MIRRORS_REPOSITORY = sql<boolean>`
  source.kind = 'github'
  and lower(source.config ->> 'login') = lower(org.login)
  and lower(source.config -> 'repos' ->> 0) = lower(repo.name)`;

@Injectable()
export class PullRequestRunRepository {
  /** @param database - The typed connection. */
  constructor(private readonly database: DatabaseService) {}

  /**
   * The source that mirrors a repository's pull requests.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param repositoryId - `github_repos.id`.
   * @returns The home, or `undefined` when the repository is not this workspace's or no GitHub
   *   source mirrors it. The oldest source wins when two name the same repository.
   */
  async homeOfRepository(
    organizationId: string,
    repositoryId: string,
  ): Promise<PullRequestHome | undefined> {
    const result = await sql<PullRequestHome>`
      select source.id as "sourceId",
             repo.id as "githubRepoId",
             org.login || '/' || repo.name as "repository"
        from ouroboros.github_repos repo
        join ouroboros.github_orgs org on org.id = repo.org_id
        join ouroboros.ticket_sources source on source.organization_id = org.organization_id
       where org.organization_id = ${organizationId}
         and repo.id = ${repositoryId}
         and ${SOURCE_MIRRORS_REPOSITORY}
       order by source.created_at, source.id
       limit 1`.execute(this.database.db);

    return result.rows[0];
  }

  /**
   * The repository a source's pull requests are in.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param sourceId - `ticket_sources.id`.
   * @returns The home, or `undefined` when the source's repository is not connected.
   */
  async homeOfSource(
    organizationId: string,
    sourceId: string,
  ): Promise<PullRequestHome | undefined> {
    const result = await sql<PullRequestHome>`
      select source.id as "sourceId",
             repo.id as "githubRepoId",
             org.login || '/' || repo.name as "repository"
        from ouroboros.ticket_sources source
        join ouroboros.github_orgs org on org.organization_id = source.organization_id
        join ouroboros.github_repos repo on repo.org_id = org.id
       where source.organization_id = ${organizationId}
         and source.id = ${sourceId}
         and ${SOURCE_MIRRORS_REPOSITORY}
       order by repo.id
       limit 1`.execute(this.database.db);

    return result.rows[0];
  }

  /**
   * One mirrored pull request of this workspace.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param pullRequestId - `pull_requests.id`.
   * @returns The pull request, or `undefined` — *no such row* and *somebody else's* alike.
   */
  async pullRequest(
    organizationId: string,
    pullRequestId: string,
  ): Promise<QueueablePullRequest | undefined> {
    const row = await this.database.db
      .selectFrom("pull_requests")
      .select(["id", "source_id", "external_number", "title", "state", "head_repository"])
      .where("organization_id", "=", organizationId)
      .where("id", "=", pullRequestId)
      .executeTakeFirst();

    return row === undefined
      ? undefined
      : {
          id: row.id,
          sourceId: row.source_id,
          number: row.external_number,
          title: row.title,
          state: row.state,
          headRepository: row.head_repository,
        };
  }

  /**
   * One workflow of this workspace, with the trigger of its version in force — through
   * `current_version`, for `trigger.repository.ts`' reason: a rollback moves the pointer, and the
   * version it points at is what a queued item is pinned to.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param slug - The workflow's slug.
   * @returns The workflow, or `undefined` when the workspace has none by that slug.
   */
  async workflowTrigger(
    organizationId: string,
    slug: string,
  ): Promise<WorkflowTrigger | undefined> {
    return this.database.db
      .selectFrom("workflows as w")
      .leftJoin("workflow_versions as v", (join) =>
        join.onRef("v.workflow_id", "=", "w.id").onRef("v.version", "=", "w.current_version"),
      )
      .select([
        "w.status as status",
        "w.current_version as version",
        sql<unknown>`${sql.ref("v.definition")} -> 'trigger'`.as("trigger"),
      ])
      .where("w.organization_id", "=", organizationId)
      .where("w.slug", "=", slug)
      .executeTakeFirst();
  }
}
