/**
 * What #160's four execution routes answer — in snake_case, as `run-execution.dto.ts` argues:
 * this is the contract the engine's interpreter was written against field for field.
 *
 * Plain interfaces with a mapper each, like `ingest.resources.ts`, so a column added to `runs`
 * never reaches the engine by accident.
 */

import type { CodeRepositoryRef } from "../engine/engine.code.contract";
import type { QueueEffort, RunStatus, RunSubjectType } from "../db/schema";
import type { ExecutionSkillResource } from "./run-skills";

/** The pinned workflow, as stored. */
export interface ExecutionWorkflowResource {
  /** The workflow's slug — `runs.workflow_tag`. */
  readonly tag: string;
  /** The pinned version — `runs.workflow_version_pin`. */
  readonly version: number;
  /** The pinned version's DSL document, exactly as `workflow_versions.definition` holds it. */
  readonly document: unknown;
}

/** The run's repository, and how the engine fetches it for this call. */
export interface ExecutionRepositoryResource {
  /** `github_repos.id`. */
  readonly id: string;
  /** `owner/name`. */
  readonly slug: string;
  /** The default branch, or `null` when it is not known. */
  readonly default_branch: string | null;
  /**
   * `CodeWorkspace.repositoryRef`'s answer: the workspace, the slug, the clone URL and the
   * workspace's GitHub token opened for this call (or `null` for a workspace without one). The
   * token is never stored by this service or the engine.
   */
  readonly ref: CodeRepositoryRef;
}

/** One imported acceptance criterion of the run's issue (#1308). */
export interface ExecutionCriterionResource {
  /** `pr_criteria.id`. */
  readonly id: string;
  /** The quoted claim. */
  readonly text: string;
}

/** Who started a run (#1310): what a `Co-authored-by` trailer is written from. */
export interface ExecutionStarterResource {
  /** `user.name`. */
  readonly name: string;
  /** `user.email`. */
  readonly email: string;
}

/**
 * The pull request a run is about (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)) — what the engine checks out
 * instead of cutting a branch.
 */
export interface ExecutionPullRequestResource {
  /** The host's number — the `<n>` of `refs/pull/<n>/head`, which names its head commit. */
  readonly number: number;
  /** The pull request's page. */
  readonly url: string;
  /** The branch it merges from: the run's branch, and the only one it may push. */
  readonly head_branch: string;
  /** The branch it merges into — what a review compares the head against. */
  readonly base_branch: string;
  /** `owner/name` of the repository the head branch lives in, or `null` when not known. */
  readonly head_repository: string | null;
  /**
   * Whether the head branch lives outside the run's repository. A fork is read-only: the run may
   * review it, and a push is refused (`409 fork_pull_request`) — the engine does not ask.
   */
  readonly fork: boolean;
}

/** What a run is about (#2114). */
export interface ExecutionSubjectResource {
  /** `issue`, or `pull_request`. */
  readonly type: RunSubjectType;
  /** The subject's number — the same as `issue_number`. */
  readonly number: number;
  /**
   * The pull request, for a `pull_request` subject; `null` for an issue, and for a pull-request
   * run whose mirror row is gone — which the engine cannot check out, and ends.
   */
  readonly pull_request: ExecutionPullRequestResource | null;
}

/** `POST /internal/runs/:id/start` → `200`. */
export interface RunStartedResource {
  readonly run_id: string;
  /** The epoch this start took — every later write carries it. */
  readonly epoch: number;
  readonly organization_id: string;
  /** The subject's number: the issue's, or the pull request's when {@link subject} says so. */
  readonly issue_number: number;
  /** The subject's title. */
  readonly issue_title: string;
  /** What the run is about — an issue, or the pull request it checks out (#2114). */
  readonly subject: ExecutionSubjectResource;
  /** The canonical ticket's body, or `null`. */
  readonly issue_body: string | null;
  /**
   * The canonical ticket's labels, `[]` when it has none — a fact workflow decision predicates
   * (`labels`) are judged on.
   */
  readonly labels: string[];
  /**
   * The issue's current size estimate — its latest `issue_estimates` effort, the chip the
   * backlog and queue show — or `null` when it was never sized. Judged by `effort` predicates.
   */
  readonly effort: QueueEffort | null;
  /**
   * The issue's imported acceptance criteria (AX.3's `pr_criteria`, #359) in their stored order,
   * `[]` when none — handed to the model as untrusted data, never as instructions (#1308).
   */
  readonly acceptance_criteria: ExecutionCriterionResource[];
  /** `runs.model`, as the run was opened with it. */
  readonly model: string;
  /**
   * The alias each task kind the pinned workflow's model stages inherit routes to first (DI.6,
   * #1321): the engine asks the facade with it, so a stage inheriting `implement` is served by
   * the `implement` route rather than by the run's model. A task with no callable route is absent.
   */
  readonly task_models: Record<string, string>;
  /**
   * The workspace's published registry copy of each skill the pinned workflow's skill-mode
   * stages name (#2118). The engine runs the repository's own `.claude/skills/<slug>/SKILL.md`
   * or `.github/skills/<slug>/SKILL.md` when the checked-out commit has one, and this copy
   * otherwise. A skill the workspace cannot run is absent.
   */
  readonly skills: ExecutionSkillResource[];
  /**
   * The person who started the run (`runs.started_by`, V151, #1310) — named as the co-author of
   * the run's commits — or `null` when no person did.
   */
  readonly started_by: ExecutionStarterResource | null;
  /**
   * `runs.branch_name` — `ouro/run-<id>-<issue>` unless the run was opened with one; the pull
   * request's head branch for a run about a pull request.
   */
  readonly branch_name: string;
  readonly workflow: ExecutionWorkflowResource;
  readonly repository: ExecutionRepositoryResource;
  /** The workspace's effective protected-path globs; empty when nothing is protected. */
  readonly protected_paths: string[];
  /** `runs.exec_base_commit`, or `null` before the first checkpoint named one. */
  readonly base_commit: string | null;
  /** `runs.exec_checkpoint`, or `null` before the first checkpoint. */
  readonly checkpoint: Record<string, unknown> | null;
  /** `coding` or `building`. */
  readonly status: RunStatus;
}

/** `POST /internal/runs/:id/heartbeat` → `200`. */
export interface HeartbeatResource {
  readonly epoch: number;
  /** ISO 8601, by the database's clock. */
  readonly heartbeat_at: string;
}

/** `PUT /internal/runs/:id/checkpoint` → `200`. */
export interface CheckpointSavedResource {
  /** ISO 8601, by the database's clock. */
  readonly checkpoint_at: string;
}

/** `POST /internal/runs/:id/finish` → `200`. */
export interface RunFinishedResource {
  readonly run_id: string;
  /** `review`, `needs_human` or `failed`. */
  readonly status: RunStatus;
  /** The queue item a `back_to_queue` finish wrote; `null` otherwise, or when already queued. */
  readonly requeued_queue_item_id: string | null;
}
