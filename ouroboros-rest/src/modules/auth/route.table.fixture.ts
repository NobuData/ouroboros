/**
 * Every route the application registered, and the guard's decision for each.
 *
 * [#703](https://github.com/NobuData/ouroboros/issues/703) built this enumeration and
 * `guard.surface.spec.ts` was its only reader. [#715](https://github.com/NobuData/ouroboros/issues/715)
 * gave it a second — *guard coverage: the route-table enumeration #703 introduces, run here
 * against the real app* — and two readers is what turned it into a file of its own rather
 * than a block copied across a suite boundary.
 *
 * The two suites ask different questions of the same list, and that is the point of sharing
 * it rather than the cost of it:
 *
 *   * `guard.surface.spec.ts` reads the **metadata**, with no database anywhere. It is fast,
 *     it runs on save, and it answers *which routes did somebody mark public*.
 *   * `guard.surface.integration-spec.ts` sends a **request to every one of them**, against a
 *     migrated PostgreSQL and over a socket. It answers *what does a stranger actually get*,
 *     which is the only question a caller cares about and the one metadata cannot settle: a
 *     guard that read the right metadata and then let everybody through satisfies the first
 *     suite completely.
 *
 * A route added later is in both, whether or not anybody thought to add a test.
 *
 * **Three categories, not two** since [#224](https://github.com/NobuData/ouroboros/issues/224).
 * A route is *protected* (needs a session), *public* (needs nothing), or *internal* (needs
 * the shared secret on `X-Ouro-Internal-Key`). The third one had to be named rather than
 * folded into the second: an internal route carries `@AllowAnonymous()` — it must, because
 * the caller is a worker holding no session and the session guard would refuse it before its
 * own guard ran — and calling that *public* would put it in the list both suites assert a
 * stranger can reach. It is the opposite of reachable, and `INTERNAL_SURFACE` below is where
 * that is written down.
 *
 * Not shipped: `tsconfig.build.json` excludes `*.fixture.ts` alongside the specs.
 */

import type { INestApplication } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { DiscoveryService, MetadataScanner, Reflector } from "@nestjs/core";

import { API_BASE_PATH } from "../../application";
import {
  INSTALL_SCRIPT_PATH,
  RELEASE_FILE_PATH,
  isInstallerBase,
} from "../farm/installer/installer.paths";
import { HEALTH_PATH, LIVE_ROUTE, READY_ROUTE } from "../health/health.paths";
import { INTERNAL_ONLY } from "../internal/internal.decorators";
import {
  INTERNAL_LEASE_PATH,
  INTERNAL_INVOKE_PATH,
  INTERNAL_QUEUE_CLAIM_PATH,
  INTERNAL_RUNS_PATH,
  INTERNAL_RUN_COMMITS_PATH,
  INTERNAL_RUN_EVENTS_PATH,
  INTERNAL_RUN_FILES_PATH,
  INTERNAL_RUN_RESOURCES_PATH,
  INTERNAL_RUN_CONTROLS_FETCH_PATH,
  INTERNAL_RUN_CONTROL_ACK_PATH,
  INTERNAL_RUN_STAGE_TRANSITIONS_PATH,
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
  INTERNAL_DRY_RUN_REPLAY_ESTIMATES_PATH,
  INTERNAL_REGRESSION_WATCH_RELEASES_PATH,
  INTERNAL_INVESTIGATION_BRIEF_PATH,
  INTERNAL_INVESTIGATION_CHECKPOINT_PATH,
  INTERNAL_INVESTIGATION_FINISH_PATH,
  INTERNAL_INVESTIGATION_START_PATH,
  INTERNAL_RESEARCH_TOOL_PATH,
  isInternalPath,
  CREDENTIAL_AUTHENTICATED_PATHS,
  INTERNAL_HARNESS_CREDENTIALS_PATH,
  INTERNAL_HARNESS_CREDENTIAL_PATH,
  INTERNAL_HARNESS_RECONCILE_PATH,
} from "../internal/internal.paths";
import { ALLOW_ANONYMOUS } from "./anonymous";

/**
 * The routes reachable without a session: #33's four, and #712's.
 *
 * Written as `METHOD path` exactly as {@link routeTable} renders one, so the comparison is
 * between two lists of the same strings rather than between a list and a rule.
 *
 * **This list is the specification**, in #703's own words: *every route that
 * `public.decorator.ts` exempted is still exempt, and no route that wasn't became public.*
 * Adding a line to it is how a route becomes public, and the line is the reviewable record of
 * that decision — which is why the argument for each one is beside it and short.
 */
export const SHIPPED_PUBLIC_SURFACE: readonly string[] = [
  // The heartbeat. It says which build is answering and nothing else, and whatever polls it
  // holds no session.
  `GET ${API_BASE_PATH}`,
  // The two probes. Their reader is a container platform, which holds no session and could
  // not be given one — and a probe behind authentication reports the service unhealthy the
  // moment authentication is what is broken.
  `GET /${HEALTH_PATH}/${LIVE_ROUTE}`,
  `GET /${HEALTH_PATH}/${READY_ROUTE}`,
  // Signing out, which is disposing of a session that may already have expired: requiring
  // one would mean an expired cookie could never be cleared.
  `POST ${API_BASE_PATH}/auth/logout`,
  // Domain discovery (#712). It is what mockup 01 Step 1's *Company domain* field calls
  // *before* anybody signs in, so a session is the one thing its caller cannot have. What
  // makes that safe is that it answers every domain identically — see
  // `discovery.service.ts`.
  `POST ${API_BASE_PATH}/auth/discover`,
  // The build farm's two agent routes (#250, AH.2, decision B3). The caller is a machine on
  // hardware this control plane does not administer: it holds no cookie, no session could be
  // issued to it, and the thing it presents instead is named in each handler — an enrollment
  // token for the first, a TLS client certificate for the second.
  //
  // They are *unsessioned* rather than unauthenticated, which is the distinction
  // `INTERNAL_SURFACE` below draws for AD.3's routes and the same one applies here. What makes
  // them safe to expose is that neither names a workspace: an enrollment lands in the token's
  // own workspace and a renewal in the certificate's, verified against that workspace's CA
  // before anything it claims is believed. A stranger reaches both and gets `422` for a body
  // that is not a registration and `401` for one that is — identically for all six ways a
  // token can be wrong, which `farm/farm.errors.ts` argues.
  //
  // They are deliberately **not** in `INTERNAL_SURFACE`: that list is the engine-facing
  // surface behind `X-Ouro-Internal-Key`, a secret this deployment shares with itself. A
  // runner is somebody else's machine and holds no such secret.
  `POST ${API_BASE_PATH}/farm/registrations`,
  `POST ${API_BASE_PATH}/farm/registrations/renewal`,
  // A build job's artifact upload (#330, AT.2, decision T4). The caller is the runner that ran
  // the job, over HTTPS rather than its control socket, holding no session: what authenticates it
  // is the single-use token its `job.offer` carried, scoped to the one job in the path and
  // useless after the upload closes. Every token failure is one opaque 401.
  `POST ${API_BASE_PATH}/farm/jobs/:id/artifacts`,
  // AG.7 (#991): the runner's redemption of its checkout ticket; the ticket is the credential.
  `POST ${API_BASE_PATH}/farm/jobs/:id/source-credential`,
  // The runner installer and its release files (#248, AG.6). The reader is `curl` on a machine
  // about to become a runner, piping the script into a shell: it holds no session and could not
  // be given one. What they hand out is public by construction — a released script and binaries
  // from a public repository, with this deployment's public address filled in — and they read
  // two settings and a directory, never a table. Enrolling still takes the token, spent against
  // the registration route above.
  `GET ${INSTALL_SCRIPT_PATH}`,
  `GET ${RELEASE_FILE_PATH}`,
  // The weekly digest's unsubscribe link (#440, BJ.4). The caller is whoever holds the mail:
  // an unsubscribe that asks for a login is one people replace with a filter rule. The token in
  // the path is the whole credential — random, minted per send, stored only as a hash — and all
  // it can do is stop that one person's digest for that one workspace. `GET` renders a
  // confirmation and changes nothing (mail scanners open links); `POST` unsubscribes, and is
  // also what a mail client's own unsubscribe control sends (RFC 8058). A value that is not
  // shaped like a token is refused before any read, as a page with a `404`.
  `GET ${API_BASE_PATH}/insights/digest/unsubscribe/:token`,
  `POST ${API_BASE_PATH}/insights/digest/unsubscribe/:token`,
  // The decision mails' action links (#463, BN.3, decision X5). The token in the path is the
  // credential — minted for one item, one action and one person, single-use, short-lived, stored
  // only as an HMAC — so a non-merge-class answer is one click from the mail. `GET` renders the
  // decision card and changes nothing (mail scanners open links); `POST` answers through the
  // executor. A merge-class action demands the token's own signed-in person (the session the
  // guard still reads on an anonymous route), and someone else's session refuses the link.
  `GET ${API_BASE_PATH}/inbox/answer/:token`,
  `POST ${API_BASE_PATH}/inbox/answer/:token`,
  // The Slack app's five (#535, BZ.1). The first three are called by Slack, which holds no
  // session: each is admitted only on a valid `x-slack-signature` over the raw body
  // (`slack.signature.guard.ts`), and answers its own `401 slack_signature_invalid` otherwise.
  // The link pages are the answer pages' shape: a single-use token in the path, the session
  // read when present, and nothing bound without a signed-in member pressing the button.
  `POST ${API_BASE_PATH}/slack/commands`,
  `POST ${API_BASE_PATH}/slack/events`,
  `POST ${API_BASE_PATH}/slack/interactivity`,
  `GET ${API_BASE_PATH}/slack/link/:token`,
  `POST ${API_BASE_PATH}/slack/link/:token`,
  // The harness facade (DH.2, #1303). Called by a stage harness, which holds no session and no
  // internal key — only a run-scoped credential (`ouro_hrn_…`) as its `ANTHROPIC_API_KEY`. Each
  // call is admitted only on a live credential for that alias, and refused `401` in the Messages
  // API's error shape otherwise (`harness.credentials.service.ts`). Internal-network only.
  ...CREDENTIAL_AUTHENTICATED_PATHS.map((path) => `POST ${path}`),
].sort();

/**
 * The routes that answer to `ouroboros-engine` rather than to a browser
 * ([#224](https://github.com/NobuData/ouroboros/issues/224), decision **P3**).
 *
 * Written the same way `SHIPPED_PUBLIC_SURFACE` is, and read the same way: adding a line is
 * how a route joins the engine-facing surface, and the line is the reviewable record of that
 * decision. What the two lists mean is opposite — every route here refuses a stranger, and
 * the suites assert exactly that — so a route that appeared in both would be one whose
 * classification nobody had settled.
 */
export const INTERNAL_SURFACE: readonly string[] = [
  // The scoped lease. Local-provider connection details only, TTL'd and audited — the one
  // thing a worker is ever handed, and never a credential (`src/modules/internal/lease.ts`).
  `POST ${INTERNAL_LEASE_PATH}`,
  // The invocation proxy. Specified by #224 and implemented by AF.2 (#235); it answers
  // `501` today, behind the same key, so the contract can be built against.
  `POST ${INTERNAL_INVOKE_PATH}`,
  // The run ingestion contract (AP.1, #303, decision R2) — the six operations every executor
  // reports through, the simulated driver (AP.5) today and real execution (AR.1) tomorrow.
  // They refuse a stranger exactly as the two above do, and for a sharper reason: a stranger
  // who could reach them could open runs in any workspace whose ticket key they could guess.
  `POST ${INTERNAL_RUNS_PATH}`,
  `POST ${INTERNAL_RUN_STAGE_TRANSITIONS_PATH}`,
  `POST ${INTERNAL_RUN_EVENTS_PATH}`,
  `PUT ${INTERNAL_RUN_FILES_PATH}`,
  `POST ${INTERNAL_RUN_COMMITS_PATH}`,
  `POST ${INTERNAL_RUN_RESOURCES_PATH}`,
  // The queue claim (#91), which leases the head of a workspace's queue to the worker that
  // opens a run from it — a stranger who could reach it could drain any workspace's queue.
  `POST ${INTERNAL_QUEUE_CLAIM_PATH}`,
  // The control queue's executor half (AP.4, #306, decision R6): claim what is pending for a
  // run, and acknowledge one control with the effect it had. A stranger who could reach these
  // could swallow an abort before the executor ever saw it.
  `POST ${INTERNAL_RUN_CONTROLS_FETCH_PATH}`,
  `POST ${INTERNAL_RUN_CONTROL_ACK_PATH}`,
  // The execution bridge (#160, ADR decision A): start a run under a new epoch, heartbeat,
  // checkpoint and finish it. A stranger who could reach these could fence the engine out of
  // any run, or end one with any outcome.
  `POST ${INTERNAL_RUN_START_PATH}`,
  `POST ${INTERNAL_RUN_HEARTBEAT_PATH}`,
  `PUT ${INTERNAL_RUN_CHECKPOINT_PATH}`,
  `POST ${INTERNAL_RUN_FINISH_PATH}`,
  `POST ${INTERNAL_RUN_PUSH_PATH}`,
  `POST ${INTERNAL_RUN_PUSH_RESULT_PATH}`,
  // A run's build stage on the farm (AJ.3, #265): submit, read and cancel its job.
  `POST ${INTERNAL_RUN_BUILDS_PATH}`,
  `GET ${INTERNAL_RUN_BUILD_PATH}`,
  `POST ${INTERNAL_RUN_BUILD_CANCEL_PATH}`,
  `POST ${INTERNAL_RUN_PULL_REQUEST_PATH}`,
  `POST ${INTERNAL_RUN_REVIEW_PATH}`,
  `POST ${INTERNAL_RUN_FEEDBACK_PATH}`,
  `POST ${INTERNAL_RUN_FIX_REPORT_PATH}`,
  // The research tool surface (CL.1, #614, decision V2): every research tool operation the
  // engine's investigation loop makes. A stranger who could reach it could spend a workspace's
  // tool credentials and write into its citation ledger.
  `POST ${INTERNAL_RESEARCH_TOOL_PATH}`,
  // The investigation loop's control-plane half (CM.1, #620): claim a run, checkpoint it,
  // deliver its brief, end it. A stranger who could reach these could write a brief into any
  // workspace, or fail an investigation somebody is paying for.
  `POST ${INTERNAL_INVESTIGATION_START_PATH}`,
  `PUT ${INTERNAL_INVESTIGATION_CHECKPOINT_PATH}`,
  `POST ${INTERNAL_INVESTIGATION_BRIEF_PATH}`,
  `POST ${INTERNAL_INVESTIGATION_FINISH_PATH}`,
  // The dry-run harness's replay estimates (CD.3, #561): how long builds and test runs like a
  // stage's have taken. A stranger who could reach it could read a workspace's farm history by
  // guessing a dry run's id.
  `POST ${INTERNAL_DRY_RUN_REPLAY_ESTIMATES_PATH}`,
  // A release, announced to the regression watch (CM.4, #623): every workspace watching the
  // repository captures baselines. A stranger who could reach it could pin a workspace's
  // baselines to a release that never happened — and a baseline is never re-measured.
  `POST ${INTERNAL_REGRESSION_WATCH_RELEASES_PATH}`,
  // The harness credentials (DH.2, #1303): mint one for a stage, revoke it, reconcile its usage.
  // A stranger who could mint one could spend a workspace's model budget on any of its aliases.
  `POST ${INTERNAL_HARNESS_CREDENTIALS_PATH}`,
  `DELETE ${INTERNAL_HARNESS_CREDENTIAL_PATH}`,
  `POST ${INTERNAL_HARNESS_RECONCILE_PATH}`,
].sort();

/** One route, as the enumeration sees it. */
export interface Route {
  /** `METHOD path`, from the origin root. */
  readonly signature: string;
  /** The verb, ready to be sent. */
  readonly method: string;
  /** The path, from the origin root, still carrying its `:name` parameters. */
  readonly path: string;
  /** Whether the session guard would let a request with no session through. */
  readonly anonymous: boolean;
  /**
   * Whether the route is part of the engine-facing surface.
   *
   * Always accompanied by {@link Route.anonymous}, and never a substitute for it: an internal
   * route is *exempt from the session* and *guarded by the shared secret*, which is two
   * decisions rather than one. Reading the two flags together is what lets a suite say the
   * true thing about all three categories.
   */
  readonly internal: boolean;
}

/** Nest's numeric `RequestMethod`, as a verb. Indexed by the enum's own values. */
const METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "ALL", "OPTIONS", "HEAD", "SEARCH"];

/**
 * Every route the application registered, with the guard's decision for each.
 *
 * `DiscoveryService` is asked for the controllers rather than a list being imported,
 * because an imported list is a list somebody has to remember to add to — which is the
 * failure this whole enumeration exists to catch. `MetadataScanner` then walks each
 * controller's prototype for handlers, and the two path halves are read from the same
 * metadata keys Nest's own router reads.
 *
 * **BetterAuth's own routes are not in it**, and that is not an omission: the library mounts
 * one handler on the HTTP adapter ahead of Nest's router, so `/api/auth/*` never reaches the
 * routing table this walks. `auth.routes.ts` is their map, and the suites that exercise them
 * are `credentials.integration-spec.ts`, `github.integration-spec.ts` and
 * `organizations.integration-spec.ts`. Swagger UI and the two specification routes are
 * absent for the same reason — registered on the adapter, seen by no guard.
 *
 * @param app - The initialised application.
 * @returns One entry per handler, sorted by signature.
 */
export function routeTable(app: INestApplication): Route[] {
  const discovery = app.get(DiscoveryService);
  const scanner = app.get(MetadataScanner);
  const reflector = app.get(Reflector);
  const routes: Route[] = [];

  for (const wrapper of discovery.getControllers()) {
    const controller = wrapper.metatype;

    if (controller === undefined || controller === null) {
      continue;
    }

    const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? "");

    for (const name of scanner.getAllMethodNames(controller.prototype as object)) {
      const handler = (controller.prototype as Record<string, () => unknown>)[name];
      const path = String(Reflect.getMetadata(PATH_METADATA, handler) ?? "");
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;

      if (method === undefined) {
        continue;
      }

      const full = fullPath(base, path);

      routes.push({
        signature: `${METHODS[method]} ${full}`,
        method: METHODS[method],
        path: full,
        // The same read the guard makes, through the same helper: handler first, then the
        // controller, so a class-level exemption covers its handlers.
        anonymous:
          reflector.getAllAndOverride<boolean | undefined>(ALLOW_ANONYMOUS, [
            handler,
            controller,
          ]) === true,
        // The same read `InternalKeyGuard` makes, through the same key — see
        // `src/modules/internal/internal.decorators.ts` for why the guard is driven by
        // metadata rather than by `@UseGuards()` on a controller somebody might forget.
        internal:
          reflector.getAllAndOverride<boolean | undefined>(INTERNAL_ONLY, [handler, controller]) ===
          true,
      });
    }
  }

  return routes.sort((left, right) => left.signature.localeCompare(right.signature));
}

/**
 * Where a route answers, from the origin root.
 *
 * The health controller is `VERSION_NEUTRAL` and its path is excluded from the global
 * prefix, so it answers at the root; the two internal controllers are the same
 * ([#224](https://github.com/NobuData/ouroboros/issues/224)), and so are the runner
 * installer's two ([#248](https://github.com/NobuData/ouroboros/issues/248)); everything else
 * sits under `/api/v1`. Those are enumerated cases rather than a general rule, because each one
 * is a decision somebody made and argued — `src/modules/health/health.paths.ts`,
 * `src/modules/internal/internal.paths.ts` and `src/modules/farm/installer/installer.paths.ts`
 * are where. A fifth would be another such decision, not a pattern to be inferred.
 *
 * @param base - The controller's own path segment.
 * @param path - The handler's.
 * @returns The path a client writes.
 */
export function fullPath(base: string, path: string): string {
  const segments = [base, path].filter((segment) => segment !== "" && segment !== "/");
  const prefix =
    base === HEALTH_PATH || isInternalPath(base) || isInstallerBase(base) ? "" : API_BASE_PATH;
  const joined = segments.join("/");

  return joined === "" ? prefix : `${prefix}/${joined}`;
}
