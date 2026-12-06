/**
 * Every variable this service reads, validated once, before anything is built.
 *
 * `docs/CONVENTIONS.md` § 4 asks two things of configuration: that everything
 * Ouroboros-specific carries the `OURO_` prefix while platform standards (`PORT`,
 * `NODE_ENV`) and a library's own canonical names (`BETTER_AUTH_*`) do not, and that a
 * missing or malformed value **stops the process while it is starting, naming the
 * variable**, rather than surfacing as a stack trace on the first request that happens to
 * need it. This file is where the second half of that is decided for `ouroboros-rest`,
 * the way `settings.py` decides it for `ouroboros-engine`.
 *
 * Three things about the shape are deliberate:
 *
 *   * **The schema is keyed by environment-variable name, not by field name.** The whole
 *     value of a boot-time failure is the line it prints, and zod reports the key it was
 *     parsing — so keying the schema `OURO_DATABASE_URL` rather than `databaseUrl` is
 *     what makes that line name the thing an operator has to go and fix. The camel-case
 *     {@link Configuration} the application consumes is derived afterwards.
 *   * **No message ever echoes a value.** Three of these variables are secrets, and a
 *     formatter that prints what it was given is one classification mistake away from
 *     writing a signing key into a log. A rule that cannot leak is worth more than a list
 *     of exceptions somebody has to maintain, so every message states the *expectation*
 *     instead — which is the part that tells you what to type anyway.
 *   * **Configuration is read from the process environment only.** There is no dotenv
 *     loading here, matching `ouroboros-engine`: what a container is started with is
 *     exactly what the service runs with, and there is no file that can disagree with it.
 *
 * The values themselves are documented, with development defaults, in the repo-root
 * `.env.example` — which `scripts/verify-dev-env.sh` keeps in lockstep with this module's
 * README.
 */

import { z } from "zod";

import {
  LOCAL_PROVIDER_KINDS,
  isCloudProvider,
  type LocalProviderKind,
} from "../internal/providers";
import { InternalAllowlist } from "../webhooks/webhook.ssrf";

/**
 * A required environment variable is missing or malformed.
 *
 * Carries a message naming every offending variable and what was wrong with it, ready to
 * print before exiting non-zero. It is a distinct class so `main` can tell a
 * configuration mistake — which is the operator's to fix, and deserves one line rather
 * than a stack — from a genuine failure, which does not.
 */
export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

/** Values `NODE_ENV` accepts. Anything else is a configuration error, not a fallback. */
export const NODE_ENVIRONMENTS = ["development", "test", "production"] as const;

/** One of {@link NODE_ENVIRONMENTS}. */
export type NodeEnvironment = (typeof NODE_ENVIRONMENTS)[number];

/** Listen port when `PORT` is not set — `docs/CONVENTIONS.md` § 4's port map. */
export const DEFAULT_PORT = 4000;

/** Highest port number a socket can be bound to. */
export const MAX_PORT = 65535;

/** Interface bound when the service is not running in production. */
export const LOOPBACK_HOST = "127.0.0.1";

/** Interface bound in production, where the platform routes to the container. */
export const ALL_INTERFACES_HOST = "0.0.0.0";

/**
 * The only interfaces `OURO_LISTEN_HOST` may name — the two this module already binds.
 *
 * An enum rather than a free-form address, so the override can choose between the
 * postures this service understands but cannot become a general-purpose bind knob: an
 * arbitrary address here would be a way to point the service at an interface nobody has
 * reasoned about, validated by nothing.
 */
export const LISTEN_HOSTS = [LOOPBACK_HOST, ALL_INTERFACES_HOST] as const;

/** One of {@link LISTEN_HOSTS}. */
export type ListenHost = (typeof LISTEN_HOSTS)[number];

/**
 * Shortest signing key or shared secret this service will start with.
 *
 * Sixteen characters is not a strength guarantee — it is a floor low enough that every
 * development default in `.env.example` clears it and high enough that a value somebody
 * typed by hand does not. The secrets themselves are generated, not typed.
 */
export const MINIMUM_SECRET_LENGTH = 16;

/**
 * Bytes the vault's key-encryption key must be — 32, which is what AES-256 means.
 *
 * Not a minimum. A KEK is generated rather than typed, and a value that is nearly the
 * right length is a value somebody edited by hand or truncated in transit; accepting it
 * and stretching it would turn a mistake an operator can fix at boot into ciphertext
 * nobody can open afterwards.
 */
export const VAULT_MASTER_KEY_BYTES = 32;

/**
 * Seconds between dashboard polls when `OURO_DASHBOARD_POLL_SECONDS` is not set.
 *
 * Fifteen: the interval the polling contract documents for a visible tab
 * (`docs/ARCHITECTURE.md` § 5.4, [#75](https://github.com/NobuData/ouroboros/issues/75)),
 * agreed with the UI hook that honours it (#87). Slow enough that a workspace of pollers
 * costs the server four aggregate subqueries a minute each, fast enough that the page and
 * the topbar pills read as live.
 */
export const DEFAULT_DASHBOARD_POLL_SECONDS = 15;

/**
 * Longest wait `OURO_DASHBOARD_POLL_SECONDS` may ask a client for — one hour.
 *
 * The header is a *backoff hint*, not an off switch: above this a dashboard would simply
 * never refresh while somebody is looking at it, which is an outage spelled as a number.
 * An operator who wants polling stopped stops the service, where the failure is visible.
 */
export const MAX_DASHBOARD_POLL_SECONDS = 3600;

/**
 * Bytes of finished builds' logs a workspace keeps when `OURO_FARM_LOG_BUDGET_BYTES` is not
 * set — 2 GiB.
 *
 * AH.5 ([#253](https://github.com/NobuData/ouroboros/issues/253)), decision **B8**: build logs
 * live in PostgreSQL, so an unbounded workspace is a shared disk filling up. Two gibibytes is
 * about thirty logs at the default 64 MiB per-job cap, or thousands of ordinary ones; the
 * retention sweep removes the oldest finished jobs' logs, whole, until a workspace is under it.
 */
export const DEFAULT_FARM_LOG_BUDGET_BYTES = 2_147_483_648;

/**
 * The smallest `OURO_FARM_LOG_BUDGET_BYTES` — 1 MiB.
 *
 * Below the per-job cap one finished build can exceed the budget on its own and is swept the
 * moment it finishes; that is a legitimate choice for a deployment short of disk, so the floor
 * is only what keeps the value a budget rather than zero, which would sweep every log at once.
 */
export const MIN_FARM_LOG_BUDGET_BYTES = 1_048_576;

/** The largest `OURO_FARM_LOG_BUDGET_BYTES` — 1 TiB, far past any single database's disk. */
export const MAX_FARM_LOG_BUDGET_BYTES = 1_099_511_627_776;

/**
 * How many REST replicas a deployment declares when `OURO_REST_REPLICAS` is unset — one, which is
 * the only count the stack is known to be safe at today (ER.2,
 * [#1622](https://github.com/NobuData/ouroboros/issues/1622)).
 */
export const DEFAULT_REST_REPLICAS = 1;

/** The most REST replicas `OURO_REST_REPLICAS` accepts. */
export const MAX_REST_REPLICAS = 64;

/** The artifact store drivers (AT.2, [#330](https://github.com/NobuData/ouroboros/issues/330), option **3-A**). */
export const ARTIFACT_STORE_DRIVERS = ["local", "s3"] as const;

/** Which {@link ARTIFACT_STORE_DRIVERS} entry writes artifacts. */
export type ArtifactStoreDriver = (typeof ARTIFACT_STORE_DRIVERS)[number];

/**
 * Where the local-volume artifact store writes when `OURO_ARTIFACT_DIR` is unset — `.artifacts`
 * under the working directory, which `.gitignore` excludes. A deployment mounts a volume and
 * names it.
 */
export const DEFAULT_ARTIFACT_DIR = ".artifacts";

/** The S3 region signed for when `OURO_ARTIFACT_S3_REGION` is unset. MinIO accepts any. */
export const DEFAULT_ARTIFACT_S3_REGION = "us-east-1";

/**
 * Bytes of live artifacts one workspace keeps when `OURO_ARTIFACT_QUOTA_BYTES` is unset — 10 GiB.
 *
 * #330: a quota breach is a job **warning**, never a job failure, so this bounds disk without
 * ever costing a build.
 */
export const DEFAULT_ARTIFACT_QUOTA_BYTES = 10_737_418_240;

/** The per-file cap when `OURO_ARTIFACT_MAX_FILE_BYTES` is unset — 64 MiB, the build-log cap. */
export const DEFAULT_ARTIFACT_MAX_FILE_BYTES = 67_108_864;

/** The per-job cap when `OURO_ARTIFACT_MAX_JOB_BYTES` is unset — 256 MiB. */
export const DEFAULT_ARTIFACT_MAX_JOB_BYTES = 268_435_456;

/** Days an artifact is kept when `OURO_ARTIFACT_RETENTION_DAYS` is unset — mockup 11's `retained 30d`. */
export const DEFAULT_ARTIFACT_RETENTION_DAYS = 30;

/** The smallest artifact byte figure any of the three limits accepts — 1 KiB. */
export const MIN_ARTIFACT_BYTES = 1024;

/** The largest per-file or per-job cap — 64 GiB. */
export const MAX_ARTIFACT_UPLOAD_BYTES = 68_719_476_736;

/** The largest workspace quota — 1 PiB, far past any single volume. */
export const MAX_ARTIFACT_QUOTA_BYTES = 1_125_899_906_842_624;

/**
 * Seconds between provider health sweeps when `OURO_PROVIDER_HEALTH_INTERVAL_SECONDS` is
 * not set, and the age at which a *local* provider's last check is stale.
 *
 * Sixty. Z.3 ([#196](https://github.com/NobuData/ouroboros/issues/196)) promises that a
 * stopped Ollama shows on the strip *within one check cycle*, which is only a promise worth
 * making if a cycle is short — and the checks it governs are `GET`s against a daemon on the
 * operator's own network, so a minute costs a loopback interface nothing. The actual delay
 * is this value jittered by ±25% (`provider-health/cadence.ts`), so a fleet does not
 * synchronise.
 */
export const DEFAULT_PROVIDER_HEALTH_INTERVAL_SECONDS = 60;

/**
 * Shortest sweep interval an operator may ask for — ten seconds.
 *
 * Below this the sweep stops being a background job and becomes a load generator against
 * whatever local daemons a workspace has declared. An operator who wants health *now* has a
 * page that polls; what this value controls is how often this service knocks.
 */
export const MIN_PROVIDER_HEALTH_INTERVAL_SECONDS = 10;

/**
 * Seconds before a cloud provider's key validation is redone when
 * `OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS` is not set — fifteen minutes.
 *
 * Deliberately far slower than the local cadence, and the reason is in
 * `provider-health/cadence.ts`: this one is a request to somebody else's rate-limited
 * service, made by every self-hosted Ouroboros in the world. What it detects is a rotated or
 * revoked key, which is a thing that happens on a human timescale — fifteen minutes is well
 * inside "before anybody files a ticket about it" and well outside "often enough to matter to
 * the vendor".
 */
export const DEFAULT_PROVIDER_HEALTH_KEY_CHECK_SECONDS = 900;

/**
 * Shortest key-validation cadence an operator may ask for — one minute.
 *
 * A floor rather than a preference. Anything faster is this deployment behaving badly towards
 * a provider it does not own, on a schedule nobody watching the page asked for.
 */
export const MIN_PROVIDER_HEALTH_KEY_CHECK_SECONDS = 60;

/** Longest either health cadence may be set to — one day. */
export const MAX_PROVIDER_HEALTH_SECONDS = 86400;

/**
 * Where GitHub's REST API is when `OURO_GITHUB_API_BASE_URL` is not set — the public API.
 *
 * The same address Octokit itself defaults to, written down rather than left implicit for the
 * reason the cadences above are written out in `.env.example`: a value the template states and a
 * value the code assumes are the same value here, so a checkout and this module's fixture cannot
 * produce different configurations.
 */
export const DEFAULT_GITHUB_API_BASE_URL = "https://api.github.com";

/**
 * Where a repository is cloned from when `OURO_GITHUB_CLONE_BASE_URL` is not set — github.com
 * (AG.7, [#991](https://github.com/NobuData/ouroboros/issues/991)). A build job's offer names
 * `<base>/<owner>/<name>.git`; a GitHub Enterprise Server deployment sets its own host, and
 * the e2e suite's compose override points it at the suite's git fixture.
 */
export const DEFAULT_GITHUB_CLONE_BASE_URL = "https://github.com";

/**
 * Where Slack's Web API is when `OURO_SLACK_API_BASE_URL` is not set — Slack itself.
 *
 * Written down for the reason {@link DEFAULT_GITHUB_API_BASE_URL} is: the template and the code
 * state one value.
 */
export const DEFAULT_SLACK_API_BASE_URL = "https://slack.com/api";

/**
 * Seconds between backlog sync cycles when `OURO_BACKLOG_SYNC_INTERVAL_SECONDS` is not set —
 * five minutes.
 *
 * K.4 ([#102](https://github.com/NobuData/ouroboros/issues/102)) is what the intake page's
 * *"synced 40s ago"* tag counts from, and this is how often that number resets. Five minutes
 * is the honest trade between the acceptance criterion — *an edit on GitHub appears locally
 * within one poll interval* — and what a poll costs: an incremental cycle is roughly one
 * request per enabled repository, so a workspace watching fifty repositories spends about six
 * hundred of a token's five thousand hourly requests. Near-instant is O.1's
 * ([#122](https://github.com/NobuData/ouroboros/issues/122)) webhooks, which demote this loop
 * to a reconciliation sweep; until then, polling is the whole mechanism.
 *
 * The actual delay is this value jittered by ±25% (`scheduling/cadence.ts`), so a fleet does
 * not synchronise.
 */
export const DEFAULT_BACKLOG_SYNC_INTERVAL_SECONDS = 300;

/**
 * Shortest sync interval an operator may ask for — one minute.
 *
 * A floor rather than a preference, and a higher one than the health sweep's ten seconds
 * because the two are knocking on different doors. A health check is a `GET` against a daemon
 * on the operator's own network; a sync cycle is a paginated walk of github.com on behalf of
 * every enabled repository, spent from one token's hourly budget. An operator who wants the
 * backlog *now* has M.4's manual re-sync ([#113](https://github.com/NobuData/ouroboros/issues/113));
 * what this value controls is how often the service knocks unasked.
 */
export const MIN_BACKLOG_SYNC_INTERVAL_SECONDS = 60;

/** Longest the sync interval may be set to — one day, as the health cadences are. */
export const MAX_BACKLOG_SYNC_INTERVAL_SECONDS = 86400;

/**
 * How many issues the estimation pipeline may have in flight at once when
 * `OURO_ESTIMATION_CONCURRENCY` is not set — four.
 *
 * L.3 ([#107](https://github.com/NobuData/ouroboros/issues/107))'s bound, and the acceptance
 * criterion *"a large backlog does not open one engine connection per issue"* as a number. It
 * is a bound on **outbound calls to `ouroboros-engine`**, so it is chosen against what the
 * engine is: one process, in this deployment, sizing an issue with a rule engine in
 * microseconds. Four keeps that process busy over a network hop without turning a cold import
 * of five thousand issues into five thousand simultaneous sockets — which is the shape that
 * takes an engine down rather than the shape that keeps it fed.
 */
export const DEFAULT_ESTIMATION_CONCURRENCY = 4;

/**
 * Fewest issues that may be estimated at once — one.
 *
 * Zero is not a slower pipeline, it is a stopped one, and a stopped pipeline is the state this
 * ticket exists to make impossible. An operator who wants estimation off turns the engine off.
 */
export const MIN_ESTIMATION_CONCURRENCY = 1;

/**
 * Most issues that may be estimated at once — thirty-two.
 *
 * A ceiling rather than a preference, and it is about the *database* as much as the engine:
 * every in-flight estimate holds a pool connection for its claim and another for its write,
 * and `pool.ts` hands out ten. A value far above that would queue on the pool instead of on
 * this bound, which would make the number an operator set mean nothing.
 */
export const MAX_ESTIMATION_CONCURRENCY = 32;

/**
 * Below what confidence an estimate routes an issue to `needs_human` when
 * `OURO_ESTIMATION_CONFIDENCE_FLOOR` is not set — seventy.
 *
 * **The engine's own published number, restated here because the policy is this service's.**
 * `ouroboros-engine`'s `NEEDS_HUMAN_CONFIDENCE_FLOOR` is the value `heuristic-v0`'s tables were
 * calibrated against, and the L.1 contract deliberately has no `needs_human` field: an
 * estimator says how sure it is, and the orchestrator decides what that means. Defaulting to
 * the engine's number is what keeps the two from drifting apart in silence; making it settable
 * is what lets an installation disagree without a release.
 *
 * The mockup's own table puts the boundary here too — its `#490` sits at 61 and needs a human,
 * its `#487` at 71 and does not.
 */
export const DEFAULT_ESTIMATION_CONFIDENCE_FLOOR = 70;

/**
 * Lowest floor an operator may set — zero, which accepts every estimate.
 *
 * A real setting rather than a degenerate one: an installation running the LLM estimator
 * ([#123](https://github.com/NobuData/ouroboros/issues/123)) with a reviewer on every queue
 * item may genuinely want no automatic hand-off, and saying so with a number beats saying it
 * by never looking at the column.
 */
export const MIN_ESTIMATION_CONFIDENCE_FLOOR = 0;

/**
 * Highest floor an operator may set — one hundred, which sends every issue to a person.
 *
 * The other end of the same argument, and reachable on purpose: `heuristic-v0`'s ceiling is 98,
 * so a hundred is how an installation says *size everything, trust nothing yet* while still
 * getting the estimate and its trace.
 */
export const MAX_ESTIMATION_CONFIDENCE_FLOOR = 100;

/**
 * How long an issue may sit in `estimating` before the sweep re-queues it, when
 * `OURO_ESTIMATION_STALE_SECONDS` is not set — ten minutes.
 *
 * The *N minutes* of L.3's *"no stuck rows"*. It is not a timeout on an estimate — the engine
 * client's own five seconds is that, twice — it is how long a row may claim to be estimating
 * with nothing estimating it, which is what a process killed mid-flight leaves behind. Ten
 * minutes is comfortably longer than any legitimate attempt and short enough that a restart
 * does not leave a `estimating…` pill on the page for an afternoon.
 */
export const DEFAULT_ESTIMATION_STALE_SECONDS = 600;

/**
 * How long an engine worker holds a queue item it claimed before the item is claimable again,
 * when `OURO_QUEUE_CLAIM_LEASE_SECONDS` is not set — five minutes (#91).
 *
 * The window between a claim and the open that consumes it: a worker opens the run moments
 * after claiming, so five minutes is generous, and a worker that died in between gives the item
 * back within it.
 */
export const DEFAULT_QUEUE_CLAIM_LEASE_SECONDS = 300;

/** Shortest lease an operator may set — thirty seconds, room for one retried open. */
export const MIN_QUEUE_CLAIM_LEASE_SECONDS = 30;

/** Longest lease an operator may set — an hour; past that a dead worker strands the head. */
export const MAX_QUEUE_CLAIM_LEASE_SECONDS = 3600;

/**
 * The most live runs any workspace may set its ceiling to, when `OURO_LIVE_RUN_CEILING_MAX` is
 * not set — four (DI.4, #1312). A workspace's own ceiling defaults to one (decision L10) and
 * may be raised up to this.
 */
export const DEFAULT_LIVE_RUN_CEILING_MAX = 4;

/** The deployment maximum is at least one — a ceiling of zero is the switch's job, not this. */
export const MIN_LIVE_RUN_CEILING_MAX = 1;

/** The deployment maximum is at most one hundred — V146's own bound on a workspace ceiling. */
export const MAX_LIVE_RUN_CEILING_MAX = 100;

/**
 * How long a live run may execute before it is aborted, when `OURO_LIVE_RUN_WALL_CLOCK_MINUTES`
 * is not set — two hours (DI.4, #1312).
 */
export const DEFAULT_LIVE_RUN_WALL_CLOCK_MINUTES = 120;

/** Shortest wall-clock limit an operator may set — five minutes. */
export const MIN_LIVE_RUN_WALL_CLOCK_MINUTES = 5;

/** Longest wall-clock limit an operator may set — a day. */
export const MAX_LIVE_RUN_WALL_CLOCK_MINUTES = 1440;

/**
 * How long a live run may go without an event before it is aborted, when
 * `OURO_LIVE_RUN_NO_PROGRESS_MINUTES` is not set — fifteen minutes (DI.4, #1312).
 */
export const DEFAULT_LIVE_RUN_NO_PROGRESS_MINUTES = 15;

/** Shortest no-progress limit an operator may set — two minutes. */
export const MIN_LIVE_RUN_NO_PROGRESS_MINUTES = 2;

/** Longest no-progress limit an operator may set — six hours. */
export const MAX_LIVE_RUN_NO_PROGRESS_MINUTES = 360;

/**
 * How often the run supervisor ticks, when `OURO_RUN_SUPERVISOR_TICK_SECONDS` is not set — five
 * seconds, the engine's heartbeat (#160).
 */
export const DEFAULT_RUN_SUPERVISOR_TICK_SECONDS = 5;

/** Shortest supervisor tick an operator may set — a second. */
export const MIN_RUN_SUPERVISOR_TICK_SECONDS = 1;

/** Longest supervisor tick an operator may set — five minutes. */
export const MAX_RUN_SUPERVISOR_TICK_SECONDS = 300;

/**
 * How long an executing live run may go without a heartbeat before the supervisor resubmits it,
 * when `OURO_RUN_HEARTBEAT_STALE_SECONDS` is not set — thirty seconds, six missed heartbeats
 * (#160).
 */
export const DEFAULT_RUN_HEARTBEAT_STALE_SECONDS = 30;

/** Shortest heartbeat staleness an operator may set — ten seconds, two missed heartbeats. */
export const MIN_RUN_HEARTBEAT_STALE_SECONDS = 10;

/** Longest heartbeat staleness an operator may set — an hour. */
export const MAX_RUN_HEARTBEAT_STALE_SECONDS = 3600;

/**
 * Shortest staleness an operator may set — sixty seconds.
 *
 * A floor rather than a preference: an estimate legitimately takes two engine attempts of five
 * seconds each plus a write, and a threshold near that would re-queue work that is still
 * running. The in-process queue would de-duplicate the second copy, so the cost is a wasted
 * read rather than a double estimate — but a sweep that fires on healthy work is a sweep whose
 * log nobody can read.
 */
export const MIN_ESTIMATION_STALE_SECONDS = 60;

/** Longest staleness may be set to — one day, as every other cadence here is. */
export const MAX_ESTIMATION_STALE_SECONDS = 86400;

/**
 * Seconds between stale-estimate sweeps when `OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS` is not
 * set — two minutes.
 *
 * Faster than the backlog sync, and the reason is what each one knocks on: a sync cycle is a
 * paginated walk of github.com, and a sweep is one indexed query against this deployment's own
 * database that usually returns nothing. What the cadence buys is how quickly a row stranded by
 * a restart comes back — at most this plus {@link DEFAULT_ESTIMATION_STALE_SECONDS}.
 *
 * The actual delay is jittered by ±25% (`scheduling/cadence.ts`), like every other loop here.
 */
export const DEFAULT_ESTIMATION_SWEEP_INTERVAL_SECONDS = 120;

/**
 * Shortest sweep interval an operator may set — ten seconds.
 *
 * The provider-health sweep's floor rather than the backlog sync's minute, because this query
 * goes to the operator's own PostgreSQL and not to anybody else's API.
 */
export const MIN_ESTIMATION_SWEEP_INTERVAL_SECONDS = 10;

/** Longest the sweep interval may be set to — one day. */
export const MAX_ESTIMATION_SWEEP_INTERVAL_SECONDS = 86400;

/**
 * Seconds a pause, resume or abort is worth delivering when `OURO_RUN_CONTROL_TTL_SECONDS` is
 * not set — two minutes.
 *
 * AP.4 ([#306](https://github.com/NobuData/ouroboros/issues/306)), decision **R6**. V048 makes
 * every control carry an expiry and leaves *how long* to this service. Short, because the
 * person who pressed *Pause loop* is watching the chip: two minutes without an ack is the
 * honest moment to say *"no response — the run may be between stages"* rather than keep
 * saying *sent*.
 */
export const DEFAULT_RUN_CONTROL_TTL_SECONDS = 120;

/**
 * Seconds a steer is worth delivering when `OURO_RUN_STEER_TTL_SECONDS` is not set — five
 * minutes.
 *
 * Longer than the buttons', because a steer is applied at the executor's next point of
 * context injection, which may be a whole tool call away, and a nudge that lands a little late
 * is still the nudge somebody typed. A pause that lands five minutes late is a different act.
 */
export const DEFAULT_RUN_STEER_TTL_SECONDS = 300;

/** Shortest a control TTL may be set to — ten seconds, below which no executor can answer. */
export const MIN_RUN_CONTROL_TTL_SECONDS = 10;

/** Longest a control TTL may be set to — one hour. A control older than that is history. */
export const MAX_RUN_CONTROL_TTL_SECONDS = 3600;

/**
 * Seconds between control-expiry sweeps when `OURO_RUN_CONTROL_SWEEP_SECONDS` is not set —
 * fifteen.
 *
 * One indexed `UPDATE` over `run_controls_expiry_idx`, which usually touches nothing. The
 * listing and the executor fetch sweep their own run first, so this cadence decides only how
 * soon an expiry reaches the audit trail for a run nobody is looking at.
 */
export const DEFAULT_RUN_CONTROL_SWEEP_SECONDS = 15;

/** Shortest the control sweep may be set to — five seconds. */
export const MIN_RUN_CONTROL_SWEEP_SECONDS = 5;

/** Longest the control sweep may be set to — one hour, the longest a TTL may be. */
export const MAX_RUN_CONTROL_SWEEP_SECONDS = 3600;

/**
 * Seconds between workspace-purge sweeps when `OURO_LIFECYCLE_PURGE_SWEEP_SECONDS` is not set —
 * one hour (BR.5, #489).
 *
 * The sweep purges every workspace whose 30-day recovery window has closed. A window is measured
 * in days, so an hour's lateness is invisible to it; what the cadence buys is that a purge never
 * waits a day for a restart.
 */
export const DEFAULT_LIFECYCLE_PURGE_SWEEP_SECONDS = 3600;

/** Shortest the purge sweep may be set to — one minute. */
export const MIN_LIFECYCLE_PURGE_SWEEP_SECONDS = 60;

/** Longest the purge sweep may be set to — one day. */
export const MAX_LIFECYCLE_PURGE_SWEEP_SECONDS = 86_400;

/**
 * Seconds between webhook dispatcher ticks when `OURO_WEBHOOK_DISPATCH_SECONDS` is not set — five
 * (BR.3, #487). A tick moves new events into delivery queues and sends every attempt now due, so
 * this is the latency between an event and its first attempt.
 */
export const DEFAULT_WEBHOOK_DISPATCH_SECONDS = 5;

/** Shortest the dispatcher cadence may be set to — one second. */
export const MIN_WEBHOOK_DISPATCH_SECONDS = 1;

/** Longest the dispatcher cadence may be set to — five minutes. */
export const MAX_WEBHOOK_DISPATCH_SECONDS = 300;

/**
 * Attempts a webhook delivery gets before it is dead-lettered, when `OURO_WEBHOOK_MAX_ATTEMPTS`
 * is not set — five (BR.3, #487): the first try and four backed-off retries, about 7.5 minutes.
 */
export const DEFAULT_WEBHOOK_MAX_ATTEMPTS = 5;

/** The most attempts a delivery may be given — twenty, about fifteen hours of hourly retries. */
export const MAX_WEBHOOK_MAX_ATTEMPTS = 20;

/**
 * The SearXNG instance the web research tool searches through when a workspace names none —
 * `OURO_RESEARCH_SEARXNG_URL`'s default (#615): the compose stack's container, as published on
 * the host.
 */
export const DEFAULT_RESEARCH_SEARXNG_URL = "http://localhost:8888";

/** How long one page or robots.txt request may take, by default — fifteen seconds (#615). */
export const DEFAULT_RESEARCH_FETCH_TIMEOUT_MS = 15_000;

/** The shortest page request timeout an operator may set — one second. */
export const MIN_RESEARCH_FETCH_TIMEOUT_MS = 1_000;

/** The longest page request timeout an operator may set — two minutes. */
export const MAX_RESEARCH_FETCH_TIMEOUT_MS = 120_000;

/** The most bytes of one page the web tool reads, by default — 5 MiB (#615). */
export const DEFAULT_RESEARCH_FETCH_MAX_BYTES = 5_242_880;

/** The smallest page cap an operator may set — 64 KiB. */
export const MIN_RESEARCH_FETCH_MAX_BYTES = 65_536;

/** The largest page cap an operator may set — 50 MiB. */
export const MAX_RESEARCH_FETCH_MAX_BYTES = 52_428_800;

/** Redirects one fetch follows, by default — five (#615). */
export const DEFAULT_RESEARCH_FETCH_MAX_REDIRECTS = 5;

/** The most redirects an operator may allow. */
export const MAX_RESEARCH_FETCH_MAX_REDIRECTS = 20;

/** The pause between two requests to the same host, by default — one second (#615). */
export const DEFAULT_RESEARCH_HOST_INTERVAL_MS = 1_000;

/** The longest pause between requests to one host an operator may set — one minute. */
export const MAX_RESEARCH_HOST_INTERVAL_MS = 60_000;

/** How often the competitor tracker looks for due watches, by default — every minute (#616). */
export const DEFAULT_RESEARCH_WATCH_TICK_MS = 60_000;

/** The shortest tick an operator may set — ten seconds; `0` turns the tracker's scheduler off. */
export const MIN_RESEARCH_WATCH_TICK_MS = 10_000;

/** The longest tick an operator may set — an hour. */
export const MAX_RESEARCH_WATCH_TICK_MS = 3_600_000;

/** How many due watches one tick checks, by default (#616). */
export const DEFAULT_RESEARCH_WATCH_BATCH = 10;

/** The most due watches one tick may check. */
export const MAX_RESEARCH_WATCH_BATCH = 100;

/**
 * How long one code & git mining call may wait for the engine, by default — two minutes, because
 * the first call on a repository clones it (#617).
 */
export const DEFAULT_RESEARCH_CODE_TIMEOUT_MS = 120_000;

/** The shortest code call deadline an operator may set — five seconds. */
export const MIN_RESEARCH_CODE_TIMEOUT_MS = 5_000;

/** The longest code call deadline an operator may set — fifteen minutes. */
export const MAX_RESEARCH_CODE_TIMEOUT_MS = 900_000;

/** How often running bisects are checked for a step to resume, by default — every minute (#617). */
export const DEFAULT_RESEARCH_BISECT_TICK_MS = 60_000;

/** The shortest bisect tick an operator may set — ten seconds; `0` turns the resume tick off. */
export const MIN_RESEARCH_BISECT_TICK_MS = 10_000;

/** The longest bisect tick an operator may set — an hour. */
export const MAX_RESEARCH_BISECT_TICK_MS = 3_600_000;

/**
 * How often running investigations are checked for one to resume, by default — every minute
 * (#620).
 */
export const DEFAULT_RESEARCH_INVESTIGATION_TICK_MS = 60_000;

/** The shortest investigation resume tick an operator may set — ten seconds; `0` turns it off. */
export const MIN_RESEARCH_INVESTIGATION_TICK_MS = 10_000;

/** The longest investigation resume tick an operator may set — an hour. */
export const MAX_RESEARCH_INVESTIGATION_TICK_MS = 3_600_000;

/**
 * How often the regression watch runs its pass, by default — every five minutes (#623). A pass
 * runs the nightly comparison for a workspace once per UTC day and moves every open watch item
 * one step.
 */
export const DEFAULT_RESEARCH_REGRESSION_TICK_MS = 300_000;

/** The shortest regression watch tick an operator may set — ten seconds; `0` turns it off. */
export const MIN_RESEARCH_REGRESSION_TICK_MS = 10_000;

/** The longest regression watch tick an operator may set — an hour. */
export const MAX_RESEARCH_REGRESSION_TICK_MS = 3_600_000;

/**
 * How often the roadmap pipeline runs its drift check, by default — every fifteen minutes (#624).
 * A pass retries a projection that could not be made, follows an open pull request, and compares
 * each roadmap document with the tracker and the repository's file.
 */
export const DEFAULT_RESEARCH_ROADMAP_TICK_MS = 900_000;

/** The shortest roadmap tick an operator may set — ten seconds; `0` turns it off. */
export const MIN_RESEARCH_ROADMAP_TICK_MS = 10_000;

/** The longest roadmap tick an operator may set — a day. */
export const MAX_RESEARCH_ROADMAP_TICK_MS = 86_400_000;

/**
 * How many days without a tracker update make an open ticket *stale* on the Backlog Health card,
 * when `OURO_BACKLOG_STALE_DAYS` is not set — thirty, mockup 09's `Stale > 30d`.
 *
 * AL.5 ([#281](https://github.com/NobuData/ouroboros/issues/281)) asks for the threshold to be
 * configurable rather than hard-coded, because *stale* is a team's rhythm rather than a constant:
 * a fortnight is old for a team shipping weekly, and a quarter is ordinary for a hardware backlog.
 */
export const DEFAULT_BACKLOG_STALE_DAYS = 30;

/** Shortest staleness threshold — one day; anything shorter is a filter on *today*. */
export const MIN_BACKLOG_STALE_DAYS = 1;

/** Longest staleness threshold — ten years, which is a threshold nothing ever crosses. */
export const MAX_BACKLOG_STALE_DAYS = 3650;

/**
 * The UTC hour the nightly re-estimation job is scheduled at, when `OURO_REESTIMATION_HOUR_UTC`
 * is not set — two in the morning, the card's `02:14 ✓`.
 *
 * Off-peak by default (decision **N9**): the job dispatches a bounded batch of engine calls, and
 * the hours nobody is pressing *Re-estimate* are the hours that batch competes with least.
 */
export const DEFAULT_REESTIMATION_HOUR_UTC = 2;

/** The last hour of the day. */
export const MAX_REESTIMATION_HOUR_UTC = 23;

/**
 * How many minutes after the scheduled hour a night's run may land, when
 * `OURO_REESTIMATION_JITTER_MINUTES` is not set — half an hour.
 *
 * The job's jitter. Not ±25% of its interval, as every other loop's is: a quarter of a day would
 * move an *off-peak* job into the working day. A window after the hour keeps the run off the
 * boundary — so a fleet of installations does not all ask their engines at 02:00:00 — and keeps it
 * in the night.
 */
export const DEFAULT_REESTIMATION_JITTER_MINUTES = 30;

/** Smallest jitter window — one minute, so the schedule is always jittered. */
export const MIN_REESTIMATION_JITTER_MINUTES = 1;

/** Largest jitter window — three hours. */
export const MAX_REESTIMATION_JITTER_MINUTES = 180;

/**
 * The most unsized tickets one night's run queues, across every workspace, when
 * `OURO_REESTIMATION_BATCH` is not set — one hundred.
 *
 * The bound AL.5 asks for: *"an organization with a large unsized backlog would otherwise dispatch
 * thousands of estimations at 2am"*. What the bound leaves behind is picked up the next night, and
 * the batch is shared out across workspaces rather than spent on whichever is largest.
 */
export const DEFAULT_REESTIMATION_BATCH = 100;

/** Smallest batch — one ticket. */
export const MIN_REESTIMATION_BATCH = 1;

/** Largest batch — a thousand tickets a night. */
export const MAX_REESTIMATION_BATCH = 1000;

/**
 * The UTC hour the nightly flake re-scorer is scheduled at, when `OURO_FLAKE_RESCORE_HOUR_UTC` is
 * not set — three in the morning, an hour after the re-estimation job so the two do not share a
 * slot (AT.3, #331).
 */
export const DEFAULT_FLAKE_RESCORE_HOUR_UTC = 3;

/**
 * The most cases one workspace's nightly flake re-score covers, when `OURO_FLAKE_RESCORE_CAP` is not
 * set — two thousand.
 *
 * The bound AT.3 asks for. Each case is one windowed read of an index, so two thousand is a few
 * seconds of database time; what the cap leaves is the least recently scored, and first in line the
 * next night.
 */
export const DEFAULT_FLAKE_RESCORE_CAP = 2000;

/** Smallest cap — one case. */
export const MIN_FLAKE_RESCORE_CAP = 1;

/** Largest cap — a hundred thousand cases a night per workspace. */
export const MAX_FLAKE_RESCORE_CAP = 100000;

/**
 * The UTC hour the nightly fact staleness sweep is scheduled at, when `OURO_FACT_SWEEP_HOUR_UTC` is
 * not set — four in the morning, an hour after the flake re-scorer so the nightly jobs do not share
 * a slot (BF.2, #411).
 */
export const DEFAULT_FACT_SWEEP_HOUR_UTC = 4;

/**
 * The UTC hour the nightly repo-map generator is scheduled at, when `OURO_REPO_MAP_HOUR_UTC` is not
 * set — five in the morning, an hour after the fact sweep so the nightly jobs do not share a slot
 * (BF.6, #415).
 */
export const DEFAULT_REPO_MAP_HOUR_UTC = 5;

/**
 * Seconds between Insights rollup ticks when `OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS` is not set —
 * an hour (BI.2, #433). Each tick re-fills today for every workspace and metric family, steps any
 * backfill, and — on the first tick of a new UTC day — consolidates the trailing window.
 */
export const DEFAULT_INSIGHTS_ROLLUP_INTERVAL_SECONDS = 3600;

/** Fastest rollup tick — a minute. Each tick is a few indexed reads per family per workspace. */
export const MIN_INSIGHTS_ROLLUP_INTERVAL_SECONDS = 60;

/** Slowest rollup tick — a day, at which point today's numbers are only as fresh as the night. */
export const MAX_INSIGHTS_ROLLUP_INTERVAL_SECONDS = 86400;

/**
 * Seconds between weekly-digest ticks when `OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS` is not set —
 * five minutes (BJ.4, #440). A tick asks which workspaces' weekly slot has come due and sends
 * those; it is how late after its slot a digest may leave, not how often one is sent.
 */
export const DEFAULT_INSIGHTS_DIGEST_INTERVAL_SECONDS = 300;

/** Fastest digest tick — five seconds, for a suite that has to see a send without waiting. */
export const MIN_INSIGHTS_DIGEST_INTERVAL_SECONDS = 5;

/** Slowest digest tick — an hour: a digest still leaves within the hour its slot names. */
export const MAX_INSIGHTS_DIGEST_INTERVAL_SECONDS = 3600;

/**
 * Days the nightly consolidation re-fills, ending yesterday, when
 * `OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS` is not set — three (BI.2, #433). Late data — a sync that
 * ran late, a revert that landed after its merge's day — reaches its day within this window.
 */
export const DEFAULT_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS = 3;

/** Largest consolidation window — a month of re-fills a night. */
export const MAX_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS = 31;

/**
 * How far back a family's first fill reaches, in days, when `OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS` is
 * not set — ninety, the page's longest range (BI.2, #433). Also the furthest any consolidation
 * after an outage reaches.
 */
export const DEFAULT_INSIGHTS_ROLLUP_BACKFILL_DAYS = 90;

/** Furthest backfill horizon — two years. */
export const MAX_INSIGHTS_ROLLUP_BACKFILL_DAYS = 730;

/**
 * Most days one tick fills from a family's backfill cursor, when
 * `OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK` is not set — thirty-one (BI.2, #433). The bound that keeps a
 * ninety-day first fill from being one long burst; what it leaves, the next tick resumes at the
 * cursor.
 */
export const DEFAULT_INSIGHTS_ROLLUP_DAYS_PER_TICK = 31;

/** Most days per tick — a year. */
export const MAX_INSIGHTS_ROLLUP_DAYS_PER_TICK = 366;

/**
 * The largest merged-loop threshold an operator may configure for the onboarding tiles' unlock
 * rule (BB.3, #386) — ten thousand merged loops, far past any tier worth gating.
 */
export const MAX_ONBOARDING_UNLOCK_THRESHOLD = 10000;

/**
 * The two words a deployment capability flag accepts (BB.5, #388). Words rather than `1`/`0` or
 * `yes`/`no`, so an env file reads as what it declares and a typo is a boot failure, not `false`.
 */
export const FLAG_VALUES = ["true", "false"] as const;

/**
 * The largest trial credit a deployment may declare for its managed key pool, in cents (BB.5,
 * #388) — ten thousand dollars, far past any trial, so a units mistake (dollars typed as cents
 * is the likely one, and it errs small) cannot print a six-figure promise on the wizard.
 */
export const MAX_MANAGED_KEY_TRIAL_CENTS = 1_000_000;

/**
 * The service's validated configuration.
 *
 * Every field is derived from exactly one environment variable — {@link VARIABLES} is the
 * mapping — and the object handed out by {@link loadConfiguration} is frozen, so nothing
 * can reconfigure the service after it has started.
 */
export interface Configuration {
  /** TCP port to listen on. From `PORT`, {@link DEFAULT_PORT} when unset. */
  readonly port: number;
  /**
   * Which environment this is. From `NODE_ENV`, `development` when unset.
   *
   * Two things turn on it, and since
   * [#705](https://github.com/NobuData/ouroboros/issues/705) one of them is a security
   * boundary rather than a deployment detail: {@link listenHost} picks the interface to
   * bind, and `src/auth/password.provider.ts` enables the development email/password
   * sign-in **only when this is not `production`**. `ouroboros-rest`'s Dockerfile pins it to
   * `production` in the image, so the off position is what any deployment inherits without
   * having to be told.
   */
  readonly nodeEnv: NodeEnvironment;
  /** PostgreSQL connection string for `ouroboros-db`. From `OURO_DATABASE_URL`. */
  readonly databaseUrl: string;
  /**
   * The origin a *browser* reaches this service at. From `OURO_REST_URL`.
   *
   * Read for one thing: the `redirect_uri` the GitHub OAuth handshake carries
   * ([#33](https://github.com/NobuData/ouroboros/issues/33)), which has to be the URL
   * GitHub has registered against the application rather than whatever `Host` header a
   * request happened to arrive with — a value an attacker controls, and the one input that
   * could send an authorization code somewhere else.
   */
  readonly restUrl: string;
  /**
   * Where a browser is sent once it is signed in, or signed out. From `OURO_UI_URL`.
   *
   * `ouroboros-ui`'s origin. The OAuth callback is a redirect a browser follows rather
   * than a fetch a script made, so it has to end somewhere a person can see, and this
   * service serves no pages.
   */
  readonly uiUrl: string;
  /** Base URL of `ouroboros-engine`. From `OURO_ENGINE_URL`. */
  readonly engineUrl: string;
  /** Value sent as `X-Ouro-Internal-Key`. From `OURO_ENGINE_SHARED_SECRET`. */
  readonly engineSharedSecret: string;
  /**
   * The second value `X-Ouro-Internal-Key` may carry, and the one that makes a run
   * *simulated*. From `OURO_RUN_SIMULATOR_SECRET`, absent when unset.
   *
   * AP.1 ([#303](https://github.com/NobuData/ouroboros/issues/303)), decision **R4**: a run's
   * `simulated` watermark follows the **principal**, and a body field claiming it would be a
   * client claiming it. The internal channel has exactly one thing a caller proves — which
   * secret it holds — so a second secret is the only honest way to have a second principal.
   *
   * Optional, and its absence is *this deployment runs no simulator*: every run opened
   * through the ingestion contract is then a real one. Setting it to the same value as
   * `OURO_ENGINE_SHARED_SECRET` is refused, because two principals that present the same
   * proof are one principal.
   */
  readonly runSimulatorSecret?: string;
  /**
   * Whether a **production** deployment may hold {@link runSimulatorSecret} on purpose (DJ.4,
   * [#1317](https://github.com/NobuData/ouroboros/issues/1317)). From
   * `OURO_RUN_SIMULATOR_IN_PRODUCTION`; `false` when unset.
   *
   * The run simulator is a test tool. A production boot with its secret set and this off is
   * refused with a sentence saying why; with this on it boots and logs a warning every start,
   * so the choice is explicit and visible. Ignored outside production.
   */
  readonly runSimulatorInProduction: boolean;
  /**
   * BetterAuth's signing and encryption key. From `BETTER_AUTH_SECRET`.
   *
   * Unprefixed because it is BetterAuth's own canonical name, which the library reads
   * from the environment by itself when it is not handed one — roadmap decision **A9**,
   * `docs/ROADMAP_MOCKUP_01_BETTERAUTH.md`. Renaming it to `OURO_BETTER_AUTH_SECRET`
   * would buy consistency at the price of a variable the library's own documentation,
   * its CLI and every answer on the internet call something else.
   *
   * Rotating it invalidates every session and makes every stored OAuth token
   * undecryptable ([#700](https://github.com/NobuData/ouroboros/issues/700)).
   */
  readonly betterAuthSecret: string;
  /**
   * The origin BetterAuth builds its own URLs from. From `BETTER_AUTH_URL`.
   *
   * The same origin as {@link restUrl} — this service's public address — spelled in
   * BetterAuth's vocabulary, because it is what the library reads and what its CLI reads.
   * Keep the two in step: nothing derives one from the other, deliberately, so that a
   * deployment that terminates somewhere unexpected can say so once rather than have a
   * value inferred for it.
   */
  readonly betterAuthUrl: string;
  /** GitHub OAuth application, client id. From `OURO_GITHUB_CLIENT_ID`. */
  readonly githubClientId: string;
  /** GitHub OAuth application, client secret. From `OURO_GITHUB_CLIENT_SECRET`. */
  readonly githubClientSecret: string;
  /**
   * Where GitHub's REST API is. From `OURO_GITHUB_API_BASE_URL`,
   * {@link DEFAULT_GITHUB_API_BASE_URL} when unset — which is the normal case and the one
   * every deployment talking to github.com is in.
   *
   * `github.octokit.ts` has always taken a `baseUrl` — *"a GitHub Enterprise Server
   * installation is the reason this is a parameter rather than a constant"* — and nothing
   * has ever supplied one, so the parameter has been a promise rather than a setting. This
   * is the setting, and it keeps that promise for GHES.
   *
   * It exists for a second caller, the way {@link listenHostOverride} does: the e2e compose
   * override (repo-root `docker-compose.e2e.yml`,
   * [#288](https://github.com/NobuData/ouroboros/issues/288)) points it at the suite's
   * sandbox tracker, because a planning push has to reach a tracker that will really create
   * issues and a suite may not create them on github.com.
   *
   * **It moves the address and nothing else.** Every credential, every rate-limit rule and
   * every classification stays what it was; the token is still the workspace's, and a
   * deployment that does not set this still talks to `api.github.com` through exactly the
   * code path it did before.
   */
  readonly githubApiBaseUrl: string;
  /**
   * Where a build job's repository is cloned from. From `OURO_GITHUB_CLONE_BASE_URL`,
   * {@link DEFAULT_GITHUB_CLONE_BASE_URL} when unset (AG.7,
   * [#991](https://github.com/NobuData/ouroboros/issues/991)).
   *
   * {@link githubApiBaseUrl}'s sibling, and it exists for the same two callers: a GitHub
   * Enterprise Server installation, whose clone host is not github.com, and the e2e compose
   * override, which points it at the suite's git fixture so a build on a real runner never
   * reaches the public internet. An origin with an optional path, never userinfo, a query or
   * a fragment; a trailing slash is dropped. **It moves the address and nothing else**: the
   * credential a private clone uses is still the workspace's own GitHub token.
   */
  readonly githubCloneBaseUrl: string;
  /**
   * The vault's key-encryption key, base64. From `OURO_VAULT_MASTER_KEY`.
   *
   * The KEK of the envelope-encryption service — roadmap decision **P2**,
   * [#222](https://github.com/NobuData/ouroboros/issues/222). It seals every workspace's
   * data-encryption key in `ouroboros.tenant_keys` and encrypts nothing else, which is what
   * makes moving custody to KMS or Vault (AF.3,
   * [#236](https://github.com/NobuData/ouroboros/issues/236)) a re-wrap of that table rather
   * than a re-encryption of every credential in the system.
   *
   * Validated at boot to decode to exactly {@link VAULT_MASTER_KEY_BYTES} bytes, so a
   * missing or malformed key stops the process while it is starting rather than at the first
   * request that needed a secret — by which time the failure is a 500 on a credential page
   * and not a line an operator can act on.
   *
   * **Losing this value loses every stored credential**, and the honest cost of the default
   * deployment is that its custody is the operator's problem. `docs/SECURITY_MODEL.md`
   * (AD.5, [#226](https://github.com/NobuData/ouroboros/issues/226)) is where that is
   * written down rather than glossed as "KMS-backed"; rotating it is a re-wrap, which
   * `VaultService.rewrap` performs without touching a single data ciphertext.
   */
  readonly vaultMasterKey: string;
  /**
   * Browser origins allowed to call this API with credentials — the origins the session
   * cookie is permitted to travel to. From `OURO_CORS_ORIGINS`, which is a comma-separated
   * list; never empty, and never a wildcard, because a credentialed request cannot use one.
   */
  readonly corsOrigins: readonly string[];
  /**
   * Seconds a dashboard client should wait between polls — the value of every
   * `X-Ouro-Poll-After` header. From `OURO_DASHBOARD_POLL_SECONDS`,
   * {@link DEFAULT_DASHBOARD_POLL_SECONDS} when unset.
   *
   * This is the server's half of the polling contract
   * ([#75](https://github.com/NobuData/ouroboros/issues/75), `docs/ARCHITECTURE.md`
   * § 5.4): the client polls at whatever the last answer said, so raising this value is
   * how an operator slows every dashboard consumer under load — within one poll cycle,
   * with no client change and no deploy on the client's side.
   */
  readonly dashboardPollSeconds: number;
  /**
   * The interface to bind, when explicitly chosen. From `OURO_LISTEN_HOST`; `undefined`
   * when unset, which is the normal case — {@link listenHost} then derives the interface
   * from {@link nodeEnv} exactly as it did before this variable existed.
   *
   * It exists for one caller: the e2e compose override (repo-root
   * `docker-compose.e2e.yml`, [#647](https://github.com/NobuData/ouroboros/issues/647)),
   * where the stack runs non-production so #705's password sign-in answers, and the
   * loopback interface that non-production otherwise binds is one Docker's port
   * publishing cannot route to. The override moves the *interface only* — the sign-in
   * gate stays `NODE_ENV`'s and gains no second switch (`src/auth/password.provider.ts`
   * § "Where the line is drawn") — and that stack still publishes its host ports on
   * `127.0.0.1`, so nothing leaves the machine running the suite.
   */
  readonly listenHostOverride?: ListenHost;
  /**
   * The request header a trusted reverse proxy puts a runner's client certificate in. From
   * `OURO_FARM_CLIENT_CERT_HEADER`; `undefined` when unset, which is the default and the
   * posture every deployment that terminates TLS in this process should stay in.
   *
   * AH.2 ([#250](https://github.com/NobuData/ouroboros/issues/250)), decision **B3**. Runner
   * identity is a TLS client certificate, and a proxy that terminates TLS in front of this
   * service has already consumed it — so mTLS becomes decoration unless the proxy forwards
   * it. `SECURITY_MODEL.md`'s farm-CA section is where that deployment requirement is
   * written down.
   *
   * **It is unset by default because a certificate is public.** Anybody can obtain a copy of
   * a runner's certificate — it crosses the network in the clear at every handshake — so a
   * header this service trusts unconditionally is a header anybody can send. Naming one is
   * therefore an assertion by the operator that *this header cannot reach the process except
   * through my proxy*, and it is theirs to make rather than ours to assume. With it unset,
   * `src/modules/farm/` reads the certificate from the TLS socket and from nowhere else.
   */
  readonly farmClientCertHeader?: string;
  /**
   * The oldest `ouroboros-runner` build the agent gateway accepts, as a semantic version. From
   * `OURO_FARM_MIN_AGENT_VERSION`; `undefined` when unset, which is the default and means no
   * agent-version floor.
   *
   * AH.3 ([#251](https://github.com/NobuData/ouroboros/issues/251)) — the GitHub-runner pattern.
   * The agent runs on customer machines and cannot be force-upgraded, so the right to refuse an
   * old one has to exist from the first release: an agent whose `hello` reports a version below
   * this is answered `refuse {version.below_minimum}` with a sentence naming the floor, and
   * exits rather than reconnecting into the refusal. The *protocol-line* floor is separate and is
   * the build's own, in `src/modules/farm/gateway/hello.ts`.
   */
  readonly farmMinAgentVersion?: string;
  /**
   * The `https` origin a runner machine reaches this deployment at. From
   * `OURO_FARM_PUBLIC_URL`; `undefined` when unset, which means {@link restUrl}.
   *
   * AG.6 ([#248](https://github.com/NobuData/ouroboros/issues/248)). It is what
   * `GET /install.sh` fills the installer's `DEFAULT_SERVER` in with, so it is both where the
   * one-liner downloads the agent from and the control plane the agent enrols into — the
   * deployment's own address, never a public domain it would have to trust. It is separate
   * from {@link restUrl} because the two readers are different machines: a browser reaches
   * this service at one address, and a build machine on the far side of a TLS-terminating
   * proxy that forwards client certificates may reach it at another. Validated as an `https`
   * origin, because the agent speaks to its control plane over TLS and nothing else.
   */
  readonly farmPublicUrl?: string;
  /**
   * The directory ouroboros-runner releases are served from. From `OURO_FARM_RELEASES_DIR`;
   * `undefined` when unset, which means this deployment serves no installer.
   *
   * AG.6 ([#248](https://github.com/NobuData/ouroboros/issues/248)). One subdirectory per
   * version, each exactly as `make release` writes it and the GitHub release
   * `ouroboros-runner-v<version>` carries it — the three binaries, `install.sh` and
   * `SHA256SUMS` — so an operator copies a release in and the deployment serves it from its
   * own origin, with no public host between a build machine and the binary it runs. A
   * relative path is resolved against the working directory.
   */
  readonly farmReleasesDir?: string;
  /**
   * The bytes of finished builds' logs one workspace keeps. From `OURO_FARM_LOG_BUDGET_BYTES`,
   * {@link DEFAULT_FARM_LOG_BUDGET_BYTES} when unset.
   *
   * AH.5 ([#253](https://github.com/NobuData/ouroboros/issues/253)). The retention sweep keeps
   * each log for thirty days and each workspace under this budget, removing the oldest finished
   * jobs' logs — whole, never in part — when it is over. A running build's log is never swept.
   */
  readonly farmLogBudgetBytes: number;
  /**
   * Which driver the artifact store writes through. From `OURO_ARTIFACT_STORE`, `local` when
   * unset.
   *
   * AT.2 ([#330](https://github.com/NobuData/ouroboros/issues/330)), option **3-A**: a local
   * volume by default, because requiring object storage in a self-hosted single-node deployment
   * contradicts the lightweight rule; `s3` (S3 or MinIO) when a deployment needs to scale
   * horizontally — which a local volume cannot. The switch is configuration, never code: each
   * artifact row records the driver it was written with.
   */
  readonly artifactStore: ArtifactStoreDriver;
  /**
   * The local-volume store's root. From `OURO_ARTIFACT_DIR`, {@link DEFAULT_ARTIFACT_DIR} when
   * unset; a relative path is resolved against the working directory.
   */
  readonly artifactDir: string;
  /** The S3-compatible endpoint, `http(s)://host[:port]`. From `OURO_ARTIFACT_S3_ENDPOINT`; required when {@link artifactStore} is `s3`. */
  readonly artifactS3Endpoint?: string;
  /** The bucket. From `OURO_ARTIFACT_S3_BUCKET`; required when {@link artifactStore} is `s3`. */
  readonly artifactS3Bucket?: string;
  /** The region requests are signed for. From `OURO_ARTIFACT_S3_REGION`, {@link DEFAULT_ARTIFACT_S3_REGION} when unset. */
  readonly artifactS3Region: string;
  /** The access key id. From `OURO_ARTIFACT_S3_ACCESS_KEY_ID`; required when {@link artifactStore} is `s3`. */
  readonly artifactS3AccessKeyId?: string;
  /** The secret access key — redacted from every log. From `OURO_ARTIFACT_S3_SECRET_ACCESS_KEY`; required when {@link artifactStore} is `s3`. */
  readonly artifactS3SecretAccessKey?: string;
  /**
   * The bytes of live artifacts one workspace keeps. From `OURO_ARTIFACT_QUOTA_BYTES`,
   * {@link DEFAULT_ARTIFACT_QUOTA_BYTES} when unset. A file that would cross it is not stored and
   * the job carries a warning — never a failure (#330).
   */
  readonly artifactQuotaBytes: number;
  /**
   * The per-file cap, sent to the agent with each offer. From `OURO_ARTIFACT_MAX_FILE_BYTES`,
   * {@link DEFAULT_ARTIFACT_MAX_FILE_BYTES} when unset. A larger file is uploaded cut to it and
   * listed as truncated.
   */
  readonly artifactMaxFileBytes: number;
  /**
   * The per-job cap, sent with each offer. From `OURO_ARTIFACT_MAX_JOB_BYTES`,
   * {@link DEFAULT_ARTIFACT_MAX_JOB_BYTES} when unset; at least the per-file cap. Files past it
   * are listed as skipped.
   */
  readonly artifactMaxJobBytes: number;
  /**
   * Days an uploaded artifact is kept in a workspace that stored no `artifacts` retention tier —
   * that class's default in `RetentionPolicyService` (#482). From `OURO_ARTIFACT_RETENTION_DAYS`,
   * {@link DEFAULT_ARTIFACT_RETENTION_DAYS} when unset.
   */
  readonly artifactRetentionDays: number;
  /**
   * Seconds between provider health sweeps, and the age at which a local provider's last
   * check is stale. From `OURO_PROVIDER_HEALTH_INTERVAL_SECONDS`,
   * {@link DEFAULT_PROVIDER_HEALTH_INTERVAL_SECONDS} when unset.
   *
   * The nominal interval rather than the actual one: `src/modules/provider-health/` jitters
   * every delay by ±25%, so a fleet of self-hosted instances does not arrive at a provider's
   * endpoint in the same second. Raising it is how an operator makes this service knock less
   * often; there is no value that turns it off, because a strip that stops updating and a
   * strip that says `unknown` look different to a person and only one of them is true.
   */
  readonly providerHealthIntervalSeconds: number;
  /**
   * Seconds before a cloud provider's key validation is redone. From
   * `OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS`,
   * {@link DEFAULT_PROVIDER_HEALTH_KEY_CHECK_SECONDS} when unset.
   *
   * Separate from {@link providerHealthIntervalSeconds} because the two cadences are asking
   * different people: a local daemon is the operator's own machine, and a vendor's
   * key-validation endpoint is not. The sweep still runs on the shorter interval — this is
   * how old a *cloud* row's `last_checked_at` has to be before that sweep touches it.
   */
  readonly providerHealthKeyCheckSeconds: number;
  /**
   * Seconds between backlog sync cycles. From `OURO_BACKLOG_SYNC_INTERVAL_SECONDS`,
   * {@link DEFAULT_BACKLOG_SYNC_INTERVAL_SECONDS} when unset.
   *
   * The nominal interval rather than the actual one: `src/modules/backlog-sync/` jitters every
   * delay by ±25%, so a fleet of self-hosted instances does not arrive at github.com in the
   * same second. It is the bound the intake page's *"an edit appears within one poll"* promise
   * is made against, and there is no value that turns polling off — a backlog that has quietly
   * stopped updating and one whose freshness tag says how old it is look different to a person,
   * and only one of them is honest.
   */
  readonly backlogSyncIntervalSeconds: number;
  /**
   * How many issues the estimation pipeline may size at once. From
   * `OURO_ESTIMATION_CONCURRENCY`, {@link DEFAULT_ESTIMATION_CONCURRENCY} when unset.
   *
   * A bound on outbound calls to `ouroboros-engine` and on the pool connections their writes
   * hold, which is L.3's ([#107](https://github.com/NobuData/ouroboros/issues/107)) acceptance
   * criterion that a large backlog does not open one engine connection per issue.
   */
  readonly estimationConcurrency: number;
  /**
   * Below what confidence an estimate sends its issue to `needs_human`. From
   * `OURO_ESTIMATION_CONFIDENCE_FLOOR`, {@link DEFAULT_ESTIMATION_CONFIDENCE_FLOOR} when unset.
   *
   * The transition is this service's and not the estimator's — see the default's own note. An
   * estimate below the floor is still **persisted in full**, trace and all: it is a real answer
   * the panel renders beside a `needs human` pill, not a failure.
   */
  readonly estimationConfidenceFloor: number;
  /**
   * How long an issue may sit in `estimating` before the sweep re-queues it. From
   * `OURO_ESTIMATION_STALE_SECONDS`, {@link DEFAULT_ESTIMATION_STALE_SECONDS} when unset.
   *
   * There is no value that turns the sweep off, for the reason every cadence here gives: a row
   * stranded by a restart is invisible rather than wrong, and invisible is worse.
   */
  readonly estimationStaleSeconds: number;
  /**
   * Seconds between stale-estimate sweeps. From `OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS`,
   * {@link DEFAULT_ESTIMATION_SWEEP_INTERVAL_SECONDS} when unset.
   *
   * The nominal interval; `src/modules/estimation/` jitters it by ±25%, as every loop here does.
   */
  readonly estimationSweepIntervalSeconds: number;
  /**
   * Seconds a pause, resume or abort is worth delivering. From `OURO_RUN_CONTROL_TTL_SECONDS`,
   * {@link DEFAULT_RUN_CONTROL_TTL_SECONDS} when unset (AP.4, #306).
   */
  readonly runControlTtlSeconds: number;
  /**
   * Seconds a steer is worth delivering. From `OURO_RUN_STEER_TTL_SECONDS`,
   * {@link DEFAULT_RUN_STEER_TTL_SECONDS} when unset (AP.4, #306).
   */
  readonly runSteerTtlSeconds: number;
  /**
   * Seconds between control-expiry sweeps. From `OURO_RUN_CONTROL_SWEEP_SECONDS`,
   * {@link DEFAULT_RUN_CONTROL_SWEEP_SECONDS} when unset (AP.4, #306). Jittered ±25%.
   */
  readonly runControlSweepSeconds: number;
  /**
   * Seconds between workspace-purge sweeps. From `OURO_LIFECYCLE_PURGE_SWEEP_SECONDS`,
   * {@link DEFAULT_LIFECYCLE_PURGE_SWEEP_SECONDS} when unset (BR.5, #489). Jittered ±25%.
   */
  readonly lifecyclePurgeSweepSeconds: number;
  /**
   * Seconds between webhook dispatcher ticks. From `OURO_WEBHOOK_DISPATCH_SECONDS`,
   * {@link DEFAULT_WEBHOOK_DISPATCH_SECONDS} when unset (BR.3, #487). Jittered ±25%.
   */
  readonly webhookDispatchSeconds: number;
  /**
   * Attempts a webhook delivery gets before it is dead-lettered. From `OURO_WEBHOOK_MAX_ATTEMPTS`,
   * {@link DEFAULT_WEBHOOK_MAX_ATTEMPTS} when unset (BR.3, #487).
   */
  readonly webhookMaxAttempts: number;
  /**
   * Internal hosts a webhook may reach despite the SSRF policy — hostnames, addresses and CIDR
   * blocks from `OURO_WEBHOOK_INTERNAL_ALLOWLIST`; empty when unset (BR.3, #487). Never relaxes
   * https.
   */
  readonly webhookInternalAllowlist: readonly string[];
  /**
   * This deployment's Slack app (BZ.1, #535, decision C1): the OAuth client id from its *Basic
   * Information* page. From `OURO_SLACK_CLIENT_ID`, absent when the deployment has registered no
   * Slack app — every Slack route then refuses.
   */
  readonly slackClientId?: string;
  /** The app's OAuth client secret, exchanged for a bot token at install. From `OURO_SLACK_CLIENT_SECRET`. */
  readonly slackClientSecret?: string;
  /**
   * The app's signing secret: what every request Slack sends is verified against. From
   * `OURO_SLACK_SIGNING_SECRET`.
   */
  readonly slackSigningSecret?: string;
  /**
   * Whether Slack is reached over Socket Mode instead of the three HTTPS endpoints — a development
   * convenience for a stack with no public URL. From `OURO_SLACK_SOCKET_MODE`; refused in
   * production.
   */
  readonly slackSocketMode: boolean;
  /** The app-level token (`xapp-…`) Socket Mode connects with. From `OURO_SLACK_APP_TOKEN`. */
  readonly slackAppToken?: string;
  /**
   * Where Slack's Web API is. From `OURO_SLACK_API_BASE_URL`, {@link DEFAULT_SLACK_API_BASE_URL}
   * when unset — which is every deployment talking to Slack.
   *
   * It exists for the e2e compose override (repo-root `docker-compose.e2e.yml`,
   * [#545](https://github.com/NobuData/ouroboros/issues/545)), which points it at the suite's
   * Slack stand-in, the way {@link githubApiBaseUrl} is pointed at the sandbox tracker.
   *
   * **It moves the address and nothing else** — and it moves the bot token with it: every Web API
   * call, the OAuth code exchange and a `response_url` on the same origin go there. Set it only
   * to a host that may hold this deployment's Slack credentials.
   */
  readonly slackApiBaseUrl: string;
  /**
   * The SearXNG instance the web research tool searches through when a workspace's configuration
   * names none. From `OURO_RESEARCH_SEARXNG_URL`, {@link DEFAULT_RESEARCH_SEARXNG_URL} when unset
   * (#615).
   */
  readonly researchSearxngUrl: string;
  /** How long one page request may take. From `OURO_RESEARCH_FETCH_TIMEOUT_MS` (#615). */
  readonly researchFetchTimeoutMs: number;
  /** The most bytes of one page the web tool reads. From `OURO_RESEARCH_FETCH_MAX_BYTES` (#615). */
  readonly researchFetchMaxBytes: number;
  /** Redirects one fetch follows. From `OURO_RESEARCH_FETCH_MAX_REDIRECTS` (#615). */
  readonly researchFetchMaxRedirects: number;
  /** The pause between two requests to one host. From `OURO_RESEARCH_HOST_INTERVAL_MS` (#615). */
  readonly researchHostIntervalMs: number;
  /**
   * Internal hosts the web research tool may read despite the SSRF policy — hostnames, addresses
   * and CIDR blocks from `OURO_RESEARCH_FETCH_INTERNAL_ALLOWLIST`; empty when unset (#615).
   */
  readonly researchFetchInternalAllowlist: readonly string[];
  /**
   * How often the competitor tracker looks for due watches, in milliseconds; `0` when its scheduler
   * is off. From `OURO_RESEARCH_WATCH_TICK_MS` (#616).
   */
  readonly researchWatchTickMs: number;
  /** How many due watches one tick checks. From `OURO_RESEARCH_WATCH_BATCH` (#616). */
  readonly researchWatchBatch: number;
  /**
   * How long one code & git mining call may wait for the engine, in milliseconds. From
   * `OURO_RESEARCH_CODE_TIMEOUT_MS` (#617).
   */
  readonly researchCodeTimeoutMs: number;
  /**
   * How often running bisects are checked for a step to resume, in milliseconds; `0` when the
   * resume tick is off. From `OURO_RESEARCH_BISECT_TICK_MS` (#617).
   */
  readonly researchBisectTickMs: number;
  /**
   * How often running investigations whose checkpoint stopped moving are submitted to the
   * engine again, in milliseconds; `0` when the resume pass is off. From
   * `OURO_RESEARCH_INVESTIGATION_TICK_MS` (#620).
   */
  readonly researchInvestigationTickMs: number;
  /**
   * How often the regression watch runs its pass — the once-a-day comparison and one step for
   * every open watch item — in milliseconds; `0` when the pass is off. From
   * `OURO_RESEARCH_REGRESSION_TICK_MS` (#623).
   */
  readonly researchRegressionTickMs: number;
  /**
   * How often the roadmap pipeline runs its drift check over every roadmap document, in
   * milliseconds; `0` when the pass is off. From `OURO_RESEARCH_ROADMAP_TICK_MS` (#624).
   */
  readonly researchRoadmapTickMs: number;
  /**
   * Days without a tracker update after which an open ticket counts as stale on the Backlog Health
   * card. From `OURO_BACKLOG_STALE_DAYS`, {@link DEFAULT_BACKLOG_STALE_DAYS} when unset.
   */
  readonly backlogStaleDays: number;
  /**
   * The UTC hour the nightly re-estimation job is scheduled at. From `OURO_REESTIMATION_HOUR_UTC`,
   * {@link DEFAULT_REESTIMATION_HOUR_UTC} when unset.
   */
  readonly reestimationHourUtc: number;
  /**
   * The window after that hour a night's run is jittered across, in minutes. From
   * `OURO_REESTIMATION_JITTER_MINUTES`, {@link DEFAULT_REESTIMATION_JITTER_MINUTES} when unset.
   */
  readonly reestimationJitterMinutes: number;
  /**
   * The most unsized tickets one night's run queues, across every workspace. From
   * `OURO_REESTIMATION_BATCH`, {@link DEFAULT_REESTIMATION_BATCH} when unset.
   */
  readonly reestimationBatch: number;
  /**
   * The UTC hour the nightly flake re-scorer is scheduled at. From `OURO_FLAKE_RESCORE_HOUR_UTC`,
   * {@link DEFAULT_FLAKE_RESCORE_HOUR_UTC} when unset.
   */
  readonly flakeRescoreHourUtc: number;
  /**
   * The most cases one workspace's nightly flake re-score covers. From `OURO_FLAKE_RESCORE_CAP`,
   * {@link DEFAULT_FLAKE_RESCORE_CAP} when unset.
   */
  readonly flakeRescoreCap: number;
  /**
   * The UTC hour the nightly fact staleness sweep is scheduled at. From `OURO_FACT_SWEEP_HOUR_UTC`,
   * {@link DEFAULT_FACT_SWEEP_HOUR_UTC} when unset.
   */
  readonly factSweepHourUtc: number;
  /**
   * The UTC hour the nightly repo-map generator is scheduled at. From `OURO_REPO_MAP_HOUR_UTC`,
   * {@link DEFAULT_REPO_MAP_HOUR_UTC} when unset.
   */
  readonly repoMapHourUtc: number;
  /**
   * Seconds between Insights rollup ticks. From `OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS`,
   * {@link DEFAULT_INSIGHTS_ROLLUP_INTERVAL_SECONDS} when unset.
   */
  readonly insightsRollupIntervalSeconds: number;
  /**
   * Days the nightly consolidation re-fills. From `OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS`,
   * {@link DEFAULT_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS} when unset.
   */
  readonly insightsRollupConsolidateDays: number;
  /**
   * How far back a first fill reaches, in days. From `OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS`,
   * {@link DEFAULT_INSIGHTS_ROLLUP_BACKFILL_DAYS} when unset.
   */
  readonly insightsRollupBackfillDays: number;
  /**
   * Most backfill days one tick fills per family. From `OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK`,
   * {@link DEFAULT_INSIGHTS_ROLLUP_DAYS_PER_TICK} when unset.
   */
  readonly insightsRollupDaysPerTick: number;
  /**
   * Seconds between weekly-digest ticks. From `OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS`,
   * {@link DEFAULT_INSIGHTS_DIGEST_INTERVAL_SECONDS} when unset.
   */
  readonly insightsDigestIntervalSeconds: number;
  /**
   * The SMTP server this deployment sends mail through — `OURO_SMTP_URL`, such as
   * `smtp://localhost:1025` (mailpit, in development) or `smtps://user:password@smtp.acme.dev`.
   * `undefined` when unset, which means **this deployment sends no mail**: anything that would
   * send says so instead (#440).
   *
   * It may carry a password, so `describe()` masks that part as it does the database URL's.
   */
  readonly smtpUrl?: string;
  /**
   * The address mail is sent from — `OURO_MAIL_FROM`. Required with {@link smtpUrl} and refused
   * without it.
   */
  readonly mailFrom?: string;
  /**
   * Where this deployment's local model providers are — `OURO_LOCAL_PROVIDER_URLS`.
   *
   * A map of provider kind to base URL, from a comma-separated list of `kind=url` pairs, and
   * empty when the variable is unset — which is the normal case, because most installations
   * run no local model server at all.
   *
   * It is the deployment's answer to a question no table can answer yet. Decision **P3**
   * ([#224](https://github.com/NobuData/ouroboros/issues/224)) makes local providers the one
   * exception to *workers never hold credentials*: an engine worker calling an Ollama daemon
   * on the same box gains nothing from proxying through this service, because there is no key
   * on that path to protect. Something still has to say where that daemon is, and until Y.1
   * ([#189](https://github.com/NobuData/ouroboros/issues/189)) brings `provider_connections`
   * the only thing that can say it is the operator.
   *
   * **Only leasable kinds may appear.** A value naming `anthropic`, `copilot` or `cursor`
   * stops the process at boot rather than being ignored — see `src/modules/internal/` for
   * why the policy lives in two places, and why neither one is enough on its own.
   *
   * It holds no secret. Every value is an address, and the whole point of the lease surface
   * is that an address is all a worker is ever given.
   */
  readonly localProviderUrls: Readonly<Partial<Record<LocalProviderKind, string>>>;
  /**
   * The merged-loop count that unlocks an advanced onboarding template, replacing each
   * template's own `merged_loops_gte` (BB.3, #386). From `OURO_ONBOARDING_UNLOCK_THRESHOLD`;
   * `undefined` when unset, which leaves every template's shipped rule in force. `0` unlocks
   * every tier. Between 0 and {@link MAX_ONBOARDING_UNLOCK_THRESHOLD}.
   */
  readonly onboardingUnlockThreshold?: number;
  /**
   * Whether this deployment declares a **managed key pool** — model keys the operator runs, so a
   * new workspace needs none of its own (BB.5, #388, decision **O6**). From
   * `OURO_MANAGED_KEY_POOL`; `false` when unset, which is the self-hosted default: the wizard's
   * Smart Defaults card then says *bring your own keys* rather than promising a pool that does
   * not exist. The pool itself is BD.2's ([#397](https://github.com/NobuData/ouroboros/issues/397));
   * this only declares it.
   */
  readonly managedKeyPool: boolean;
  /**
   * Whether this deployment allows live loop execution at all (DG.2,
   * [#1300](https://github.com/NobuData/ouroboros/issues/1300), decision **L10**). From
   * `OURO_LIVE_EXECUTION_ENABLED`; `false` when unset, so a deployment that upgrades never
   * starts executing because a release made it possible. With it off, the loop capability
   * report says `execution` is unavailable (`deployment_disabled`) whatever else is true.
   */
  readonly liveExecutionEnabled: boolean;
  /**
   * The stack release this deployment was started from — `OURO_VERSION`, such as `v0.1.0`
   * (EQ.1, [#1610](https://github.com/NobuData/ouroboros/issues/1610)). `undefined` when unset
   * or `latest`: the deployment runs images that no stack release names, and the heartbeat
   * says `unreleased`. It is the same variable the documented compose file pins every image
   * with, so the release the service reports is the release the images were pulled under.
   */
  readonly stackRelease?: string;
  /**
   * How many replicas of this service the deployment runs — `OURO_REST_REPLICAS`,
   * {@link DEFAULT_REST_REPLICAS} when unset (EQ.2,
   * [#1611](https://github.com/NobuData/ouroboros/issues/1611)). A declaration, not a
   * discovery: nothing here counts processes. The deployment preflight reads it, because the
   * local artifact store is one disk and two replicas do not share it.
   */
  readonly restReplicas: number;
  /**
   * How long a queue item claimed by an engine worker stays held before it is claimable again
   * (#91). From `OURO_QUEUE_CLAIM_LEASE_SECONDS`, {@link DEFAULT_QUEUE_CLAIM_LEASE_SECONDS} when
   * unset.
   */
  readonly queueClaimLeaseSeconds: number;
  /**
   * The most live runs a workspace may set its ceiling to (DI.4,
   * [#1312](https://github.com/NobuData/ouroboros/issues/1312)). From
   * `OURO_LIVE_RUN_CEILING_MAX`, {@link DEFAULT_LIVE_RUN_CEILING_MAX} when unset. A workspace's
   * own ceiling (`workspace_settings.live_run_ceiling`, default 1) is clamped to it at claim.
   */
  readonly liveRunCeilingMax: number;
  /**
   * Minutes a live run may execute before it is aborted through the control queue (DI.4). From
   * `OURO_LIVE_RUN_WALL_CLOCK_MINUTES`, {@link DEFAULT_LIVE_RUN_WALL_CLOCK_MINUTES} when unset.
   */
  readonly liveRunWallClockMinutes: number;
  /**
   * Minutes a live run may go without an event before it is aborted (DI.4). From
   * `OURO_LIVE_RUN_NO_PROGRESS_MINUTES`, {@link DEFAULT_LIVE_RUN_NO_PROGRESS_MINUTES} when unset.
   */
  readonly liveRunNoProgressMinutes: number;
  /**
   * Seconds between run-supervisor ticks (#160). From `OURO_RUN_SUPERVISOR_TICK_SECONDS`,
   * {@link DEFAULT_RUN_SUPERVISOR_TICK_SECONDS} when unset.
   */
  readonly runSupervisorTickSeconds: number;
  /**
   * Seconds an executing live run may go without a heartbeat before the supervisor resubmits it
   * (#160). From `OURO_RUN_HEARTBEAT_STALE_SECONDS`, {@link DEFAULT_RUN_HEARTBEAT_STALE_SECONDS}
   * when unset.
   */
  readonly runHeartbeatStaleSeconds: number;
  /**
   * The trial credit the managed key pool gives a new workspace, in cents. From
   * `OURO_MANAGED_KEY_TRIAL_CENTS`; `undefined` when unset, and the managed row then names no
   * figure — the service never invents one. Between 1 and {@link MAX_MANAGED_KEY_TRIAL_CENTS},
   * and refused at boot without {@link Configuration.managedKeyPool}: a credit on a pool the
   * deployment does not declare is a promise nothing backs.
   */
  readonly managedKeyTrialCents?: number;
  /**
   * Whether this deployment declares a **hosted runner pool** — build runners the operator runs
   * for a workspace's first loops (BB.5, #388, decision **O6**). From `OURO_HOSTED_RUNNER_POOL`;
   * `false` when unset, the self-hosted default: the card then says *enroll a runner*.
   */
  readonly hostedRunnerPool: boolean;
  /**
   * Where this deployment keeps its data, as the operator names it — `OURO_DATA_REGION`, such as
   * `eu-central-1` or `on-prem/frankfurt` (BQ.4, #483, decision S6). `undefined` when unset, and
   * the Settings workspace card then says `self-hosted` rather than guessing a region.
   *
   * It is a label and nothing more: this service runs in one place, chosen when it was deployed,
   * so the value describes that choice and cannot make one.
   */
  readonly dataRegion?: string;
  /**
   * The deployment's application administrators — `OURO_APP_ADMIN_EMAILS`, a comma-separated
   * list of email addresses (account approval). Lower-cased, trimmed and de-duplicated, so a
   * comparison is `appAdminEmails.includes(email.toLowerCase())`.
   *
   * A person signed in with one of these addresses is always approved, whatever their stored
   * `account_status`, and may approve or deny everybody else's account. **Empty when unset**,
   * which means nobody can approve a held account: every new stranger waits until an operator
   * names an administrator. That is the safe reading of silence — an unset variable must not
   * make everybody an administrator, nor let everybody in.
   */
  readonly appAdminEmails: readonly string[];
}

/**
 * Which environment variable each field is read from.
 *
 * `satisfies` rather than a plain object: it is a compile error to add a field to
 * {@link Configuration} without saying which variable feeds it, which is what keeps the
 * boot-time summary and the redaction rules complete as this module grows.
 */
export const VARIABLES = {
  port: "PORT",
  nodeEnv: "NODE_ENV",
  databaseUrl: "OURO_DATABASE_URL",
  restUrl: "OURO_REST_URL",
  uiUrl: "OURO_UI_URL",
  engineUrl: "OURO_ENGINE_URL",
  engineSharedSecret: "OURO_ENGINE_SHARED_SECRET",
  runSimulatorSecret: "OURO_RUN_SIMULATOR_SECRET",
  runSimulatorInProduction: "OURO_RUN_SIMULATOR_IN_PRODUCTION",
  betterAuthSecret: "BETTER_AUTH_SECRET",
  betterAuthUrl: "BETTER_AUTH_URL",
  githubClientId: "OURO_GITHUB_CLIENT_ID",
  githubClientSecret: "OURO_GITHUB_CLIENT_SECRET",
  githubApiBaseUrl: "OURO_GITHUB_API_BASE_URL",
  githubCloneBaseUrl: "OURO_GITHUB_CLONE_BASE_URL",
  vaultMasterKey: "OURO_VAULT_MASTER_KEY",
  corsOrigins: "OURO_CORS_ORIGINS",
  dashboardPollSeconds: "OURO_DASHBOARD_POLL_SECONDS",
  listenHostOverride: "OURO_LISTEN_HOST",
  farmClientCertHeader: "OURO_FARM_CLIENT_CERT_HEADER",
  farmMinAgentVersion: "OURO_FARM_MIN_AGENT_VERSION",
  farmPublicUrl: "OURO_FARM_PUBLIC_URL",
  farmReleasesDir: "OURO_FARM_RELEASES_DIR",
  farmLogBudgetBytes: "OURO_FARM_LOG_BUDGET_BYTES",
  artifactStore: "OURO_ARTIFACT_STORE",
  artifactDir: "OURO_ARTIFACT_DIR",
  artifactS3Endpoint: "OURO_ARTIFACT_S3_ENDPOINT",
  artifactS3Bucket: "OURO_ARTIFACT_S3_BUCKET",
  artifactS3Region: "OURO_ARTIFACT_S3_REGION",
  artifactS3AccessKeyId: "OURO_ARTIFACT_S3_ACCESS_KEY_ID",
  artifactS3SecretAccessKey: "OURO_ARTIFACT_S3_SECRET_ACCESS_KEY",
  artifactQuotaBytes: "OURO_ARTIFACT_QUOTA_BYTES",
  artifactMaxFileBytes: "OURO_ARTIFACT_MAX_FILE_BYTES",
  artifactMaxJobBytes: "OURO_ARTIFACT_MAX_JOB_BYTES",
  artifactRetentionDays: "OURO_ARTIFACT_RETENTION_DAYS",
  providerHealthIntervalSeconds: "OURO_PROVIDER_HEALTH_INTERVAL_SECONDS",
  providerHealthKeyCheckSeconds: "OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS",
  backlogSyncIntervalSeconds: "OURO_BACKLOG_SYNC_INTERVAL_SECONDS",
  estimationConcurrency: "OURO_ESTIMATION_CONCURRENCY",
  estimationConfidenceFloor: "OURO_ESTIMATION_CONFIDENCE_FLOOR",
  estimationStaleSeconds: "OURO_ESTIMATION_STALE_SECONDS",
  estimationSweepIntervalSeconds: "OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS",
  runControlTtlSeconds: "OURO_RUN_CONTROL_TTL_SECONDS",
  runSteerTtlSeconds: "OURO_RUN_STEER_TTL_SECONDS",
  runControlSweepSeconds: "OURO_RUN_CONTROL_SWEEP_SECONDS",
  lifecyclePurgeSweepSeconds: "OURO_LIFECYCLE_PURGE_SWEEP_SECONDS",
  webhookDispatchSeconds: "OURO_WEBHOOK_DISPATCH_SECONDS",
  webhookMaxAttempts: "OURO_WEBHOOK_MAX_ATTEMPTS",
  webhookInternalAllowlist: "OURO_WEBHOOK_INTERNAL_ALLOWLIST",
  slackClientId: "OURO_SLACK_CLIENT_ID",
  slackClientSecret: "OURO_SLACK_CLIENT_SECRET",
  slackSigningSecret: "OURO_SLACK_SIGNING_SECRET",
  slackSocketMode: "OURO_SLACK_SOCKET_MODE",
  slackAppToken: "OURO_SLACK_APP_TOKEN",
  slackApiBaseUrl: "OURO_SLACK_API_BASE_URL",
  researchSearxngUrl: "OURO_RESEARCH_SEARXNG_URL",
  researchFetchTimeoutMs: "OURO_RESEARCH_FETCH_TIMEOUT_MS",
  researchFetchMaxBytes: "OURO_RESEARCH_FETCH_MAX_BYTES",
  researchFetchMaxRedirects: "OURO_RESEARCH_FETCH_MAX_REDIRECTS",
  researchHostIntervalMs: "OURO_RESEARCH_HOST_INTERVAL_MS",
  researchFetchInternalAllowlist: "OURO_RESEARCH_FETCH_INTERNAL_ALLOWLIST",
  researchWatchTickMs: "OURO_RESEARCH_WATCH_TICK_MS",
  researchWatchBatch: "OURO_RESEARCH_WATCH_BATCH",
  researchCodeTimeoutMs: "OURO_RESEARCH_CODE_TIMEOUT_MS",
  researchBisectTickMs: "OURO_RESEARCH_BISECT_TICK_MS",
  researchInvestigationTickMs: "OURO_RESEARCH_INVESTIGATION_TICK_MS",
  researchRegressionTickMs: "OURO_RESEARCH_REGRESSION_TICK_MS",
  researchRoadmapTickMs: "OURO_RESEARCH_ROADMAP_TICK_MS",
  backlogStaleDays: "OURO_BACKLOG_STALE_DAYS",
  reestimationHourUtc: "OURO_REESTIMATION_HOUR_UTC",
  reestimationJitterMinutes: "OURO_REESTIMATION_JITTER_MINUTES",
  reestimationBatch: "OURO_REESTIMATION_BATCH",
  flakeRescoreHourUtc: "OURO_FLAKE_RESCORE_HOUR_UTC",
  flakeRescoreCap: "OURO_FLAKE_RESCORE_CAP",
  factSweepHourUtc: "OURO_FACT_SWEEP_HOUR_UTC",
  repoMapHourUtc: "OURO_REPO_MAP_HOUR_UTC",
  insightsRollupIntervalSeconds: "OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS",
  insightsRollupConsolidateDays: "OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS",
  insightsRollupBackfillDays: "OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS",
  insightsRollupDaysPerTick: "OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK",
  insightsDigestIntervalSeconds: "OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS",
  smtpUrl: "OURO_SMTP_URL",
  mailFrom: "OURO_MAIL_FROM",
  localProviderUrls: "OURO_LOCAL_PROVIDER_URLS",
  onboardingUnlockThreshold: "OURO_ONBOARDING_UNLOCK_THRESHOLD",
  managedKeyPool: "OURO_MANAGED_KEY_POOL",
  liveExecutionEnabled: "OURO_LIVE_EXECUTION_ENABLED",
  stackRelease: "OURO_VERSION",
  restReplicas: "OURO_REST_REPLICAS",
  queueClaimLeaseSeconds: "OURO_QUEUE_CLAIM_LEASE_SECONDS",
  liveRunCeilingMax: "OURO_LIVE_RUN_CEILING_MAX",
  liveRunWallClockMinutes: "OURO_LIVE_RUN_WALL_CLOCK_MINUTES",
  liveRunNoProgressMinutes: "OURO_LIVE_RUN_NO_PROGRESS_MINUTES",
  runSupervisorTickSeconds: "OURO_RUN_SUPERVISOR_TICK_SECONDS",
  runHeartbeatStaleSeconds: "OURO_RUN_HEARTBEAT_STALE_SECONDS",
  managedKeyTrialCents: "OURO_MANAGED_KEY_TRIAL_CENTS",
  hostedRunnerPool: "OURO_HOSTED_RUNNER_POOL",
  dataRegion: "OURO_DATA_REGION",
  appAdminEmails: "OURO_APP_ADMIN_EMAILS",
} as const satisfies Record<keyof Configuration, string>;

/**
 * A region label: a letter or digit, then up to 63 letters, digits and `. _ : / ( ) -`. No
 * whitespace, because the value lives in an env file that shells source unquoted.
 */
export const DATA_REGION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/()-]{0,63}$/;

/**
 * A bare email address: one `@`, no spaces, no display name. `OURO_MAIL_FROM` is written into
 * an env file that shells source, so the angle brackets a display name needs are kept out of it.
 */
const MAIL_ADDRESS = /^[^\s@<>]+@[^\s@<>]+$/;

/**
 * A stack release version, `vMAJOR.MINOR.PATCH` — the git tag a release is cut from
 * (`scripts/release.sh`, `schemas/release/v1.json`).
 */
export const STACK_RELEASE = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

/** The `OURO_VERSION` value that tracks the main line rather than naming a release. */
const LATEST_IMAGES = "latest";

/**
 * Read `OURO_APP_ADMIN_EMAILS` into the list {@link Configuration.appAdminEmails} holds.
 *
 * Split on commas, trimmed, lower-cased (BetterAuth stores `"user".email` lower-cased, so the
 * comparison is exact), blank entries dropped and duplicates removed. Validation of each entry
 * is the schema's job, so a malformed address is named in the boot failure.
 *
 * @param value - The raw variable, or `undefined` when unset.
 * @returns The addresses, in the order first written. Empty when unset or blank.
 */
export function parseAppAdminEmails(value: string | undefined): string[] {
  const emails = (value ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");

  return [...new Set(emails)];
}

/**
 * Is this an absolute URL on one of the given schemes, with a host?
 *
 * `new URL()` is the parser rather than a regular expression because it is the same one
 * the clients built on these values use — anything it rejects here would have failed at
 * connect time instead, which is the failure this module exists to move forward.
 *
 * @param value - The raw string from the environment.
 * @param protocols - Accepted schemes, written the way `URL` reports them: with a colon.
 * @returns `true` when the value parses and carries one of those schemes and a hostname.
 */
function isAbsoluteUrl(value: string, protocols: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  return protocols.includes(url.protocol) && url.hostname !== "";
}

/**
 * Is this a clone base (#991) — an absolute http(s) URL with an optional path and nothing a
 * clone URL has no place for: no userinfo, no query, no fragment?
 *
 * @param value - The candidate.
 * @returns Whether it is.
 */
function isCloneBase(value: string): boolean {
  if (!isAbsoluteUrl(value, ["http:", "https:"])) return false;

  const url = new URL(value);
  return url.username === "" && url.password === "" && url.search === "" && url.hash === "";
}

/**
 * Is this a browser *origin* — a scheme, a host and an optional port, and nothing else?
 *
 * The comparison against `URL.origin` is what rejects the near misses: a trailing slash,
 * a path, a query, credentials, and the `*` wildcard that a credentialed cross-origin
 * request is not allowed to be answered with in the first place.
 *
 * @param value - One entry from `OURO_CORS_ORIGINS`, already trimmed.
 * @returns `true` when the value is exactly the origin it parses to.
 */
function isOrigin(value: string): boolean {
  if (!isAbsoluteUrl(value, ["http:", "https:"])) {
    return false;
  }

  return new URL(value).origin === value;
}

/**
 * Decode a base64 key, in either alphabet, refusing anything that is not exactly base64.
 *
 * `Buffer.from(value, "base64")` cannot be used as the test on its own: it is deliberately
 * lenient, and skips over any character it does not recognise — so `"not a key at all!"`
 * decodes happily to a short buffer rather than failing, and a value with a typo in the
 * middle decodes to *different bytes* rather than to an error. That is the one failure mode
 * this validation exists to prevent, because the resulting key is wrong and nothing says so
 * until the ciphertext it sealed will not open.
 *
 * So the alphabet is checked first and the length after. Both alphabets are accepted —
 * `openssl rand -base64 32` produces the standard one, and a value that has been through a
 * URL or a Kubernetes secret may arrive in the URL-safe one; the two differ in two
 * characters and never in what they decode to.
 *
 * @param value - The raw string from the environment, already known to be non-blank.
 * @param bytes - How many bytes the decoded key must be, exactly.
 * @returns `true` when the value is well-formed base64 of exactly that length. Never throws,
 *   and never reports what it saw — see this file's header on echoing values.
 */
export function isBase64Key(value: string, bytes: number): boolean {
  // One alphabet or the other, never a mixture: a value carrying both `+` and `-` did not
  // come out of an encoder, it came out of something that edited one.
  if (!/^(?:[A-Za-z0-9+/]+|[A-Za-z0-9_-]+)={0,2}$/.test(value)) {
    return false;
  }

  return Buffer.from(value, "base64").byteLength === bytes;
}

/**
 * What separates one `kind=url` pair from the next in `OURO_LOCAL_PROVIDER_URLS`.
 *
 * A comma, matching `OURO_CORS_ORIGINS`, because a variable that already has a list in this
 * file should not introduce a second way of writing one. A URL cannot contain an unescaped
 * comma, so nothing here has to be quoted.
 */
const PROVIDER_SEPARATOR = ",";

/** What separates a provider kind from its address. */
const PROVIDER_ASSIGNMENT = "=";

/** One entry of `OURO_LOCAL_PROVIDER_URLS`, before it is known to be valid. */
interface ProviderEntry {
  /** Everything before the first `=`, trimmed. */
  readonly kind: string;
  /** Everything after it, trimmed — a URL cannot be split on `=` again, so `split` is not it. */
  readonly url: string;
}

/**
 * Split `OURO_LOCAL_PROVIDER_URLS` into entries, without judging any of them.
 *
 * Blank entries are dropped, so a trailing comma is a formatting habit rather than a boot
 * failure — the same tolerance `OURO_CORS_ORIGINS` extends. Everything else is left exactly
 * as written for the refinements below to complain about by name.
 *
 * @param value - The raw variable.
 * @returns One entry per pair. An entry with no `=` keeps its whole text as the kind, which
 *   is what makes the error message name what the operator actually typed.
 */
function providerEntries(value: string): ProviderEntry[] {
  return value
    .split(PROVIDER_SEPARATOR)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "")
    .map((entry) => {
      const at = entry.indexOf(PROVIDER_ASSIGNMENT);
      return at === -1
        ? { kind: entry, url: "" }
        : { kind: entry.slice(0, at).trim(), url: entry.slice(at + 1).trim() };
    });
}

/**
 * Why this list of providers cannot be accepted, or `undefined` when it can.
 *
 * One function returning one message rather than a chain of `refine`s, because the messages
 * have to *name the entry* — `expected kind=url` is useless advice about a variable holding
 * four pairs, and zod reports the key it was parsing, which is the variable rather than the
 * pair.
 *
 * @param entries - The parsed entries.
 * @returns The complaint, or `undefined`.
 */
function providerProblem(entries: readonly ProviderEntry[]): string | undefined {
  const seen = new Set<string>();

  for (const { kind, url } of entries) {
    if (isCloudProvider(kind)) {
      // The boot-time half of decision P3, and the reason this is a configuration error
      // rather than an entry that is quietly dropped: an operator who wrote it believes
      // their workers can reach that provider directly, and a service that started anyway
      // would leave them believing it until something failed at three in the morning.
      return `${kind} is a cloud provider and is never leased to a worker — its credentials stay in the control plane (issue #224). Remove it`;
    }

    if (!(LOCAL_PROVIDER_KINDS as readonly string[]).includes(kind)) {
      // The one branch that does **not** name what it was given, and the reason is this
      // file's own rule: every other message here names a *constant* — one of the three
      // cloud kinds, or a leasable kind already matched — while this one would echo whatever
      // an operator typed into the boot log. What they need is the list of what is accepted.
      return `an entry names something that is not a provider kind — expected one of ${LOCAL_PROVIDER_KINDS.join(", ")}`;
    }

    if (seen.has(kind)) {
      return `${kind} is listed twice, and nothing here decides which address wins`;
    }

    seen.add(kind);

    if (!isAbsoluteUrl(url, ["http:", "https:"])) {
      return `${kind} needs an absolute http:// or https:// URL, such as ${kind}=http://localhost:11434`;
    }
  }

  return undefined;
}

/**
 * `PORT` — a whole number a socket can be bound to.
 *
 * Anchored and digits-only rather than `Number()`/`parseInt()`: both of those accept
 * `"4000abc"`, `" 4000"`, `"0x4000"` or `"4e3"` and answer with something plausible. `0`
 * is rejected with the rest — to the operating system it means "any free port", which is
 * never what someone deploying a service meant to write.
 */
const port = z
  .string()
  .regex(/^\d+$/, `expected a whole number between 1 and ${MAX_PORT}`)
  .transform(Number)
  .refine((value) => value >= 1 && value <= MAX_PORT, `expected a port between 1 and ${MAX_PORT}`)
  .default(DEFAULT_PORT);

/** A secret or signing key: present, and long enough not to have been typed by hand. */
const secret = z
  .string({ error: "is required" })
  .min(MINIMUM_SECRET_LENGTH, `expected at least ${MINIMUM_SECRET_LENGTH} characters`);

/**
 * One whole number inside a range, with a default.
 *
 * A factory rather than a schema written out per variable, because they differ only in their
 * floor, their ceiling, their default and the noun their message ends with — and the *rules*
 * are the ones `PORT` and `OURO_DASHBOARD_POLL_SECONDS` are read by: anchored digits, then a
 * range. Writing them out each time would be several places for "a bounded whole number" to
 * drift.
 *
 * The `unit` is what keeps the message true as the callers stopped all being cadences. L.3
 * ([#107](https://github.com/NobuData/ouroboros/issues/107)) reads a concurrency and a
 * percentage through it, and *"expected between 1 and 32 seconds"* for a count of concurrent
 * estimates is a message that sends whoever set it looking in the wrong place.
 *
 * @param minimum - The floor. See `Configuration` for why each has one.
 * @param fallback - The value when the variable is unset.
 * @param maximum - The ceiling.
 * @param unit - What the number counts, as the range message ends. Omitted for a bare count.
 * @returns The schema.
 */
function boundedWhole(minimum: number, fallback: number, maximum: number, unit = "") {
  const range = `expected between ${minimum} and ${maximum}${unit === "" ? "" : ` ${unit}`}`;

  return z
    .string()
    .regex(/^\d+$/, range)
    .transform(Number)
    .refine((value) => value >= minimum && value <= maximum, range)
    .default(fallback);
}

/**
 * A deployment capability flag — `true` or `false`, `false` when unset.
 *
 * Unset is `false` because a capability is something a deployment has to *declare*: the default
 * install has neither pool, and a flag that defaulted on would be this service promising
 * infrastructure nobody stood up (decision **O6**).
 *
 * @returns The schema, parsed to a boolean.
 */
function capabilityFlag() {
  return z
    .enum(FLAG_VALUES, { error: `expected ${FLAG_VALUES.join(" or ")}` })
    .default("false")
    .transform((value) => value === "true");
}

/**
 * Whether one `OURO_WEBHOOK_INTERNAL_ALLOWLIST` entry is a hostname, an address or a CIDR block —
 * the same parse the SSRF policy applies, so a typo fails the boot rather than allowing nothing.
 *
 * @param entry - One trimmed entry.
 * @returns `true` when the policy can read it.
 */
function isAllowlistEntry(entry: string): boolean {
  try {
    new InternalAllowlist([entry]);
    return true;
  } catch {
    return false;
  }
}

/**
 * One background cadence — a whole number of seconds inside a range.
 *
 * {@link boundedWhole} with the unit filled in, so every cadence in this file reads the same
 * and none of them repeats the word.
 *
 * @param minimum - The floor.
 * @param fallback - The value when the variable is unset.
 * @param maximum - The ceiling.
 * @returns The schema.
 */
function cadenceSeconds(minimum: number, fallback: number, maximum: number) {
  return boundedWhole(minimum, fallback, maximum, "seconds");
}

/**
 * The environment, as this service requires it to be.
 *
 * Unknown variables are ignored rather than rejected — the environment of a container
 * carries plenty that has nothing to do with this service — which is zod's default for an
 * object schema and is stated here because it is a decision rather than an accident.
 */
const environmentShape = z.object({
  PORT: port,

  NODE_ENV: z
    .enum(NODE_ENVIRONMENTS, { error: `expected one of ${NODE_ENVIRONMENTS.join(", ")}` })
    .default("development"),

  OURO_DATABASE_URL: z
    .string({ error: "is required" })
    .refine(
      (value) => isAbsoluteUrl(value, ["postgresql:", "postgres:"]),
      "expected a PostgreSQL connection string, such as postgresql://user:password@host:5432/database",
    ),

  OURO_REST_URL: z
    .string({ error: "is required" })
    .refine(isOrigin, "expected this service's own browser origin, such as http://localhost:4000"),

  OURO_UI_URL: z
    .string({ error: "is required" })
    .refine(isOrigin, "expected ouroboros-ui's browser origin, such as http://localhost:3000"),

  OURO_ENGINE_URL: z
    .string({ error: "is required" })
    .refine(
      (value) => isAbsoluteUrl(value, ["http:", "https:"]),
      "expected an absolute http:// or https:// URL, such as http://localhost:8000",
    ),

  OURO_ENGINE_SHARED_SECRET: secret,

  OURO_RUN_SIMULATOR_SECRET: secret.optional(),
  OURO_RUN_SIMULATOR_IN_PRODUCTION: capabilityFlag(),

  // BetterAuth's two canonical variables (roadmap decision A9). They are validated by the
  // same rules as their OURO_ counterparts rather than by the library's own defaults,
  // because BetterAuth falls back to reading the environment itself and would start
  // without a secret in development — which is a service that boots and then hands out
  // sessions signed with a key nobody chose.
  BETTER_AUTH_SECRET: secret,

  BETTER_AUTH_URL: z
    .string({ error: "is required" })
    .refine(isOrigin, "expected this service's own browser origin, such as http://localhost:4000"),

  OURO_GITHUB_CLIENT_ID: z.string({ error: "is required" }),
  OURO_GITHUB_CLIENT_SECRET: z.string({ error: "is required" }),

  // Optional, and validated as an address rather than accepted as a string: an unparseable
  // value here would otherwise become a client that fails every call with a URL error
  // nobody configured, which is the class of failure this module exists to move to boot.
  OURO_GITHUB_API_BASE_URL: z
    .string()
    .refine(
      (value) => isAbsoluteUrl(value, ["http:", "https:"]),
      "expected an absolute http:// or https:// URL, such as https://ghe.example.com/api/v3",
    )
    .default(DEFAULT_GITHUB_API_BASE_URL),

  // Where a build job's repository is cloned from (#991): an origin with an optional path.
  // Userinfo is refused rather than carried — a credential in the clone base would reach
  // every offer, every agent log and every job log — and so are a query and a fragment,
  // which `<base>/<owner>/<name>.git` has no place for. A trailing slash is dropped so the
  // offer's URL has exactly one between the base and the owner.
  OURO_GITHUB_CLONE_BASE_URL: z
    .string()
    .refine(
      (value) => isCloneBase(value),
      "expected an absolute http:// or https:// URL with no credentials, query or fragment, such as https://ghe.example.com",
    )
    .transform((value) => value.replace(/\/+$/, ""))
    .default(DEFAULT_GITHUB_CLONE_BASE_URL),

  // The vault's KEK (#222). Not validated by `secret` above, and the difference is the
  // whole of this ticket's "boot fails cleanly on a bad master key" criterion: the others
  // are shared strings whose only requirement is that both sides carry the same one, while
  // this is key material of a fixed size. A 31-byte value is not a weak key, it is not a
  // key — and accepting it would produce a service that starts, seals credentials with
  // something derived from a mistake, and cannot open them once the mistake is fixed.
  OURO_VAULT_MASTER_KEY: z
    .string({ error: "is required" })
    .refine(
      (value) => isBase64Key(value, VAULT_MASTER_KEY_BYTES),
      `expected exactly ${VAULT_MASTER_KEY_BYTES} bytes of base64, as produced by: openssl rand -base64 ${VAULT_MASTER_KEY_BYTES}`,
    ),

  OURO_CORS_ORIGINS: z
    .string({ error: "is required" })
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== ""),
    )
    .refine((origins) => origins.length > 0, "expected at least one browser origin")
    .refine(
      (origins) => origins.every(isOrigin),
      "expected a comma-separated list of browser origins, such as http://localhost:3000 — " +
        "an origin is a scheme, a host and an optional port, with no path and no wildcard",
    ),

  // Read by the same rules as PORT — anchored digits, then a range — and for the same
  // reason: `Number()` would accept "15s" and answer with something plausible.
  OURO_DASHBOARD_POLL_SECONDS: z
    .string()
    .regex(
      /^\d+$/,
      `expected a whole number of seconds between 1 and ${MAX_DASHBOARD_POLL_SECONDS}`,
    )
    .transform(Number)
    .refine(
      (value) => value >= 1 && value <= MAX_DASHBOARD_POLL_SECONDS,
      `expected between 1 and ${MAX_DASHBOARD_POLL_SECONDS} seconds`,
    )
    .default(DEFAULT_DASHBOARD_POLL_SECONDS),

  // The bind-interface override (#647) — optional, no default, and an enum of the two
  // interfaces this module already names rather than a free-form address. Unset is the
  // only posture a deployment should ever be in; see the field's documentation on
  // `Configuration` for the one stack that sets it.
  OURO_LISTEN_HOST: z
    .enum(LISTEN_HOSTS, { error: `expected ${LOOPBACK_HOST} or ${ALL_INTERFACES_HOST}` })
    .optional(),

  // The forwarded client-certificate header (#250) — optional, no default, and a header name
  // rather than a boolean: a deployment that forwards one already had to choose a name, and a
  // flag would mean this service choosing it for every proxy in the world. Shape-checked
  // against RFC 9110's field-name grammar so a value with a newline in it cannot become two
  // header lookups. Unset is the posture a deployment should be in unless it terminates TLS
  // somewhere else; see the field's documentation on `Configuration` for why that matters.
  OURO_FARM_CLIENT_CERT_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/u, { error: "expected an HTTP field name" })
    .optional(),

  // The agent-version floor (#251) — optional, no default. SemVer's own grammar, less the
  // `v` prefix SemVer does not have: the floor is compared by precedence
  // (`src/modules/farm/gateway/semver.ts`), and a value that does not parse would be a floor
  // that refuses every agent or none, silently.
  OURO_FARM_MIN_AGENT_VERSION: z
    .string()
    .regex(
      /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u,
      { error: "expected a semantic version such as 0.4.0" },
    )
    .optional(),

  // The installer's origin and releases (#248) — both optional, neither with a default. The
  // origin is an *https* origin, since it becomes the agent's `--server` and the agent refuses
  // anything else; unset, the installer falls back to OURO_REST_URL and says so when that is
  // not https either (`src/modules/farm/installer/`). The directory is taken as written: whether
  // it exists and what it holds is a question for each request, because a release copied in
  // after boot should be served without a restart.
  OURO_FARM_PUBLIC_URL: z
    .string()
    .refine(
      (value) => isOrigin(value) && value.startsWith("https://"),
      "expected the https origin runner machines reach this deployment at, such as https://ouroboros.acme.dev",
    )
    .optional(),
  OURO_FARM_RELEASES_DIR: z.string().optional(),
  // The log budget (#253), read by PORT's rules: anchored digits, then a range — so `2GiB`,
  // `2e9` and `-1` are named boot failures rather than a budget nobody chose.
  OURO_FARM_LOG_BUDGET_BYTES: z
    .string()
    .regex(
      /^\d+$/,
      `expected a whole number of bytes between ${MIN_FARM_LOG_BUDGET_BYTES} and ${MAX_FARM_LOG_BUDGET_BYTES}`,
    )
    .transform(Number)
    .refine(
      (value) => value >= MIN_FARM_LOG_BUDGET_BYTES && value <= MAX_FARM_LOG_BUDGET_BYTES,
      `expected between ${MIN_FARM_LOG_BUDGET_BYTES} and ${MAX_FARM_LOG_BUDGET_BYTES} bytes`,
    )
    .default(DEFAULT_FARM_LOG_BUDGET_BYTES),

  // The artifact store (#330, option 3-A). The driver is a closed choice; the S3 settings are
  // optional here and required together when the driver is s3 — environmentSchema's rule below.
  // The S3 endpoint is an http(s) origin rather than a URL with a path, because the bucket is a
  // path segment the driver adds (path-style addressing, which MinIO and S3 both serve).
  OURO_ARTIFACT_STORE: z.enum(ARTIFACT_STORE_DRIVERS).default("local"),
  OURO_ARTIFACT_DIR: z.string().default(DEFAULT_ARTIFACT_DIR),
  OURO_ARTIFACT_S3_ENDPOINT: z
    .string()
    .refine(
      (value) => isOrigin(value),
      "expected the http(s) origin of an S3-compatible endpoint, such as http://minio:9000",
    )
    .optional(),
  OURO_ARTIFACT_S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, "expected an S3 bucket name")
    .optional(),
  OURO_ARTIFACT_S3_REGION: z
    .string()
    .regex(/^[a-z0-9-]{1,32}$/, "expected a region name such as us-east-1")
    .default(DEFAULT_ARTIFACT_S3_REGION),
  OURO_ARTIFACT_S3_ACCESS_KEY_ID: z.string().optional(),
  OURO_ARTIFACT_S3_SECRET_ACCESS_KEY: z.string().optional(),
  OURO_ARTIFACT_QUOTA_BYTES: boundedWhole(
    MIN_ARTIFACT_BYTES,
    DEFAULT_ARTIFACT_QUOTA_BYTES,
    MAX_ARTIFACT_QUOTA_BYTES,
    "bytes",
  ),
  OURO_ARTIFACT_MAX_FILE_BYTES: boundedWhole(
    MIN_ARTIFACT_BYTES,
    DEFAULT_ARTIFACT_MAX_FILE_BYTES,
    MAX_ARTIFACT_UPLOAD_BYTES,
    "bytes",
  ),
  OURO_ARTIFACT_MAX_JOB_BYTES: boundedWhole(
    MIN_ARTIFACT_BYTES,
    DEFAULT_ARTIFACT_MAX_JOB_BYTES,
    MAX_ARTIFACT_UPLOAD_BYTES,
    "bytes",
  ),
  OURO_ARTIFACT_RETENTION_DAYS: boundedWhole(1, DEFAULT_ARTIFACT_RETENTION_DAYS, 3650, "days"),

  // The two provider-health cadences (#196), read by the same rules as PORT and the
  // dashboard's poll: anchored digits, then a range. Two variables rather than one because
  // they govern requests to two different people — see `Configuration` for which is which.
  //
  // Both have a floor as well as a ceiling, and the floors are the interesting half: a
  // one-second sweep is a load generator against an operator's own daemons, and a
  // one-second key check is this deployment behaving badly towards a provider it does not
  // own. Neither has an off value, deliberately — a strip that has stopped updating and a
  // strip that honestly says `unknown` look different to a person, and only one of them is
  // true.
  OURO_PROVIDER_HEALTH_INTERVAL_SECONDS: cadenceSeconds(
    MIN_PROVIDER_HEALTH_INTERVAL_SECONDS,
    DEFAULT_PROVIDER_HEALTH_INTERVAL_SECONDS,
    MAX_PROVIDER_HEALTH_SECONDS,
  ),

  OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS: cadenceSeconds(
    MIN_PROVIDER_HEALTH_KEY_CHECK_SECONDS,
    DEFAULT_PROVIDER_HEALTH_KEY_CHECK_SECONDS,
    MAX_PROVIDER_HEALTH_SECONDS,
  ),

  // How often the backlog sync polls (#102), by the same rules and for the same reasons. Its
  // floor is a minute rather than ten seconds because a cycle is a walk of *somebody else's*
  // API on behalf of every enabled repository, spent from one token's hourly budget — and,
  // like the two above, it has no off value: a backlog that has stopped updating and one that
  // honestly says when it was last read look different to a person.
  OURO_BACKLOG_SYNC_INTERVAL_SECONDS: cadenceSeconds(
    MIN_BACKLOG_SYNC_INTERVAL_SECONDS,
    DEFAULT_BACKLOG_SYNC_INTERVAL_SECONDS,
    MAX_BACKLOG_SYNC_INTERVAL_SECONDS,
  ),

  // The estimation pipeline's four knobs (#107). Two of them are cadences by the rules above;
  // the other two are a count and a percentage, which is why `boundedWhole` exists — the range
  // message has to name what it is bounding.
  //
  // None of the four turns estimation off, and that is the same decision the three cadences
  // above make: an installation that does not want issues sized stops the engine, and a
  // pipeline that could be silently disabled by a number is one whose `unsized` column means
  // two different things.
  OURO_ESTIMATION_CONCURRENCY: boundedWhole(
    MIN_ESTIMATION_CONCURRENCY,
    DEFAULT_ESTIMATION_CONCURRENCY,
    MAX_ESTIMATION_CONCURRENCY,
  ),

  OURO_ESTIMATION_CONFIDENCE_FLOOR: boundedWhole(
    MIN_ESTIMATION_CONFIDENCE_FLOOR,
    DEFAULT_ESTIMATION_CONFIDENCE_FLOOR,
    MAX_ESTIMATION_CONFIDENCE_FLOOR,
  ),

  OURO_ESTIMATION_STALE_SECONDS: cadenceSeconds(
    MIN_ESTIMATION_STALE_SECONDS,
    DEFAULT_ESTIMATION_STALE_SECONDS,
    MAX_ESTIMATION_STALE_SECONDS,
  ),

  OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS: cadenceSeconds(
    MIN_ESTIMATION_SWEEP_INTERVAL_SECONDS,
    DEFAULT_ESTIMATION_SWEEP_INTERVAL_SECONDS,
    MAX_ESTIMATION_SWEEP_INTERVAL_SECONDS,
  ),

  // AP.4's (#306) three: how long each kind of control is worth delivering, and how often
  // the expiry sweep runs.
  OURO_RUN_CONTROL_TTL_SECONDS: cadenceSeconds(
    MIN_RUN_CONTROL_TTL_SECONDS,
    DEFAULT_RUN_CONTROL_TTL_SECONDS,
    MAX_RUN_CONTROL_TTL_SECONDS,
  ),

  OURO_RUN_STEER_TTL_SECONDS: cadenceSeconds(
    MIN_RUN_CONTROL_TTL_SECONDS,
    DEFAULT_RUN_STEER_TTL_SECONDS,
    MAX_RUN_CONTROL_TTL_SECONDS,
  ),

  OURO_RUN_CONTROL_SWEEP_SECONDS: cadenceSeconds(
    MIN_RUN_CONTROL_SWEEP_SECONDS,
    DEFAULT_RUN_CONTROL_SWEEP_SECONDS,
    MAX_RUN_CONTROL_SWEEP_SECONDS,
  ),

  // BR.5's (#489) purge sweep: how often a workspace past its recovery window is purged.
  OURO_LIFECYCLE_PURGE_SWEEP_SECONDS: cadenceSeconds(
    MIN_LIFECYCLE_PURGE_SWEEP_SECONDS,
    DEFAULT_LIFECYCLE_PURGE_SWEEP_SECONDS,
    MAX_LIFECYCLE_PURGE_SWEEP_SECONDS,
  ),

  // BR.3's (#487) webhook dispatcher: its cadence, the attempts before the dead-letter queue, and
  // the operator's override of the SSRF policy for genuine internal collectors.
  OURO_WEBHOOK_DISPATCH_SECONDS: cadenceSeconds(
    MIN_WEBHOOK_DISPATCH_SECONDS,
    DEFAULT_WEBHOOK_DISPATCH_SECONDS,
    MAX_WEBHOOK_DISPATCH_SECONDS,
  ),
  OURO_WEBHOOK_MAX_ATTEMPTS: boundedWhole(
    1,
    DEFAULT_WEBHOOK_MAX_ATTEMPTS,
    MAX_WEBHOOK_MAX_ATTEMPTS,
    "attempts",
  ),
  OURO_WEBHOOK_INTERNAL_ALLOWLIST: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== ""),
    )
    .refine(
      (entries) => entries.every(isAllowlistEntry),
      "expected a comma-separated list of hostnames, IP addresses or CIDR blocks, such as " +
        "collector.internal,10.20.0.0/16",
    ),

  // BZ.1's (#535) five: this deployment's own Slack app (decision C1). All optional — a
  // deployment that registered none sets none — and the three HTTPS ones travel together,
  // checked below.
  OURO_SLACK_CLIENT_ID: z.string().min(1, "expected the Slack app's client id").optional(),
  OURO_SLACK_CLIENT_SECRET: secret.optional(),
  OURO_SLACK_SIGNING_SECRET: secret.optional(),
  OURO_SLACK_SOCKET_MODE: capabilityFlag(),
  OURO_SLACK_APP_TOKEN: z
    .string()
    .regex(/^xapp-/, "expected an app-level token, which starts with xapp-")
    .optional(),
  // #545's one: where Slack's Web API is. Validated as an address for the reason
  // OURO_GITHUB_API_BASE_URL is — an unparseable value fails at boot, not on the first call.
  OURO_SLACK_API_BASE_URL: z
    .string()
    .refine(
      (value) => isAbsoluteUrl(value, ["http:", "https:"]),
      "expected an absolute http:// or https:// URL, such as https://slack.com/api",
    )
    .default(DEFAULT_SLACK_API_BASE_URL),

  // CL.2's (#615) six: where the web research tool searches by default, and the politeness and
  // safety bounds of the page reader every provider shares.
  OURO_RESEARCH_SEARXNG_URL: z
    .string()
    .default(DEFAULT_RESEARCH_SEARXNG_URL)
    .refine(
      (value) => isAbsoluteUrl(value, ["http:", "https:"]),
      "expected an absolute http:// or https:// URL, such as http://searxng:8080",
    ),
  OURO_RESEARCH_FETCH_TIMEOUT_MS: boundedWhole(
    MIN_RESEARCH_FETCH_TIMEOUT_MS,
    DEFAULT_RESEARCH_FETCH_TIMEOUT_MS,
    MAX_RESEARCH_FETCH_TIMEOUT_MS,
    "milliseconds",
  ),
  OURO_RESEARCH_FETCH_MAX_BYTES: boundedWhole(
    MIN_RESEARCH_FETCH_MAX_BYTES,
    DEFAULT_RESEARCH_FETCH_MAX_BYTES,
    MAX_RESEARCH_FETCH_MAX_BYTES,
    "bytes",
  ),
  OURO_RESEARCH_FETCH_MAX_REDIRECTS: boundedWhole(
    0,
    DEFAULT_RESEARCH_FETCH_MAX_REDIRECTS,
    MAX_RESEARCH_FETCH_MAX_REDIRECTS,
    "redirects",
  ),
  OURO_RESEARCH_HOST_INTERVAL_MS: boundedWhole(
    0,
    DEFAULT_RESEARCH_HOST_INTERVAL_MS,
    MAX_RESEARCH_HOST_INTERVAL_MS,
    "milliseconds",
  ),
  OURO_RESEARCH_WATCH_TICK_MS: boundedWhole(
    0,
    DEFAULT_RESEARCH_WATCH_TICK_MS,
    MAX_RESEARCH_WATCH_TICK_MS,
    "milliseconds",
  ).refine(
    (value) => value === 0 || value >= MIN_RESEARCH_WATCH_TICK_MS,
    `expected 0 (off) or between ${MIN_RESEARCH_WATCH_TICK_MS} and ${MAX_RESEARCH_WATCH_TICK_MS} milliseconds`,
  ),
  OURO_RESEARCH_WATCH_BATCH: boundedWhole(
    1,
    DEFAULT_RESEARCH_WATCH_BATCH,
    MAX_RESEARCH_WATCH_BATCH,
    "watches",
  ),
  OURO_RESEARCH_CODE_TIMEOUT_MS: boundedWhole(
    MIN_RESEARCH_CODE_TIMEOUT_MS,
    DEFAULT_RESEARCH_CODE_TIMEOUT_MS,
    MAX_RESEARCH_CODE_TIMEOUT_MS,
    "milliseconds",
  ),
  OURO_RESEARCH_BISECT_TICK_MS: boundedWhole(
    0,
    DEFAULT_RESEARCH_BISECT_TICK_MS,
    MAX_RESEARCH_BISECT_TICK_MS,
    "milliseconds",
  ).refine(
    (value) => value === 0 || value >= MIN_RESEARCH_BISECT_TICK_MS,
    `expected 0 (off) or between ${MIN_RESEARCH_BISECT_TICK_MS} and ${MAX_RESEARCH_BISECT_TICK_MS} milliseconds`,
  ),
  OURO_RESEARCH_INVESTIGATION_TICK_MS: boundedWhole(
    0,
    DEFAULT_RESEARCH_INVESTIGATION_TICK_MS,
    MAX_RESEARCH_INVESTIGATION_TICK_MS,
    "milliseconds",
  ).refine(
    (value) => value === 0 || value >= MIN_RESEARCH_INVESTIGATION_TICK_MS,
    `expected 0 (off) or between ${MIN_RESEARCH_INVESTIGATION_TICK_MS} and ${MAX_RESEARCH_INVESTIGATION_TICK_MS} milliseconds`,
  ),
  OURO_RESEARCH_REGRESSION_TICK_MS: boundedWhole(
    0,
    DEFAULT_RESEARCH_REGRESSION_TICK_MS,
    MAX_RESEARCH_REGRESSION_TICK_MS,
    "milliseconds",
  ).refine(
    (value) => value === 0 || value >= MIN_RESEARCH_REGRESSION_TICK_MS,
    `expected 0 (off) or between ${MIN_RESEARCH_REGRESSION_TICK_MS} and ${MAX_RESEARCH_REGRESSION_TICK_MS} milliseconds`,
  ),
  OURO_RESEARCH_ROADMAP_TICK_MS: boundedWhole(
    0,
    DEFAULT_RESEARCH_ROADMAP_TICK_MS,
    MAX_RESEARCH_ROADMAP_TICK_MS,
    "milliseconds",
  ).refine(
    (value) => value === 0 || value >= MIN_RESEARCH_ROADMAP_TICK_MS,
    `expected 0 (off) or between ${MIN_RESEARCH_ROADMAP_TICK_MS} and ${MAX_RESEARCH_ROADMAP_TICK_MS} milliseconds`,
  ),
  OURO_RESEARCH_FETCH_INTERNAL_ALLOWLIST: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== ""),
    )
    .refine(
      (entries) => entries.every(isAllowlistEntry),
      "expected a comma-separated list of hostnames, IP addresses or CIDR blocks, such as " +
        "fixtures.internal,10.20.0.0/16",
    ),

  // AL.5's (#281) four: the Backlog Health card's stale threshold, and the nightly job's hour,
  // jitter window and batch bound.
  OURO_BACKLOG_STALE_DAYS: boundedWhole(
    MIN_BACKLOG_STALE_DAYS,
    DEFAULT_BACKLOG_STALE_DAYS,
    MAX_BACKLOG_STALE_DAYS,
    "days",
  ),

  OURO_REESTIMATION_HOUR_UTC: boundedWhole(
    0,
    DEFAULT_REESTIMATION_HOUR_UTC,
    MAX_REESTIMATION_HOUR_UTC,
  ),

  OURO_REESTIMATION_JITTER_MINUTES: boundedWhole(
    MIN_REESTIMATION_JITTER_MINUTES,
    DEFAULT_REESTIMATION_JITTER_MINUTES,
    MAX_REESTIMATION_JITTER_MINUTES,
    "minutes",
  ),

  OURO_REESTIMATION_BATCH: boundedWhole(
    MIN_REESTIMATION_BATCH,
    DEFAULT_REESTIMATION_BATCH,
    MAX_REESTIMATION_BATCH,
  ),

  OURO_FLAKE_RESCORE_HOUR_UTC: boundedWhole(0, DEFAULT_FLAKE_RESCORE_HOUR_UTC, 23),

  OURO_FLAKE_RESCORE_CAP: boundedWhole(
    MIN_FLAKE_RESCORE_CAP,
    DEFAULT_FLAKE_RESCORE_CAP,
    MAX_FLAKE_RESCORE_CAP,
  ),

  OURO_FACT_SWEEP_HOUR_UTC: boundedWhole(0, DEFAULT_FACT_SWEEP_HOUR_UTC, 23),

  OURO_REPO_MAP_HOUR_UTC: boundedWhole(0, DEFAULT_REPO_MAP_HOUR_UTC, 23),

  // BI.2's (#433) four: the rollup tick, the nightly consolidation window, the first-fill horizon
  // and the per-tick backfill bound.
  OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS: cadenceSeconds(
    MIN_INSIGHTS_ROLLUP_INTERVAL_SECONDS,
    DEFAULT_INSIGHTS_ROLLUP_INTERVAL_SECONDS,
    MAX_INSIGHTS_ROLLUP_INTERVAL_SECONDS,
  ),

  OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS: boundedWhole(
    1,
    DEFAULT_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS,
    MAX_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS,
    "days",
  ),

  OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS: boundedWhole(
    1,
    DEFAULT_INSIGHTS_ROLLUP_BACKFILL_DAYS,
    MAX_INSIGHTS_ROLLUP_BACKFILL_DAYS,
    "days",
  ),

  OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK: boundedWhole(
    1,
    DEFAULT_INSIGHTS_ROLLUP_DAYS_PER_TICK,
    MAX_INSIGHTS_ROLLUP_DAYS_PER_TICK,
    "days",
  ),

  // BJ.4's (#440) three: the digest tick, and the mail server with the address mail leaves
  // from. Both mail settings are optional together — unset, this deployment sends no mail and
  // says so — and the cross-check below refuses one without the other.
  OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS: cadenceSeconds(
    MIN_INSIGHTS_DIGEST_INTERVAL_SECONDS,
    DEFAULT_INSIGHTS_DIGEST_INTERVAL_SECONDS,
    MAX_INSIGHTS_DIGEST_INTERVAL_SECONDS,
  ),
  OURO_SMTP_URL: z
    .string()
    .refine(
      (value) => isAbsoluteUrl(value, ["smtp:", "smtps:"]),
      "expected an SMTP server URL, such as smtp://localhost:1025 or smtps://user:password@smtp.acme.dev",
    )
    .optional(),
  OURO_MAIL_FROM: z
    .string()
    .refine(
      (value) => MAIL_ADDRESS.test(value),
      "expected a bare email address, such as no-reply@acme.dev",
    )
    .optional(),

  // The onboarding tiles' unlock threshold override (BB.3, #386). Optional, and unset is the
  // normal posture: each advanced template's own `merged_loops_gte` is then the rule.
  OURO_ONBOARDING_UNLOCK_THRESHOLD: z
    .string()
    .regex(/^\d+$/, `expected between 0 and ${MAX_ONBOARDING_UNLOCK_THRESHOLD}`)
    .transform(Number)
    .refine(
      (value) => value <= MAX_ONBOARDING_UNLOCK_THRESHOLD,
      `expected between 0 and ${MAX_ONBOARDING_UNLOCK_THRESHOLD}`,
    )
    .optional(),

  // The deployment's capability declarations (BB.5, #388, decision O6). Both pools are absent
  // unless declared, so a self-hosted install is never told about infrastructure it lacks. The
  // trial credit is optional even with the pool: undeclared, the wizard prints no figure.
  OURO_MANAGED_KEY_POOL: capabilityFlag(),
  // The live-execution switch (DG.2, #1300, decision L10): off unless declared.
  OURO_LIVE_EXECUTION_ENABLED: capabilityFlag(),
  // The stack release the images were pulled under (EQ.1, #1610). `latest` is accepted because
  // it is what the compose file pins to when no release is named, and it names none.
  OURO_VERSION: z
    .string()
    .refine(
      (value) => value === LATEST_IMAGES || STACK_RELEASE.test(value),
      "expected a stack release such as v0.1.0, or latest",
    )
    .transform((value) => (value === LATEST_IMAGES ? undefined : value))
    .optional(),
  // The REST replica count the deployment declares (EQ.2, #1611), read by the preflight.
  OURO_REST_REPLICAS: boundedWhole(1, DEFAULT_REST_REPLICAS, MAX_REST_REPLICAS, "replicas"),
  // How long a claimed queue item is held for the worker that claimed it (#91).
  OURO_QUEUE_CLAIM_LEASE_SECONDS: cadenceSeconds(
    MIN_QUEUE_CLAIM_LEASE_SECONDS,
    DEFAULT_QUEUE_CLAIM_LEASE_SECONDS,
    MAX_QUEUE_CLAIM_LEASE_SECONDS,
  ),
  // Live-run admission and limits (DI.4, #1312).
  OURO_LIVE_RUN_CEILING_MAX: boundedWhole(
    MIN_LIVE_RUN_CEILING_MAX,
    DEFAULT_LIVE_RUN_CEILING_MAX,
    MAX_LIVE_RUN_CEILING_MAX,
  ),
  OURO_LIVE_RUN_WALL_CLOCK_MINUTES: boundedWhole(
    MIN_LIVE_RUN_WALL_CLOCK_MINUTES,
    DEFAULT_LIVE_RUN_WALL_CLOCK_MINUTES,
    MAX_LIVE_RUN_WALL_CLOCK_MINUTES,
    "minutes",
  ),
  OURO_LIVE_RUN_NO_PROGRESS_MINUTES: boundedWhole(
    MIN_LIVE_RUN_NO_PROGRESS_MINUTES,
    DEFAULT_LIVE_RUN_NO_PROGRESS_MINUTES,
    MAX_LIVE_RUN_NO_PROGRESS_MINUTES,
    "minutes",
  ),
  OURO_RUN_SUPERVISOR_TICK_SECONDS: boundedWhole(
    MIN_RUN_SUPERVISOR_TICK_SECONDS,
    DEFAULT_RUN_SUPERVISOR_TICK_SECONDS,
    MAX_RUN_SUPERVISOR_TICK_SECONDS,
    "seconds",
  ),
  OURO_RUN_HEARTBEAT_STALE_SECONDS: boundedWhole(
    MIN_RUN_HEARTBEAT_STALE_SECONDS,
    DEFAULT_RUN_HEARTBEAT_STALE_SECONDS,
    MAX_RUN_HEARTBEAT_STALE_SECONDS,
    "seconds",
  ),
  OURO_MANAGED_KEY_TRIAL_CENTS: z
    .string()
    .regex(/^\d+$/, `expected between 1 and ${MAX_MANAGED_KEY_TRIAL_CENTS} cents`)
    .transform(Number)
    .refine(
      (value) => value >= 1 && value <= MAX_MANAGED_KEY_TRIAL_CENTS,
      `expected between 1 and ${MAX_MANAGED_KEY_TRIAL_CENTS} cents`,
    )
    .optional(),
  OURO_HOSTED_RUNNER_POOL: capabilityFlag(),

  // Where this deployment keeps its data (BQ.4, #483). Optional: unset, the workspace card says
  // `self-hosted` — a deployment is never told it lives in a region nobody named.
  OURO_DATA_REGION: z
    .string()
    .regex(DATA_REGION_PATTERN, "expected a region label without spaces, such as eu-central-1")
    .optional(),

  // The application administrators (account approval). Optional: unset is an empty list, and
  // then nobody may approve a held account. Comma-separated like OURO_CORS_ORIGINS, with the
  // same tolerance for blank entries; every entry must be a bare address, compared
  // case-insensitively.
  OURO_APP_ADMIN_EMAILS: z
    .string()
    .optional()
    .transform((value) => parseAppAdminEmails(value))
    .refine(
      (emails) => emails.every((email) => MAIL_ADDRESS.test(email)),
      "expected a comma-separated list of bare email addresses, such as ken@acme.dev,maya@acme.dev",
    ),

  // Where this deployment's local model providers are (#224, decision P3) — `kind=url`
  // pairs, comma-separated. Optional, and its default is *no local providers*: an
  // installation that runs none is the normal one, and a default address would be this
  // service guessing that something is listening on a port nobody mentioned.
  //
  // Validated into the map the application consumes rather than into a string, so the
  // parsing happens once at boot and a malformed pair is a named variable in the boot
  // failure rather than a `404` on a lease six hours later.
  OURO_LOCAL_PROVIDER_URLS: z
    .string()
    .default("")
    .refine((value) => providerProblem(providerEntries(value)) === undefined, {
      // A function rather than a sentence, because the useful message names the pair that
      // is wrong — and which pair that is cannot be known when the schema is built.
      error: (issue) => providerProblem(providerEntries(String(issue.input))),
    })
    .transform(
      (value) =>
        Object.fromEntries(providerEntries(value).map(({ kind, url }) => [kind, url])) as Partial<
          Record<LocalProviderKind, string>
        >,
    ),
});

/**
 * The shape, plus the one rule that is about two variables at once.
 *
 * A separate constant rather than a `.refine()` written onto the object literal above, for a
 * reason that is about diffs rather than about zod: chaining onto that literal re-indents
 * every one of its three hundred lines, so the change that added this rule would have read
 * as a rewrite of the whole schema.
 *
 * The rule is about **identity**, not about a value. AP.1's `simulated` watermark follows
 * the principal, and a principal on the internal channel *is* the secret it presents — so
 * two principals holding one secret are one principal, and a deployment that set both
 * variables to the same string would be one where every simulated run is indistinguishable
 * from a real one while appearing to be configured for both. Refused at boot, where it is
 * visible, rather than at the first run that quietly wears the wrong watermark.
 *
 * `undefined !== <secret>` holds, so a deployment that sets no simulator secret passes this
 * without a special case.
 */
const environmentSchema = environmentShape
  .refine((values) => values.OURO_RUN_SIMULATOR_SECRET !== values.OURO_ENGINE_SHARED_SECRET, {
    path: [VARIABLES.runSimulatorSecret],
    error:
      "expected a different value from OURO_ENGINE_SHARED_SECRET — two principals cannot " +
      "share one secret",
  })
  .superRefine((values, context) => {
    // The run simulator is a test tool (DJ.4, #1317): a production deployment holding its secret
    // would let anything with that secret open runs nothing real did. Refused at boot unless the
    // deployment says, in a second variable, that it means it.
    if (
      values.NODE_ENV === "production" &&
      values.OURO_RUN_SIMULATOR_SECRET !== undefined &&
      !values.OURO_RUN_SIMULATOR_IN_PRODUCTION
    ) {
      context.addIssue({
        code: "custom",
        path: [VARIABLES.runSimulatorSecret],
        message:
          "is set on a production deployment — the run simulator is a test tool, so unset it, " +
          "or set OURO_RUN_SIMULATOR_IN_PRODUCTION=true to run it here on purpose",
      });
    }
  })
  .superRefine((values, context) => {
    // A Slack app (#535) is its client id, client secret and signing secret together: a
    // deployment with two of the three would install and then refuse every request Slack sends.
    const slackApp = [
      VARIABLES.slackClientId,
      VARIABLES.slackClientSecret,
      VARIABLES.slackSigningSecret,
    ] as const;
    if (slackApp.some((name) => values[name] !== undefined)) {
      for (const name of slackApp) {
        if (values[name] === undefined) {
          context.addIssue({
            code: "custom",
            path: [name],
            message: "is required when any of the Slack app's settings is set",
          });
        }
      }
    }
    // Socket Mode is a development transport: it needs the app-level token, and production
    // is served over the signed HTTPS endpoints only.
    if (values.OURO_SLACK_SOCKET_MODE) {
      if (values.OURO_SLACK_APP_TOKEN === undefined) {
        context.addIssue({
          code: "custom",
          path: [VARIABLES.slackAppToken],
          message: "is required when OURO_SLACK_SOCKET_MODE is true",
        });
      }
      if (values.NODE_ENV === "production") {
        context.addIssue({
          code: "custom",
          path: [VARIABLES.slackSocketMode],
          message: "Socket Mode is for development — production uses the HTTPS endpoints",
        });
      }
    }
  })
  .superRefine((values, context) => {
    // The S3 driver (#330) needs all four of its settings; a store that boots and then fails its
    // first upload would be a build whose results are lost for a configuration mistake.
    if (values.OURO_ARTIFACT_STORE === "s3") {
      for (const name of [
        VARIABLES.artifactS3Endpoint,
        VARIABLES.artifactS3Bucket,
        VARIABLES.artifactS3AccessKeyId,
        VARIABLES.artifactS3SecretAccessKey,
      ] as const) {
        if (values[name] === undefined) {
          context.addIssue({
            code: "custom",
            path: [name],
            message: "is required when OURO_ARTIFACT_STORE is s3",
          });
        }
      }
    }

    // One file larger than a whole job could never be uploaded whole.
    if (values.OURO_ARTIFACT_MAX_FILE_BYTES > values.OURO_ARTIFACT_MAX_JOB_BYTES) {
      context.addIssue({
        code: "custom",
        path: [VARIABLES.artifactMaxJobBytes],
        message: "expected at least OURO_ARTIFACT_MAX_FILE_BYTES",
      });
    }

    // A trial credit on a pool the deployment does not declare is a promise nothing backs
    // (#388): refused here rather than silently dropped, so the operator who wrote it hears.
    if (values.OURO_MANAGED_KEY_TRIAL_CENTS !== undefined && !values.OURO_MANAGED_KEY_POOL) {
      context.addIssue({
        code: "custom",
        path: [VARIABLES.managedKeyTrialCents],
        message: "is only meaningful when OURO_MANAGED_KEY_POOL is true",
      });
    }

    // A mail server with no sender would boot and then fail its first send (#440); a sender
    // with no server is a setting somebody believes is doing something.
    if (values.OURO_SMTP_URL !== undefined && values.OURO_MAIL_FROM === undefined) {
      context.addIssue({
        code: "custom",
        path: [VARIABLES.mailFrom],
        message: "is required when OURO_SMTP_URL is set",
      });
    }

    if (values.OURO_MAIL_FROM !== undefined && values.OURO_SMTP_URL === undefined) {
      context.addIssue({
        code: "custom",
        path: [VARIABLES.mailFrom],
        message: "is only meaningful when OURO_SMTP_URL is set",
      });
    }
  });

/**
 * Drop the variables that are set but empty, so they read as unset.
 *
 * `BETTER_AUTH_SECRET=` in an env file is an unfilled line rather than a deliberate
 * empty string, and "is required" is a better answer to it than "expected at least 16
 * characters". A value that is only whitespace is treated the same way; one that has
 * whitespace *around* something is left alone, so a padded value is still rejected rather
 * than silently trimmed into working.
 *
 * @param env - Environment to read, normally `process.env`.
 * @returns The same variables, minus every blank one.
 */
function withoutBlanks(env: NodeJS.ProcessEnv): Record<string, string> {
  const present: Record<string, string> = {};

  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && value.trim() !== "") {
      present[name] = value;
    }
  }

  return present;
}

/**
 * Render a validation failure as advice about environment variables.
 *
 * zod reports the key it was parsing, and every key in {@link environmentSchema} is an
 * environment variable's own name — so this is a list of the variables to go and fix,
 * which is the only thing an operator reading a failed boot wants. Values are never
 * echoed; see this file's header.
 *
 * @param error - The failure {@link environmentSchema} reported.
 * @returns A multi-line message: a summary, then one `VARIABLE: reason` line per problem.
 */
function describeFailure(error: z.ZodError): string {
  const problems = error.issues.map((issue) => {
    // Every issue an object schema reports is keyed by the property it was parsing, so
    // the fallback is unreachable today and nothing covers it. It is here because the
    // alternative — printing `undefined: expected …` — would turn a schema change into a
    // boot failure that names nothing, which is the one thing this message must not do.
    const variable = issue.path[0];
    return `  ${typeof variable === "string" ? variable : "(unknown variable)"}: ${issue.message}`;
  });

  const noun = problems.length === 1 ? "problem" : "problems";
  return [`ouroboros-rest: invalid configuration (${problems.length} ${noun})`, ...problems].join(
    "\n",
  );
}

/**
 * Read and validate the environment.
 *
 * @param env - Environment to read, normally `process.env`. Passed in rather than reached
 *   for so a test can exercise a value without mutating the process, and so the one place
 *   that touches `process.env` is the process entry point.
 * @returns The frozen {@link Configuration}. Frozen because configuration is read once:
 *   nothing that receives it can reconfigure the service after it has started.
 * @throws {ConfigurationError} If any variable is missing or malformed. The message names
 *   every offending variable and the reason, one per line.
 */
export function loadConfiguration(env: NodeJS.ProcessEnv): Configuration {
  const result = environmentSchema.safeParse(withoutBlanks(env));
  if (!result.success) {
    throw new ConfigurationError(describeFailure(result.error));
  }

  const values = result.data;
  return Object.freeze({
    port: values.PORT,
    nodeEnv: values.NODE_ENV,
    databaseUrl: values.OURO_DATABASE_URL,
    restUrl: values.OURO_REST_URL,
    uiUrl: values.OURO_UI_URL,
    engineUrl: values.OURO_ENGINE_URL,
    engineSharedSecret: values.OURO_ENGINE_SHARED_SECRET,
    runSimulatorSecret: values.OURO_RUN_SIMULATOR_SECRET,
    runSimulatorInProduction: values.OURO_RUN_SIMULATOR_IN_PRODUCTION,
    betterAuthSecret: values.BETTER_AUTH_SECRET,
    betterAuthUrl: values.BETTER_AUTH_URL,
    githubClientId: values.OURO_GITHUB_CLIENT_ID,
    githubClientSecret: values.OURO_GITHUB_CLIENT_SECRET,
    githubApiBaseUrl: values.OURO_GITHUB_API_BASE_URL,
    githubCloneBaseUrl: values.OURO_GITHUB_CLONE_BASE_URL,
    vaultMasterKey: values.OURO_VAULT_MASTER_KEY,
    corsOrigins: Object.freeze(values.OURO_CORS_ORIGINS),
    dashboardPollSeconds: values.OURO_DASHBOARD_POLL_SECONDS,
    listenHostOverride: values.OURO_LISTEN_HOST,
    farmClientCertHeader: values.OURO_FARM_CLIENT_CERT_HEADER,
    farmMinAgentVersion: values.OURO_FARM_MIN_AGENT_VERSION,
    farmPublicUrl: values.OURO_FARM_PUBLIC_URL,
    farmReleasesDir: values.OURO_FARM_RELEASES_DIR,
    farmLogBudgetBytes: values.OURO_FARM_LOG_BUDGET_BYTES,
    artifactStore: values.OURO_ARTIFACT_STORE,
    artifactDir: values.OURO_ARTIFACT_DIR,
    artifactS3Endpoint: values.OURO_ARTIFACT_S3_ENDPOINT,
    artifactS3Bucket: values.OURO_ARTIFACT_S3_BUCKET,
    artifactS3Region: values.OURO_ARTIFACT_S3_REGION,
    artifactS3AccessKeyId: values.OURO_ARTIFACT_S3_ACCESS_KEY_ID,
    artifactS3SecretAccessKey: values.OURO_ARTIFACT_S3_SECRET_ACCESS_KEY,
    artifactQuotaBytes: values.OURO_ARTIFACT_QUOTA_BYTES,
    artifactMaxFileBytes: values.OURO_ARTIFACT_MAX_FILE_BYTES,
    artifactMaxJobBytes: values.OURO_ARTIFACT_MAX_JOB_BYTES,
    artifactRetentionDays: values.OURO_ARTIFACT_RETENTION_DAYS,
    providerHealthIntervalSeconds: values.OURO_PROVIDER_HEALTH_INTERVAL_SECONDS,
    providerHealthKeyCheckSeconds: values.OURO_PROVIDER_HEALTH_KEY_CHECK_SECONDS,
    backlogSyncIntervalSeconds: values.OURO_BACKLOG_SYNC_INTERVAL_SECONDS,
    estimationConcurrency: values.OURO_ESTIMATION_CONCURRENCY,
    estimationConfidenceFloor: values.OURO_ESTIMATION_CONFIDENCE_FLOOR,
    estimationStaleSeconds: values.OURO_ESTIMATION_STALE_SECONDS,
    estimationSweepIntervalSeconds: values.OURO_ESTIMATION_SWEEP_INTERVAL_SECONDS,
    runControlTtlSeconds: values.OURO_RUN_CONTROL_TTL_SECONDS,
    runSteerTtlSeconds: values.OURO_RUN_STEER_TTL_SECONDS,
    runControlSweepSeconds: values.OURO_RUN_CONTROL_SWEEP_SECONDS,
    lifecyclePurgeSweepSeconds: values.OURO_LIFECYCLE_PURGE_SWEEP_SECONDS,
    webhookDispatchSeconds: values.OURO_WEBHOOK_DISPATCH_SECONDS,
    webhookMaxAttempts: values.OURO_WEBHOOK_MAX_ATTEMPTS,
    webhookInternalAllowlist: values.OURO_WEBHOOK_INTERNAL_ALLOWLIST,
    slackClientId: values.OURO_SLACK_CLIENT_ID,
    slackClientSecret: values.OURO_SLACK_CLIENT_SECRET,
    slackSigningSecret: values.OURO_SLACK_SIGNING_SECRET,
    slackSocketMode: values.OURO_SLACK_SOCKET_MODE,
    slackAppToken: values.OURO_SLACK_APP_TOKEN,
    slackApiBaseUrl: values.OURO_SLACK_API_BASE_URL,
    researchSearxngUrl: values.OURO_RESEARCH_SEARXNG_URL,
    researchFetchTimeoutMs: values.OURO_RESEARCH_FETCH_TIMEOUT_MS,
    researchFetchMaxBytes: values.OURO_RESEARCH_FETCH_MAX_BYTES,
    researchFetchMaxRedirects: values.OURO_RESEARCH_FETCH_MAX_REDIRECTS,
    researchHostIntervalMs: values.OURO_RESEARCH_HOST_INTERVAL_MS,
    researchFetchInternalAllowlist: values.OURO_RESEARCH_FETCH_INTERNAL_ALLOWLIST,
    researchWatchTickMs: values.OURO_RESEARCH_WATCH_TICK_MS,
    researchWatchBatch: values.OURO_RESEARCH_WATCH_BATCH,
    researchCodeTimeoutMs: values.OURO_RESEARCH_CODE_TIMEOUT_MS,
    researchBisectTickMs: values.OURO_RESEARCH_BISECT_TICK_MS,
    researchInvestigationTickMs: values.OURO_RESEARCH_INVESTIGATION_TICK_MS,
    researchRegressionTickMs: values.OURO_RESEARCH_REGRESSION_TICK_MS,
    researchRoadmapTickMs: values.OURO_RESEARCH_ROADMAP_TICK_MS,
    backlogStaleDays: values.OURO_BACKLOG_STALE_DAYS,
    reestimationHourUtc: values.OURO_REESTIMATION_HOUR_UTC,
    reestimationJitterMinutes: values.OURO_REESTIMATION_JITTER_MINUTES,
    reestimationBatch: values.OURO_REESTIMATION_BATCH,
    flakeRescoreHourUtc: values.OURO_FLAKE_RESCORE_HOUR_UTC,
    flakeRescoreCap: values.OURO_FLAKE_RESCORE_CAP,
    factSweepHourUtc: values.OURO_FACT_SWEEP_HOUR_UTC,
    repoMapHourUtc: values.OURO_REPO_MAP_HOUR_UTC,
    insightsRollupIntervalSeconds: values.OURO_INSIGHTS_ROLLUP_INTERVAL_SECONDS,
    insightsRollupConsolidateDays: values.OURO_INSIGHTS_ROLLUP_CONSOLIDATE_DAYS,
    insightsRollupBackfillDays: values.OURO_INSIGHTS_ROLLUP_BACKFILL_DAYS,
    insightsRollupDaysPerTick: values.OURO_INSIGHTS_ROLLUP_DAYS_PER_TICK,
    insightsDigestIntervalSeconds: values.OURO_INSIGHTS_DIGEST_INTERVAL_SECONDS,
    smtpUrl: values.OURO_SMTP_URL,
    mailFrom: values.OURO_MAIL_FROM,
    localProviderUrls: Object.freeze(values.OURO_LOCAL_PROVIDER_URLS),
    onboardingUnlockThreshold: values.OURO_ONBOARDING_UNLOCK_THRESHOLD,
    managedKeyPool: values.OURO_MANAGED_KEY_POOL,
    liveExecutionEnabled: values.OURO_LIVE_EXECUTION_ENABLED,
    stackRelease: values.OURO_VERSION,
    restReplicas: values.OURO_REST_REPLICAS,
    queueClaimLeaseSeconds: values.OURO_QUEUE_CLAIM_LEASE_SECONDS,
    liveRunCeilingMax: values.OURO_LIVE_RUN_CEILING_MAX,
    liveRunWallClockMinutes: values.OURO_LIVE_RUN_WALL_CLOCK_MINUTES,
    liveRunNoProgressMinutes: values.OURO_LIVE_RUN_NO_PROGRESS_MINUTES,
    runSupervisorTickSeconds: values.OURO_RUN_SUPERVISOR_TICK_SECONDS,
    runHeartbeatStaleSeconds: values.OURO_RUN_HEARTBEAT_STALE_SECONDS,
    managedKeyTrialCents: values.OURO_MANAGED_KEY_TRIAL_CENTS,
    hostedRunnerPool: values.OURO_HOSTED_RUNNER_POOL,
    dataRegion: values.OURO_DATA_REGION,
    appAdminEmails: Object.freeze(values.OURO_APP_ADMIN_EMAILS),
  });
}

/**
 * Decide which interface to bind.
 *
 * Development binds the loopback interface only. A service that answers on every
 * interface of a developer's machine is reachable from whatever network that machine is
 * on, and this one holds session cookies and a database connection long before it holds
 * an authorization rule. In production the platform is what decides who can reach the
 * container, and a process bound to loopback inside one is a process nothing can route
 * to — so there, every interface is the only workable answer.
 *
 * `OURO_LISTEN_HOST` overrides the derivation when set — see
 * {@link Configuration.listenHostOverride} for the one stack that sets it and why. It
 * moves the interface and nothing else: the development sign-in still turns on `NODE_ENV`
 * alone (`src/auth/password.provider.ts`).
 *
 * @param configuration - The validated environment name and, when set, the override.
 * @returns The override when present; otherwise {@link ALL_INTERFACES_HOST} in
 *   production and {@link LOOPBACK_HOST} anywhere else.
 */
export function listenHost(
  configuration: Pick<Configuration, "nodeEnv" | "listenHostOverride">,
): string {
  return (
    configuration.listenHostOverride ??
    (configuration.nodeEnv === "production" ? ALL_INTERFACES_HOST : LOOPBACK_HOST)
  );
}
