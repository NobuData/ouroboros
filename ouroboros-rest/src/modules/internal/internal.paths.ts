/**
 * Where the engine-facing surface answers — written once, because five things agree about
 * it.
 *
 * The two controllers declare these routes, `src/application.ts` excludes them from the
 * global `/api` prefix, `openapi.internal.yaml` describes them, `route.table.fixture.ts`
 * recognises them, and `ouroboros-engine`'s client stub calls them. A path that moved in one
 * of those places and not the others is a worker that cannot reach the control plane, so
 * there is one definition and everything reads it — exactly as `health.paths.ts` does for
 * the probes and as the engine hands its own `HEALTH_PATH` to the middleware that exempts
 * it.
 *
 * **They sit at the origin root, outside `/api/v1`, and that is the load-bearing decision
 * here.** `/api` is the browser's boundary: it is CORS-configured, session-authenticated,
 * tenant-resolved and published in the document `ouroboros-ui` generates a client from.
 * These paths are none of those things. They answer to one caller inside the network,
 * authenticated by a shared secret, and putting them under the same prefix would mean the
 * generated browser client had methods for them — which is `docs/ARCHITECTURE.md` § 8's
 * first invariant written as a hole rather than as a boundary.
 *
 * They are unversioned for the reason the probes are: their only caller is deployed
 * alongside this service and upgraded with it, so the version that would appear in the path
 * is one nobody could ever be on a different side of. When that stops being true the
 * contract changes shape, not the URL — see `openapi.internal.yaml`'s own note on
 * compatibility.
 */

/** Path segment every internal route sits under. */
export const INTERNAL_PATH = "internal";

/** Controller path of the credential surface, below the origin root. */
export const CREDENTIALS_PATH = `${INTERNAL_PATH}/credentials`;

/** Controller path of the invocation surface, below the origin root. */
export const LLM_PATH = `${INTERNAL_PATH}/llm`;

/** Route segment of the scoped lease, relative to {@link CREDENTIALS_PATH}. */
export const LEASE_ROUTE = "lease";

/** Route segment of the proxied invocation, relative to {@link LLM_PATH}. */
export const INVOKE_ROUTE = "invoke";

/**
 * Controller path of the run ingestion surface, below the origin root.
 *
 * AP.1 ([#303](https://github.com/NobuData/ouroboros/issues/303)), decision **R2**: one
 * contract every executor reports through — the simulated driver (AP.5) today and real
 * execution (AR.1) tomorrow. Six routes rather than two, and the reason they are here rather
 * than under `/api/v1/runs` is the reason the lease is: their caller is a worker inside the
 * network holding a shared secret, not a browser holding a session, and a generated browser
 * client with methods for *opening a run* would be `docs/ARCHITECTURE.md` § 8's first
 * invariant written as a hole.
 */
export const RUNS_PATH = `${INTERNAL_PATH}/runs`;

/**
 * Controller path of the queue the engine consumes, below the origin root (#91, J.3 narrowed).
 *
 * The engine claims a workspace's head item here and then opens the run through
 * {@link RUNS_PATH} with the item's lease — two calls, so a worker that dies between them
 * loses nothing: the lease runs out and the item is claimable again.
 */
export const QUEUE_PATH = `${INTERNAL_PATH}/queue`;

/** Route segment of a claim, relative to {@link QUEUE_PATH}: `/internal/queue/claim`. */
export const QUEUE_CLAIM_ROUTE = "claim";

/** Route segment of a run's stage transitions, relative to {@link RUNS_PATH}. */
export const STAGE_TRANSITIONS_ROUTE = ":id/stage-transitions";

/** Route segment of a run's transcript appends, relative to {@link RUNS_PATH}. */
export const EVENTS_ROUTE = ":id/events";

/** Route segment of a run's change-set report, relative to {@link RUNS_PATH}. */
export const FILES_ROUTE = ":id/files";

/** Route segment of a run's commit reports, relative to {@link RUNS_PATH}. */
export const COMMITS_ROUTE = ":id/commits";

/** Route segment of a run's resource reports, relative to {@link RUNS_PATH}. */
export const RESOURCES_ROUTE = ":id/resources";

/**
 * Route segment of a run's control fetch, relative to {@link RUNS_PATH}.
 *
 * AP.4 ([#306](https://github.com/NobuData/ouroboros/issues/306)), decision **R6**: the executor
 * claims what is pending for its run, and the claim is what moves a control to `delivered`.
 * A `POST` because fetching *is* the delivery — a `GET` that changed state would be a read a
 * proxy could replay.
 */
export const CONTROLS_FETCH_ROUTE = ":id/controls/fetch";

/** Route segment of one control's acknowledgment, relative to {@link RUNS_PATH} (AP.4). */
export const CONTROL_ACK_ROUTE = ":id/controls/:controlId/ack";

/**
 * Route segment of starting a run's execution, relative to {@link RUNS_PATH} (#160, ADR
 * decision A): the engine takes a new epoch and the run's execution context.
 */
export const RUN_START_ROUTE = ":id/start";

/** Route segment of an executing run's heartbeat, relative to {@link RUNS_PATH} (#160). */
export const RUN_HEARTBEAT_ROUTE = ":id/heartbeat";

/** Route segment of an executing run's checkpoint, relative to {@link RUNS_PATH} (#160). */
export const RUN_CHECKPOINT_ROUTE = ":id/checkpoint";

/** Route segment of finishing an executing run, relative to {@link RUNS_PATH} (#160). */
export const RUN_FINISH_ROUTE = ":id/finish";

/**
 * Route segment of asking to push an executing run's branch, relative to {@link RUNS_PATH}
 * (DI.2, #1310): the refusals, then the refspec and the one-call credential.
 */
export const RUN_PUSH_ROUTE = ":id/push";

/** Route segment of reporting how a granted push ended, relative to {@link RUNS_PATH} (#1310). */
export const RUN_PUSH_RESULT_ROUTE = ":id/push/result";

/**
 * Route segment of submitting an executing run's build stage to the farm, relative to
 * {@link RUNS_PATH} (AJ.3, #265).
 */
export const RUN_BUILDS_ROUTE = ":id/builds";

/** Route segment of reading one of a run's builds, relative to {@link RUNS_PATH} (#265). */
export const RUN_BUILD_ROUTE = ":id/builds/:jobId";

/** Route segment of cancelling one of a run's builds, relative to {@link RUNS_PATH} (#265). */
export const RUN_BUILD_CANCEL_ROUTE = ":id/builds/:jobId/cancel";

/**
 * Route segment of opening a run's draft pull request, relative to {@link RUNS_PATH} (DI.3,
 * #1311): the refusals, then the PR — always a draft — linked to the run.
 */
export const RUN_PULL_REQUEST_ROUTE = ":id/pull-request";

/**
 * Publishing a review run's findings on the pull request the run is about (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)): one comment-only review and one
 * summary comment, or nothing under dry-run.
 */
export const RUN_REVIEW_ROUTE = ":id/review";

/**
 * Collecting what was written on the pull request a run is about (FQ.3,
 * [#2116](https://github.com/NobuData/ouroboros/issues/2116)): its description, review comments
 * and conversation as one numbered list, each item with its author's trust. A read of the host.
 */
export const RUN_FEEDBACK_ROUTE = ":id/feedback";

/**
 * Reporting a fix run's outcome per item (FQ.3,
 * [#2116](https://github.com/NobuData/ouroboros/issues/2116)): one comment on the pull request,
 * edited in place — or nothing under dry-run — and the mirror brought up to the pushed head.
 */
export const RUN_FIX_REPORT_ROUTE = ":id/fix-report";

/** The lease, as the engine calls it: `/internal/credentials/lease`. */
export const INTERNAL_LEASE_PATH = `/${CREDENTIALS_PATH}/${LEASE_ROUTE}`;

/** The proxy, as the engine will call it: `/internal/llm/invoke`. */
export const INTERNAL_INVOKE_PATH = `/${LLM_PATH}/${INVOKE_ROUTE}`;

/** Claiming the head of a workspace's queue, as the engine calls it: `/internal/queue/claim`. */
export const INTERNAL_QUEUE_CLAIM_PATH = `/${QUEUE_PATH}/${QUEUE_CLAIM_ROUTE}`;

/** Opening a run, as an executor calls it: `/internal/runs`. */
export const INTERNAL_RUNS_PATH = `/${RUNS_PATH}`;

/** One run's stage transitions: `/internal/runs/:id/stage-transitions`. */
export const INTERNAL_RUN_STAGE_TRANSITIONS_PATH = `/${RUNS_PATH}/${STAGE_TRANSITIONS_ROUTE}`;

/** One run's transcript: `/internal/runs/:id/events`. */
export const INTERNAL_RUN_EVENTS_PATH = `/${RUNS_PATH}/${EVENTS_ROUTE}`;

/** One run's change-set: `/internal/runs/:id/files`. */
export const INTERNAL_RUN_FILES_PATH = `/${RUNS_PATH}/${FILES_ROUTE}`;

/** One run's commits: `/internal/runs/:id/commits`. */
export const INTERNAL_RUN_COMMITS_PATH = `/${RUNS_PATH}/${COMMITS_ROUTE}`;

/** One run's resource reports: `/internal/runs/:id/resources`. */
export const INTERNAL_RUN_RESOURCES_PATH = `/${RUNS_PATH}/${RESOURCES_ROUTE}`;

/** One run's pending controls, claimed: `/internal/runs/:id/controls/fetch`. */
export const INTERNAL_RUN_CONTROLS_FETCH_PATH = `/${RUNS_PATH}/${CONTROLS_FETCH_ROUTE}`;

/** One control's acknowledgment: `/internal/runs/:id/controls/:controlId/ack`. */
export const INTERNAL_RUN_CONTROL_ACK_PATH = `/${RUNS_PATH}/${CONTROL_ACK_ROUTE}`;

/** Starting a run's execution: `/internal/runs/:id/start` (#160). */
export const INTERNAL_RUN_START_PATH = `/${RUNS_PATH}/${RUN_START_ROUTE}`;

/** An executing run's heartbeat: `/internal/runs/:id/heartbeat` (#160). */
export const INTERNAL_RUN_HEARTBEAT_PATH = `/${RUNS_PATH}/${RUN_HEARTBEAT_ROUTE}`;

/** An executing run's checkpoint: `/internal/runs/:id/checkpoint` (#160). */
export const INTERNAL_RUN_CHECKPOINT_PATH = `/${RUNS_PATH}/${RUN_CHECKPOINT_ROUTE}`;

/** Finishing an executing run: `/internal/runs/:id/finish` (#160). */
export const INTERNAL_RUN_FINISH_PATH = `/${RUNS_PATH}/${RUN_FINISH_ROUTE}`;

/** Asking to push one run's branch: `/internal/runs/:id/push` (#1310). */
export const INTERNAL_RUN_PUSH_PATH = `/${RUNS_PATH}/${RUN_PUSH_ROUTE}`;

/** Reporting how that push ended: `/internal/runs/:id/push/result` (#1310). */
export const INTERNAL_RUN_PUSH_RESULT_PATH = `/${RUNS_PATH}/${RUN_PUSH_RESULT_ROUTE}`;

/** Submitting one run's build stage: `/internal/runs/:id/builds` (#265). */
export const INTERNAL_RUN_BUILDS_PATH = `/${RUNS_PATH}/${RUN_BUILDS_ROUTE}`;

/** Reading one of a run's builds: `/internal/runs/:id/builds/:jobId` (#265). */
export const INTERNAL_RUN_BUILD_PATH = `/${RUNS_PATH}/${RUN_BUILD_ROUTE}`;

/** Cancelling one of a run's builds: `/internal/runs/:id/builds/:jobId/cancel` (#265). */
export const INTERNAL_RUN_BUILD_CANCEL_PATH = `/${RUNS_PATH}/${RUN_BUILD_CANCEL_ROUTE}`;

/** Opening one run's draft pull request: `/internal/runs/:id/pull-request` (#1311). */
export const INTERNAL_RUN_PULL_REQUEST_PATH = `/${RUNS_PATH}/${RUN_PULL_REQUEST_ROUTE}`;

/** Publishing one review run's findings: `/internal/runs/:id/review` (#2115). */
export const INTERNAL_RUN_REVIEW_PATH = `/${RUNS_PATH}/${RUN_REVIEW_ROUTE}`;

/** Collecting a pull request's feedback for a run: `/internal/runs/:id/feedback` (#2116). */
export const INTERNAL_RUN_FEEDBACK_PATH = `/${RUNS_PATH}/${RUN_FEEDBACK_ROUTE}`;

/** Reporting a fix run's outcome per item: `/internal/runs/:id/fix-report` (#2116). */
export const INTERNAL_RUN_FIX_REPORT_PATH = `/${RUNS_PATH}/${RUN_FIX_REPORT_ROUTE}`;

/**
 * The research tool surface's controller path (CL.1,
 * [#614](https://github.com/NobuData/ouroboros/issues/614)): the engine's investigation loop
 * reaches every research tool here, so adapters and their credentials stay in the control plane.
 */
export const RESEARCH_TOOLS_PATH = `${INTERNAL_PATH}/research/tools`;

/** Route segment of one tool operation, relative to {@link RESEARCH_TOOLS_PATH}. */
export const RESEARCH_TOOL_OPERATION_ROUTE = ":slug/:op";

/** One tool operation: `/internal/research/tools/:slug/:op`. */
export const INTERNAL_RESEARCH_TOOL_PATH = `/${RESEARCH_TOOLS_PATH}/${RESEARCH_TOOL_OPERATION_ROUTE}`;

/**
 * The investigation loop's controller path (CM.1,
 * [#620](https://github.com/NobuData/ouroboros/issues/620)): where the engine's loop claims a
 * run, saves its checkpoints, delivers the brief and reports a designed end. Everything durable
 * about an investigation stays in the control plane, so a restarted worker loses nothing.
 */
export const RESEARCH_INVESTIGATIONS_PATH = `${INTERNAL_PATH}/research/investigations`;

/** Route segment of claiming or resuming a run, relative to {@link RESEARCH_INVESTIGATIONS_PATH}. */
export const INVESTIGATION_START_ROUTE = ":id/start";

/** Route segment of a checkpoint write, relative to {@link RESEARCH_INVESTIGATIONS_PATH}. */
export const INVESTIGATION_CHECKPOINT_ROUTE = ":id/checkpoint";

/** Route segment of the brief's delivery, relative to {@link RESEARCH_INVESTIGATIONS_PATH}. */
export const INVESTIGATION_BRIEF_ROUTE = ":id/brief";

/** Route segment of a failed or cancelled end, relative to {@link RESEARCH_INVESTIGATIONS_PATH}. */
export const INVESTIGATION_FINISH_ROUTE = ":id/finish";

/** Claim or resume a run: `/internal/research/investigations/:id/start`. */
export const INTERNAL_INVESTIGATION_START_PATH = `/${RESEARCH_INVESTIGATIONS_PATH}/${INVESTIGATION_START_ROUTE}`;

/** Save a checkpoint: `/internal/research/investigations/:id/checkpoint`. */
export const INTERNAL_INVESTIGATION_CHECKPOINT_PATH = `/${RESEARCH_INVESTIGATIONS_PATH}/${INVESTIGATION_CHECKPOINT_ROUTE}`;

/** Deliver the brief: `/internal/research/investigations/:id/brief`. */
export const INTERNAL_INVESTIGATION_BRIEF_PATH = `/${RESEARCH_INVESTIGATIONS_PATH}/${INVESTIGATION_BRIEF_ROUTE}`;

/** End without a brief: `/internal/research/investigations/:id/finish`. */
export const INTERNAL_INVESTIGATION_FINISH_PATH = `/${RESEARCH_INVESTIGATIONS_PATH}/${INVESTIGATION_FINISH_ROUTE}`;

/**
 * The dry-run controller path (CD.3, [#561](https://github.com/NobuData/ouroboros/issues/561)):
 * where the engine's dry-run harness asks the control plane about a dry run. The workspace is
 * the dry run's, never the caller's.
 */
export const DRY_RUNS_PATH = `${INTERNAL_PATH}/dry-runs`;

/** Route segment of a replay estimate, relative to {@link DRY_RUNS_PATH}. */
export const DRY_RUN_REPLAY_ESTIMATES_ROUTE = ":id/replay-estimates";

/** Estimate an infra stage from history: `/internal/dry-runs/:id/replay-estimates`. */
export const INTERNAL_DRY_RUN_REPLAY_ESTIMATES_PATH = `/${DRY_RUNS_PATH}/${DRY_RUN_REPLAY_ESTIMATES_ROUTE}`;

/**
 * The regression watch's controller path (CM.4,
 * [#623](https://github.com/NobuData/ouroboros/issues/623)): where a release is announced, so
 * its baselines are captured without a person asking. Nothing in the product notices a tag by
 * itself; a CI step — or a webhook receiver, when there is one — calls this.
 */
export const REGRESSION_WATCH_PATH = `${INTERNAL_PATH}/research/regression-watch`;

/** Route segment of a release announcement, relative to {@link REGRESSION_WATCH_PATH}. */
export const REGRESSION_WATCH_RELEASES_ROUTE = "releases";

/** Announce a release: `/internal/research/regression-watch/releases`. */
export const INTERNAL_REGRESSION_WATCH_RELEASES_PATH = `/${REGRESSION_WATCH_PATH}/${REGRESSION_WATCH_RELEASES_ROUTE}`;

/** Base path of the harness facade and its credentials (DH.2, #1303). */
export const HARNESS_PATH = `${INTERNAL_PATH}/harness`;

/** Base path of the run-scoped credentials, relative to the router root. */
export const HARNESS_CREDENTIALS_PATH = `${HARNESS_PATH}/credentials`;

/** Route segment of one credential, relative to {@link HARNESS_CREDENTIALS_PATH}. */
export const HARNESS_CREDENTIAL_ROUTE = ":id";

/** Route segment of a credential's session-end reconciliation. */
export const HARNESS_RECONCILE_ROUTE = ":id/reconcile";

/**
 * Base path of the Anthropic Messages-format facade — what a harness's `ANTHROPIC_BASE_URL`
 * names, so the SDK's own `/v1/messages` lands under it.
 */
export const HARNESS_ANTHROPIC_PATH = `${HARNESS_PATH}/anthropic`;

/** The Messages route, relative to {@link HARNESS_ANTHROPIC_PATH}. */
export const HARNESS_MESSAGES_ROUTE = "v1/messages";

/** The token-counting route, relative to {@link HARNESS_ANTHROPIC_PATH}. */
export const HARNESS_COUNT_TOKENS_ROUTE = "v1/messages/count_tokens";

/** `POST /internal/harness/credentials` — mint a run-scoped credential. */
export const INTERNAL_HARNESS_CREDENTIALS_PATH = `/${HARNESS_CREDENTIALS_PATH}`;

/** `DELETE /internal/harness/credentials/:id` — revoke one. */
export const INTERNAL_HARNESS_CREDENTIAL_PATH = `/${HARNESS_CREDENTIALS_PATH}/${HARNESS_CREDENTIAL_ROUTE}`;

/** `POST /internal/harness/credentials/:id/reconcile` — compare the harness's totals. */
export const INTERNAL_HARNESS_RECONCILE_PATH = `/${HARNESS_CREDENTIALS_PATH}/${HARNESS_RECONCILE_ROUTE}`;

/** `POST /internal/harness/anthropic/v1/messages` — the facade. */
export const INTERNAL_HARNESS_MESSAGES_PATH = `/${HARNESS_ANTHROPIC_PATH}/${HARNESS_MESSAGES_ROUTE}`;

/** `POST /internal/harness/anthropic/v1/messages/count_tokens`. */
export const INTERNAL_HARNESS_COUNT_TOKENS_PATH = `/${HARNESS_ANTHROPIC_PATH}/${HARNESS_COUNT_TOKENS_ROUTE}`;

/**
 * The internal paths a run-scoped harness credential authenticates instead of
 * `X-Ouro-Internal-Key` (DH.2, #1303): a harness can present one secret, its
 * `ANTHROPIC_API_KEY`. The only exception to the key on this surface, named so the specs that
 * hold every other route to the key name it too.
 */
export const CREDENTIAL_AUTHENTICATED_PATHS: readonly string[] = [
  INTERNAL_HARNESS_MESSAGES_PATH,
  INTERNAL_HARNESS_COUNT_TOKENS_PATH,
];

/**
 * Every internal path.
 *
 * The list `src/application.ts` adds to `setGlobalPrefix`'s exclusions, and the list the
 * specification suite allows outside the versioned base path — so the routes that escape
 * `/api/v1` stay enumerated in two files rather than being whatever a controller happened
 * to opt out of.
 *
 * The parameterised ones are written with their `:id` still on, which is the form
 * `setGlobalPrefix` matches against: it is handed the same pattern the router holds, not the
 * URL a client writes. `openapi.internal.yaml` spells the same routes `{id}`, because that is
 * what a specification's reader expects and what `SwaggerModule` produces from the router —
 * the two notations are compared in `openapi.spec.ts` rather than assumed equal here.
 */
export const INTERNAL_PATHS = [
  INTERNAL_LEASE_PATH,
  INTERNAL_INVOKE_PATH,
  INTERNAL_QUEUE_CLAIM_PATH,
  INTERNAL_RUNS_PATH,
  INTERNAL_RUN_STAGE_TRANSITIONS_PATH,
  INTERNAL_RUN_EVENTS_PATH,
  INTERNAL_RUN_FILES_PATH,
  INTERNAL_RUN_COMMITS_PATH,
  INTERNAL_RUN_RESOURCES_PATH,
  INTERNAL_RUN_CONTROLS_FETCH_PATH,
  INTERNAL_RUN_CONTROL_ACK_PATH,
  INTERNAL_RUN_START_PATH,
  INTERNAL_RUN_HEARTBEAT_PATH,
  INTERNAL_RUN_CHECKPOINT_PATH,
  INTERNAL_RUN_FINISH_PATH,
  INTERNAL_RUN_PUSH_PATH,
  INTERNAL_RUN_PUSH_RESULT_PATH,
  INTERNAL_RUN_BUILDS_PATH,
  INTERNAL_RUN_BUILD_PATH,
  INTERNAL_RUN_BUILD_CANCEL_PATH,
  INTERNAL_RUN_PULL_REQUEST_PATH,
  INTERNAL_RUN_REVIEW_PATH,
  INTERNAL_RUN_FEEDBACK_PATH,
  INTERNAL_RUN_FIX_REPORT_PATH,
  INTERNAL_RESEARCH_TOOL_PATH,
  INTERNAL_INVESTIGATION_START_PATH,
  INTERNAL_INVESTIGATION_CHECKPOINT_PATH,
  INTERNAL_INVESTIGATION_BRIEF_PATH,
  INTERNAL_INVESTIGATION_FINISH_PATH,
  INTERNAL_DRY_RUN_REPLAY_ESTIMATES_PATH,
  INTERNAL_REGRESSION_WATCH_RELEASES_PATH,
  INTERNAL_HARNESS_CREDENTIALS_PATH,
  INTERNAL_HARNESS_CREDENTIAL_PATH,
  INTERNAL_HARNESS_RECONCILE_PATH,
  INTERNAL_HARNESS_MESSAGES_PATH,
  INTERNAL_HARNESS_COUNT_TOKENS_PATH,
] as const;

/**
 * One of these paths, spelled the way a specification spells it.
 *
 * The router holds `:id` and OpenAPI writes `{id}`, and both spellings are authoritative for
 * their own reader: `setGlobalPrefix`'s exclusion list is matched against the router's, and
 * `openapi.internal.yaml` is read by people and by generators that expect the other. Rather
 * than keep two lists — which is two places for a route to be forgotten — there is one list
 * and this converts it.
 *
 * `openapi.spec.ts` is what makes the conversion load-bearing: it compares the document's
 * paths to the routes Nest actually registered, in this notation, in both directions.
 *
 * @param path - A path from {@link INTERNAL_PATHS}, carrying `:name` parameters.
 * @returns The same path with each `:name` written `{name}`.
 */
export function openApiPath(path: string): string {
  return path.replaceAll(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}");
}

/**
 * Is this path part of the engine-facing surface?
 *
 * Matched on the prefix rather than against {@link INTERNAL_PATHS}, because two callers ask
 * it of things that are not exactly a path: the route-table fixture asks it of a
 * controller's base segment, and the specification suite asks it of an operation key —
 * `"POST /internal/llm/invoke"`. A prefix test answers all three the same way.
 *
 * @param candidate - A path, a controller base segment, or a `"METHOD path"` operation key.
 * @returns `true` when it names something under `/internal`.
 */
export function isInternalPath(candidate: string): boolean {
  return candidate.startsWith(INTERNAL_PATH) || candidate.includes(`/${INTERNAL_PATH}/`);
}
