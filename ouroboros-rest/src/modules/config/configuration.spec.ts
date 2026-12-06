import {
  ALL_INTERFACES_HOST,
  ConfigurationError,
  DEFAULT_BACKLOG_SYNC_INTERVAL_SECONDS,
  DEFAULT_ESTIMATION_CONCURRENCY,
  DEFAULT_ESTIMATION_CONFIDENCE_FLOOR,
  DEFAULT_ESTIMATION_STALE_SECONDS,
  DEFAULT_ESTIMATION_SWEEP_INTERVAL_SECONDS,
  DEFAULT_RUN_CONTROL_SWEEP_SECONDS,
  DEFAULT_LIFECYCLE_PURGE_SWEEP_SECONDS,
  DEFAULT_WEBHOOK_DISPATCH_SECONDS,
  DEFAULT_WEBHOOK_MAX_ATTEMPTS,
  DEFAULT_RUN_CONTROL_TTL_SECONDS,
  DEFAULT_RUN_STEER_TTL_SECONDS,
  DEFAULT_BACKLOG_STALE_DAYS,
  DEFAULT_REESTIMATION_BATCH,
  DEFAULT_FACT_SWEEP_HOUR_UTC,
  DEFAULT_REPO_MAP_HOUR_UTC,
  DEFAULT_INSIGHTS_ROLLUP_BACKFILL_DAYS,
  DEFAULT_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS,
  DEFAULT_INSIGHTS_DIGEST_INTERVAL_SECONDS,
  DEFAULT_INSIGHTS_ROLLUP_DAYS_PER_TICK,
  DEFAULT_INSIGHTS_ROLLUP_INTERVAL_SECONDS,
  DEFAULT_FLAKE_RESCORE_CAP,
  DEFAULT_FLAKE_RESCORE_HOUR_UTC,
  DEFAULT_REESTIMATION_HOUR_UTC,
  DEFAULT_REESTIMATION_JITTER_MINUTES,
  DEFAULT_DASHBOARD_POLL_SECONDS,
  DEFAULT_FARM_LOG_BUDGET_BYTES,
  DEFAULT_GITHUB_API_BASE_URL,
  DEFAULT_GITHUB_CLONE_BASE_URL,
  DEFAULT_PROVIDER_HEALTH_INTERVAL_SECONDS,
  DEFAULT_PROVIDER_HEALTH_KEY_CHECK_SECONDS,
  DEFAULT_SLACK_API_BASE_URL,
  DEFAULT_PORT,
  LOOPBACK_HOST,
  MAX_DASHBOARD_POLL_SECONDS,
  MAX_FARM_LOG_BUDGET_BYTES,
  MAX_PORT,
  MIN_FARM_LOG_BUDGET_BYTES,
  MINIMUM_SECRET_LENGTH,
  NODE_ENVIRONMENTS,
  VARIABLES,
  VAULT_MASTER_KEY_BYTES,
  isBase64Key,
  listenHost,
  loadConfiguration,
  parseAppAdminEmails,
  type Configuration,
  DEFAULT_ARTIFACT_DIR,
  DEFAULT_ARTIFACT_MAX_FILE_BYTES,
  DEFAULT_ARTIFACT_MAX_JOB_BYTES,
  DEFAULT_ARTIFACT_QUOTA_BYTES,
  DEFAULT_ARTIFACT_RETENTION_DAYS,
  DEFAULT_ARTIFACT_S3_REGION,
} from "./configuration";
import { CLOUD_PROVIDER_KINDS } from "../internal/providers";
import { DEVELOPMENT_ENVIRONMENT, testEnvironment } from "./configuration.fixture";

/**
 * Load a configuration that is expected to fail, and return the message.
 *
 * @param env - The environment to validate.
 * @returns The {@link ConfigurationError}'s message.
 */
function failureFor(env: NodeJS.ProcessEnv): string {
  expect(() => loadConfiguration(env)).toThrow(ConfigurationError);

  try {
    loadConfiguration(env);
  } catch (error) {
    return (error as ConfigurationError).message;
  }

  throw new Error("loadConfiguration was expected to reject this environment");
}

/**
 * The environment, minus one variable.
 *
 * @param variable - The variable to leave out.
 * @returns Every other development default.
 */
function without(variable: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...DEVELOPMENT_ENVIRONMENT };
  delete env[variable];
  return env;
}

describe("the development defaults", () => {
  // The template a developer copies has to be a template that starts. If this fails, a
  // clean checkout cannot run, and .env.example is what needs the edit.
  it("validate, so a checkout of .env.example runs as-is", () => {
    expect(() => loadConfiguration(testEnvironment())).not.toThrow();
  });

  it("produce the values the rest of the service is written against", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration).toEqual<Configuration>({
      port: DEFAULT_PORT,
      nodeEnv: "development",
      databaseUrl: "postgresql://ouroboros:ouroboros@localhost:5432/ouroboros",
      restUrl: "http://localhost:4000",
      uiUrl: "http://localhost:3000",
      engineUrl: "http://localhost:8000",
      engineSharedSecret: "dev-engine-shared-secret-change-me",
      runSimulatorInProduction: false,
      betterAuthSecret: "dev-better-auth-secret-change-me",
      betterAuthUrl: "http://localhost:4000",
      githubClientId: "dev-github-client-id",
      githubClientSecret: "dev-github-client-secret",
      // The template writes the public API out explicitly (#288) and writes exactly this
      // address, so this fixture — which omits it — and a real checkout agree.
      githubApiBaseUrl: DEFAULT_GITHUB_API_BASE_URL,
      githubCloneBaseUrl: DEFAULT_GITHUB_CLONE_BASE_URL,
      vaultMasterKey: "b3Vyb2Jvcm9zLWRldi12YXVsdC1tYXN0ZXIta2V5ISE=",
      corsOrigins: ["http://localhost:3000"],
      dashboardPollSeconds: DEFAULT_DASHBOARD_POLL_SECONDS,
      // AH.5's (#253) log budget, written out in the template at its default.
      farmLogBudgetBytes: DEFAULT_FARM_LOG_BUDGET_BYTES,
      // AT.2's (#330) artifact store: the local volume, at its defaults. The S3 settings are
      // absent until a deployment chooses the s3 driver.
      artifactStore: "local",
      artifactDir: DEFAULT_ARTIFACT_DIR,
      artifactS3Region: DEFAULT_ARTIFACT_S3_REGION,
      artifactQuotaBytes: DEFAULT_ARTIFACT_QUOTA_BYTES,
      artifactMaxFileBytes: DEFAULT_ARTIFACT_MAX_FILE_BYTES,
      artifactMaxJobBytes: DEFAULT_ARTIFACT_MAX_JOB_BYTES,
      artifactRetentionDays: DEFAULT_ARTIFACT_RETENTION_DAYS,
      // Unset in the template, which is the posture every deployment that runs no local
      // model server is in — see `OURO_LOCAL_PROVIDER_URLS` below.
      localProviderUrls: {},
      // The template writes both out explicitly (#196) and writes exactly these numbers, so
      // this fixture — which omits them — and a real checkout produce the same configuration.
      // A template that drifted from the defaults would be caught here as a difference.
      providerHealthIntervalSeconds: DEFAULT_PROVIDER_HEALTH_INTERVAL_SECONDS,
      providerHealthKeyCheckSeconds: DEFAULT_PROVIDER_HEALTH_KEY_CHECK_SECONDS,
      // K.4's (#102) cadence, written out in the template for the same reason.
      backlogSyncIntervalSeconds: DEFAULT_BACKLOG_SYNC_INTERVAL_SECONDS,
      // L.3's (#107) four, and the same argument a fourth time: the template writes each of
      // them out at its default, so a change to a default that did not reach `.env.example`
      // is a difference here rather than a surprise on somebody's next checkout.
      estimationConcurrency: DEFAULT_ESTIMATION_CONCURRENCY,
      estimationConfidenceFloor: DEFAULT_ESTIMATION_CONFIDENCE_FLOOR,
      estimationStaleSeconds: DEFAULT_ESTIMATION_STALE_SECONDS,
      estimationSweepIntervalSeconds: DEFAULT_ESTIMATION_SWEEP_INTERVAL_SECONDS,
      // AP.4's (#306) three, written out in the template at their defaults for the same reason.
      runControlTtlSeconds: DEFAULT_RUN_CONTROL_TTL_SECONDS,
      runSteerTtlSeconds: DEFAULT_RUN_STEER_TTL_SECONDS,
      runControlSweepSeconds: DEFAULT_RUN_CONTROL_SWEEP_SECONDS,
      // BR.5's (#489) purge sweep, written out in the template at its default.
      lifecyclePurgeSweepSeconds: DEFAULT_LIFECYCLE_PURGE_SWEEP_SECONDS,
      // BR.3's (#487) dispatcher cadence and attempts at their defaults, and no internal override.
      webhookDispatchSeconds: DEFAULT_WEBHOOK_DISPATCH_SECONDS,
      webhookMaxAttempts: DEFAULT_WEBHOOK_MAX_ATTEMPTS,
      webhookInternalAllowlist: [],
      slackSocketMode: false,
      slackApiBaseUrl: DEFAULT_SLACK_API_BASE_URL,
      researchSearxngUrl: "http://localhost:8888",
      researchFetchTimeoutMs: 15_000,
      researchFetchMaxBytes: 5_242_880,
      researchFetchMaxRedirects: 5,
      researchHostIntervalMs: 1_000,
      researchFetchInternalAllowlist: [],
      researchWatchTickMs: 60_000,
      researchWatchBatch: 10,
      researchCodeTimeoutMs: 120_000,
      researchBisectTickMs: 60_000,
      researchInvestigationTickMs: 60_000,
      researchRegressionTickMs: 300_000,
      researchRoadmapTickMs: 900_000,
      // AL.5's (#281) four, written out in the template at their defaults for the same reason.
      backlogStaleDays: DEFAULT_BACKLOG_STALE_DAYS,
      reestimationHourUtc: DEFAULT_REESTIMATION_HOUR_UTC,
      reestimationJitterMinutes: DEFAULT_REESTIMATION_JITTER_MINUTES,
      reestimationBatch: DEFAULT_REESTIMATION_BATCH,
      // AT.3's (#331) two, written out in the template at their defaults for the same reason.
      flakeRescoreHourUtc: DEFAULT_FLAKE_RESCORE_HOUR_UTC,
      flakeRescoreCap: DEFAULT_FLAKE_RESCORE_CAP,
      factSweepHourUtc: DEFAULT_FACT_SWEEP_HOUR_UTC,
      repoMapHourUtc: DEFAULT_REPO_MAP_HOUR_UTC,
      // BI.2's (#433) four, written out in the template at their defaults for the same reason.
      insightsRollupIntervalSeconds: DEFAULT_INSIGHTS_ROLLUP_INTERVAL_SECONDS,
      insightsRollupConsolidateDays: DEFAULT_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS,
      insightsRollupBackfillDays: DEFAULT_INSIGHTS_ROLLUP_BACKFILL_DAYS,
      insightsRollupDaysPerTick: DEFAULT_INSIGHTS_ROLLUP_DAYS_PER_TICK,
      // BJ.4's (#440) digest tick. The two mail settings are absent: a test environment sends
      // no mail unless a suite says where.
      insightsDigestIntervalSeconds: DEFAULT_INSIGHTS_DIGEST_INTERVAL_SECONDS,
      // BB.5's (#388) two capability flags: a deployment that declares nothing has neither pool.
      managedKeyPool: false,
      hostedRunnerPool: false,
      // DG.2's (#1300) switch: off unless a deployment declares it.
      liveExecutionEnabled: false,
      // EQ.2's (#1611) declared replica count: one unless a deployment declares more.
      restReplicas: 1,
      queueClaimLeaseSeconds: 300,
      liveRunCeilingMax: 4,
      liveRunWallClockMinutes: 120,
      liveRunNoProgressMinutes: 15,
      runSupervisorTickSeconds: 5,
      runHeartbeatStaleSeconds: 30,
      // Account approval's administrators: none unless a deployment names them.
      appAdminEmails: [],
    });
  });
});

describe("the shape of a configuration", () => {
  it("is frozen, so nothing can reconfigure the service after it has started", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(Object.isFrozen(configuration)).toBe(true);
    expect(Object.isFrozen(configuration.corsOrigins)).toBe(true);
  });

  it("ignores variables that are not this service's", () => {
    const configuration = loadConfiguration(
      testEnvironment({ HOME: "/root", OURO_LOG_LEVEL: "debug" }),
    );

    expect(configuration).not.toHaveProperty("HOME");
    expect(configuration).not.toHaveProperty("OURO_LOG_LEVEL");
  });

  it("names an environment variable for every field it produces", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(Object.keys(VARIABLES).sort()).toEqual(Object.keys(configuration).sort());
  });

  // `docs/CONVENTIONS.md` § 4, as an assertion. The exceptions are enumerated rather than
  // pattern-matched, so the next variable that forgets the prefix fails here instead of
  // being absorbed by a rule written loosely enough to admit it.
  it("prefixes every Ouroboros variable and leaves the documented exceptions alone", () => {
    const names = Object.values(VARIABLES);

    expect(names.filter((name) => !name.startsWith("OURO_"))).toEqual([
      // The platform's, because that is what container runtimes set.
      "PORT",
      "NODE_ENV",
      // BetterAuth's own, because the library, its CLI and its documentation all name them
      // — roadmap decision A9 (#700).
      "BETTER_AUTH_SECRET",
      "BETTER_AUTH_URL",
    ]);
  });

  // Decision A9's other half, and the one worth a test: BetterAuth's GitHub provider
  // (#702) reads `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` from the environment when it is
  // handed nothing, so the way this goes wrong is a second pair of keys appearing beside
  // the ones `.env.example` has documented since #33 — with a deployment then setting one
  // pair and signing in through the other.
  it("declares one GitHub application, under the keys the template already documents", () => {
    // `CLIENT` rather than `GITHUB`: #288 added `OURO_GITHUB_API_BASE_URL`, which is an
    // address rather than an application credential, and this test is about the credentials.
    // The filter narrowed instead of the expectation growing, so a second *application* key
    // still fails here.
    const github = Object.values(VARIABLES).filter((name) => name.includes("GITHUB_CLIENT"));

    expect(github).toEqual(["OURO_GITHUB_CLIENT_ID", "OURO_GITHUB_CLIENT_SECRET"]);
  });

  // #288's variable, and the two claims that make it safe: it is optional, so nothing that
  // did not ask for it changes, and it is an address, so a value that is not one stops the
  // process at boot rather than at the first call to a tracker.
  it("takes a GitHub API address, and refuses one that is not an address", () => {
    expect(loadConfiguration(testEnvironment()).githubApiBaseUrl).toBe(DEFAULT_GITHUB_API_BASE_URL);

    expect(
      loadConfiguration(testEnvironment({ OURO_GITHUB_API_BASE_URL: "http://tracker-stub:8080" }))
        .githubApiBaseUrl,
    ).toBe("http://tracker-stub:8080");

    expect(() =>
      loadConfiguration(testEnvironment({ OURO_GITHUB_API_BASE_URL: "tracker-stub" })),
    ).toThrow(VARIABLES.githubApiBaseUrl);
  });

  // #991's sibling: where a build job's repository is cloned from. An address with no room for
  // a credential, because the clone base reaches every offer and every log.
  it("takes a clone base, drops its trailing slash, and refuses credentials, queries and fragments", () => {
    expect(loadConfiguration(testEnvironment()).githubCloneBaseUrl).toBe(
      DEFAULT_GITHUB_CLONE_BASE_URL,
    );
    expect(
      loadConfiguration(testEnvironment({ OURO_GITHUB_CLONE_BASE_URL: "http://git-stub:8080/" }))
        .githubCloneBaseUrl,
    ).toBe("http://git-stub:8080");
    expect(
      loadConfiguration(
        testEnvironment({ OURO_GITHUB_CLONE_BASE_URL: "https://ghe.example.com/git" }),
      ).githubCloneBaseUrl,
    ).toBe("https://ghe.example.com/git");

    for (const bad of [
      "git-stub",
      "https://user:secret@github.com",
      "https://github.com/?x=1",
      "https://github.com/#frag",
      "ssh://git@github.com",
    ]) {
      expect(() => loadConfiguration(testEnvironment({ OURO_GITHUB_CLONE_BASE_URL: bad }))).toThrow(
        VARIABLES.githubCloneBaseUrl,
      );
    }
  });
});

describe("a missing variable", () => {
  // The acceptance criterion, one variable at a time: whatever is absent, the message
  // names it. PORT and NODE_ENV are excluded because they are the two with defaults.
  it.each([
    VARIABLES.databaseUrl,
    VARIABLES.restUrl,
    VARIABLES.uiUrl,
    VARIABLES.engineUrl,
    VARIABLES.engineSharedSecret,
    VARIABLES.betterAuthSecret,
    VARIABLES.betterAuthUrl,
    VARIABLES.githubClientId,
    VARIABLES.githubClientSecret,
    VARIABLES.vaultMasterKey,
    VARIABLES.corsOrigins,
  ])("is named when %s is unset", (variable) => {
    expect(failureFor(without(variable))).toContain(`${variable}: is required`);
  });

  it.each([
    ["empty", ""],
    ["whitespace, which is what an unfilled env line leaves", "   "],
  ])("is named when %s", (_description, value) => {
    const message = failureFor(testEnvironment({ BETTER_AUTH_SECRET: value }));

    expect(message).toContain(`${VARIABLES.betterAuthSecret}: is required`);
  });

  it("is reported alongside every other problem, not one boot at a time", () => {
    const message = failureFor({ OURO_DATABASE_URL: "postgresql://user@host:5432/db" });

    expect(message).toContain("invalid configuration (10 problems)");
    for (const variable of [
      VARIABLES.restUrl,
      VARIABLES.uiUrl,
      VARIABLES.engineUrl,
      VARIABLES.engineSharedSecret,
      VARIABLES.betterAuthSecret,
      VARIABLES.betterAuthUrl,
      VARIABLES.githubClientId,
      VARIABLES.githubClientSecret,
      VARIABLES.vaultMasterKey,
      VARIABLES.corsOrigins,
    ]) {
      expect(message).toContain(`${variable}: `);
    }
  });

  it("counts a single problem in the singular", () => {
    expect(failureFor(without(VARIABLES.betterAuthSecret))).toContain(
      "invalid configuration (1 problem)",
    );
  });
});

describe("PORT", () => {
  it("falls back to the documented development port when it is unset or blank", () => {
    expect(loadConfiguration(testEnvironment()).port).toBe(DEFAULT_PORT);
    expect(loadConfiguration(testEnvironment({ PORT: "" })).port).toBe(DEFAULT_PORT);
    expect(DEFAULT_PORT).toBe(4000);
  });

  it.each(["1", "4000", "65535"])("reads %s", (value) => {
    expect(loadConfiguration(testEnvironment({ PORT: value })).port).toBe(Number(value));
  });

  // Every one of these is accepted by Number() or parseInt() and turned into something
  // plausible, which is exactly the failure mode this reader exists to prevent.
  it.each([
    ["a word", "http"],
    ["trailing text", "4000abc"],
    ["leading whitespace", " 4000"],
    ["a sign", "+4000"],
    ["hexadecimal", "0x1f40"],
    ["scientific notation", "4e3"],
    ["a fraction", "4000.5"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ PORT: value }))).toContain(
      `PORT: expected a whole number between 1 and ${MAX_PORT}`,
    );
  });

  it.each([
    ["zero, which means any free port to the operating system", "0"],
    ["a port above the maximum", "65536"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ PORT: value }))).toContain(
      `PORT: expected a port between 1 and ${MAX_PORT}`,
    );
    expect(MAX_PORT).toBe(65535);
  });
});

describe("OURO_DASHBOARD_POLL_SECONDS", () => {
  it("falls back to the contract's documented interval when it is unset or blank", () => {
    expect(loadConfiguration(testEnvironment()).dashboardPollSeconds).toBe(
      DEFAULT_DASHBOARD_POLL_SECONDS,
    );
    expect(
      loadConfiguration(testEnvironment({ OURO_DASHBOARD_POLL_SECONDS: "" })).dashboardPollSeconds,
    ).toBe(DEFAULT_DASHBOARD_POLL_SECONDS);
    // The number `docs/ARCHITECTURE.md` § 5.4 and the #87 hook agreed on.
    expect(DEFAULT_DASHBOARD_POLL_SECONDS).toBe(15);
  });

  it.each(["1", "15", "30", "3600"])("reads %s", (value) => {
    expect(
      loadConfiguration(testEnvironment({ OURO_DASHBOARD_POLL_SECONDS: value }))
        .dashboardPollSeconds,
    ).toBe(Number(value));
  });

  // The same trap as PORT: every one of these is something Number() would have turned
  // into a plausible interval instead of a named boot failure.
  it.each([
    ["a word", "fast"],
    ["a unit", "15s"],
    ["leading whitespace", " 15"],
    ["a sign", "+15"],
    ["scientific notation", "1e2"],
    ["a fraction", "1.5"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_DASHBOARD_POLL_SECONDS: value }))).toContain(
      `OURO_DASHBOARD_POLL_SECONDS: expected a whole number of seconds between 1 and ` +
        `${MAX_DASHBOARD_POLL_SECONDS}`,
    );
  });

  it.each([
    ["zero, which would tell every client to poll as fast as it can", "0"],
    ["more than the hour that already means the dashboard never refreshes", "3601"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_DASHBOARD_POLL_SECONDS: value }))).toContain(
      `OURO_DASHBOARD_POLL_SECONDS: expected between 1 and ${MAX_DASHBOARD_POLL_SECONDS} seconds`,
    );
    expect(MAX_DASHBOARD_POLL_SECONDS).toBe(3600);
  });
});

describe("NODE_ENV", () => {
  it("defaults to development, which is the safe direction to fail in", () => {
    expect(loadConfiguration(testEnvironment()).nodeEnv).toBe("development");
  });

  it.each(NODE_ENVIRONMENTS)("reads %s", (value) => {
    expect(loadConfiguration(testEnvironment({ NODE_ENV: value })).nodeEnv).toBe(value);
  });

  // A misspelt NODE_ENV that silently meant "not production" would leave a deployment
  // binding loopback and serving insecure cookies with nothing to say about it.
  it.each([["Production"], ["prod"], ["staging"], ["production "]])("rejects %s", (value) => {
    expect(failureFor(testEnvironment({ NODE_ENV: value }))).toContain(
      `NODE_ENV: expected one of ${NODE_ENVIRONMENTS.join(", ")}`,
    );
  });
});

describe("OURO_DATABASE_URL", () => {
  it.each([
    ["a postgresql:// string", "postgresql://user:pass@db.internal:5432/ouroboros"],
    ["the postgres:// alias", "postgres://user:pass@db.internal:5432/ouroboros"],
    ["a string without credentials", "postgresql://db.internal:5432/ouroboros"],
  ])("accepts %s", (_description, value) => {
    expect(loadConfiguration(testEnvironment({ OURO_DATABASE_URL: value })).databaseUrl).toBe(
      value,
    );
  });

  it.each([
    ["a bare host", "db.internal:5432"],
    ["the wrong scheme", "mysql://user:pass@db.internal:3306/ouroboros"],
    ["an http URL", "http://db.internal:5432/ouroboros"],
    ["a scheme with no host", "postgresql:///ouroboros"],
    ["prose", "the database"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_DATABASE_URL: value }))).toContain(
      `${VARIABLES.databaseUrl}: expected a PostgreSQL connection string`,
    );
  });
});

describe("OURO_ENGINE_URL", () => {
  it.each([
    ["http", "http://localhost:8000"],
    ["https", "https://engine.internal"],
    ["a path, which a base URL may carry", "http://engine.internal/api"],
  ])("accepts %s", (_description, value) => {
    expect(loadConfiguration(testEnvironment({ OURO_ENGINE_URL: value })).engineUrl).toBe(value);
  });

  it.each([
    ["a host with no scheme", "localhost:8000"],
    ["a scheme nothing speaks over HTTP", "ftp://engine.internal"],
    ["a relative path", "/engine"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_ENGINE_URL: value }))).toContain(
      `${VARIABLES.engineUrl}: expected an absolute http:// or https:// URL`,
    );
  });
});

describe("BETTER_AUTH_URL", () => {
  it.each([
    ["this service's development origin", "http://localhost:4000"],
    ["a deployed origin", "https://api.ouroboros.build"],
  ])("accepts %s", (_description, value) => {
    expect(loadConfiguration(testEnvironment({ BETTER_AUTH_URL: value })).betterAuthUrl).toBe(
      value,
    );
  });

  // BetterAuth appends its own base path (`/api/auth`) to this, so a value that already
  // carries one produces callback URLs with the path twice — a sign-in that fails at
  // GitHub's end with a redirect_uri mismatch, which is a long way from the typo.
  it.each([
    ["a base path, which BetterAuth adds for itself", "http://localhost:4000/api/auth"],
    ["a trailing slash", "http://localhost:4000/"],
    ["a bare host", "localhost:4000"],
    ["a wildcard", "*"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ BETTER_AUTH_URL: value }))).toContain(
      `${VARIABLES.betterAuthUrl}: expected this service's own browser origin`,
    );
  });
});

describe("the secrets", () => {
  it.each([VARIABLES.engineSharedSecret, VARIABLES.betterAuthSecret])(
    "rejects a %s short enough to have been typed by hand",
    (variable) => {
      const message = failureFor(testEnvironment({ [variable]: "hunter2" }));

      expect(message).toContain(
        `${variable}: expected at least ${MINIMUM_SECRET_LENGTH} characters`,
      );
      expect(MINIMUM_SECRET_LENGTH).toBe(16);
    },
  );

  it("accepts one exactly at the minimum", () => {
    const secret = "x".repeat(MINIMUM_SECRET_LENGTH);

    expect(
      loadConfiguration(testEnvironment({ BETTER_AUTH_SECRET: secret })).betterAuthSecret,
    ).toBe(secret);
  });

  // The GitHub credentials are whatever GitHub issued, so the only rule is that they are
  // there — a length floor on someone else's format would reject a valid application.
  it("asks only that the GitHub credentials are present", () => {
    const configuration = loadConfiguration(
      testEnvironment({ OURO_GITHUB_CLIENT_ID: "Iv1.a", OURO_GITHUB_CLIENT_SECRET: "s" }),
    );

    expect(configuration.githubClientId).toBe("Iv1.a");
    expect(configuration.githubClientSecret).toBe("s");
  });

  // The whole point of never echoing a value: a message that quoted what it was given
  // would put a signing key in a log the first time somebody pasted one with a typo.
  it("never echoes a value it rejected", () => {
    const message = failureFor(
      testEnvironment({
        BETTER_AUTH_SECRET: "s3cr3t-but-too-short",
        OURO_DATABASE_URL: "postgres-but-not://s3cr3t:s3cr3t@host/db",
        PORT: "s3cr3t",
      }),
    );

    expect(message).not.toContain("s3cr3t");
  });
});

// AP.1 ([#303](https://github.com/NobuData/ouroboros/issues/303)), decision **R4**. The
// variable is optional and its *absence* is a configuration rather than a failure — a
// deployment that runs no simulator opens only real runs — so the only rule it has is the one
// that is about identity rather than about a value.
describe("the Slack app's variables (#535)", () => {
  const app = {
    OURO_SLACK_CLIENT_ID: "1234567890.1234567890123",
    OURO_SLACK_CLIENT_SECRET: "0123456789abcdef0123456789abcdef",
    OURO_SLACK_SIGNING_SECRET: "fedcba9876543210fedcba9876543210",
  };

  it("are all absent on a deployment that registered no Slack app", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.slackClientId).toBeUndefined();
    expect(configuration.slackClientSecret).toBeUndefined();
    expect(configuration.slackSigningSecret).toBeUndefined();
    expect(configuration.slackAppToken).toBeUndefined();
    expect(configuration.slackSocketMode).toBe(false);
  });

  it("carry the app's client id, client secret and signing secret when all three are set", () => {
    const configuration = loadConfiguration(testEnvironment(app));

    expect(configuration.slackClientId).toBe(app.OURO_SLACK_CLIENT_ID);
    expect(configuration.slackClientSecret).toBe(app.OURO_SLACK_CLIENT_SECRET);
    expect(configuration.slackSigningSecret).toBe(app.OURO_SLACK_SIGNING_SECRET);
  });

  it.each(Object.keys(app))("refuse an app missing %s — the three travel together", (missing) => {
    const partial = Object.fromEntries(Object.entries(app).filter(([name]) => name !== missing));

    expect(failureFor(testEnvironment(partial))).toContain(
      `${missing}: is required when any of the Slack app's settings is set`,
    );
  });

  it("refuse a signing secret too short to be one", () => {
    expect(failureFor(testEnvironment({ ...app, OURO_SLACK_SIGNING_SECRET: "short" }))).toContain(
      `${VARIABLES.slackSigningSecret}: expected at least ${MINIMUM_SECRET_LENGTH} characters`,
    );
  });

  it("turn Socket Mode on with an app-level token, in development", () => {
    const configuration = loadConfiguration(
      testEnvironment({
        ...app,
        OURO_SLACK_SOCKET_MODE: "true",
        OURO_SLACK_APP_TOKEN: "xapp-1-A0-1-abc",
      }),
    );

    expect(configuration.slackSocketMode).toBe(true);
    expect(configuration.slackAppToken).toBe("xapp-1-A0-1-abc");
  });

  it("refuse Socket Mode without its app-level token", () => {
    expect(failureFor(testEnvironment({ ...app, OURO_SLACK_SOCKET_MODE: "true" }))).toContain(
      `${VARIABLES.slackAppToken}: is required when OURO_SLACK_SOCKET_MODE is true`,
    );
  });

  it("refuse an app token that is not an app-level token", () => {
    expect(
      failureFor(testEnvironment({ ...app, OURO_SLACK_APP_TOKEN: "xoxb-a-bot-token" })),
    ).toContain(`${VARIABLES.slackAppToken}: expected an app-level token, which starts with xapp-`);
  });

  it("refuse Socket Mode in production — the signed HTTPS endpoints are the one supported path", () => {
    expect(
      failureFor(
        testEnvironment({
          ...app,
          NODE_ENV: "production",
          OURO_SLACK_SOCKET_MODE: "true",
          OURO_SLACK_APP_TOKEN: "xapp-1-A0-1-abc",
        }),
      ),
    ).toContain(`${VARIABLES.slackSocketMode}: Socket Mode is for development`);
  });

  it("reach Slack's own Web API unless OURO_SLACK_API_BASE_URL moves it (#545)", () => {
    expect(loadConfiguration(testEnvironment()).slackApiBaseUrl).toBe(DEFAULT_SLACK_API_BASE_URL);
    expect(
      loadConfiguration(testEnvironment({ OURO_SLACK_API_BASE_URL: "http://slack-stub:8080/api" }))
        .slackApiBaseUrl,
    ).toBe("http://slack-stub:8080/api");
  });

  it("refuse a Web API base that is not an absolute http(s) address", () => {
    expect(failureFor(testEnvironment({ OURO_SLACK_API_BASE_URL: "slack-stub" }))).toContain(
      `${VARIABLES.slackApiBaseUrl}: expected an absolute http:// or https:// URL`,
    );
  });
});

describe("OURO_RUN_SIMULATOR_SECRET", () => {
  it("is absent by default, which is a deployment that runs no simulator", () => {
    expect(loadConfiguration(testEnvironment()).runSimulatorSecret).toBeUndefined();
  });

  it("is read when it is set", () => {
    const secret = "y".repeat(MINIMUM_SECRET_LENGTH);

    expect(
      loadConfiguration(testEnvironment({ OURO_RUN_SIMULATOR_SECRET: secret })).runSimulatorSecret,
    ).toBe(secret);
  });

  it("is held to the same length floor as every other secret", () => {
    expect(failureFor(testEnvironment({ OURO_RUN_SIMULATOR_SECRET: "hunter2" }))).toContain(
      `${VARIABLES.runSimulatorSecret}: expected at least ${MINIMUM_SECRET_LENGTH} characters`,
    );
  });

  it("refuses to equal the engine's secret, because that is one principal wearing two hats", () => {
    // A run's `simulated` watermark follows the principal, and a principal on this channel
    // *is* the secret it presents. A deployment that set both to the same string would be one
    // where every simulated run is indistinguishable from a real one while appearing to be
    // configured for both — refused at boot, where it is visible, rather than at the first run.
    const shared = "z".repeat(MINIMUM_SECRET_LENGTH);
    const message = failureFor(
      testEnvironment({
        OURO_ENGINE_SHARED_SECRET: shared,
        OURO_RUN_SIMULATOR_SECRET: shared,
      }),
    );

    expect(message).toContain(VARIABLES.runSimulatorSecret);
    expect(message).toContain("two principals cannot share one secret");
    expect(message).not.toContain(shared);
  });
});

describe("OURO_RUN_SIMULATOR_IN_PRODUCTION (DJ.4, #1317)", () => {
  const secret = "y".repeat(MINIMUM_SECRET_LENGTH);

  it("is false by default", () => {
    expect(loadConfiguration(testEnvironment()).runSimulatorInProduction).toBe(false);
  });

  it("refuses a production deployment holding the simulator secret, and says why", () => {
    const message = failureFor(
      testEnvironment({ NODE_ENV: "production", OURO_RUN_SIMULATOR_SECRET: secret }),
    );

    expect(message).toContain(VARIABLES.runSimulatorSecret);
    expect(message).toContain("the run simulator is a test tool");
    expect(message).toContain(`${VARIABLES.runSimulatorInProduction}=true`);
    expect(message).not.toContain(secret);
  });

  it("accepts it in production when the flag says so on purpose", () => {
    const configuration = loadConfiguration(
      testEnvironment({
        NODE_ENV: "production",
        OURO_RUN_SIMULATOR_SECRET: secret,
        OURO_RUN_SIMULATOR_IN_PRODUCTION: "true",
      }),
    );

    expect(configuration.runSimulatorInProduction).toBe(true);
    expect(configuration.runSimulatorSecret).toBe(secret);
  });

  it("does not need the flag outside production", () => {
    expect(
      loadConfiguration(testEnvironment({ NODE_ENV: "test", OURO_RUN_SIMULATOR_SECRET: secret }))
        .runSimulatorSecret,
    ).toBe(secret);
  });

  it("refuses anything but true or false", () => {
    expect(failureFor(testEnvironment({ OURO_RUN_SIMULATOR_IN_PRODUCTION: "yes" }))).toContain(
      VARIABLES.runSimulatorInProduction,
    );
  });
});

// #222's "boot fails cleanly and legibly on a missing or malformed master key". The
// variable is validated by a rule the other secrets do not get, and the reason is the
// consequence of being wrong: a signing key that is not what the operator meant produces
// sessions nobody can use, and is fixed by correcting it. A KEK that is not what the
// operator meant produces credential ciphertext nobody can *ever* open, and correcting it
// afterwards does not help.
describe("OURO_VAULT_MASTER_KEY", () => {
  /** 32 bytes, standard alphabet — what `openssl rand -base64 32` produces. */
  const key = Buffer.alloc(VAULT_MASTER_KEY_BYTES, 7).toString("base64");

  it("reads a 32-byte key in the standard alphabet", () => {
    expect(loadConfiguration(testEnvironment({ OURO_VAULT_MASTER_KEY: key })).vaultMasterKey).toBe(
      key,
    );
  });

  // A value that has been through a URL, a JWT or a Kubernetes secret may arrive in the
  // URL-safe alphabet. The two differ in two characters and never in what they decode to,
  // so rejecting one would be a rule about transport rather than about key material.
  it("reads the same key in the URL-safe alphabet", () => {
    const urlSafe = Buffer.from([251, 255, 0, ...Array<number>(29).fill(1)]).toString("base64url");

    expect(urlSafe).toMatch(/[_-]/);
    expect(
      loadConfiguration(testEnvironment({ OURO_VAULT_MASTER_KEY: urlSafe })).vaultMasterKey,
    ).toBe(urlSafe);
  });

  // Every one of these is accepted by `Buffer.from(value, "base64")`, which skips whatever
  // it does not recognise — so each decodes to *some* buffer rather than failing, and a
  // service that trusted the decoder would seal credentials with bytes derived from a typo.
  it.each([
    ["a passphrase somebody typed", "correct-horse-battery-staple!!!!"],
    ["31 bytes, one short", Buffer.alloc(VAULT_MASTER_KEY_BYTES - 1, 7).toString("base64")],
    ["33 bytes, one long", Buffer.alloc(VAULT_MASTER_KEY_BYTES + 1, 7).toString("base64")],
    ["an empty-ish value that survived the blank filter", "-"],
    ["base64 with a character that is in neither alphabet", `${key.slice(0, -2)}*=`],
    ["both alphabets at once, so something edited it", `${"-".repeat(21)}${"+".repeat(22)}`],
    ["hexadecimal, which is the other thing an operator might paste", "aa".repeat(32)],
  ])("rejects %s, naming the variable and the fix", (_description, value) => {
    const message = failureFor(testEnvironment({ OURO_VAULT_MASTER_KEY: value }));

    expect(message).toContain(
      `${VARIABLES.vaultMasterKey}: expected exactly ${VAULT_MASTER_KEY_BYTES} bytes of base64`,
    );
    expect(message).toContain(`openssl rand -base64 ${VAULT_MASTER_KEY_BYTES}`);
  });

  it("never echoes the key it rejected", () => {
    const message = failureFor(
      testEnvironment({ OURO_VAULT_MASTER_KEY: "s3cr3t-master-key-that-is-not-base64" }),
    );

    expect(message).not.toContain("s3cr3t");
  });

  // The rule is a length, not a floor. Stated as its own assertion because "at least 32
  // bytes" is the shape every other secret here has, and is the plausible wrong edit.
  it("is exactly 32 bytes, because that is what AES-256 means", () => {
    expect(VAULT_MASTER_KEY_BYTES).toBe(32);
    expect(isBase64Key(key, VAULT_MASTER_KEY_BYTES)).toBe(true);
    expect(isBase64Key(Buffer.alloc(64, 7).toString("base64"), VAULT_MASTER_KEY_BYTES)).toBe(false);
  });
});

describe("OURO_CORS_ORIGINS", () => {
  it("reads a single origin", () => {
    expect(loadConfiguration(testEnvironment()).corsOrigins).toEqual(["http://localhost:3000"]);
  });

  it("splits a comma-separated list and trims each entry", () => {
    const configuration = loadConfiguration(
      testEnvironment({
        OURO_CORS_ORIGINS:
          "http://localhost:3000, https://app.ouroboros.build ,https://ouroboros.build",
      }),
    );

    expect(configuration.corsOrigins).toEqual([
      "http://localhost:3000",
      "https://app.ouroboros.build",
      "https://ouroboros.build",
    ]);
  });

  it("ignores a trailing separator, which is how a list gets edited", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_CORS_ORIGINS: "http://localhost:3000," }))
        .corsOrigins,
    ).toEqual(["http://localhost:3000"]);
  });

  it("rejects a list that is only separators", () => {
    expect(failureFor(testEnvironment({ OURO_CORS_ORIGINS: ",,," }))).toContain(
      `${VARIABLES.corsOrigins}: expected at least one browser origin`,
    );
  });

  it.each([
    ["a wildcard, which a credentialed request may never be answered with", "*"],
    ["a trailing slash, which is a URL rather than an origin", "http://localhost:3000/"],
    ["a path", "http://localhost:3000/app"],
    ["a query", "http://localhost:3000?a=b"],
    ["credentials", "http://user:pass@localhost:3000"],
    ["a bare host", "localhost:3000"],
    ["a scheme a browser has no origin for", "postgresql://localhost:5432"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_CORS_ORIGINS: value }))).toContain(
      `${VARIABLES.corsOrigins}: expected a comma-separated list of browser origins`,
    );
  });

  it("rejects a list where only one entry is wrong", () => {
    expect(
      failureFor(testEnvironment({ OURO_CORS_ORIGINS: "http://localhost:3000,not-an-origin" })),
    ).toContain(VARIABLES.corsOrigins);
  });
});

describe("OURO_LOCAL_PROVIDER_URLS", () => {
  /**
   * Where this deployment's local model providers are
   * ([#224](https://github.com/NobuData/ouroboros/issues/224), decision **P3**).
   *
   * It is the only variable in this file whose validation is a **policy** rather than a
   * shape. A cloud provider named here does not produce a map with a useless entry in it —
   * it stops the process, because an operator who wrote it believes their workers can reach
   * that provider directly, and a service that started anyway would leave them believing it.
   * `lease.spec.ts` asserts the other half: the same kinds are refused at the route, so
   * neither check alone is what stands between a worker and a credential.
   */
  it("is unset in the template, which is the posture of an installation with no local models", () => {
    expect(loadConfiguration(testEnvironment()).localProviderUrls).toEqual({});
  });

  it("reads one pair", () => {
    expect(
      loadConfiguration(
        testEnvironment({ OURO_LOCAL_PROVIDER_URLS: "ollama=http://localhost:11434" }),
      ).localProviderUrls,
    ).toEqual({ ollama: "http://localhost:11434" });
  });

  it("reads both leasable kinds, keeping each address with its own", () => {
    expect(
      loadConfiguration(
        testEnvironment({
          OURO_LOCAL_PROVIDER_URLS:
            "ollama=http://localhost:11434, openai_compatible=http://localhost:8001/v1",
        }),
      ).localProviderUrls,
    ).toEqual({
      ollama: "http://localhost:11434",
      openai_compatible: "http://localhost:8001/v1",
    });
  });

  it("keeps a path on the address, because vLLM is served at /v1", () => {
    // An address truncated to its origin would send every request to a 404 that reads like
    // the model server being down.
    expect(
      loadConfiguration(
        testEnvironment({ OURO_LOCAL_PROVIDER_URLS: "openai_compatible=http://gpu.internal/v1" }),
      ).localProviderUrls.openai_compatible,
    ).toBe("http://gpu.internal/v1");
  });

  it("ignores a trailing separator, which is how a list gets edited", () => {
    expect(
      loadConfiguration(
        testEnvironment({ OURO_LOCAL_PROVIDER_URLS: "ollama=http://localhost:11434," }),
      ).localProviderUrls,
    ).toEqual({ ollama: "http://localhost:11434" });
  });

  it("reads a blank value as no local providers rather than as a mistake", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_LOCAL_PROVIDER_URLS: "" })).localProviderUrls,
    ).toEqual({});
  });

  it.each([...CLOUD_PROVIDER_KINDS])(
    "refuses to start when it names the cloud provider %s",
    (kind) => {
      // The boot-time half of decision P3, per cloud adapter kind. Not an entry that is
      // quietly dropped: the process exits naming the variable, because the operator's
      // belief about how their workers reach that provider is the thing that is wrong.
      const failure = failureFor(
        testEnvironment({ OURO_LOCAL_PROVIDER_URLS: `${kind}=https://api.example.invalid` }),
      );

      expect(failure).toContain(VARIABLES.localProviderUrls);
      expect(failure).toContain("cloud provider");
      expect(failure).toContain("#224");
    },
  );

  it("refuses a cloud provider even beside a legitimate local one", () => {
    expect(
      failureFor(
        testEnvironment({
          OURO_LOCAL_PROVIDER_URLS:
            "ollama=http://localhost:11434,anthropic=https://api.anthropic.com",
        }),
      ),
    ).toContain(VARIABLES.localProviderUrls);
  });

  it("refuses a kind that is not a provider kind, naming the ones that are", () => {
    const failure = failureFor(
      testEnvironment({ OURO_LOCAL_PROVIDER_URLS: "openai-compatible=http://localhost:8001" }),
    );

    expect(failure).toContain("not a provider kind");
    expect(failure).toContain("openai_compatible");
    // …and does not repeat what was typed. Every other message in this file names a
    // constant; this is the one that would otherwise echo an operator's input.
    expect(failure).not.toContain("openai-compatible");
  });

  it("refuses a kind listed twice, rather than picking one of the addresses", () => {
    // Nothing here decides which wins, and a service that silently chose would be one whose
    // behaviour depends on the order somebody typed two lines in.
    expect(
      failureFor(
        testEnvironment({
          OURO_LOCAL_PROVIDER_URLS: "ollama=http://localhost:11434,ollama=http://other:11434",
        }),
      ),
    ).toContain("listed twice");
  });

  it.each([
    ["a pair with no address", "ollama="],
    ["an entry with no separator at all", "ollama"],
    ["a bare host", "ollama=localhost:11434"],
    ["a scheme nothing speaks HTTP over", "ollama=postgresql://localhost:5432"],
    ["a path with no host", "ollama=/var/run/ollama.sock"],
  ])("refuses %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_LOCAL_PROVIDER_URLS: value }))).toContain(
      "absolute http:// or https:// URL",
    );
  });

  it("names no value in the failure, like every other variable here", () => {
    // The file's own rule: a message that echoes what it was given is one classification
    // mistake away from printing a secret. This variable holds addresses rather than
    // credentials, and the rule is kept anyway rather than argued about per variable.
    expect(
      failureFor(testEnvironment({ OURO_LOCAL_PROVIDER_URLS: "ollama=very-specific-host:11434" })),
    ).not.toContain("very-specific-host");
  });
});

describe("listenHost", () => {
  it("binds every interface in production, where the platform does the routing", () => {
    expect(listenHost({ nodeEnv: "production" })).toBe(ALL_INTERFACES_HOST);
    expect(ALL_INTERFACES_HOST).toBe("0.0.0.0");
  });

  // A development machine that answered on every interface would be reachable from
  // whatever network it is on, holding a session key and a database connection.
  it.each([["development"], ["test"]] as const)("binds loopback only in %s", (nodeEnv) => {
    expect(listenHost({ nodeEnv })).toBe(LOOPBACK_HOST);
    expect(LOOPBACK_HOST).toBe("127.0.0.1");
  });

  // The e2e compose override's whole reason to exist (#647): a non-production stack whose
  // password sign-in answers, reachable through Docker's port publishing.
  it("prefers the override in either direction, whatever the environment says", () => {
    expect(listenHost({ nodeEnv: "test", listenHostOverride: ALL_INTERFACES_HOST })).toBe(
      ALL_INTERFACES_HOST,
    );
    expect(listenHost({ nodeEnv: "production", listenHostOverride: LOOPBACK_HOST })).toBe(
      LOOPBACK_HOST,
    );
  });
});

describe("OURO_LISTEN_HOST", () => {
  it("is unset by default, leaving the environment to decide", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.listenHostOverride).toBeUndefined();
  });

  it.each([[LOOPBACK_HOST], [ALL_INTERFACES_HOST]])("accepts %s", (host) => {
    const configuration = loadConfiguration(testEnvironment({ OURO_LISTEN_HOST: host }));

    expect(configuration.listenHostOverride).toBe(host);
    expect(listenHost(configuration)).toBe(host);
  });

  // Anything else would be an interface nobody has reasoned about: the override chooses
  // between the two postures the service understands, it is not a bind-address knob.
  it.each([
    ["a hostname", "localhost"],
    ["an arbitrary address", "10.0.0.7"],
    ["a port beside the address", `${ALL_INTERFACES_HOST}:4000`],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_LISTEN_HOST: value }))).toContain(
      `${VARIABLES.listenHostOverride}: expected ${LOOPBACK_HOST} or ${ALL_INTERFACES_HOST}`,
    );
  });
});

describe("OURO_FARM_PUBLIC_URL", () => {
  it("is unset by default, leaving the installer on OURO_REST_URL", () => {
    expect(loadConfiguration(testEnvironment()).farmPublicUrl).toBeUndefined();
  });

  it("accepts an https origin", () => {
    const configuration = loadConfiguration(
      testEnvironment({ OURO_FARM_PUBLIC_URL: "https://ouroboros.acme.dev" }),
    );

    expect(configuration.farmPublicUrl).toBe("https://ouroboros.acme.dev");
  });

  it("accepts an https origin with a port", () => {
    const configuration = loadConfiguration(
      testEnvironment({ OURO_FARM_PUBLIC_URL: "https://localhost:8443" }),
    );

    expect(configuration.farmPublicUrl).toBe("https://localhost:8443");
  });

  // It becomes the agent's --server, and the agent speaks to its control plane over TLS only;
  // and it is an origin because the installer appends its own paths to it.
  it.each([
    ["plain http", "http://ouroboros.acme.dev"],
    ["a path", "https://ouroboros.acme.dev/farm"],
    ["a trailing slash", "https://ouroboros.acme.dev/"],
    ["no scheme", "ouroboros.acme.dev"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_FARM_PUBLIC_URL: value }))).toContain(
      `${VARIABLES.farmPublicUrl}: expected the https origin runner machines reach this deployment at`,
    );
  });
});

describe("OURO_FARM_RELEASES_DIR", () => {
  it("is unset by default, which serves no installer", () => {
    expect(loadConfiguration(testEnvironment()).farmReleasesDir).toBeUndefined();
  });

  it("is taken as written — what it holds is a question for each request", () => {
    const configuration = loadConfiguration(
      testEnvironment({ OURO_FARM_RELEASES_DIR: "../ouroboros-runner/dist" }),
    );

    expect(configuration.farmReleasesDir).toBe("../ouroboros-runner/dist");
  });
});

describe("OURO_FARM_LOG_BUDGET_BYTES", () => {
  it("falls back to 2 GiB per workspace when it is unset or blank", () => {
    expect(loadConfiguration(testEnvironment()).farmLogBudgetBytes).toBe(
      DEFAULT_FARM_LOG_BUDGET_BYTES,
    );
    expect(
      loadConfiguration(testEnvironment({ OURO_FARM_LOG_BUDGET_BYTES: "" })).farmLogBudgetBytes,
    ).toBe(DEFAULT_FARM_LOG_BUDGET_BYTES);
    expect(DEFAULT_FARM_LOG_BUDGET_BYTES).toBe(2 * 1024 ** 3);
  });

  it.each(["1048576", "2147483648", "10737418240", "1099511627776"])("reads %s", (value) => {
    expect(
      loadConfiguration(testEnvironment({ OURO_FARM_LOG_BUDGET_BYTES: value })).farmLogBudgetBytes,
    ).toBe(Number(value));
  });

  it.each([
    ["a unit", "2GiB"],
    ["scientific notation", "2e9"],
    ["a sign", "-1"],
    ["a fraction", "1048576.5"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_FARM_LOG_BUDGET_BYTES: value }))).toContain(
      `OURO_FARM_LOG_BUDGET_BYTES: expected a whole number of bytes between ` +
        `${MIN_FARM_LOG_BUDGET_BYTES} and ${MAX_FARM_LOG_BUDGET_BYTES}`,
    );
  });

  it.each([
    ["zero, which would sweep every log at once", "0"],
    ["less than a mebibyte", "1048575"],
    ["more than a tebibyte", "1099511627777"],
  ])("rejects %s", (_description, value) => {
    expect(failureFor(testEnvironment({ OURO_FARM_LOG_BUDGET_BYTES: value }))).toContain(
      `OURO_FARM_LOG_BUDGET_BYTES: expected between ${MIN_FARM_LOG_BUDGET_BYTES} and ` +
        `${MAX_FARM_LOG_BUDGET_BYTES} bytes`,
    );
  });
});

describe("the artifact store variables (AT.2, #330)", () => {
  /** The four settings the S3 driver needs, pointed at a MinIO. */
  const S3 = {
    OURO_ARTIFACT_STORE: "s3",
    OURO_ARTIFACT_S3_ENDPOINT: "http://minio:9000",
    OURO_ARTIFACT_S3_BUCKET: "ouroboros-artifacts",
    OURO_ARTIFACT_S3_ACCESS_KEY_ID: "ouroboros",
    OURO_ARTIFACT_S3_SECRET_ACCESS_KEY: "ouroboros-minio-secret",
  };

  it("switches to S3 by configuration alone, with the region defaulted", () => {
    const configuration = loadConfiguration(testEnvironment(S3));

    expect(configuration).toMatchObject({
      artifactStore: "s3",
      artifactS3Endpoint: "http://minio:9000",
      artifactS3Bucket: "ouroboros-artifacts",
      artifactS3Region: DEFAULT_ARTIFACT_S3_REGION,
    });
  });

  it.each([
    "OURO_ARTIFACT_S3_ENDPOINT",
    "OURO_ARTIFACT_S3_BUCKET",
    "OURO_ARTIFACT_S3_ACCESS_KEY_ID",
    "OURO_ARTIFACT_S3_SECRET_ACCESS_KEY",
  ])("refuses the s3 driver without %s, naming it", (variable) => {
    const env = testEnvironment(S3);
    delete env[variable];

    expect(failureFor(env)).toContain(`${variable}: is required when OURO_ARTIFACT_STORE is s3`);
  });

  it("does not ask for the S3 settings while the store is the local volume", () => {
    expect(loadConfiguration(testEnvironment({ OURO_ARTIFACT_STORE: "local" })).artifactStore).toBe(
      "local",
    );
  });

  it.each([
    ["OURO_ARTIFACT_STORE", "gcs", "OURO_ARTIFACT_STORE"],
    ["OURO_ARTIFACT_S3_ENDPOINT", "http://minio:9000/bucket", "expected the http(s) origin"],
    ["OURO_ARTIFACT_S3_BUCKET", "Not_A_Bucket", "expected an S3 bucket name"],
    ["OURO_ARTIFACT_S3_REGION", "US East", "expected a region name"],
    ["OURO_ARTIFACT_QUOTA_BYTES", "10GiB", "expected between"],
    ["OURO_ARTIFACT_MAX_FILE_BYTES", "1", "expected between"],
    ["OURO_ARTIFACT_RETENTION_DAYS", "0", "expected between 1 and 3650 days"],
  ])("refuses a malformed %s", (variable, value, message) => {
    expect(failureFor(testEnvironment({ [variable]: value }))).toContain(message);
  });

  it("refuses a per-file cap larger than the per-job cap", () => {
    expect(
      failureFor(
        testEnvironment({
          OURO_ARTIFACT_MAX_FILE_BYTES: "2048",
          OURO_ARTIFACT_MAX_JOB_BYTES: "1024",
        }),
      ),
    ).toContain("OURO_ARTIFACT_MAX_JOB_BYTES: expected at least OURO_ARTIFACT_MAX_FILE_BYTES");
  });

  it("reads the caps, the quota and the retention as numbers", () => {
    expect(
      loadConfiguration(
        testEnvironment({
          OURO_ARTIFACT_DIR: "/var/lib/ouroboros/artifacts",
          OURO_ARTIFACT_QUOTA_BYTES: "1048576",
          OURO_ARTIFACT_MAX_FILE_BYTES: "2048",
          OURO_ARTIFACT_MAX_JOB_BYTES: "4096",
          OURO_ARTIFACT_RETENTION_DAYS: "7",
        }),
      ),
    ).toMatchObject({
      artifactDir: "/var/lib/ouroboros/artifacts",
      artifactQuotaBytes: 1_048_576,
      artifactMaxFileBytes: 2048,
      artifactMaxJobBytes: 4096,
      artifactRetentionDays: 7,
    });
  });
});

describe("ConfigurationError", () => {
  it("is nameable in a log line and distinguishable from an ordinary failure", () => {
    const error = new ConfigurationError("PORT: nope");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ConfigurationError");
    expect(error.message).toBe("PORT: nope");
  });
});

describe("OURO_WORKFLOW_SKILL_SUGGESTIONS, retired by the skills registry (#410)", () => {
  /**
   * The stage catalog suggested skill names from this variable until BF.1
   * ([#410](https://github.com/NobuData/ouroboros/issues/410)) put a registry behind it. It is no
   * longer read: a deployment that still sets it boots, and nothing in the configuration carries it.
   */
  it("is ignored rather than refused, so an old .env still boots", () => {
    const configuration = loadConfiguration(
      testEnvironment({ OURO_WORKFLOW_SKILL_SUGGESTIONS: "repo-map,zephyr-conventions" }),
    );

    expect(configuration).not.toHaveProperty("workflowSkillSuggestions");
    expect(Object.values(VARIABLES)).not.toContain("OURO_WORKFLOW_SKILL_SUGGESTIONS");
  });
});

describe("the backlog-health and nightly re-estimation variables (AL.5, #281)", () => {
  it.each([
    ["OURO_BACKLOG_STALE_DAYS", "backlogStaleDays", ["1", "14", "30", "3650"]],
    ["OURO_REESTIMATION_HOUR_UTC", "reestimationHourUtc", ["0", "2", "23"]],
    ["OURO_REESTIMATION_JITTER_MINUTES", "reestimationJitterMinutes", ["1", "30", "180"]],
    ["OURO_REESTIMATION_BATCH", "reestimationBatch", ["1", "100", "1000"]],
  ] as const)("reads %s inside its range", (variable, field, values) => {
    for (const value of values) {
      expect(loadConfiguration(testEnvironment({ [variable]: value }))[field]).toBe(Number(value));
    }
  });

  it.each([
    ["OURO_BACKLOG_STALE_DAYS", "0", "expected between 1 and 3650 days"],
    ["OURO_BACKLOG_STALE_DAYS", "3651", "expected between 1 and 3650 days"],
    ["OURO_REESTIMATION_HOUR_UTC", "24", "expected between 0 and 23"],
    // A zero window would put every installation back on the boundary the jitter exists to avoid.
    ["OURO_REESTIMATION_JITTER_MINUTES", "0", "expected between 1 and 180 minutes"],
    ["OURO_REESTIMATION_JITTER_MINUTES", "181", "expected between 1 and 180 minutes"],
    // A zero batch is a job that never sizes anything; an unbounded one is the 2am flood.
    ["OURO_REESTIMATION_BATCH", "0", "expected between 1 and 1000"],
    ["OURO_REESTIMATION_BATCH", "1001", "expected between 1 and 1000"],
    ["OURO_REESTIMATION_BATCH", "1e2", "expected between 1 and 1000"],
  ])("rejects %s=%s", (variable, value, message) => {
    expect(failureFor(testEnvironment({ [variable]: value }))).toContain(`${variable}: ${message}`);
  });
});

describe("the nightly flake re-scorer variables (AT.3, #331)", () => {
  it.each([
    ["OURO_FLAKE_RESCORE_HOUR_UTC", "flakeRescoreHourUtc", ["0", "3", "23"]],
    ["OURO_FLAKE_RESCORE_CAP", "flakeRescoreCap", ["1", "2000", "100000"]],
    ["OURO_FACT_SWEEP_HOUR_UTC", "factSweepHourUtc", ["0", "4", "23"]],
    ["OURO_REPO_MAP_HOUR_UTC", "repoMapHourUtc", ["0", "5", "23"]],
  ] as const)("reads %s inside its range", (variable, field, values) => {
    for (const value of values) {
      expect(loadConfiguration(testEnvironment({ [variable]: value }))[field]).toBe(Number(value));
    }
  });

  it.each([
    ["OURO_FLAKE_RESCORE_HOUR_UTC", "24", "expected between 0 and 23"],
    // A zero cap is a pass that never re-scores; an unbounded one is the job AT.3 forbids.
    ["OURO_FLAKE_RESCORE_CAP", "0", "expected between 1 and 100000"],
    ["OURO_FLAKE_RESCORE_CAP", "100001", "expected between 1 and 100000"],
    ["OURO_FACT_SWEEP_HOUR_UTC", "24", "expected between 0 and 23"],
    ["OURO_FACT_SWEEP_HOUR_UTC", "-1", "expected between 0 and 23"],
    ["OURO_REPO_MAP_HOUR_UTC", "24", "expected between 0 and 23"],
  ])("rejects %s=%s", (variable, value, message) => {
    expect(failureFor(testEnvironment({ [variable]: value }))).toContain(`${variable}: ${message}`);
  });
});

describe("the Insights rollup variables (BI.2, #433)", () => {
  it.each([
    [
      "OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS",
      "insightsRollupIntervalSeconds",
      ["60", "3600", "86400"],
    ],
    ["OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS", "insightsRollupConsolidateDays", ["1", "3", "31"]],
    ["OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS", "insightsRollupBackfillDays", ["1", "90", "730"]],
    ["OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK", "insightsRollupDaysPerTick", ["1", "31", "366"]],
  ] as const)("reads %s inside its range", (variable, field, values) => {
    for (const value of values) {
      expect(loadConfiguration(testEnvironment({ [variable]: value }))[field]).toBe(Number(value));
    }
  });

  it.each([
    ["OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS", "59", "expected between 60 and 86400 seconds"],
    ["OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS", "86401", "expected between 60 and 86400 seconds"],
    // A zero window is a consolidation that re-fills nothing — late data would never land.
    ["OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS", "0", "expected between 1 and 31 days"],
    ["OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS", "32", "expected between 1 and 31 days"],
    ["OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS", "0", "expected between 1 and 730 days"],
    ["OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS", "731", "expected between 1 and 730 days"],
    // A zero bound is a backfill that never moves; an unbounded one is the burst the bound prevents.
    ["OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK", "0", "expected between 1 and 366 days"],
    ["OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK", "367", "expected between 1 and 366 days"],
  ])("rejects %s=%s", (variable, value, message) => {
    expect(failureFor(testEnvironment({ [variable]: value }))).toContain(`${variable}: ${message}`);
  });
});

describe("OURO_ONBOARDING_UNLOCK_THRESHOLD (BB.3, #386)", () => {
  it("is undefined when unset, so each template's own rule stands", () => {
    expect(loadConfiguration(testEnvironment()).onboardingUnlockThreshold).toBeUndefined();
  });

  it.each(["0", "3", "10000"])("reads %s inside its range", (value) => {
    expect(
      loadConfiguration(testEnvironment({ OURO_ONBOARDING_UNLOCK_THRESHOLD: value }))
        .onboardingUnlockThreshold,
    ).toBe(Number(value));
  });

  it.each(["-1", "10001", "ten", "2.5"])("rejects %s", (value) => {
    expect(failureFor(testEnvironment({ OURO_ONBOARDING_UNLOCK_THRESHOLD: value }))).toContain(
      "OURO_ONBOARDING_UNLOCK_THRESHOLD: expected between 0 and 10000",
    );
  });
});

describe("the mail and digest variables (BJ.4, #440)", () => {
  it("sends no mail when unset — the posture of a deployment nobody configured", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.smtpUrl).toBeUndefined();
    expect(configuration.mailFrom).toBeUndefined();
  });

  it.each([
    "smtp://localhost:1025",
    "smtp://mailpit:1025",
    "smtps://digest:swordfish@smtp.acme.dev:465",
  ])("reads the mail server %s with its sender", (url) => {
    const configuration = loadConfiguration(
      testEnvironment({ OURO_SMTP_URL: url, OURO_MAIL_FROM: "no-reply@acme.dev" }),
    );

    expect(configuration.smtpUrl).toBe(url);
    expect(configuration.mailFrom).toBe("no-reply@acme.dev");
  });

  it.each(["localhost:1025", "http://localhost:1025", "smtp://", "mailpit"])(
    "rejects %s as a mail server",
    (url) => {
      expect(
        failureFor(testEnvironment({ OURO_SMTP_URL: url, OURO_MAIL_FROM: "no-reply@acme.dev" })),
      ).toContain("OURO_SMTP_URL: expected an SMTP server URL");
    },
  );

  it.each(["Ouroboros <no-reply@acme.dev>", "no-reply", "a b@acme.dev", "a@b@acme.dev"])(
    "rejects %s as a sender — a bare address only",
    (from) => {
      expect(
        failureFor(
          testEnvironment({ OURO_SMTP_URL: "smtp://localhost:1025", OURO_MAIL_FROM: from }),
        ),
      ).toContain("OURO_MAIL_FROM: expected a bare email address");
    },
  );

  it("refuses a mail server with no sender, and a sender with no mail server", () => {
    expect(failureFor(testEnvironment({ OURO_SMTP_URL: "smtp://localhost:1025" }))).toContain(
      "OURO_MAIL_FROM: is required when OURO_SMTP_URL is set",
    );
    expect(failureFor(testEnvironment({ OURO_MAIL_FROM: "no-reply@acme.dev" }))).toContain(
      "OURO_MAIL_FROM: is only meaningful when OURO_SMTP_URL is set",
    );
  });

  it.each(["5", "300", "3600"])("reads a digest tick of %s seconds", (value) => {
    expect(
      loadConfiguration(testEnvironment({ OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS: value }))
        .insightsDigestIntervalSeconds,
    ).toBe(Number(value));
  });

  it.each(["4", "3601", "five"])("rejects a digest tick of %s seconds", (value) => {
    expect(failureFor(testEnvironment({ OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS: value }))).toContain(
      "OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS: expected between 5 and 3600 seconds",
    );
  });
});

describe("the live-execution switch (DG.2, #1300, decision L10)", () => {
  it("is off when unset", () => {
    expect(loadConfiguration(testEnvironment()).liveExecutionEnabled).toBe(false);
  });

  it("reads true and false", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_LIVE_EXECUTION_ENABLED: "true" }))
        .liveExecutionEnabled,
    ).toBe(true);
    expect(
      loadConfiguration(testEnvironment({ OURO_LIVE_EXECUTION_ENABLED: "false" }))
        .liveExecutionEnabled,
    ).toBe(false);
  });

  it.each(["yes", "1", "TRUE", "on"])("rejects %s rather than reading it as off", (value) => {
    expect(failureFor(testEnvironment({ OURO_LIVE_EXECUTION_ENABLED: value }))).toContain(
      "OURO_LIVE_EXECUTION_ENABLED: expected true or false",
    );
  });
});

describe("the stack release (EQ.1, #1610)", () => {
  it("names no release when unset, as a checkout built from source runs", () => {
    expect(loadConfiguration(testEnvironment()).stackRelease).toBeUndefined();
  });

  it("names no release for latest, which tracks the main line", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_VERSION: "latest" })).stackRelease,
    ).toBeUndefined();
  });

  it.each(["v0.1.0", "v1.20.3", "v10.0.0"])("reads %s", (value) => {
    expect(loadConfiguration(testEnvironment({ OURO_VERSION: value })).stackRelease).toBe(value);
  });

  it.each(["0.1.0", "v0.1", "v01.0.0", "v0.1.0-rc1", "LATEST", "9c7f54cf"])(
    "rejects %s rather than reporting a release nobody cut",
    (value) => {
      expect(failureFor(testEnvironment({ OURO_VERSION: value }))).toContain(
        "OURO_VERSION: expected a stack release such as v0.1.0, or latest",
      );
    },
  );
});

describe("the declared REST replica count (EQ.2, #1611)", () => {
  it("declares one replica when unset", () => {
    expect(loadConfiguration(testEnvironment()).restReplicas).toBe(1);
  });

  it.each([
    ["1", 1],
    ["3", 3],
    ["64", 64],
  ])("reads %s", (value, expected) => {
    expect(loadConfiguration(testEnvironment({ OURO_REST_REPLICAS: value })).restReplicas).toBe(
      expected,
    );
  });

  it.each(["0", "65", "two", "-1", "1.5"])("refuses %s", (value) => {
    expect(failureFor(testEnvironment({ OURO_REST_REPLICAS: value }))).toContain(
      "OURO_REST_REPLICAS",
    );
  });
});

describe("the queue claim lease (#91)", () => {
  it("holds a claimed item for five minutes when unset", () => {
    expect(loadConfiguration(testEnvironment()).queueClaimLeaseSeconds).toBe(300);
  });

  it("reads a lease inside its bounds", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_QUEUE_CLAIM_LEASE_SECONDS: "45" }))
        .queueClaimLeaseSeconds,
    ).toBe(45);
  });

  it.each(["29", "3601", "five"])("refuses %s", (value) => {
    expect(failureFor(testEnvironment({ OURO_QUEUE_CLAIM_LEASE_SECONDS: value }))).toContain(
      "OURO_QUEUE_CLAIM_LEASE_SECONDS",
    );
  });
});

describe("the live-run limits (DI.4, #1312)", () => {
  it("defaults to a maximum ceiling of four, two hours and fifteen minutes", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.liveRunCeilingMax).toBe(4);
    expect(configuration.liveRunWallClockMinutes).toBe(120);
    expect(configuration.liveRunNoProgressMinutes).toBe(15);
  });

  it("reads limits inside their bounds", () => {
    const configuration = loadConfiguration(
      testEnvironment({
        OURO_LIVE_RUN_CEILING_MAX: "10",
        OURO_LIVE_RUN_WALL_CLOCK_MINUTES: "30",
        OURO_LIVE_RUN_NO_PROGRESS_MINUTES: "5",
      }),
    );

    expect(configuration.liveRunCeilingMax).toBe(10);
    expect(configuration.liveRunWallClockMinutes).toBe(30);
    expect(configuration.liveRunNoProgressMinutes).toBe(5);
  });

  it.each([
    ["OURO_LIVE_RUN_CEILING_MAX", "0"],
    ["OURO_LIVE_RUN_CEILING_MAX", "101"],
    ["OURO_LIVE_RUN_WALL_CLOCK_MINUTES", "4"],
    ["OURO_LIVE_RUN_WALL_CLOCK_MINUTES", "1441"],
    ["OURO_LIVE_RUN_NO_PROGRESS_MINUTES", "1"],
    ["OURO_LIVE_RUN_NO_PROGRESS_MINUTES", "361"],
    ["OURO_LIVE_RUN_NO_PROGRESS_MINUTES", "soon"],
  ])("refuses %s=%s", (name, value) => {
    expect(failureFor(testEnvironment({ [name]: value }))).toContain(name);
  });
});

describe("the run supervisor's cadence (#160)", () => {
  it("defaults to a five-second tick and a thirty-second heartbeat staleness", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.runSupervisorTickSeconds).toBe(5);
    expect(configuration.runHeartbeatStaleSeconds).toBe(30);
  });

  it("reads both inside their bounds", () => {
    const configuration = loadConfiguration(
      testEnvironment({
        OURO_RUN_SUPERVISOR_TICK_SECONDS: "300",
        OURO_RUN_HEARTBEAT_STALE_SECONDS: "10",
      }),
    );

    expect(configuration.runSupervisorTickSeconds).toBe(300);
    expect(configuration.runHeartbeatStaleSeconds).toBe(10);
  });

  it.each([
    ["OURO_RUN_SUPERVISOR_TICK_SECONDS", "0"],
    ["OURO_RUN_SUPERVISOR_TICK_SECONDS", "301"],
    ["OURO_RUN_HEARTBEAT_STALE_SECONDS", "9"],
    ["OURO_RUN_HEARTBEAT_STALE_SECONDS", "3601"],
    ["OURO_RUN_HEARTBEAT_STALE_SECONDS", "soon"],
  ])("refuses %s=%s", (name, value) => {
    expect(failureFor(testEnvironment({ [name]: value }))).toContain(name);
  });
});

describe("the deployment capability flags (BB.5, #388, decision O6)", () => {
  it("declares neither pool when unset — the self-hosted default", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.managedKeyPool).toBe(false);
    expect(configuration.hostedRunnerPool).toBe(false);
    expect(configuration.managedKeyTrialCents).toBeUndefined();
  });

  it.each([
    ["OURO_MANAGED_KEY_POOL", "managedKeyPool"],
    ["OURO_HOSTED_RUNNER_POOL", "hostedRunnerPool"],
  ] as const)("reads %s as a boolean, each flag on its own", (variable, field) => {
    const declared = loadConfiguration(testEnvironment({ [variable]: "true" }));
    const refused = loadConfiguration(testEnvironment({ [variable]: "false" }));

    expect(declared[field]).toBe(true);
    expect(refused[field]).toBe(false);
    // One flag never implies the other.
    expect(declared.managedKeyPool && declared.hostedRunnerPool).toBe(false);
  });

  it.each([
    ["OURO_MANAGED_KEY_POOL", "yes"],
    ["OURO_MANAGED_KEY_POOL", "1"],
    ["OURO_HOSTED_RUNNER_POOL", "TRUE"],
    ["OURO_HOSTED_RUNNER_POOL", "on"],
  ])("rejects %s=%s rather than reading it as false", (variable, value) => {
    expect(failureFor(testEnvironment({ [variable]: value }))).toContain(
      `${variable}: expected true or false`,
    );
  });

  it.each(["1", "500", "1000000"])(
    "reads a trial credit of %s cents on a declared pool",
    (value) => {
      expect(
        loadConfiguration(
          testEnvironment({ OURO_MANAGED_KEY_POOL: "true", OURO_MANAGED_KEY_TRIAL_CENTS: value }),
        ).managedKeyTrialCents,
      ).toBe(Number(value));
    },
  );

  it.each(["0", "1000001", "-5", "5.00", "five"])("rejects a trial credit of %s", (value) => {
    expect(
      failureFor(
        testEnvironment({ OURO_MANAGED_KEY_POOL: "true", OURO_MANAGED_KEY_TRIAL_CENTS: value }),
      ),
    ).toContain("OURO_MANAGED_KEY_TRIAL_CENTS: expected between 1 and 1000000 cents");
  });

  it.each([{}, { OURO_MANAGED_KEY_POOL: "false" }])(
    "refuses a trial credit on a pool the deployment does not declare",
    (flag) => {
      expect(
        failureFor(testEnvironment({ ...flag, OURO_MANAGED_KEY_TRIAL_CENTS: "500" })),
      ).toContain(
        "OURO_MANAGED_KEY_TRIAL_CENTS: is only meaningful when OURO_MANAGED_KEY_POOL is true",
      );
    },
  );
});

describe("the deployment's data region (BQ.4, #483, decision S6)", () => {
  it("is undefined when unset, so nothing claims a region nobody named", () => {
    expect(loadConfiguration(testEnvironment()).dataRegion).toBeUndefined();
  });

  it.each(["eu-central-1", "on-prem/frankfurt", "EU-West(Frankfurt)", "us_east:2"])(
    "reads %s as the label, unchanged",
    (value) => {
      expect(loadConfiguration(testEnvironment({ OURO_DATA_REGION: value })).dataRegion).toBe(
        value,
      );
    },
  );

  it.each(["EU West", "-eu", "eu;rm", "a".repeat(65)])("rejects %s", (value) => {
    expect(failureFor(testEnvironment({ OURO_DATA_REGION: value }))).toContain(
      "OURO_DATA_REGION: expected a region label without spaces",
    );
  });
});

describe("the application administrators (account approval)", () => {
  it("is an empty, frozen list when unset, so nobody is an administrator by omission", () => {
    const configuration = loadConfiguration(testEnvironment());

    expect(configuration.appAdminEmails).toEqual([]);
    expect(Object.isFrozen(configuration.appAdminEmails)).toBe(true);
  });

  it("is empty when set to blanks and commas", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_APP_ADMIN_EMAILS: " , ,, " })).appAdminEmails,
    ).toEqual([]);
  });

  it("trims, lower-cases and de-duplicates the addresses, keeping their order", () => {
    const configuration = loadConfiguration(
      testEnvironment({
        OURO_APP_ADMIN_EMAILS:
          " Ken@Acme-Robotics.dev, maya@acme-robotics.dev ,ken@acme-robotics.dev,",
      }),
    );

    expect(configuration.appAdminEmails).toEqual([
      "ken@acme-robotics.dev",
      "maya@acme-robotics.dev",
    ]);
  });

  it.each(["not-an-address", "ken@acme.dev,maya", "Ken <ken@acme.dev>", "a b@acme.dev"])(
    "rejects %s, naming the variable",
    (value) => {
      expect(failureFor(testEnvironment({ OURO_APP_ADMIN_EMAILS: value }))).toContain(
        "OURO_APP_ADMIN_EMAILS: expected a comma-separated list of bare email addresses",
      );
    },
  );

  it("parses the raw variable the same way when called directly", () => {
    expect(parseAppAdminEmails(undefined)).toEqual([]);
    expect(parseAppAdminEmails("A@x.dev,a@X.dev, b@x.dev")).toEqual(["a@x.dev", "b@x.dev"]);
  });
});

describe("the competitor tracker's scheduler", () => {
  it("turns off with 0 and takes a tick of ten seconds to an hour", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_WATCH_TICK_MS: "0" })).researchWatchTickMs,
    ).toBe(0);
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_WATCH_TICK_MS: "10000" }))
        .researchWatchTickMs,
    ).toBe(10_000);
    expect(failureFor(testEnvironment({ OURO_RESEARCH_WATCH_TICK_MS: "500" }))).toContain(
      "OURO_RESEARCH_WATCH_TICK_MS",
    );
    expect(failureFor(testEnvironment({ OURO_RESEARCH_WATCH_TICK_MS: "3600001" }))).toContain(
      "OURO_RESEARCH_WATCH_TICK_MS",
    );
  });

  it("checks one to a hundred watches a tick", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_WATCH_BATCH: "100" })).researchWatchBatch,
    ).toBe(100);
    expect(failureFor(testEnvironment({ OURO_RESEARCH_WATCH_BATCH: "0" }))).toContain(
      "OURO_RESEARCH_WATCH_BATCH",
    );
  });

  it("reads the code tool's call deadline and the bisect resume tick (#617)", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_CODE_TIMEOUT_MS: "300000" }))
        .researchCodeTimeoutMs,
    ).toBe(300_000);
    expect(failureFor(testEnvironment({ OURO_RESEARCH_CODE_TIMEOUT_MS: "100" }))).toContain(
      "OURO_RESEARCH_CODE_TIMEOUT_MS",
    );
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_BISECT_TICK_MS: "0" }))
        .researchBisectTickMs,
    ).toBe(0);
    expect(failureFor(testEnvironment({ OURO_RESEARCH_BISECT_TICK_MS: "500" }))).toContain(
      "OURO_RESEARCH_BISECT_TICK_MS",
    );
  });

  it("reads the investigation resume tick, and lets it be turned off (#620)", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_INVESTIGATION_TICK_MS: "0" }))
        .researchInvestigationTickMs,
    ).toBe(0);
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_INVESTIGATION_TICK_MS: "30000" }))
        .researchInvestigationTickMs,
    ).toBe(30_000);
    for (const refused of ["500", "3600001", "soon"]) {
      expect(
        failureFor(testEnvironment({ OURO_RESEARCH_INVESTIGATION_TICK_MS: refused })),
      ).toContain("OURO_RESEARCH_INVESTIGATION_TICK_MS");
    }
  });

  it("reads the regression watch tick, and lets it be turned off (#623)", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_REGRESSION_TICK_MS: "0" }))
        .researchRegressionTickMs,
    ).toBe(0);
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_REGRESSION_TICK_MS: "30000" }))
        .researchRegressionTickMs,
    ).toBe(30_000);
    for (const refused of ["500", "3600001", "nightly"]) {
      expect(failureFor(testEnvironment({ OURO_RESEARCH_REGRESSION_TICK_MS: refused }))).toContain(
        "OURO_RESEARCH_REGRESSION_TICK_MS",
      );
    }
  });

  it("reads the roadmap drift tick, and lets it be turned off (#624)", () => {
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_ROADMAP_TICK_MS: "0" }))
        .researchRoadmapTickMs,
    ).toBe(0);
    expect(
      loadConfiguration(testEnvironment({ OURO_RESEARCH_ROADMAP_TICK_MS: "60000" }))
        .researchRoadmapTickMs,
    ).toBe(60_000);
    for (const refused of ["500", "86400001", "hourly"]) {
      expect(failureFor(testEnvironment({ OURO_RESEARCH_ROADMAP_TICK_MS: refused }))).toContain(
        "OURO_RESEARCH_ROADMAP_TICK_MS",
      );
    }
  });
});
