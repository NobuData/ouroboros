/**
 * The run ingestion contract — AP.1
 * ([#303](https://github.com/NobuData/ouroboros/issues/303)), decision **R2**.
 *
 * The same three layers as everywhere:
 *
 * ```
 * controller  the six routes, the request shapes    → ingest.controller.ts
 * service     the five steps, the refusals          → ingest.service.ts
 * repository  the statements, and nothing else      → ingest.repository.ts
 * ```
 *
 * plus three files that are neither: `ingest.transitions.ts` (the R1 state machine),
 * `ingest.pin.ts` (the pinned document, read) and `ingest.idempotency.ts` (what makes two
 * requests one). Each is pure, each has its own suite, and each is the sort of thing that
 * would otherwise become an unexplained branch inside the service.
 *
 * ---------------------------------------------------------------------------
 * **A module of its own rather than more controllers on `InternalModule`.**
 *
 * `InternalModule` is AD.3's surface, and its own docstring opens *"Two routes, and the
 * asymmetry between them is the ticket"*. Six ingestion routes are not that ticket: they
 * answer to the same caller behind the same secret, and they have a repository, a state
 * machine and a substitutable collaborator, which is the shape of a feature module
 * ([#30](https://github.com/NobuData/ouroboros/issues/30)) rather than of two more handlers.
 *
 * What *is* shared stays in `internal/`: the paths (one file, because five things agree about
 * them), the guard, the `@InternalOnly()` metadata and the principal. This module imports all
 * four and registers none of them — `InternalKeyGuard` is an `APP_GUARD` registered by
 * `InternalModule`, so it protects whatever carries `@InternalOnly()` wherever that route
 * lives, and `internal.module.spec.ts` asserts the complement: every route whose *path* is
 * under `/internal` carries the decorator. Neither half can be forgotten quietly, and neither
 * depends on this module being registered in any particular place.
 *
 * ---------------------------------------------------------------------------
 * **It receives `GUARDRAIL_SCHEDULER` from `GuardrailsModule`.**
 *
 * A change-set report triggers guardrail evaluation; AP.3
 * ([#305](https://github.com/NobuData/ouroboros/issues/305)) is what answers the four checks.
 * AP.1 bound the token to a scheduler that wrote the four rows as `pending`; AP.3 replaced that
 * binding with an import, and nothing in the service moved, because the trigger point, the
 * transaction and the *"no files, no evaluation"* rule are all AP.1's.
 *
 * It imports `GatesModule` for the gate engine's sink, which a judged change-set notifies after
 * its transaction commits (AX.2, [#358](https://github.com/NobuData/ouroboros/issues/358)).
 *
 * It imports `DecisionsModule` (BN.1, [#461](https://github.com/NobuData/ouroboros/issues/461)) for
 * the run plane's three Needs-You emitters: the guardrails' protected-path allow-once card, filed
 * after a report's `allowed_paths` refusal commits; the plan sign-off and needs-human hand-off
 * hooks, which the run plane calls when it reaches those states; and the spend-approval hook,
 * dormant until AF.4 (#237) enforces per-run caps.
 *
 * **It exports nothing.** Nothing inside this service should be opening runs: the contract
 * exists for a caller outside the process, and a second in-process consumer would be a sign
 * that the read-model had grown a second writer — which is exactly what decision R2 exists to
 * prevent.
 */

import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";

import { AdmissionModule } from "../admission/admission.module";
import { AuditModule } from "../audit/audit.module";
import { LifecycleStateModule } from "../lifecycle/lifecycle-state.module";
import { DbModule } from "../db/db.module";
import { DecisionsModule } from "../decisions/decisions.module";
import { GuardrailsModule } from "../guardrails/guardrails.module";
import { ProtectedPathEmitter } from "../guardrails/protected-path.emitter";
import { EngineModule } from "../engine/engine.module";
import { GithubModule } from "../github/github.module";
import { GatesModule } from "../pull-requests/gates/gates.module";
import { PullRequestsModule } from "../pull-requests/pull-requests.module";
import { PullRequestRunsModule } from "../pull-requests/run/run.module";
import { CodeModule } from "../research/code/code.module";
import { RoutingModule } from "../routing/routing.module";
import { SkillsModule } from "../skills/skills.module";
import { TicketSourcesModule } from "../ticket-sources/ticket-sources.module";
import { IngestController } from "./ingest.controller";
import { IngestRepository } from "./ingest.repository";
import { IngestService } from "./ingest.service";
import { PlanSignOffEmitter } from "./plan-sign-off.emitter";
import { QueueClaimController } from "./queue-claim.controller";
import { QueueClaimService } from "./queue-claim.service";
import { RunExecutionController } from "./run-execution.controller";
import { RunExecutionRepository } from "./run-execution.repository";
import { RunExecutionService } from "./run-execution.service";
import { RunNeedsHumanEmitter } from "./run-needs-human.emitter";
import { RunPullRequestController } from "./run-pull-request.controller";
import { RunPullRequestRepository } from "./run-pull-request.repository";
import { RunPullRequestService } from "./run-pull-request.service";
import { FixRoundLimitEmitter } from "./fix-round-limit.emitter";
import { RunBranchCleanupRepository } from "./run-branch-cleanup.repository";
import { RunBranchCleanupService } from "./run-branch-cleanup.service";
import { RunChainService } from "./run-chain.service";
import { RunFixController } from "./run-fix.controller";
import { RunFixService } from "./run-fix.service";
import { RunReviewController } from "./run-review.controller";
import { RunReviewService } from "./run-review.service";
import { RunPushController } from "./run-push.controller";
import { RunPushRepository } from "./run-push.repository";
import { RunPushService } from "./run-push.service";
import { RunSupervisor } from "./run-supervisor";
import { SpendApprovalEmitter } from "./spend-approval.emitter";

@Module({
  imports: [
    DbModule,
    GuardrailsModule,
    GatesModule,
    LifecycleStateModule,
    DecisionsModule,
    // The claim's live-run admission (DI.4, #1312).
    AdmissionModule,
    // The execution bridge (#160): the engine the supervisor resubmits runs to, the repository
    // ref a start hands out (its token opened per call), and the supervisor's timer.
    EngineModule,
    CodeModule,
    // The branch publisher (DI.2, #1310): whether the workspace holds a GitHub token, the
    // protected-branch read through its client, and the push's audit rows.
    GithubModule,
    AuditModule,
    // The draft PR publisher (DI.3, #1311): the PR plane's opener, sync and plan-criteria import,
    // and the providers by kind — whether a source can open pull requests at all.
    PullRequestsModule,
    // Chained workflows (FQ.2, #2115): the same queue write a person's *Run workflow* uses, so a
    // chained run is held to everything a queued one is.
    PullRequestRunsModule,
    TicketSourcesModule,
    // The start answer's task_models (DI.6, #1321): each inherited task's route, resolved.
    RoutingModule,
    // The start answer's skills (#2118): each skill-mode stage's registry copy.
    SkillsModule,
    ScheduleModule.forRoot(),
  ],
  controllers: [
    IngestController,
    QueueClaimController,
    RunExecutionController,
    RunPushController,
    RunPullRequestController,
    RunFixController,
    RunReviewController,
  ],
  providers: [
    IngestRepository,
    IngestService,
    QueueClaimService,
    ProtectedPathEmitter,
    PlanSignOffEmitter,
    RunNeedsHumanEmitter,
    FixRoundLimitEmitter,
    SpendApprovalEmitter,
    RunExecutionRepository,
    RunExecutionService,
    RunPushRepository,
    RunPushService,
    RunPullRequestRepository,
    RunPullRequestService,
    RunChainService,
    RunFixService,
    RunReviewService,
    RunBranchCleanupRepository,
    RunBranchCleanupService,
    RunSupervisor,
  ],
})
export class IngestModule {}
