import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { LocalProviderKind } from "../internal/providers";
import {
  listenHost,
  type ArtifactStoreDriver,
  type Configuration,
  type ListenHost,
  type NodeEnvironment,
} from "./configuration";
import { describeConfiguration } from "./redaction";

/** The artifact store's settings and the upload limits, as {@link AppConfigService.artifacts} reads them (#330). */
export interface ArtifactSettings {
  readonly store: ArtifactStoreDriver;
  /** The local volume's root. */
  readonly dir: string;
  readonly s3Endpoint?: string;
  readonly s3Bucket?: string;
  readonly s3Region: string;
  readonly s3AccessKeyId?: string;
  /** A secret. Never logged. */
  readonly s3SecretAccessKey?: string;
  /** Bytes of live artifacts one workspace keeps. */
  readonly quotaBytes: number;
  readonly maxFileBytes: number;
  readonly maxJobBytes: number;
  readonly retentionDays: number;
}

/**
 * The typed accessor every other module reads configuration through.
 *
 * `@nestjs/config`'s own `ConfigService` is the store underneath — it holds the validated
 * object and is what makes this a `@nestjs/config` module rather than a home-grown one —
 * and this class is the surface. The division is what buys the acceptance criterion: a
 * consumer asks for `config.databaseUrl` and gets a `string`, not `config.get("...")` and
 * a `string | undefined` it has to talk itself out of, and nothing outside this directory
 * ever names an environment variable at all.
 *
 * Everything here is a getter over already-validated data, so nothing can fail: the one
 * moment configuration can be wrong is `loadConfiguration`, in the process entry point,
 * before this provider exists.
 */
@Injectable()
export class AppConfigService {
  /**
   * @param config - Nest's configuration store, holding the validated {@link Configuration}
   *   that `ConfigurationModule.forRoot` loaded into it. The second type parameter is
   *   `true` — "this was validated" — which is what makes every `get` below return a value
   *   rather than a value-or-undefined.
   */
  constructor(private readonly config: ConfigService<Configuration, true>) {}

  /** TCP port to listen on — `PORT`. */
  get port(): number {
    return this.config.getOrThrow<number>("port");
  }

  /** Which environment this is — `NODE_ENV`. */
  get nodeEnv(): NodeEnvironment {
    return this.config.getOrThrow<NodeEnvironment>("nodeEnv");
  }

  /** PostgreSQL connection string for `ouroboros-db` — `OURO_DATABASE_URL`. */
  get databaseUrl(): string {
    return this.config.getOrThrow<string>("databaseUrl");
  }

  /** The origin a browser reaches this service at — `OURO_REST_URL`. */
  get restUrl(): string {
    return this.config.getOrThrow<string>("restUrl");
  }

  /** Where a browser is sent once signed in, or signed out — `OURO_UI_URL`. */
  get uiUrl(): string {
    return this.config.getOrThrow<string>("uiUrl");
  }

  /** Base URL of `ouroboros-engine` — `OURO_ENGINE_URL`. */
  get engineUrl(): string {
    return this.config.getOrThrow<string>("engineUrl");
  }

  /** Value sent as `X-Ouro-Internal-Key` — `OURO_ENGINE_SHARED_SECRET`. */
  get engineSharedSecret(): string {
    return this.config.getOrThrow<string>("engineSharedSecret");
  }

  /**
   * The second value `X-Ouro-Internal-Key` may carry — `OURO_RUN_SIMULATOR_SECRET`.
   *
   * `undefined` when unset, which is *this deployment runs no simulator*: every run opened
   * through the ingestion contract is then a real one. `get` rather than `getOrThrow` for
   * that reason — an absent simulator is a configuration, not a failure.
   */
  get runSimulatorSecret(): string | undefined {
    return this.config.get<string>("runSimulatorSecret");
  }

  /**
   * Whether a production deployment runs the run simulator on purpose —
   * `OURO_RUN_SIMULATOR_IN_PRODUCTION` (DJ.4, #1317). Ignored outside production.
   *
   * @returns The flag; `false` when unset.
   */
  get runSimulatorInProduction(): boolean {
    return this.config.getOrThrow<boolean>("runSimulatorInProduction");
  }

  /** BetterAuth's signing and encryption key — `BETTER_AUTH_SECRET`. */
  get betterAuthSecret(): string {
    return this.config.getOrThrow<string>("betterAuthSecret");
  }

  /** The origin BetterAuth builds its own URLs from — `BETTER_AUTH_URL`. */
  get betterAuthUrl(): string {
    return this.config.getOrThrow<string>("betterAuthUrl");
  }

  /** GitHub OAuth application, client id — `OURO_GITHUB_CLIENT_ID`. */
  get githubClientId(): string {
    return this.config.getOrThrow<string>("githubClientId");
  }

  /** GitHub OAuth application, client secret — `OURO_GITHUB_CLIENT_SECRET`. */
  get githubClientSecret(): string {
    return this.config.getOrThrow<string>("githubClientSecret");
  }

  /**
   * The vault's key-encryption key, base64 — `OURO_VAULT_MASTER_KEY`.
   *
   * Read by exactly one thing: `MasterKeyWrapper` in `src/modules/vault/`, which decodes it
   * once at construction and holds the bytes. Nothing else should read it, and nothing at
   * all should log it — it is in `SECRET_VARIABLES`, so `describe()` cannot.
   */
  get vaultMasterKey(): string {
    return this.config.getOrThrow<string>("vaultMasterKey");
  }

  /** Browser origins allowed to call this API with credentials — `OURO_CORS_ORIGINS`. */
  get corsOrigins(): readonly string[] {
    return this.config.getOrThrow<readonly string[]>("corsOrigins");
  }

  /** Seconds between dashboard polls, sent as `X-Ouro-Poll-After` — `OURO_DASHBOARD_POLL_SECONDS`. */
  get dashboardPollSeconds(): number {
    return this.config.getOrThrow<number>("dashboardPollSeconds");
  }

  /**
   * Where this deployment's local model providers are — `OURO_LOCAL_PROVIDER_URLS`.
   *
   * Read by one thing: `LocalProviders` in `src/modules/internal/`, which is what answers a
   * worker's lease with an address. Empty for most installations, which is why that surface
   * answers `404 local_provider_not_configured` rather than treating an empty map as a
   * misconfiguration.
   */
  get localProviderUrls(): Readonly<Partial<Record<LocalProviderKind, string>>> {
    return this.config.getOrThrow<Readonly<Partial<Record<LocalProviderKind, string>>>>(
      "localProviderUrls",
    );
  }

  /**
   * The bind-interface override, when set — `OURO_LISTEN_HOST`.
   *
   * `get` rather than `getOrThrow`: unset is the normal posture, and the only stack that
   * sets it is the e2e compose override (see `configuration.ts`).
   */
  get listenHostOverride(): ListenHost | undefined {
    return this.config.get<ListenHost | undefined>("listenHostOverride");
  }

  /**
   * Where GitHub's REST API is — `OURO_GITHUB_API_BASE_URL`.
   *
   * Always a value: the schema defaults it to the public API, so the one caller —
   * `GithubModule`'s `OCTOKIT_FACTORY` — has an address to hand the library rather than a
   * branch to write. A GitHub Enterprise Server installation, and the e2e suite's sandbox
   * tracker, are the two things that set it.
   */
  get githubApiBaseUrl(): string {
    return this.config.getOrThrow<string>("githubApiBaseUrl");
  }

  /**
   * Where a build job's repository is cloned from — `OURO_GITHUB_CLONE_BASE_URL`, github.com
   * unless set (AG.7, #991). The dispatcher's `offer.ts` builds `<base>/<owner>/<name>.git`.
   */
  get githubCloneBaseUrl(): string {
    return this.config.getOrThrow<string>("githubCloneBaseUrl");
  }

  /**
   * Seconds between provider health sweeps — `OURO_PROVIDER_HEALTH_INTERVAL_SECONDS`.
   *
   * The nominal interval. `src/modules/provider-health/` jitters every delay by ±25% around
   * it, so a fleet of self-hosted instances does not converge on one schedule; it is also the
   * age at which a *local* provider's last check counts as stale.
   */
  get providerHealthIntervalSeconds(): number {
    return this.config.getOrThrow<number>("providerHealthIntervalSeconds");
  }

  /**
   * Seconds before a cloud provider's key validation is redone —
   * `OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS`.
   *
   * Much slower than the sweep, and separate from it, because it governs requests to somebody
   * else's rate-limited service rather than to the operator's own machine.
   */
  get providerHealthKeyCheckSeconds(): number {
    return this.config.getOrThrow<number>("providerHealthKeyCheckSeconds");
  }

  /**
   * The header a trusted proxy forwards a runner's client certificate in —
   * `OURO_FARM_CLIENT_CERT_HEADER`.
   *
   * `undefined` when unset, which is the default: `src/modules/farm/` then reads the
   * certificate from the TLS socket and from nowhere else. See
   * `Configuration.farmClientCertHeader` on why trusting a header is an assertion only an
   * operator is in a position to make.
   */
  get farmClientCertHeader(): string | undefined {
    return this.config.get<string>("farmClientCertHeader");
  }

  /**
   * The oldest agent build the farm gateway accepts — `OURO_FARM_MIN_AGENT_VERSION`.
   *
   * `undefined` when unset, which is the default: no agent-version floor. See
   * `Configuration.farmMinAgentVersion`.
   */
  get farmMinAgentVersion(): string | undefined {
    return this.config.get<string>("farmMinAgentVersion");
  }

  /**
   * The https origin runner machines reach this deployment at — `OURO_FARM_PUBLIC_URL`.
   *
   * `undefined` when unset, which is the default: the installer then uses {@link restUrl}. See
   * `Configuration.farmPublicUrl`.
   */
  get farmPublicUrl(): string | undefined {
    return this.config.get<string>("farmPublicUrl");
  }

  /**
   * Where ouroboros-runner releases are served from — `OURO_FARM_RELEASES_DIR`.
   *
   * `undefined` when unset, which is the default: this deployment serves no installer. See
   * `Configuration.farmReleasesDir`.
   */
  get farmReleasesDir(): string | undefined {
    return this.config.get<string>("farmReleasesDir");
  }

  /**
   * The bytes of finished builds' logs one workspace keeps — `OURO_FARM_LOG_BUDGET_BYTES`. See
   * `Configuration.farmLogBudgetBytes`.
   */
  get farmLogBudgetBytes(): number {
    return this.config.getOrThrow<number>("farmLogBudgetBytes");
  }

  /**
   * The artifact store's settings — the `OURO_ARTIFACT_*` variables (#330). See
   * `Configuration.artifactStore` and its neighbours.
   *
   * @returns The driver, its settings and the upload limits, as one object.
   */
  get artifacts(): ArtifactSettings {
    return {
      store: this.config.getOrThrow<ArtifactStoreDriver>("artifactStore"),
      dir: this.config.getOrThrow<string>("artifactDir"),
      s3Endpoint: this.config.get<string>("artifactS3Endpoint"),
      s3Bucket: this.config.get<string>("artifactS3Bucket"),
      s3Region: this.config.getOrThrow<string>("artifactS3Region"),
      s3AccessKeyId: this.config.get<string>("artifactS3AccessKeyId"),
      s3SecretAccessKey: this.config.get<string>("artifactS3SecretAccessKey"),
      quotaBytes: this.config.getOrThrow<number>("artifactQuotaBytes"),
      maxFileBytes: this.config.getOrThrow<number>("artifactMaxFileBytes"),
      maxJobBytes: this.config.getOrThrow<number>("artifactMaxJobBytes"),
      retentionDays: this.config.getOrThrow<number>("artifactRetentionDays"),
    };
  }

  /**
   * Seconds between backlog sync cycles — `OURO_BACKLOG_SYNC_INTERVAL_SECONDS`.
   *
   * The nominal interval. `src/modules/backlog-sync/` jitters every delay by ±25% around it,
   * so a fleet of self-hosted instances does not arrive at github.com in the same second, and
   * a cycle that left a capped poll behind books its successor sooner than this rather than
   * waiting a full one.
   */
  get backlogSyncIntervalSeconds(): number {
    return this.config.getOrThrow<number>("backlogSyncIntervalSeconds");
  }

  /**
   * How many issues the estimation pipeline may size at once — `OURO_ESTIMATION_CONCURRENCY`.
   *
   * The bound `src/modules/estimation/`'s work queue admits against, and therefore the most
   * outbound calls to `ouroboros-engine` this process makes for sizing at any moment.
   */
  get estimationConcurrency(): number {
    return this.config.getOrThrow<number>("estimationConcurrency");
  }

  /**
   * Below what confidence an estimate routes its issue to `needs_human` —
   * `OURO_ESTIMATION_CONFIDENCE_FLOOR`.
   *
   * This service's policy, not the estimator's: the L.1 contract has no `needs_human` field on
   * purpose. Defaults to the engine's own published floor so the two cannot drift in silence.
   */
  get estimationConfidenceFloor(): number {
    return this.config.getOrThrow<number>("estimationConfidenceFloor");
  }

  /**
   * How long an issue may sit in `estimating` before the sweep re-queues it —
   * `OURO_ESTIMATION_STALE_SECONDS`.
   *
   * Not a timeout on an estimate — `EngineClient`'s own deadline is that — but how long a row
   * may claim to be estimating with nothing estimating it, which is what a process killed
   * mid-flight leaves behind.
   */
  get estimationStaleSeconds(): number {
    return this.config.getOrThrow<number>("estimationStaleSeconds");
  }

  /**
   * Seconds between stale-estimate sweeps — `OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS`.
   *
   * The nominal interval; `src/modules/estimation/` jitters every delay by ±25% around it, as
   * every background loop in this service does.
   */
  get estimationSweepIntervalSeconds(): number {
    return this.config.getOrThrow<number>("estimationSweepIntervalSeconds");
  }

  /** Seconds a pause, resume or abort is worth delivering — `OURO_RUN_CONTROL_TTL_SECONDS` (#306). */
  get runControlTtlSeconds(): number {
    return this.config.getOrThrow<number>("runControlTtlSeconds");
  }

  /** Seconds a steer is worth delivering — `OURO_RUN_STEER_TTL_SECONDS` (#306). */
  get runSteerTtlSeconds(): number {
    return this.config.getOrThrow<number>("runSteerTtlSeconds");
  }

  /**
   * Seconds between control-expiry sweeps — `OURO_RUN_CONTROL_SWEEP_SECONDS` (#306).
   *
   * The nominal interval; `src/modules/controls/` jitters it by ±25%, as every loop here does.
   */
  get runControlSweepSeconds(): number {
    return this.config.getOrThrow<number>("runControlSweepSeconds");
  }

  /**
   * Seconds between workspace-purge sweeps — `OURO_LIFECYCLE_PURGE_SWEEP_SECONDS` (#489).
   *
   * The nominal interval; `src/modules/lifecycle/` jitters it by ±25%, as every loop here does.
   */
  get lifecyclePurgeSweepSeconds(): number {
    return this.config.getOrThrow<number>("lifecyclePurgeSweepSeconds");
  }

  /**
   * Seconds between webhook dispatcher ticks — `OURO_WEBHOOK_DISPATCH_SECONDS` (#487).
   *
   * The nominal interval; `src/modules/webhooks/` jitters it by ±25%, as every loop here does.
   */
  get webhookDispatchSeconds(): number {
    return this.config.getOrThrow<number>("webhookDispatchSeconds");
  }

  /** Attempts a webhook delivery gets before it is dead-lettered — `OURO_WEBHOOK_MAX_ATTEMPTS` (#487). */
  get webhookMaxAttempts(): number {
    return this.config.getOrThrow<number>("webhookMaxAttempts");
  }

  /**
   * Internal hosts, addresses and CIDR blocks a webhook may reach despite the SSRF policy —
   * `OURO_WEBHOOK_INTERNAL_ALLOWLIST` (#487). Empty unless an operator declared one.
   */
  get webhookInternalAllowlist(): readonly string[] {
    return this.config.getOrThrow<readonly string[]>("webhookInternalAllowlist");
  }

  /** `OURO_SLACK_CLIENT_ID` — this deployment's Slack app, or `undefined` when none is registered (#535). */
  get slackClientId(): string | undefined {
    return this.config.get<string>("slackClientId");
  }

  /** `OURO_SLACK_CLIENT_SECRET` — exchanged for a bot token at install (#535). */
  get slackClientSecret(): string | undefined {
    return this.config.get<string>("slackClientSecret");
  }

  /** `OURO_SLACK_SIGNING_SECRET` — what every request from Slack is verified against (#535). */
  get slackSigningSecret(): string | undefined {
    return this.config.get<string>("slackSigningSecret");
  }

  /** `OURO_SLACK_SOCKET_MODE` — whether the development Socket Mode transport is on (#535). */
  get slackSocketMode(): boolean {
    return this.config.getOrThrow<boolean>("slackSocketMode");
  }

  /** `OURO_SLACK_APP_TOKEN` — the app-level token Socket Mode connects with (#535). */
  get slackAppToken(): string | undefined {
    return this.config.get<string>("slackAppToken");
  }

  /** `OURO_SLACK_API_BASE_URL` — where Slack's Web API is; Slack itself unless overridden (#545). */
  get slackApiBaseUrl(): string {
    return this.config.getOrThrow<string>("slackApiBaseUrl");
  }

  /** `OURO_RESEARCH_SEARXNG_URL` — where the web research tool searches by default (#615). */
  get researchSearxngUrl(): string {
    return this.config.getOrThrow<string>("researchSearxngUrl");
  }

  /** `OURO_RESEARCH_FETCH_TIMEOUT_MS` — how long one page request may take (#615). */
  get researchFetchTimeoutMs(): number {
    return this.config.getOrThrow<number>("researchFetchTimeoutMs");
  }

  /** `OURO_RESEARCH_FETCH_MAX_BYTES` — the most bytes of one page the web tool reads (#615). */
  get researchFetchMaxBytes(): number {
    return this.config.getOrThrow<number>("researchFetchMaxBytes");
  }

  /** `OURO_RESEARCH_FETCH_MAX_REDIRECTS` — redirects one fetch follows (#615). */
  get researchFetchMaxRedirects(): number {
    return this.config.getOrThrow<number>("researchFetchMaxRedirects");
  }

  /** `OURO_RESEARCH_HOST_INTERVAL_MS` — the pause between two requests to one host (#615). */
  get researchHostIntervalMs(): number {
    return this.config.getOrThrow<number>("researchHostIntervalMs");
  }

  /** `OURO_RESEARCH_FETCH_INTERNAL_ALLOWLIST` — internal hosts the web tool may read (#615). */
  get researchFetchInternalAllowlist(): readonly string[] {
    return this.config.getOrThrow<readonly string[]>("researchFetchInternalAllowlist");
  }

  /** `OURO_RESEARCH_WATCH_TICK_MS` — how often the competitor tracker looks for due watches; 0 off (#616). */
  get researchWatchTickMs(): number {
    return this.config.getOrThrow<number>("researchWatchTickMs");
  }

  /** `OURO_RESEARCH_WATCH_BATCH` — how many due watches one tick checks (#616). */
  get researchWatchBatch(): number {
    return this.config.getOrThrow<number>("researchWatchBatch");
  }

  /** `OURO_RESEARCH_CODE_TIMEOUT_MS` — how long one code & git mining call may take (#617). */
  get researchCodeTimeoutMs(): number {
    return this.config.getOrThrow<number>("researchCodeTimeoutMs");
  }

  /** `OURO_RESEARCH_BISECT_TICK_MS` — how often running bisects are resumed; 0 off (#617). */
  get researchBisectTickMs(): number {
    return this.config.getOrThrow<number>("researchBisectTickMs");
  }

  /**
   * `OURO_RESEARCH_INVESTIGATION_TICK_MS` — how often stalled investigations are resumed; 0 off
   * (#620).
   */
  get researchInvestigationTickMs(): number {
    return this.config.getOrThrow<number>("researchInvestigationTickMs");
  }

  /**
   * `OURO_RESEARCH_REGRESSION_TICK_MS` — how often the regression watch runs its pass; 0 off
   * (#623).
   */
  get researchRegressionTickMs(): number {
    return this.config.getOrThrow<number>("researchRegressionTickMs");
  }

  /**
   * `OURO_RESEARCH_ROADMAP_TICK_MS` — how often the roadmap pipeline runs its drift check; 0 off
   * (#624).
   */
  get researchRoadmapTickMs(): number {
    return this.config.getOrThrow<number>("researchRoadmapTickMs");
  }

  /**
   * Days without a tracker update after which an open ticket is stale — `OURO_BACKLOG_STALE_DAYS`.
   *
   * The Backlog Health card's third meter (AL.5, #281); configurable rather than mockup 09's fixed
   * thirty.
   */
  get backlogStaleDays(): number {
    return this.config.getOrThrow<number>("backlogStaleDays");
  }

  /** The UTC hour the nightly re-estimation job is scheduled at — `OURO_REESTIMATION_HOUR_UTC`. */
  get reestimationHourUtc(): number {
    return this.config.getOrThrow<number>("reestimationHourUtc");
  }

  /**
   * The window after the scheduled hour a night's run is jittered across, in minutes —
   * `OURO_REESTIMATION_JITTER_MINUTES`.
   */
  get reestimationJitterMinutes(): number {
    return this.config.getOrThrow<number>("reestimationJitterMinutes");
  }

  /** The most unsized tickets one night's run queues — `OURO_REESTIMATION_BATCH`. */
  get reestimationBatch(): number {
    return this.config.getOrThrow<number>("reestimationBatch");
  }

  /** The UTC hour the nightly flake re-scorer is scheduled at — `OURO_FLAKE_RESCORE_HOUR_UTC`. */
  get flakeRescoreHourUtc(): number {
    return this.config.getOrThrow<number>("flakeRescoreHourUtc");
  }

  /** The most cases one workspace's nightly flake re-score covers — `OURO_FLAKE_RESCORE_CAP`. */
  get flakeRescoreCap(): number {
    return this.config.getOrThrow<number>("flakeRescoreCap");
  }

  /** The UTC hour the nightly fact staleness sweep is scheduled at — `OURO_FACT_SWEEP_HOUR_UTC`. */
  get factSweepHourUtc(): number {
    return this.config.getOrThrow<number>("factSweepHourUtc");
  }

  /** The UTC hour the nightly repo-map generator is scheduled at — `OURO_REPO_MAP_HOUR_UTC`. */
  get repoMapHourUtc(): number {
    return this.config.getOrThrow<number>("repoMapHourUtc");
  }

  /** Seconds between Insights rollup ticks — `OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS` (#433). */
  get insightsRollupIntervalSeconds(): number {
    return this.config.getOrThrow<number>("insightsRollupIntervalSeconds");
  }

  /** Days the nightly rollup consolidation re-fills — `OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS`. */
  get insightsRollupConsolidateDays(): number {
    return this.config.getOrThrow<number>("insightsRollupConsolidateDays");
  }

  /** How far back a family's first rollup fill reaches — `OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS`. */
  get insightsRollupBackfillDays(): number {
    return this.config.getOrThrow<number>("insightsRollupBackfillDays");
  }

  /** Most backfill days one rollup tick fills per family — `OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK`. */
  get insightsRollupDaysPerTick(): number {
    return this.config.getOrThrow<number>("insightsRollupDaysPerTick");
  }

  /** Seconds between weekly-digest ticks — `OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS` (#440). */
  get insightsDigestIntervalSeconds(): number {
    return this.config.getOrThrow<number>("insightsDigestIntervalSeconds");
  }

  /**
   * The SMTP server mail is sent through — `OURO_SMTP_URL` (#440). `undefined` when unset: this
   * deployment sends no mail. It may carry a password; never log it.
   */
  get smtpUrl(): string | undefined {
    return this.config.get<string>("smtpUrl");
  }

  /** The address mail is sent from — `OURO_MAIL_FROM`. Set exactly when {@link smtpUrl} is. */
  get mailFrom(): string | undefined {
    return this.config.get<string>("mailFrom");
  }

  /**
   * The merged-loop threshold that unlocks an advanced onboarding template —
   * `OURO_ONBOARDING_UNLOCK_THRESHOLD`. `undefined` when unset: each template's own rule stands.
   */
  get onboardingUnlockThreshold(): number | undefined {
    return this.config.get<number>("onboardingUnlockThreshold");
  }

  /**
   * Whether the deployment declares a managed key pool — `OURO_MANAGED_KEY_POOL`. `false` when
   * unset, the self-hosted default (BB.5, #388).
   */
  get managedKeyPool(): boolean {
    return this.config.getOrThrow<boolean>("managedKeyPool");
  }

  /**
   * Whether the deployment allows live loop execution — `OURO_LIVE_EXECUTION_ENABLED`. `false`
   * when unset (DG.2, #1300, decision L10).
   */
  get liveExecutionEnabled(): boolean {
    return this.config.getOrThrow<boolean>("liveExecutionEnabled");
  }

  /**
   * The stack release this deployment was started from — `OURO_VERSION` (EQ.1, #1610).
   * `undefined` when unset or `latest`: no release names the images it runs.
   */
  get stackRelease(): string | undefined {
    return this.config.get<string>("stackRelease");
  }

  /**
   * How many REST replicas the deployment declares — `OURO_REST_REPLICAS`, 1 when unset (EQ.2,
   * #1611). Read by the deployment preflight; nothing in the service changes with it.
   */
  get restReplicas(): number {
    return this.config.getOrThrow<number>("restReplicas");
  }

  /**
   * Seconds a claimed queue item is held for the worker that claimed it —
   * `OURO_QUEUE_CLAIM_LEASE_SECONDS` (#91).
   */
  get queueClaimLeaseSeconds(): number {
    return this.config.getOrThrow<number>("queueClaimLeaseSeconds");
  }

  /** The most live runs a workspace's ceiling may allow — `OURO_LIVE_RUN_CEILING_MAX` (#1312). */
  get liveRunCeilingMax(): number {
    return this.config.getOrThrow<number>("liveRunCeilingMax");
  }

  /** Minutes a live run may execute — `OURO_LIVE_RUN_WALL_CLOCK_MINUTES` (#1312). */
  get liveRunWallClockMinutes(): number {
    return this.config.getOrThrow<number>("liveRunWallClockMinutes");
  }

  /** Minutes a live run may go without an event — `OURO_LIVE_RUN_NO_PROGRESS_MINUTES` (#1312). */
  get liveRunNoProgressMinutes(): number {
    return this.config.getOrThrow<number>("liveRunNoProgressMinutes");
  }

  /** Seconds between run-supervisor ticks — `OURO_RUN_SUPERVISOR_TICK_SECONDS` (#160). */
  get runSupervisorTickSeconds(): number {
    return this.config.getOrThrow<number>("runSupervisorTickSeconds");
  }

  /**
   * Seconds an executing live run may go without a heartbeat before it is resubmitted —
   * `OURO_RUN_HEARTBEAT_STALE_SECONDS` (#160).
   */
  get runHeartbeatStaleSeconds(): number {
    return this.config.getOrThrow<number>("runHeartbeatStaleSeconds");
  }

  /**
   * The managed key pool's trial credit, in cents — `OURO_MANAGED_KEY_TRIAL_CENTS`. `undefined`
   * when unset: the wizard's managed row then names no figure.
   */
  get managedKeyTrialCents(): number | undefined {
    return this.config.get<number>("managedKeyTrialCents");
  }

  /**
   * Whether the deployment declares a hosted runner pool — `OURO_HOSTED_RUNNER_POOL`. `false`
   * when unset, the self-hosted default (BB.5, #388).
   */
  get hostedRunnerPool(): boolean {
    return this.config.getOrThrow<boolean>("hostedRunnerPool");
  }

  /**
   * Where this deployment keeps its data — `OURO_DATA_REGION`. `undefined` when unset, which the
   * Settings workspace card reports as `self-hosted` (BQ.4, #483).
   */
  get dataRegion(): string | undefined {
    return this.config.get<string>("dataRegion");
  }

  /**
   * The application administrators — `OURO_APP_ADMIN_EMAILS`, lower-cased. Empty when unset:
   * nobody may then approve a held account (account approval).
   */
  get appAdminEmails(): readonly string[] {
    return this.config.getOrThrow<readonly string[]>("appAdminEmails");
  }

  /**
   * Is this a production deployment?
   *
   * The one derived flag worth naming, because it is asked in several places and asking
   * it as `nodeEnv === "production"` in each of them is how one of them ends up spelling
   * it `"prod"`. It gates the `Secure` attribute on the legacy cookie eviction
   * (`src/modules/auth/legacy.cookie.ts`).
   *
   * The development email/password sign-in turns on the same question, but asks it of the
   * validated configuration rather than of this provider — `src/auth/password.provider.ts`
   * is loaded by `@better-auth/cli` with no Nest process anywhere, so it can name no
   * injectable. The two agree because both read `nodeEnv`.
   */
  get isProduction(): boolean {
    return this.nodeEnv === "production";
  }

  /** Which interface to bind — see `listenHost` in `configuration.ts`. */
  get listenHost(): string {
    return listenHost(this.all);
  }

  /**
   * The whole validated set, as one object.
   *
   * @returns A fresh {@link Configuration}. Useful for handing configuration to something
   *   that is not a Nest provider, and for {@link describe}.
   */
  get all(): Configuration {
    return {
      port: this.port,
      nodeEnv: this.nodeEnv,
      databaseUrl: this.databaseUrl,
      restUrl: this.restUrl,
      uiUrl: this.uiUrl,
      engineUrl: this.engineUrl,
      engineSharedSecret: this.engineSharedSecret,
      runSimulatorSecret: this.runSimulatorSecret,
      runSimulatorInProduction: this.runSimulatorInProduction,
      betterAuthSecret: this.betterAuthSecret,
      betterAuthUrl: this.betterAuthUrl,
      githubClientId: this.githubClientId,
      githubClientSecret: this.githubClientSecret,
      githubApiBaseUrl: this.githubApiBaseUrl,
      githubCloneBaseUrl: this.githubCloneBaseUrl,
      vaultMasterKey: this.vaultMasterKey,
      corsOrigins: this.corsOrigins,
      dashboardPollSeconds: this.dashboardPollSeconds,
      listenHostOverride: this.listenHostOverride,
      farmLogBudgetBytes: this.farmLogBudgetBytes,
      artifactStore: this.artifacts.store,
      artifactDir: this.artifacts.dir,
      artifactS3Endpoint: this.artifacts.s3Endpoint,
      artifactS3Bucket: this.artifacts.s3Bucket,
      artifactS3Region: this.artifacts.s3Region,
      artifactS3AccessKeyId: this.artifacts.s3AccessKeyId,
      artifactS3SecretAccessKey: this.artifacts.s3SecretAccessKey,
      artifactQuotaBytes: this.artifacts.quotaBytes,
      artifactMaxFileBytes: this.artifacts.maxFileBytes,
      artifactMaxJobBytes: this.artifacts.maxJobBytes,
      artifactRetentionDays: this.artifacts.retentionDays,
      providerHealthIntervalSeconds: this.providerHealthIntervalSeconds,
      providerHealthKeyCheckSeconds: this.providerHealthKeyCheckSeconds,
      backlogSyncIntervalSeconds: this.backlogSyncIntervalSeconds,
      estimationConcurrency: this.estimationConcurrency,
      estimationConfidenceFloor: this.estimationConfidenceFloor,
      estimationStaleSeconds: this.estimationStaleSeconds,
      estimationSweepIntervalSeconds: this.estimationSweepIntervalSeconds,
      runControlTtlSeconds: this.runControlTtlSeconds,
      runSteerTtlSeconds: this.runSteerTtlSeconds,
      runControlSweepSeconds: this.runControlSweepSeconds,
      lifecyclePurgeSweepSeconds: this.lifecyclePurgeSweepSeconds,
      webhookDispatchSeconds: this.webhookDispatchSeconds,
      webhookMaxAttempts: this.webhookMaxAttempts,
      webhookInternalAllowlist: this.webhookInternalAllowlist,
      slackClientId: this.slackClientId,
      slackClientSecret: this.slackClientSecret,
      slackSigningSecret: this.slackSigningSecret,
      slackSocketMode: this.slackSocketMode,
      slackAppToken: this.slackAppToken,
      slackApiBaseUrl: this.slackApiBaseUrl,
      researchSearxngUrl: this.researchSearxngUrl,
      researchFetchTimeoutMs: this.researchFetchTimeoutMs,
      researchFetchMaxBytes: this.researchFetchMaxBytes,
      researchFetchMaxRedirects: this.researchFetchMaxRedirects,
      researchHostIntervalMs: this.researchHostIntervalMs,
      researchFetchInternalAllowlist: this.researchFetchInternalAllowlist,
      researchWatchTickMs: this.researchWatchTickMs,
      researchWatchBatch: this.researchWatchBatch,
      researchCodeTimeoutMs: this.researchCodeTimeoutMs,
      researchBisectTickMs: this.researchBisectTickMs,
      researchInvestigationTickMs: this.researchInvestigationTickMs,
      researchRegressionTickMs: this.researchRegressionTickMs,
      researchRoadmapTickMs: this.researchRoadmapTickMs,
      backlogStaleDays: this.backlogStaleDays,
      reestimationHourUtc: this.reestimationHourUtc,
      reestimationJitterMinutes: this.reestimationJitterMinutes,
      reestimationBatch: this.reestimationBatch,
      flakeRescoreHourUtc: this.flakeRescoreHourUtc,
      flakeRescoreCap: this.flakeRescoreCap,
      factSweepHourUtc: this.factSweepHourUtc,
      repoMapHourUtc: this.repoMapHourUtc,
      insightsRollupIntervalSeconds: this.insightsRollupIntervalSeconds,
      insightsRollupConsolidateDays: this.insightsRollupConsolidateDays,
      insightsRollupBackfillDays: this.insightsRollupBackfillDays,
      insightsRollupDaysPerTick: this.insightsRollupDaysPerTick,
      insightsDigestIntervalSeconds: this.insightsDigestIntervalSeconds,
      smtpUrl: this.smtpUrl,
      mailFrom: this.mailFrom,
      localProviderUrls: this.localProviderUrls,
      onboardingUnlockThreshold: this.onboardingUnlockThreshold,
      managedKeyPool: this.managedKeyPool,
      liveExecutionEnabled: this.liveExecutionEnabled,
      restReplicas: this.restReplicas,
      queueClaimLeaseSeconds: this.queueClaimLeaseSeconds,
      liveRunCeilingMax: this.liveRunCeilingMax,
      liveRunWallClockMinutes: this.liveRunWallClockMinutes,
      liveRunNoProgressMinutes: this.liveRunNoProgressMinutes,
      runSupervisorTickSeconds: this.runSupervisorTickSeconds,
      runHeartbeatStaleSeconds: this.runHeartbeatStaleSeconds,
      managedKeyTrialCents: this.managedKeyTrialCents,
      hostedRunnerPool: this.hostedRunnerPool,
      dataRegion: this.dataRegion,
      appAdminEmails: this.appAdminEmails,
    };
  }

  /**
   * The configuration written down for a log, with every secret redacted.
   *
   * @returns The block {@link describeConfiguration} renders. This is the only supported
   *   way to log configuration — see `redaction.ts`.
   */
  describe(): string {
    return describeConfiguration(this.all);
  }
}
