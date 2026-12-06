import { Module, type DynamicModule } from "@nestjs/common";

import { BetterAuthModule } from "../../auth/auth.module";
import { AuditModule } from "../audit/audit.module";
import { DecisionsModule } from "../decisions/decisions.module";
import { InboxActionsModule } from "../inbox-actions/inbox-actions.module";
import { InboxChannelsModule } from "../inbox-channels/inbox-channels.module";
import { InboxPoliciesModule } from "../inbox-policies/inbox-policies.module";
import { BacklogModule } from "../backlog/backlog.module";
import { BacklogSyncModule } from "../backlog-sync/backlog-sync.module";
import { AuthModule } from "../auth/auth.module";
import { ConfigurationModule } from "../config/config.module";
import type { Configuration } from "../config/configuration";
import { DashboardModule } from "../dashboard/dashboard.module";
import { QueueModule } from "../queue/queue.module";
import { RunsModule } from "../runs/runs.module";
import { DbModule } from "../db/db.module";
import { DetectionModule } from "../detection/detection.module";
import { EngineModule } from "../engine/engine.module";
import { EstimationModule } from "../estimation/estimation.module";
import { GithubModule } from "../github/github.module";
import { HealthModule } from "../health/health.module";
import { FarmModule } from "../farm/farm.module";
import { FarmArtifactsModule } from "../farm/artifacts/artifacts.module";
import { FarmSourceModule } from "../farm/source/source.module";
import { FarmDispatchModule } from "../farm/dispatch/dispatch.module";
import { FarmGatewayModule } from "../farm/gateway/gateway.module";
import { FarmConfigModule } from "../farm/config/farm-config.module";
import { FarmFleetModule } from "../farm/fleet/fleet.module";
import { FarmAlertsModule } from "../farm/alerts/alerts.module";
import { FarmLogsModule } from "../farm/logs/logs.module";
import { FarmInstallerModule } from "../farm/installer/installer.module";
import { IngestModule } from "../ingest/ingest.module";
import { RunBuildsModule } from "../run-builds/run-builds.module";
import { ControlsModule } from "../controls/controls.module";
import { InternalModule } from "../internal/internal.module";
import { OnboardingModule } from "../onboarding/onboarding.module";
import { PreferencesModule } from "../preferences/preferences.module";
import { AccountsModule } from "../accounts/accounts.module";
import { PricingModule } from "../pricing/pricing.module";
import { ProviderHealthModule } from "../provider-health/provider-health.module";
import { ProviderConnectionsModule } from "../provider-connections/provider-connections.module";
import { ProvidersModule } from "../providers/providers.module";
import { RegistryReadModule } from "../registry-read/registry-read.module";
import { RegistryModule } from "../registry/registry.module";
import { ReplayEstimatesModule } from "../replay-estimates/replay-estimates.module";
import { BriefsModule } from "../research/briefs/briefs.module";
import { InvestigationLifecycleModule } from "../research/lifecycle/lifecycle.module";
import { RoadmapPipelineModule } from "../research/pipeline/pipeline.module";
import { RegressionWatchModule } from "../research/watch/watch.module";
import { InvestigationLoopModule } from "../research/loop/investigation-loop.module";
import { ResearchModule } from "../research/research.module";
import { ResearchToolsModule } from "../research/tools/research-tools.module";
import { RoutingModule } from "../routing/routing.module";
import { LifecycleModule } from "../lifecycle/lifecycle.module";
import { LoopModule } from "../loop/loop.module";
import { LoopReadinessModule } from "../loop/readiness.module";
import { AdmissionModule } from "../admission/admission.module";
import { GuardrailModesModule } from "../guardrails/guardrail-modes.module";
import { MembersModule } from "../members/members.module";
import { ServiceAccountsModule } from "../service-accounts/service-accounts.module";
import { WebhooksModule } from "../webhooks/webhooks.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { NotificationRoutesModule } from "../notification-routes/notification-routes.module";
import { ChatModule } from "../chat/chat.module";
import { ChatMirrorModule } from "../chat-mirror/chat-mirror.module";
import { SlackModule } from "../slack/slack.module";
import { ChatopsModule } from "../chatops/chatops.module";
import { RetentionModule } from "../retention/retention.module";
import { AuditPlaneModule } from "../audit-plane/audit-plane.module";
import { SettingsModule } from "../settings/settings.module";
import { PathPreviewModule } from "../policies/path-preview.module";
import { PoliciesModule } from "../policies/policies.module";
import { InsightsModule } from "../insights/insights.module";
import { AnalyzerModule } from "../analyzer/analyzer.module";
import { SkillsModule } from "../skills/skills.module";
import { PlaybooksModule } from "../playbooks/playbooks.module";
import { EnvRecipesModule } from "../env-recipes/env-recipes.module";
import { RepoMapModule } from "../repo-map/repo-map.module";
import { FactsModule } from "../facts/facts.module";
import { FactProposersModule } from "../fact-proposers/proposers.module";
import { RuleImportModule } from "../knowledge-import/rule-import.module";
import { ContextAssemblyModule } from "../context-assembly/context-assembly.module";
import { TenancyModule } from "../tenancy/tenancy.module";
import { VaultModule } from "../vault/vault.module";
import { PlanningModule } from "../planning/planning.module";
import { PullRequestsModule } from "../pull-requests/pull-requests.module";
import { PullRequestRunsModule } from "../pull-requests/run/run.module";
import { TestResultsModule } from "../test-results/test-results.module";
import { FlakesModule } from "../flakes/flakes.module";
import { TriageModule } from "../triage/triage.module";
import { TestResultsReadModule } from "../test-results-read/results.module";
import { TicketSourcesModule } from "../ticket-sources/ticket-sources.module";
import { WorkflowsModule } from "../workflows/workflows.module";
import { CopilotModule } from "../copilot/copilot.module";
import { DryRunsModule } from "../dry-runs/dry-runs.module";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";

/**
 * The root module — the heartbeat, and the place every feature module is imported.
 *
 * `src/modules/` is one directory per concern. `health`
 * ([#29](https://github.com/NobuData/ouroboros/issues/29)), `db`
 * ([#30](https://github.com/NobuData/ouroboros/issues/30)), `tenancy`
 * ([#31](https://github.com/NobuData/ouroboros/issues/31)), `auth`
 * ([#33](https://github.com/NobuData/ouroboros/issues/33)) and now `engine`
 * ([#35](https://github.com/NobuData/ouroboros/issues/35)) are in. Each arrives as a sibling
 * directory and one entry in the `imports` below, so what a module contributes is visible
 * in one line here rather than spread through the tree.
 *
 * `AuthModule` is imported before `TenancyModule` for a reason that is not alphabetical:
 * it registers the global session guard, and reading this list top to bottom should say
 * *authentication, then the routes it protects* rather than leave the reader to discover
 * the guard inside a module three lines further down. `EngineModule` comes after both,
 * which is the same thought once more: its one route is authenticated and tenant-optional,
 * and it is a route only because both guards are already registered above it.
 * `PreferencesModule` ([#649](https://github.com/NobuData/ouroboros/issues/649)) follows
 * for the same reason again — two authenticated, tenant-optional routes, listed after the
 * guards they depend on. `DashboardModule`
 * ([#70](https://github.com/NobuData/ouroboros/issues/70)) is the first module
 * whose route is tenant-*required* without naming a workspace in its path: it reads the one
 * `TenancyModule`'s guard resolved from the session, which is why it is listed after it and
 * could not be listed before. `RunsModule`
 * ([#71](https://github.com/NobuData/ouroboros/issues/71)) and `QueueModule`
 * ([#73](https://github.com/NobuData/ouroboros/issues/73)) follow — the paged
 * drill-ins over the same read-model, tenant-required the same way, listed beside the
 * aggregate they page. `SettingsModule`
 * ([#74](https://github.com/NobuData/ouroboros/issues/74)) is the page's one
 * write, tenant-required again and the first module outside `tenancy` to lean on the roles
 * guard — registered globally by `TenancyModule`, which is one more reason nothing here
 * could precede it.
 *
 * `PricingModule` ([#586](https://github.com/NobuData/ouroboros/issues/586)) follows it, and
 * is the first module here whose reason for existing is only half its routes. Its three
 * `/api/v1/registry/prices` operations are tenant-required and role-gated exactly as the
 * settings write is, so its position says the same thing theirs does; what is new is that it
 * *exports* a provider. DASH-J.4 (#92), Z.5 (#198), AB.4 (#210) and CH.5 (#588) all have to
 * answer *what does this model cost*, and importing this module is what stops that being four
 * answers.
 *
 * `RegistryModule` ([#189](https://github.com/NobuData/ouroboros/issues/189)) follows it and
 * has no routes at all, so its position says nothing about middleware. It is here for the
 * reason `DbModule` and `VaultModule` are — a provider has to be *in* the running
 * application to be injectable — and it is listed *before* `VaultModule` because
 * `VaultModule` now imports it: the vault's re-encryption sweep reaches
 * `provider_connections.credentials_encrypted` through this module's store. Its own reason
 * for having no controller is decision **M2**: the CRUD over V015's two tables belongs to
 * mockup 07 and mockup 21, and Z.2
 * ([#195](https://github.com/NobuData/ouroboros/issues/195)) is what gives the alias list a
 * route.
 *
 * `VaultModule` ([#222](https://github.com/NobuData/ouroboros/issues/222)) closes the list,
 * and breaks its pattern: it declares no controller and no route, so its position says
 * nothing about middleware or guards. It is listed for the reason `DbModule` is — a provider
 * has to be *in* the running application to be injectable into the modules that will come to
 * need it (AD.2, AC.2/3/5), and because its key wrapper decodes `OURO_VAULT_MASTER_KEY` when
 * it is constructed, which is at boot. A deployment with a malformed key therefore fails
 * while it is starting rather than on the first credential anybody stores.
 *
 * `RegistryReadModule` ([#588](https://github.com/NobuData/ouroboros/issues/588)) follows
 * `VaultModule`, and it is listed after it rather than beside `RegistryModule` because it
 * *imports* the vault: mockup 21's inspector draws a masked key on its provider line, and there
 * is no stored suffix to read. Its one route — `GET /api/v1/registry`, the composed
 * allowed-models payload — is tenant-required and readable by every role, which says nothing
 * new about middleware. Why it is a module of its own rather than a fourth controller in
 * `RegistryModule` is `registry-read.module.ts`'s header, and the short version is that
 * `VaultModule` imports `RegistryModule`, so the alternative was a cycle. Its position in this
 * list is otherwise free: `@Get()` on a `registry` controller matches that path exactly, so it
 * cannot shadow the `registry/…` routes `PricingModule` and `RegistryModule` mount.
 *
 * `ProviderHealthModule` ([#196](https://github.com/NobuData/ouroboros/issues/196)) follows
 * it, and it is the first module in this list that could not have been placed
 * before another one for a reason that is not about guards: it *imports* the vault, because
 * validating a provider key means presenting it. Its one route is tenant-required and
 * readable by every role, which says nothing new; what is new is that it is also the first
 * module here to run **periodic work**. It brings `@nestjs/schedule` and a sweep that starts
 * on `onApplicationBootstrap`, so a process that has this module in it is a process that
 * makes outbound requests nobody asked for — see that module's header for the rules that
 * keeps honest, and `vault.rotation.ts`'s for what this service looked like before it.
 *
 * `ProvidersModule` ([#216](https://github.com/NobuData/ouroboros/issues/216)) follows it and
 * is the quietest entry in this list: no controller, no route, no import of its own, and — for
 * now — no adapters. It is here for the reason `VaultModule` is, one ticket earlier in its own
 * life: `ModelProviderRegistry` has to be *in* the running application before AD.2
 * ([#223](https://github.com/NobuData/ouroboros/issues/223)) and AE.4
 * ([#230](https://github.com/NobuData/ouroboros/issues/230)) can inject it, and AC.2–AC.5 each
 * register their adapter by adding one line to that module rather than by touching this one.
 * Until they do, every kind is an honest `501` — see `providers/provider.registry.ts`.
 *
 * `ProviderConnectionsModule` ([#223](https://github.com/NobuData/ouroboros/issues/223)) is
 * next, and it is the surface the entry above was waiting for: `/api/v1/providers`, the
 * add/reveal/rotate/edit/delete lifecycle over V015's `provider_connections`. Its position
 * says two things. It is after `TenancyModule`, because every one of its six routes is
 * tenant-required and four of them are role-gated — the workspace is the session's and never
 * the path's, which for rows carrying sealed credentials is not a stylistic preference. And
 * it is after `VaultModule`, `ProvidersModule` and `RegistryModule`, because it injects a
 * provider from each: the envelope encryption that seals a credential, the adapter registry
 * that live-validates one before it is stored, and the alias resolution that turns Y.1's
 * foreign key into a `409` naming what depends on a connection.
 *
 * `BetterAuthModule` is the exception to that reading and comes first, from `src/auth/`
 * rather than from `src/modules/` ([#701](https://github.com/NobuData/ouroboros/issues/701)).
 * It declares no controller and protects nothing: it mounts a handler on the HTTP adapter
 * at `/api/auth/*` and re-adds the body parsers `src/application.ts` switched off for
 * everything else. Both are middleware, both apply to routes no module below has declared
 * yet, and Nest registers middleware in the order the modules are listed — so first is
 * where a body parser every other module's routes depend on belongs. It sits *beside*
 * `AuthModule` rather than replacing it for now: the sign-in that works today is still
 * #33's, and [#702](https://github.com/NobuData/ouroboros/issues/702) and
 * [#703](https://github.com/NobuData/ouroboros/issues/703) are what move people over and
 * delete it.
 *
 * `RoutingModule` ([#194](https://github.com/NobuData/ouroboros/issues/194)) follows them and
 * is another entry with no controller of its own — it contributes one injectable,
 * `ResolutionService`, and the HTTP surfaces over it are Z.2's (#195) and Z.4's (#197) to add.
 * Its position is after `ProviderHealthModule` for a reason that is not about guards: it
 * imports that module, because decision **M6** says resolution consumes health *snapshots* as
 * pure inputs rather than checking anything itself, and the import is where that is visible.
 *
 * `BacklogSyncModule` ([#102](https://github.com/NobuData/ouroboros/issues/102)) follows
 * `GithubModule`, and it is the **second** module here to run periodic work — the first since
 * `ProviderHealthModule` brought `@nestjs/schedule` in. It has no controller: the manual
 * re-sync and the sync-status endpoint are M.4's
 * ([#113](https://github.com/NobuData/ouroboros/issues/113)) and live in `BacklogModule`
 * below, and what this ticket contributes is the cycle they call. Its position is about its
 * imports rather than about
 * middleware — it needs `GithubModule`'s client factory and credentials service, so it cannot
 * precede it — and the consequence of listing it at all is the same one `ProviderHealthModule`
 * carries: a process with this module in it makes outbound requests to github.com that nobody
 * asked for, on a jittered timer, as soon as a workspace has a token and an enabled repository.
 *
 * `EstimationModule` ([#107](https://github.com/NobuData/ouroboros/issues/107)) follows it,
 * and the two are one pipeline read in order: the sync mirrors an issue as `unsized` and hands
 * it over, and this is what moves it to `sized` or `needs_human`. It is listed after the module
 * that imports it, which is redundant to Nest and deliberate here — a module that only ever
 * appeared as somebody else's import would make *"does this process size issues"* a question
 * you answer by reading a second file. It brings the third periodic loop, and unlike the other
 * two that loop knocks on nothing outside this deployment: it is one indexed query looking for
 * rows a restart stranded mid-estimate. Since L.4
 * ([#108](https://github.com/NobuData/ouroboros/issues/108)) it also declares two routes, and
 * they are under **`BacklogModule`'s** prefix: `POST /api/v1/backlog/{id}/estimate` and
 * `POST /api/v1/backlog/estimate-all` are the pipeline's only external trigger, so they live
 * with the pipeline and answer where a client looks for them — `AuditModule` and
 * `ProviderConnectionsModule` share a prefix on the same argument. Unlike that pair this one
 * carries **no ordering rule**: all four paths under `/backlog` are distinguished before any
 * parameter is reached, and `estimation.controller.ts` records why.
 *
 * `BacklogModule` ([#113](https://github.com/NobuData/ouroboros/issues/113)) is the intake
 * screen's HTTP surface, and it is the sync's two modules read the other way round: it
 * declares routes and no loop, exactly as `BacklogSyncModule` declares a loop and no routes.
 * It is listed after both of the modules it imports — the sync, for the report and the
 * scheduler its status and trigger read, and `GithubModule`, for whether a workspace has a
 * token and for the rate guard. Its prefix is `/api/v1/backlog`, which M.1's listing
 * ([#110](https://github.com/NobuData/ouroboros/issues/110)) will share: two controllers under
 * one prefix is ordinary, and no path here can be shadowed by one — `sync-status` and `sync`
 * are literal segments, so a later `{number}` route matches neither.
 *
 * `WorkflowsModule` ([#133](https://github.com/NobuData/ouroboros/issues/133),
 * [#135](https://github.com/NobuData/ouroboros/issues/135),
 * [#134](https://github.com/NobuData/ouroboros/issues/134)) is the workflow domain: the DSL
 * validator P.2 landed, P.4's registry and rail statistics over V029's `workflows`, and — since
 * P.3 — the seven routes of the lifecycle under `/api/v1/workflows`. Two of the modules above
 * it consume the registry: `EstimationModule` for the tags an estimate may name,
 * `BacklogModule` for the ones a bulk queue write accepts.
 *
 * It declared no route until P.3 and was listed here for the reason `RegistryModule`,
 * `VaultModule` and `BacklogSyncModule` are — a provider has to be *in* the running application
 * to be injectable — so its position is about what depends on it rather than about routing. It
 * is after `EngineModule`, which it now imports for the publish gate's second opinion
 * ([#144](https://github.com/NobuData/ouroboros/issues/144)); Nest resolves the graph either
 * way, and the ordering is the statement. No path under `/api/v1/workflows` can be shadowed:
 * nothing else in this list claims the prefix.
 *
 * `TicketSourcesModule` ([#139](https://github.com/NobuData/ouroboros/issues/139)) is the
 * fifth in that position, and the second module here that is a background loop and nothing
 * else. What it provides is Q.2's pluggable intake: the `TicketSourceProvider` SPI, the
 * registry that resolves one from `ticket_sources.kind`, and the source-agnostic sync loop
 * that fills V030's `tickets`. Its routes are Q.4's
 * ([#141](https://github.com/NobuData/ouroboros/issues/141)).
 *
 * It sits **beside** `BacklogSyncModule` rather than replacing it, and the pair is worth
 * reading together: that loop is GitHub-shaped and fills `github_issues`, this one is
 * source-agnostic and fills `tickets`, and Q.3
 * ([#140](https://github.com/NobuData/ouroboros/issues/140)) is the ticket that turns the
 * first into a provider behind the second and retires it. In this release the new loop makes
 * no outbound request at all — its provider list is empty, which
 * `ticket-sources/ticket-source.registry.ts` argues is the honest state of a build that has
 * shipped the interface and not yet the implementation.
 *
 * `InternalModule` ([#224](https://github.com/NobuData/ouroboros/issues/224)) is last, and
 * its position is the only one it could have. It registers a global guard, and Nest runs
 * global guards in the order their modules are initialised — so being listed after
 * `BetterAuthModule` and `TenancyModule` is what lets its two routes be `@AllowAnonymous()`
 * without being public: the session guard steps aside for them, the tenant guard steps aside
 * behind it, and `InternalKeyGuard` then refuses anything that cannot prove it came from
 * inside the network. It is also the first module here whose routes are *not* under
 * `/api/v1`, which `src/application.ts` and `src/modules/internal/internal.paths.ts` between
 * them make true.
 *
 * `errors` is the exception to that shape and has no module: it holds the envelope every
 * failure is answered in, and the filter and pipe that produce it are registered on the
 * *application* rather than on a module, in `src/application.ts`, because they apply to
 * routes no module declared — a path nothing claims, a body the parser refused.
 *
 * `DbModule` is imported here rather than only by the feature modules that need a
 * repository, and that is deliberate: the pool has to be *in* the running application for
 * its shutdown hook to be called at all, and a connection that learns to drain only once
 * something is already using it drains for the first time in production. `TenancyModule`
 * imports it too, and that is not redundant — the import there is what makes
 * `DatabaseService` injectable into its repositories, and what makes "who can reach the
 * tenancy schema" a question the `imports` lists answer.
 *
 * The root is registered through {@link forRoot} rather than as a plain class, because
 * configuration is validated before the application is built and has to be handed *in* —
 * see `../config/config.module.ts` for why that ordering is not negotiable. Feature
 * modules are imported there rather than by the decorator for the same reason: they read
 * configuration, so a tree assembled without it would fail to resolve them, and the
 * decorator is what a suite that only wants the heartbeat compiles.
 */
@Module({
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  /**
   * Assemble the application's module tree around a validated configuration.
   *
   * @param configuration - The validated configuration, from `loadConfiguration`.
   * @returns The root module, with configuration registered globally.
   */
  static forRoot(configuration: Configuration): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigurationModule.forRoot(configuration),
        BetterAuthModule,
        DbModule,
        HealthModule,
        AuthModule,
        TenancyModule,
        EngineModule,
        PreferencesModule,
        AccountsModule,
        DashboardModule,
        RunsModule,
        QueueModule,
        SettingsModule,
        PricingModule,
        RegistryModule,
        VaultModule,
        RegistryReadModule,
        ProviderHealthModule,
        ProvidersModule,
        // Before `ProviderConnectionsModule`, and the order is a rule rather than a
        // preference: `AuditController` serves `GET /api/v1/providers/audit` and
        // `ProviderConnectionsController` serves `GET /api/v1/providers/{id}`. A router
        // matches in registration order, so with these two swapped a request for the trail
        // becomes a request for a connection whose id is the word *audit* — refused as a
        // `422` by `ConnectionParams`, on a route that exists. `audit.integration-spec.ts`
        // asserts the consequence rather than this list, which is what keeps the guarantee
        // when somebody sorts the imports.
        AuditModule,
        ProviderConnectionsModule,
        RoutingModule,
        // CM.3 ([#622](https://github.com/NobuData/ouroboros/issues/622)) — the composer's scope
        // and cost estimate under `/api/v1/research/estimates`. After `RoutingModule` and
        // `PricingModule`, whose exported services it consumes; its `/research` prefix is its own.
        ResearchModule,
        // CL.1 ([#614](https://github.com/NobuData/ouroboros/issues/614)) — the research tool SPI
        // and the engine's one way to a tool, `POST /internal/research/tools/:slug/:op`. Outside
        // `/api`, behind the internal key, so its position carries no routing rule.
        ResearchToolsModule,
        // CM.1 ([#620](https://github.com/NobuData/ouroboros/issues/620)) — the investigation
        // loop's control-plane half: `/internal/research/investigations/:id/*`, the dispatcher
        // and the resume pass. After the two research modules it reads from; outside `/api`.
        InvestigationLoopModule,
        // CM.2 ([#621](https://github.com/NobuData/ouroboros/issues/621)) — a brief, read: the
        // read model, sources ledger and Markdown export under
        // `/api/v1/research/investigations/:investigationId/*`, and the matrix builder the loop
        // calls. Its paths share no segment with the other `/research` controllers.
        BriefsModule,
        InvestigationLifecycleModule,
        RegressionWatchModule,
        RoadmapPipelineModule,
        // CD.3 ([#561](https://github.com/NobuData/ouroboros/issues/561)) — the infra replay
        // estimators and the dry-run harness's one way to them, `POST
        // /internal/dry-runs/:id/replay-estimates`. Outside `/api`, behind the internal key, so
        // its position carries no routing rule.
        ReplayEstimatesModule,
        // K.3 ([#101](https://github.com/NobuData/ouroboros/issues/101)) — the GitHub token
        // and the API client. After `VaultModule`, which seals the token, and after
        // `AuditModule`, which records who set it; its own `/settings/github-token` path
        // cannot collide with `SettingsModule`'s `/settings/auto-merge`, so its position
        // among the tenant-required modules carries no routing rule of its own.
        GithubModule,
        // BR.5 ([#489](https://github.com/NobuData/ouroboros/issues/489)) — the Danger zone under
        // `/api/v1/settings/lifecycle`. After `GithubModule`, whose token a disconnect clears; a
        // distinct literal segment beside `/settings/auto-merge` and `/settings/github-token`.
        LifecycleModule,
        // BQ.3 ([#482](https://github.com/NobuData/ouroboros/issues/482)) — data-retention tiers under
        // `/api/v1/settings/retention`, and the policy service every sweep reads: a distinct
        // literal segment beside the other settings routes.
        RetentionModule,
        // BR.2 ([#486](https://github.com/NobuData/ouroboros/issues/486)) — the Audit Log card under
        // `/api/v1/settings/audit` (a distinct literal segment beside the other settings routes),
        // and the `audit` tier's purge. After `RetentionModule` and `AuditModule`, which it imports.
        AuditPlaneModule,
        // BR.1 ([#485](https://github.com/NobuData/ouroboros/issues/485)) — the Members & Roles card
        // under `/api/v1/settings/members` and service accounts under
        // `/api/v1/settings/service-accounts`: distinct literal segments beside the other
        // settings routes. `ServiceAccountsModule` also authenticates `Bearer orb_svc_…` tokens
        // (middleware on every route), after `VaultModule` and `AuditModule`, which it imports.
        MembersModule,
        ServiceAccountsModule,
        // BR.3 ([#487](https://github.com/NobuData/ouroboros/issues/487)) — outbound webhooks
        // under `/api/v1/settings/webhooks`, a distinct literal segment beside the other settings
        // routes, and the dispatcher that drains `webhook_outbox` on a timer.
        WebhooksModule,
        // BR.4 ([#488](https://github.com/NobuData/ouroboros/issues/488)) — the integrations status
        // hub under `/api/v1/settings/integrations` (composed from the planes that own each
        // connection, never a second store) and the org notification routes under
        // `/api/v1/settings/notifications`, whose sender mails the daily digest and weekly report.
        // Distinct literal segments beside the other settings routes; the route sender imports
        // `InboxChannelsModule` and `InsightsModule` for their digests' composers.
        IntegrationsModule,
        NotificationRoutesModule,
        // BZ.1 ([#535](https://github.com/NobuData/ouroboros/issues/535)) — this deployment's Slack
        // app under `/api/v1/slack`: the OAuth install, the three signature-verified endpoints Slack
        // calls, the identity-linking pages and the connection's status. The inbound routes are
        // anonymous to the session guard and guarded by the signature instead.
        SlackModule,
        // BZ.3 ([#537](https://github.com/NobuData/ouroboros/issues/537)) — the `/ouro` grammar:
        // `GET /api/v1/chat/grammar` and `GET /api/v1/chat/completions`, and the dispatcher the
        // Slack adapter above hands every command to. Its bindings call the planes' own services
        // (`chatops/planes/`), so it comes after them.
        ChatopsModule,
        // BZ.2 ([#536](https://github.com/NobuData/ouroboros/issues/536)) — the card renderer and the
        // outbox publisher behind every message Ouroboros posts to a channel.
        ChatModule,
        // CA.2 ([#542](https://github.com/NobuData/ouroboros/issues/542)) — the channel mirror,
        // `GET /api/v1/chat/channels/{id}/mirror`: a distinct literal segment beside the chat
        // routes above. It reads the publisher's records and redraws them with its cards.
        ChatMirrorModule,
        // K.4 ([#102](https://github.com/NobuData/ouroboros/issues/102)) — the poller that
        // fills `github_issues`. After `GithubModule`, which it imports for the client and
        // for the *which workspaces have a token* question; it declares no route at all, so
        // its position says nothing about middleware and everything about what it depends on.
        BacklogSyncModule,
        // P.2/P.4/P.3 (#133, #135, [#134](https://github.com/NobuData/ouroboros/issues/134)) —
        // the workflow domain: the DSL, the registry and rail statistics over V029's
        // `workflows`, and the lifecycle routes under `/api/v1/workflows`. Its position says
        // nothing about middleware and everything about what depends on it: the two modules
        // below both import it, for the vocabulary a queue write is held to and the one an
        // estimate is offered. Listed here for `EstimationModule`'s reason a line further
        // down — a process's capabilities should be answerable from this list rather than from
        // a transitive import three files away.
        WorkflowsModule,
        // BF.1 ([#410](https://github.com/NobuData/ouroboros/issues/410)) — the skills registry
        // under `/api/v1/skills`. `WorkflowsModule` above imports it for the catalog's skill
        // names, P7's reference check and the code view's `skills/` files; it imports nothing of
        // the workflow module's back, and nothing else claims the prefix.
        SkillsModule,
        // CD.1 ([#559](https://github.com/NobuData/ouroboros/issues/559)) — the Workflow Copilot
        // under `/api/v1/workflows/{id}/copilot`. After `WorkflowsModule` (the catalog it grounds
        // in), `RoutingModule` (the `copilot-workflow` kind's resolution) and `EngineModule`
        // (the turn); it exports nothing.
        CopilotModule,
        // CD.4 ([#562](https://github.com/NobuData/ouroboros/issues/562)) — the deep dry run's
        // lifecycle under `/api/v1/workflows/{id}/dry-runs`: the structural pre-check, the
        // budget, the harness dispatch with streamed progress, the records and guard audit, the
        // edge-case picker and the safety strip. `CopilotModule` above imports it for the
        // picker; it imports nothing of the copilot's back.
        DryRunsModule,
        // BN.1 ([#461](https://github.com/NobuData/ouroboros/issues/461)) — the decision kind registry,
        // the out-of-band watcher and the Needs-You feed under `/api/v1/inbox`. Every plane that
        // blocks on a person imports it for the registry (facts, pull requests, guardrails, planning,
        // estimation, runs); it imports only `DbModule` and `AuditModule`. The prefix is shared
        // with the action executor below, at a different path.
        DecisionsModule,
        // BN.2 ([#462](https://github.com/NobuData/ouroboros/issues/462)) — the Needs-You action
        // executor, `POST /api/v1/inbox/items/:id/actions/:actionId`. It composes the planes that
        // own each action (PR verification, controls, guardrails, planning, facts), every one of
        // which imports `DecisionsModule` — so it is a module of its own that nothing imports.
        InboxActionsModule,
        // BN.4 ([#464](https://github.com/NobuData/ouroboros/issues/464)) — the What Needs A Human
        // card, `GET /api/v1/inbox/policies`, composed from the gate engine's org policy reader,
        // BA.1's protected paths and BA.3's dry-run; nothing imports it.
        InboxPoliciesModule,
        // BN.3 ([#463](https://github.com/NobuData/ouroboros/issues/463)) — the decision channels:
        // the GitHub mirror (one PR comment per item, edited), the email digest and instant mails
        // with single-use action tokens, the public confirm page `/api/v1/inbox/answer/:token`,
        // `GET /api/v1/inbox/channels` and the caller's `/api/v1/inbox/notifications`. It hears
        // the lifecycle and answers through the executor above, so nothing imports it.
        InboxChannelsModule,
        // BF.2 ([#411](https://github.com/NobuData/ouroboros/issues/411)) — the fact lifecycle and
        // the staleness sweep under `/api/v1/facts`. `PullRequestsModule` imports it for the
        // commit observer PR sync reports a merge to; nothing else claims the prefix.
        FactsModule,
        // BF.3 ([#412](https://github.com/NobuData/ouroboros/issues/412)) — the deterministic fact
        // proposers under `/api/v1/fact-proposers`: the registry, the suppressions and a run's
        // backfill. `ControlsModule`, `TriageModule` and `PullRequestsModule` import it for the
        // source observer a new correction note, waiver or remembered steer is reported on;
        // nothing else claims the prefix.
        FactProposersModule,
        // BB.2 ([#385](https://github.com/NobuData/ouroboros/issues/385)) — the Get Started
        // wizard's orchestration API under `/api/v1/onboarding`. After `TenancyModule`, whose
        // guards resolve the workspace and enforce `@Roles`; it reads the sources, tenancy,
        // workflow and intake tables directly and writes only `onboarding_state`, so its position
        // carries no routing rule — nothing else claims the prefix.
        OnboardingModule,
        // BA.3 ([#382](https://github.com/NobuData/ouroboros/issues/382)) — the dry-run policy
        // under `/api/v1/policies/dry-run`. `PullRequestsModule` and `OnboardingModule` import it
        // for enforcement and the onboarding default; nothing else claims the prefix.
        PoliciesModule,
        // BS.4 ([#494](https://github.com/NobuData/ouroboros/issues/494)) — the glob editor's match
        // preview, `POST /api/v1/policies/path-preview`. Its own module because it reads
        // repositories through `DetectionModule`, which `PoliciesModule` must not import; the one
        // path it adds under the prefix is claimed by nothing else.
        PathPreviewModule,
        // DG.2 ([#1300](https://github.com/NobuData/ouroboros/issues/1300)) — the loop capability
        // report under `/api/v1/loop/capabilities`. It reads the engine's status, the dry-run
        // policy and the workspace's connections and runners; nothing else claims the prefix.
        LoopModule,
        // DK.1 ([#1318](https://github.com/NobuData/ouroboros/issues/1318)) — the live-loop
        // readiness preflight under `/api/v1/loop/readiness`. Read-only; the launcher asks it too.
        LoopReadinessModule,
        // DI.4 ([#1312](https://github.com/NobuData/ouroboros/issues/1312)) — live-run admission:
        // `POST /api/v1/queue/{id}/confirm` beside `QueueModule`'s read, and
        // `/api/v1/settings/live-execution`. The claim, the queue, the dashboard and the backlog
        // import it for the one evaluator they share.
        AdmissionModule,
        // AR.1 ([#315](https://github.com/NobuData/ouroboros/issues/315)) — whether each guardrail
        // check stops a run or is only shown: `/api/v1/settings/guardrails`. The evaluator reads
        // the same rows inside each change-set report.
        GuardrailModesModule,
        // BI.4 ([#435](https://github.com/NobuData/ouroboros/issues/435)) — estimator calibration
        // under `/api/v1/insights/calibration`. `PullRequestsModule` imports it for the merge
        // observer that grades each merged loop; nothing else claims the prefix.
        InsightsModule,
        // BV.1 ([#510](https://github.com/NobuData/ouroboros/issues/510)) — the Build Analyzer's
        // run orchestration under `/api/v1/analyzer/runs`: the manual trigger, the weekly tick and
        // the every-N-builds counter on `FarmDispatchModule`'s job completions. After
        // `TenancyModule`, whose guards resolve the workspace and enforce `@Roles`; nothing else
        // claims the prefix.
        AnalyzerModule,
        // BB.1 ([#384](https://github.com/NobuData/ouroboros/issues/384)) — the repository
        // detector under `/api/v1/onboarding/detection`. A distinct literal segment beneath
        // `OnboardingModule`'s prefix, so its position carries no routing rule; it probes through
        // `TicketSourcesModule`'s registry and writes the V067 detection tables.
        DetectionModule,
        // BF.4 ([#413](https://github.com/NobuData/ouroboros/issues/413)) — the rule-file import
        // under `/api/v1/knowledge/import`. It reads repositories through `DetectionModule`'s
        // probe machinery and writes skills and facts with their registries' own statements;
        // nothing else claims the prefix.
        RuleImportModule,
        // BF.5 ([#414](https://github.com/NobuData/ouroboros/issues/414)) — context assembly
        // under `/api/v1/knowledge/context`: the manifest preview and the injection record. A
        // distinct literal segment beside `RuleImportModule`'s `import`; `EstimationModule`
        // imports it too, so the estimator resolves through the same service.
        ContextAssemblyModule,
        // BF.6 ([#415](https://github.com/NobuData/ouroboros/issues/415)) — playbooks under
        // `/api/v1/knowledge/playbooks` and the repo-map generator under
        // `/api/v1/knowledge/repo-map`: two more literal segments beside `import` and `context`.
        // Playbooks compose `BacklogModule`'s queue write and `ContextAssemblyModule`; the
        // generator reads through `DetectionModule` and books its own nightly slot.
        PlaybooksModule,
        RepoMapModule,
        // BG.4 ([#420](https://github.com/NobuData/ouroboros/issues/420)) — a repository's
        // environment recipe (V073) under `/api/v1/knowledge/env-recipe`: the Repo Profile
        // card's Environment block, read from the current view and saved as the next version.
        EnvRecipesModule,
        // L.3 ([#107](https://github.com/NobuData/ouroboros/issues/107)) — the pipeline that
        // sizes what the sync mirrored. **After `BacklogSyncModule`, which imports it**, so
        // this entry is a statement rather than a requirement: Nest resolves the graph either
        // way, and listing it here is what makes "a process with this module in it estimates
        // issues" answerable from this list rather than from a transitive import three files
        // down. It is the third module here to run periodic work — a recovery sweep, against
        // this deployment's own database — and since L.4 (#108) it declares two routes of its
        // own, under `BacklogModule`'s `/backlog` prefix. Its position relative to that module
        // carries no routing rule: `estimate-all` and `sync` are distinct literal segments, and
        // `{id}/estimate` is a segment longer than either. See `estimation.controller.ts`.
        EstimationModule,
        // Q.2 ([#139](https://github.com/NobuData/ouroboros/issues/139)) — the pluggable
        // intake layer: the `TicketSourceProvider` SPI, the registry, and the source-agnostic
        // sync loop that writes V030's `tickets`. It declares no route — Q.4
        // ([#141](https://github.com/NobuData/ouroboros/issues/141)) is the source-management
        // API — so its position says nothing about middleware and everything about what it
        // depends on: `VaultModule`, which is the only thing that opens a source's credential.
        //
        // It is the **fourth** module here to run periodic work, and the only one whose loop
        // reaches nothing outside this deployment today: `TICKET_SOURCE_PROVIDERS` is bound to
        // an empty list until Q.3 ([#140](https://github.com/NobuData/ouroboros/issues/140))
        // registers the GitHub provider, so a cycle reads a handful of rows and stops. Listed
        // beside `BacklogSyncModule` rather than replacing it: the two loops coexist for one
        // release, and Q.3 is the ticket that retires the GitHub-specific one.
        TicketSourcesModule,
        // AL.3 ([#279](https://github.com/NobuData/ouroboros/issues/279)) — the planning push.
        // After `TicketSourcesModule`, which it imports for the registry and the credential it
        // opens; it declares no route until AL.4 (#280), so its position carries no routing rule.
        PlanningModule,
        // AX.1 ([#357](https://github.com/NobuData/ouroboros/issues/357)) — the PR plane's SPI sync
        // into V052's mirror. After `TicketSourcesModule` for the same reasons as the push; it
        // declares no route yet, so its position carries no routing rule.
        PullRequestsModule,
        // FQ.1 ([#2114](https://github.com/NobuData/ouroboros/issues/2114)) — `POST
        // /api/v1/pull-requests/queue`: a workflow queued against an existing pull request, through
        // the backlog's queue write. After `PullRequestsModule`, whose sync it calls; its one
        // route is a literal `POST` no `:id` route of that module shadows.
        PullRequestRunsModule,
        // AT.3 ([#331](https://github.com/NobuData/ouroboros/issues/331)) — the flake scorer: the
        // nightly re-score and `GET /api/v1/flakes/{summary,cases/:caseKey}`. Before
        // `TestResultsModule`, whose parse scores what an attempt touched through it. Ordinary
        // member reads behind the session and tenant guards.
        FlakesModule,
        // AT.1 ([#329](https://github.com/NobuData/ouroboros/issues/329)) — the result parser SPI
        // and parse orchestration over V051/V053's tree. No route; the upload path (#330) calls it.
        TestResultsModule,
        // M.4 ([#113](https://github.com/NobuData/ouroboros/issues/113)) — the intake screen's
        // API surface, and the first routes over anything the sync wrote. After the two
        // modules it imports; the rest of Epic M's controllers land in it.
        BacklogModule,
        // AH.2 ([#250](https://github.com/NobuData/ouroboros/issues/250)) — the build farm's
        // identity layer: enrollment tokens, the per-workspace CA, and the revocation check
        // AH.3 (#251) will share. After `VaultModule` and `AuditModule`, which it imports for
        // the three secrets it owns and for the trail every one of its operations writes.
        //
        // Its two agent-facing routes are `@AllowAnonymous()` — a machine holds no session —
        // so its position relative to `InternalModule` carries no guard rule: that module's
        // global guard is gated on `@InternalOnly()`, which nothing here declares, and the
        // routes here authenticate on an enrollment token and a TLS client certificate
        // instead. `farm/registration.controller.ts` is where that is argued.
        FarmModule,
        // AH.3 ([#251](https://github.com/NobuData/ouroboros/issues/251)) — the agent gateway,
        // `wss://…/api/v1/farm/agent`. After `FarmModule`, whose `RunnerIdentityService` is the
        // handshake's revocation check. It registers no route: it answers the HTTP server's
        // `upgrade` event, which a request never reaches the router through, so no guard below
        // or above it applies — the transport authenticates the runner instead
        // (`farm/gateway/transport.ts`).
        FarmGatewayModule,
        // AT.2 ([#330](https://github.com/NobuData/ouroboros/issues/330)) — the job-scoped
        // artifact upload: `POST /api/v1/farm/jobs/:id/artifacts`, the `ArtifactStore` driver
        // (local volume or S3/MinIO, by configuration) and the single-use token dispatch mints with
        // every offer. Before `FarmDispatchModule`, which imports it for that token. Its one route
        // is `@AllowAnonymous()` and authenticates on the token instead —
        // `farm/artifacts/upload.controller.ts` argues it. After `TestResultsModule`, whose parsers
        // an upload's result files are read by.
        FarmArtifactsModule,
        // AG.7 ([#991](https://github.com/NobuData/ouroboros/issues/991)) — the source credential
        // a runner checks a private repository out with: `POST /api/v1/farm/jobs/:id/source-credential`
        // redeems the single-use ticket dispatch mints with every offer, for the workspace's own
        // GitHub token, once. Before `FarmDispatchModule`, which imports it for that ticket. Its one
        // route is `@AllowAnonymous()` and authenticates on the ticket, as the artifact upload does.
        FarmSourceModule,
        // AH.4 ([#252](https://github.com/NobuData/ouroboros/issues/252)) — build dispatch:
        // `POST /api/v1/farm/jobs` and its cancel, and the loop that offers queued jobs to
        // connected runners. After `FarmGatewayModule`, whose sessions it offers through and whose
        // listeners it hears the agents' answers on. Its two routes are ordinary member routes,
        // behind the session and tenant guards like every other.
        FarmDispatchModule,
        // AH.5 ([#253](https://github.com/NobuData/ouroboros/issues/253)) — build logs: ingest of
        // `log.chunk` through the gateway's listeners, `GET /api/v1/farm/jobs/:id/log?after=`, and
        // the retention sweep. After `FarmGatewayModule` for the same reason dispatch is; its one
        // route is an ordinary member read behind the session and tenant guards.
        FarmLogsModule,
        // AG.6 ([#248](https://github.com/NobuData/ouroboros/issues/248)) — the runner
        // installer, `GET /install.sh` and the release files beside it, served from this
        // deployment's own origin. Two `@AllowAnonymous()` routes whose reader is `curl` on a
        // machine about to become a runner; they read two settings and a directory, and nothing
        // else. `farm/installer/installer.controller.ts` is where making them public is argued.
        FarmInstallerModule,
        // AH.6 ([#254](https://github.com/NobuData/ouroboros/issues/254)) — mockup 08's read
        // surfaces and lifecycle actions: `GET /api/v1/farm` with the stat row, the fleet, the
        // pools and the live build; drain, undrain and the guarded remove; pool CRUD. After
        // `FarmModule`, whose `RegistrationService` a removal revokes through, and after
        // `FarmGatewayModule`, whose `RunnerControl` a drain is pushed by and whose clock the
        // stat row's *2h* is measured against. Reads are every member's and mutations are
        // `admin` and above, on the routes themselves.
        FarmFleetModule,
        FarmAlertsModule,
        // BV.5 ([#514](https://github.com/NobuData/ouroboros/issues/514)) — the farm configuration
        // the Build Analyzer composes: time-windowed pool assignment and job hooks. After
        // `FarmFleetModule`, beside the POOLS card it configures. Reads are every member's and
        // writes `admin` and above.
        FarmConfigModule,
        InternalModule,
        // AP.1 ([#303](https://github.com/NobuData/ouroboros/issues/303)) — the run ingestion
        // contract: the six `/internal/runs` routes every executor reports through, the
        // simulated driver (AP.5) today and real execution (AR.1) tomorrow. After
        // `InternalModule`, which registers the `APP_GUARD` these routes are protected by —
        // Nest runs global guards in the order their modules are initialised, and a module
        // listed before it would have its `@InternalOnly()` routes reached by the guard just
        // the same, but listing it after keeps the reading order the same as the protection
        // order.
        IngestModule,
        // AP.4 ([#306](https://github.com/NobuData/ouroboros/issues/306)) — the run control
        // queue: `POST`/`GET /api/v1/runs/:id/controls` for a person, and the fetch and ack
        // routes under `/internal/runs` for an executor. After `InternalModule` for the reason
        // `IngestModule` is.
        ControlsModule,
        // AJ.3 ([#265](https://github.com/NobuData/ouroboros/issues/265)) — a run's build stage on
        // the farm: submit, read and cancel under `/internal/runs/:id/builds`, and the run's
        // `building` status kept by its job's completion. After `InternalModule` for the reason
        // `IngestModule` is.
        RunBuildsModule,
        // AT.4 ([#332](https://github.com/NobuData/ouroboros/issues/332)) — classification &
        // routing: the Mark & Route card's hints, classify, re-run and waive under
        // `/api/v1/test-runs/:id`. After `ControlsModule` and `FarmDispatchModule`, whose services
        // its correction round and re-runs compose over. Ordinary member routes behind the
        // session and tenant guards; waiving is `admin` and above.
        TriageModule,
        // AT.5 ([#333](https://github.com/NobuData/ouroboros/issues/333)) — the Test Results
        // page's reads (`/api/v1/runs/:id/test-runs`, `/api/v1/test-runs/:id`, its failure detail)
        // and `GET /api/v1/artifacts/:id`, streamed through the store, plus the hourly retention
        // sweep. After `FarmArtifactsModule`, whose store it reads and sweeps. Ordinary member
        // reads behind the session and tenant guards.
        TestResultsReadModule,
      ],
    };
  }
}
