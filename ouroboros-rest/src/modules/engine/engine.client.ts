/**
 * The only place this service calls `ouroboros-engine`, and the shape of that boundary.
 *
 * `docs/ARCHITECTURE.md` § 3.2: the UI never calls the engine; it calls this service, and
 * this service calls the engine. Everything that is true of *every* such call is decided
 * here rather than at each call site — the base URL, the shared secret, a deadline, one
 * retry, and the mapping of every possible failure onto one `502`.
 *
 * Bare `fetch` rather than a client library: Node 24 has one, this is four routes, and
 * `@nestjs/axios` would add an interceptor stack and an RxJS surface in exchange for a base
 * URL and a header. (`auth/github.ts` made the same call for the same reason until #702
 * replaced it with BetterAuth's provider, which brings its own fetch wrapper.)
 *
 * Four rules hold for every call below:
 *
 *   * **Every call is bounded.** {@link ENGINE_TIMEOUT_MS} on all of them, aborted rather
 *     than raced — an abort actually ends the request, so a gateway under load does not
 *     accumulate a socket per abandoned call against an engine that is already struggling.
 *   * **One retry, and only for a failure that proves nothing was delivered.** See
 *     {@link RETRYABLE_CONNECT_CODES}. A deadline is not retried (the caller's patience is
 *     already spent), and neither is an answer — an engine that said `500` will say it
 *     again, and a `POST` that may have arrived must not be sent twice.
 *   * **Nothing the engine says reaches a client.** Every failure becomes
 *     {@link engineUnavailable}, and the engine's own body is never read on a failure path.
 *     Its error envelope is written for this service, and its `401` in particular must not
 *     become a `401` here (`engine.errors.ts`).
 *   * **The diagnosis goes to the log.** The URL, the status, the failing code and the
 *     validation failure are all in the service log, where an operator inside the cluster
 *     reads them, and none of them are in the answer.
 *
 * Circuit breaking is deliberately not here. With one retry and a bounded deadline, a
 * client waits at most one timeout for an engine that is down; a breaker's value is in
 * *shedding* that load across many concurrent callers, which is a v2 decision the roadmap
 * records rather than a default worth guessing at now.
 */

import { Injectable, Logger, Optional } from "@nestjs/common";
import type { ZodType } from "zod";

import { AppConfigService } from "../config/config.service";
import { describeForLog, failureCode } from "../errors/failure";
import {
  ENGINE_ECHO_ROUTE,
  ENGINE_ESTIMATE_ROUTE,
  ENGINE_PLAN_ROUTE,
  ENGINE_STATUS_ROUTE,
  ENGINE_WORKFLOW_DRY_RUN_ROUTE,
  ENGINE_WORKFLOW_VALIDATE_ROUTE,
  INTERNAL_KEY_HEADER,
  echoRequestBody,
  echoResultSchema,
  engineRouteUrl,
  engineStatusSchema,
  engineWorkflowDryRunSchema,
  engineWorkflowValidationSchema,
  estimateRequestBody,
  estimateSchema,
  planRequestBody,
  planSchema,
  workflowDryRunRequestBody,
  workflowValidateRequestBody,
  type EchoResult,
  type EchoTask,
  type EngineDryRunTicket,
  type EngineStatus,
  type EngineWorkflowDryRun,
  type EngineWorkflowValidation,
  type Estimate,
  type EstimateRequest,
  type Plan,
  type PlanRequest,
} from "./engine.contract";
import {
  ENGINE_ANALYSIS_RUN_ROUTE,
  ENGINE_ANALYZERS_ROUTE,
  NDJSON_MEDIA_TYPE,
  analysisEventSchema,
  analyzerSetSchema,
  ndjsonLines,
  type AnalysisEvent,
  type AnalyzerSet,
  type EngineAnalysisRequest,
} from "./engine.analysis";
import {
  COPILOT_TURN_TIMEOUT_MS,
  ENGINE_COPILOT_ROUTE,
  copilotTurnRequestBody,
  engineCopilotEventSchema,
  type EngineCopilotEvent,
  type EngineCopilotTurnRequest,
} from "./engine.copilot";
import {
  type CodeOperation,
  codeRefusalSchema,
  type EngineCodeAnswer,
  engineCodeRoute,
} from "./engine.code.contract";
import { engineUnavailable } from "./engine.errors";
import {
  ENGINE_EXECUTION_CLAIMS_ROUTE,
  claimOutcomeSchema,
  engineExecuteRunRoute,
  executeAcceptedSchema,
  type EngineClaimOutcome,
  type EngineExecuteAccepted,
} from "./engine.execution";
import {
  ENGINE_INVESTIGATE_ROUTE,
  type EngineInvestigateRequest,
  type EngineInvestigationAccepted,
  investigateRequestBody,
  investigationAcceptedSchema,
} from "./engine.investigate";
import {
  ENGINE_DRY_RUN_HARNESS_ROUTE,
  ENGINE_DRY_RUN_TIMEOUT_MS,
  ENGINE_DRY_RUNS_ROUTE,
  dryRunRequestBody,
  engineDryRunEventSchema,
  engineDryRunHarnessSchema,
  type EngineDryRunEvent,
  type EngineDryRunHarness,
  type EngineDryRunRequest,
} from "./engine.dryruns";
import {
  ENGINE_SKILL_TIMEOUT_MS,
  ENGINE_SKILLS_RUN_ROUTE,
  skillRefusalSchema,
  skillRunRequestBody,
  skillRunResultSchema,
  type EngineSkillAnswer,
  type EngineSkillRunRequest,
} from "./engine.skills";

/**
 * How long any single call to the engine may take, in milliseconds.
 *
 * Longer than the readiness probe's two seconds (`health/probe.ts`), and the comparison is
 * the reason: a probe answers a healthcheck that has its own short timeout, while this holds
 * a request a person is watching a spinner for, over a hop that is inside the cluster — so a
 * call that has not answered in five seconds has told us what we needed to know.
 *
 * It is deliberately *shorter* than a call to a third party would be. BetterAuth's own
 * deadline governs the GitHub round trips now (#702); those hold a browser mid-redirect,
 * which it will wait through, and this does not.
 */
export const ENGINE_TIMEOUT_MS = 5_000;

/**
 * How long an estimate that names a model may take (O.2's core, #123). Longer than the engine's
 * own bound on the model call, so a slow or silent model ends in the engine's heuristic fallback
 * — an answer — rather than in this deadline. An estimate with no model keeps
 * {@link ENGINE_TIMEOUT_MS}: the heuristic invokes nothing.
 */
export const ENGINE_ESTIMATE_MODEL_TIMEOUT_MS = 150_000;

/**
 * The socket failures worth one more attempt.
 *
 * Every code here means the request was *never delivered*: nothing was listening
 * (`ECONNREFUSED`), or the name did not resolve (`ENOTFOUND`, `EAI_AGAIN`) — which is what a
 * pod being replaced or a DNS record settling looks like from this side, and is worth
 * retrying because the second attempt usually lands on the new one.
 *
 * `ECONNRESET` is deliberately absent. A connection that was established and then reset may
 * have delivered the request, and a task the engine has already accepted must not be sent a
 * second time because this side never saw the answer. `status()` would survive it and
 * `echo()` might not, and a retry rule that is safe for one route and not the other is a
 * rule nobody can apply to the next route.
 */
export const RETRYABLE_CONNECT_CODES: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

/** How many attempts a retryable failure gets in total — the original, and one more. */
export const MAX_ATTEMPTS = 2;

/** The status the engine answers when the two sides hold different shared secrets. */
const ENGINE_UNAUTHORIZED = 401;

/** The typed client every engine call goes through. */
@Injectable()
export class EngineClient {
  /** Where the real failure goes. The client gets a constant; see this file's header. */
  private readonly logger = new Logger(EngineClient.name);

  /**
   * @param config - Typed configuration, for `OURO_ENGINE_URL` and
   *   `OURO_ENGINE_SHARED_SECRET`. Injected rather than read, because nothing outside
   *   `src/modules/config/` names an environment variable
   *   ([#28](https://github.com/NobuData/ouroboros/issues/28)).
   * @param fetchImpl - How a request is made. Defaults to the runtime's `fetch`; the seam
   *   exists so the specs beside this file exercise the retry, the deadline and the failure
   *   mapping against responses they construct rather than against a running engine.
   *   `@Optional()` because Nest has no provider for a bare function type and would refuse
   *   to construct this — marked optional it supplies `undefined`, which is what makes the
   *   default parameter apply.
   */
  constructor(
    private readonly config: AppConfigService,
    @Optional() private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /**
   * Ask the engine which build is answering, and for how long it has been.
   *
   * @returns The engine's status, parsed and in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see
   *   {@link call}.
   */
  async status(): Promise<EngineStatus> {
    return this.call(ENGINE_STATUS_ROUTE, engineStatusSchema);
  }

  /**
   * Send a task to the engine's echo route and read what came back.
   *
   * The contract exemplar rather than a feature: it is the round trip that proves this
   * service, its configuration and the engine agree, which is what the end-to-end smoke
   * test drives ([#56](https://github.com/NobuData/ouroboros/issues/56)) and what the next
   * real engine operation is written against.
   *
   * @param task - The task to send. Its `payload` is opaque to this service.
   * @returns The engine's answer, parsed and in this service's names.
   * @throws {UpstreamError} `engine_unavailable` — including when the engine *refused* the
   *   task as invalid. A `422` from the engine means this service sent a body its own
   *   contract does not describe, which is a bug here rather than something a client can
   *   act on; it is logged with the status, like any other refusal.
   */
  async echo(task: EchoTask): Promise<EchoResult> {
    return this.call(ENGINE_ECHO_ROUTE, echoResultSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(echoRequestBody(task)),
    });
  }

  /**
   * Ask the engine to size one issue.
   *
   * The estimation pipeline's engine leg ([#105](https://github.com/NobuData/ouroboros/issues/105)).
   * The request carries the issue *and* the vocabularies this installation has — the workflow
   * tags and the model defaults that exist — because the engine holds neither and must not
   * invent one (roadmap decisions **K5**, **K6**). What comes back is one version of an
   * `issue_estimates` row, which is what lets the orchestration
   * ([#107](https://github.com/NobuData/ouroboros/issues/107)) persist an answer rather than
   * translate one.
   *
   * **What answers this can change without this method changing.** Today the engine's
   * estimator is the deterministic rule engine `heuristic-v0`
   * ([#106](https://github.com/NobuData/ouroboros/issues/106)); the LLM estimator
   * ([#123](https://github.com/NobuData/ouroboros/issues/123)) answers the same shape, with
   * the heuristic retained behind it as the fallback path. So a caller reads
   * `trace.estimator` to know what sized an issue and `confidence` to know whether to trust
   * it, and never branches on which engine build answered. Two things the heuristic always
   * reports are worth knowing before writing against them: `breakdown.files` is empty,
   * because a rule engine cannot know which files an issue touches, and `trace.tokensUsed`
   * is `0`, because it invoked nothing. When the request names a model (#123), the engine asks
   * it and the trace names it, with its tokens; the deadline is then
   * {@link ENGINE_ESTIMATE_MODEL_TIMEOUT_MS}.
   *
   * @param request - The issue to size and the vocabularies an answer may use.
   * @returns The estimate, parsed and in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see
   *   {@link call} — *including* the engine answering `202`. That is the escalation the
   *   engine specifies for a slower estimator and cannot yet send; a `502` is the honest
   *   answer to a response this service does not know how to follow, and following it is the
   *   change that arrives with the estimator needing it.
   */
  async estimate(request: EstimateRequest): Promise<Estimate> {
    return this.call(
      ENGINE_ESTIMATE_ROUTE,
      estimateSchema,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(estimateRequestBody(request)),
      },
      request.model === undefined ? ENGINE_TIMEOUT_MS : ENGINE_ESTIMATE_MODEL_TIMEOUT_MS,
    );
  }

  /**
   * Ask the engine to draft a batch of tickets.
   *
   * AL.1's `POST /v0/plan` ([#277](https://github.com/NobuData/ouroboros/issues/277)), called by
   * the planning API when a batch is generated or regenerated
   * ([#280](https://github.com/NobuData/ouroboros/issues/280)). Deterministic for `outline-v0`:
   * the same request yields the same keys, which is what lets a regeneration preserve selections
   * by local key.
   *
   * @param request - The narrative, the outline and the vocabularies.
   * @returns The batch, parsed and in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see {@link call}.
   */
  async plan(request: PlanRequest): Promise<Plan> {
    return this.call(ENGINE_PLAN_ROUTE, planSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(planRequestBody(request)),
    });
  }

  /**
   * Ask the engine whether a workflow definition is one it can execute.
   *
   * The engine half of P.3's publish gate
   * ([#134](https://github.com/NobuData/ouroboros/issues/134)): the zod validator is this
   * service's reading of the DSL, and this is the reading of the component that will run it.
   * Publishing behind both is what stops the first disagreement between them being a run that
   * fails months later.
   *
   * **Every failure refuses the publish.** Until R.2
   * ([#144](https://github.com/NobuData/ouroboros/issues/144)) published the route, a `404` here
   * was read as *this engine build predates the operation* and the gate went on without it. The
   * engine publishes it now, and the two services deploy together (`/v0`'s rule), so a `404` is
   * an engine this deployment is misconfigured against — `engine_unavailable`, like an engine
   * that is down, refusing or answering off-contract. A gate that published un-seconded through
   * an outage would be a gate with a hole in it.
   *
   * @param definition - The document about to be published, exactly as it is stored.
   * @returns The findings, empty when the engine is content.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see
   *   {@link call}.
   */
  async validateWorkflow(definition: unknown): Promise<EngineWorkflowValidation> {
    return this.call(ENGINE_WORKFLOW_VALIDATE_ROUTE, engineWorkflowValidationSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workflowValidateRequestBody(definition)),
    });
  }

  /**
   * Ask the engine to walk a workflow definition for one ticket.
   *
   * The studio's dry run (S.6, [#152](https://github.com/NobuData/ouroboros/issues/152)). The
   * engine validates the definition first and answers an invalid one with its findings and an
   * empty walk — a `200` either way, so a finding is a value here and never a throw.
   *
   * **The ticket must already be the contract's.** A body the engine refuses is a non-2xx, and
   * every non-2xx here is `engine_unavailable` (see {@link call}); the caller builds the ticket
   * from stored columns whose bounds are the contract's own, so a refusal is a contract break
   * rather than a mistake a client could fix.
   *
   * @param definition - The document to walk, exactly as it is stored.
   * @param ticket - The ticket, in this service's names.
   * @returns The walk, parsed and in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see
   *   {@link call}.
   */
  async dryRunWorkflow(
    definition: unknown,
    ticket: EngineDryRunTicket,
  ): Promise<EngineWorkflowDryRun> {
    return this.call(ENGINE_WORKFLOW_DRY_RUN_ROUTE, engineWorkflowDryRunSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workflowDryRunRequestBody(definition, ticket)),
    });
  }

  /**
   * Ask the engine which analyzers a Build Analyzer run would dispatch to.
   *
   * BV.1 ([#510](https://github.com/NobuData/ouroboros/issues/510)): read when a run starts, so
   * the run row's `analyzer_set` names exactly the analyzers that will write into it.
   *
   * @returns The set, in `analysis_runs.analyzer_set`'s shape.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see {@link call}.
   */
  async analyzerSet(): Promise<AnalyzerSet> {
    return this.call(ENGINE_ANALYZERS_ROUTE, analyzerSetSchema);
  }

  /**
   * Run every analyzer over one corpus, handing each event of the engine's stream to `onEvent`
   * as it arrives.
   *
   * BV.1 ([#510](https://github.com/NobuData/ouroboros/issues/510)). **The one call that is not
   * bounded by {@link ENGINE_TIMEOUT_MS}.** An analysis runs for as long as its compute ceiling
   * allows, so the caller passes the deadline — what is left of that ceiling plus a margin — and
   * the request is aborted there like any other. Its answer is a stream rather than a body: one
   * {@link AnalysisEvent} per line, so progress is real as it happens and a finding from an
   * analyzer that finished is not lost to one that did not.
   *
   * `onEvent` is awaited before the next line is read, so a slow consumer slows the read rather
   * than buffering the stream.
   *
   * **Where the corpus goes.** To `OURO_ENGINE_URL` and nowhere else: this is the only call that
   * carries tenant build data out of this process, and the engine it reaches is the deployment's
   * own (`docs/SECURITY_MODEL.md`).
   *
   * @param request - The run, its corpus and what is left of its compute ceiling.
   * @param deadlineMs - How long the whole call may take, stream included.
   * @param onEvent - Called once per event, in order.
   * @returns When the stream has ended — with or without its `report`, which is the caller's to
   *   check.
   * @throws {UpstreamError} `engine_unavailable` when the call could not be made, was refused,
   *   answered a line that is not the contract, or broke off mid-stream (the deadline included).
   *   Events already handed to `onEvent` stay handed.
   */
  async analyze(
    request: EngineAnalysisRequest,
    deadlineMs: number,
    onEvent: (event: AnalysisEvent) => Promise<void>,
  ): Promise<void> {
    const url = engineRouteUrl(this.config.engineUrl, ENGINE_ANALYSIS_RUN_ROUTE);
    const init: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json", accept: NDJSON_MEDIA_TYPE },
      body: JSON.stringify(request),
    };
    const response = await this.send(url, init, deadlineMs);

    if (!response.ok || response.body === null) {
      await this.refuse(response, url, init);
    }

    // Parsing is outside the read's try so a contract break is reported as one, not as a
    // broken stream.
    const lines = ndjsonLines(response.body as AsyncIterable<Uint8Array>);
    for (;;) {
      let next: IteratorResult<string>;
      try {
        next = await lines.next();
      } catch (error) {
        this.logger.error(`POST ${url} broke off mid-stream`, describeForLog(error));
        throw engineUnavailable();
      }
      if (next.done === true) {
        return;
      }

      await onEvent(this.parseEvent(url, next.value));
    }
  }

  /**
   * Run one turn of the Workflow Copilot, yielding its events as they stream (CD.1,
   * [#559](https://github.com/NobuData/ouroboros/issues/559)).
   *
   * An async generator rather than a callback, because the caller is itself a stream: the
   * exchange loop forwards reply text to the browser as it arrives and acts on each tool call in
   * order, and it can only do both from a loop it owns. **Bounded by
   * {@link COPILOT_TURN_TIMEOUT_MS}**, not {@link ENGINE_TIMEOUT_MS}: a model turn streams while
   * it runs, and the deadline is for a gateway that stopped answering.
   *
   * @param request - The turn, in this service's names.
   * @yields Each event, in order — `delta`, `tool_call`, `usage`, then one `error` or `done`.
   * @throws {UpstreamError} `engine_unavailable` when the engine could not be reached, refused
   *   the request, streamed a line that is not the contract, or broke off mid-stream (the deadline
   *   included). Events already yielded stay yielded.
   */
  async *copilotTurn(request: EngineCopilotTurnRequest): AsyncGenerator<EngineCopilotEvent> {
    const url = engineRouteUrl(this.config.engineUrl, ENGINE_COPILOT_ROUTE);
    const init: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json", accept: NDJSON_MEDIA_TYPE },
      body: JSON.stringify(copilotTurnRequestBody(request)),
    };
    const response = await this.send(url, init, COPILOT_TURN_TIMEOUT_MS);

    if (!response.ok || response.body === null) {
      await this.refuse(response, url, init);
    }

    const lines = ndjsonLines(response.body as AsyncIterable<Uint8Array>);
    for (;;) {
      let next: IteratorResult<string>;
      try {
        next = await lines.next();
      } catch (error) {
        this.logger.error(`POST ${url} broke off mid-stream`, describeForLog(error));
        throw engineUnavailable();
      }
      if (next.done === true) {
        return;
      }

      yield this.parseLine(url, next.value, engineCopilotEventSchema);
    }
  }

  /**
   * Run one deep dry run, yielding its events as they stream (CD.4,
   * [#562](https://github.com/NobuData/ouroboros/issues/562)).
   *
   * The engine walks the draft and writes nothing; the caller relays the events and stores the
   * result. **Bounded by {@link ENGINE_DRY_RUN_TIMEOUT_MS}**, and by the caller's own `signal`:
   * aborting it closes the connection, which is how a dry run is cancelled mid-stage.
   *
   * @param request - The dry run, in this service's names.
   * @param signal - Aborts the run — the cancel button. Optional.
   * @yields Each event, in order — `stage_started`, `stage_finished`, `guard_blocked`, then
   *   exactly one `done`.
   * @throws {UpstreamError} `engine_unavailable` when the engine could not be reached, refused
   *   the request, streamed a line that is not the contract, or broke off mid-stream (an abort
   *   and the deadline included). Events already yielded stay yielded.
   */
  async *dryRun(
    request: EngineDryRunRequest,
    signal?: AbortSignal,
  ): AsyncGenerator<EngineDryRunEvent> {
    const url = engineRouteUrl(this.config.engineUrl, ENGINE_DRY_RUNS_ROUTE);
    const init: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json", accept: NDJSON_MEDIA_TYPE },
      body: JSON.stringify(dryRunRequestBody(request)),
    };
    const response = await this.send(url, init, ENGINE_DRY_RUN_TIMEOUT_MS, signal);

    if (!response.ok || response.body === null) {
      await this.refuse(response, url, init);
    }

    const lines = ndjsonLines(response.body as AsyncIterable<Uint8Array>);
    for (;;) {
      let next: IteratorResult<string>;
      try {
        next = await lines.next();
      } catch (error) {
        this.logger.error(`POST ${url} broke off mid-stream`, describeForLog(error));
        throw engineUnavailable();
      }
      if (next.done === true) {
        return;
      }

      yield this.parseLine(url, next.value, engineDryRunEventSchema);
    }
  }

  /**
   * Ask the engine what its dry-run harness can and cannot do (CD.4, #562) — the tools on its
   * allow-list, its guards and the capabilities it lacks, read from the tables that enforce
   * them. The safety strip is built from this answer.
   *
   * @returns The harness description, in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for every way this can fail — see {@link call}.
   */
  async dryRunHarness(): Promise<EngineDryRunHarness> {
    return this.call(ENGINE_DRY_RUN_HARNESS_ROUTE, engineDryRunHarnessSchema);
  }

  /**
   * One line of an analysis stream, parsed.
   *
   * @param url - The route, for the log.
   * @param line - The line.
   * @returns The event, in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for a line that is not JSON or not an event.
   */
  private parseEvent(url: string, line: string): AnalysisEvent {
    return this.parseLine(url, line, analysisEventSchema);
  }

  /**
   * One line of a stream, parsed against its contract.
   *
   * @param url - The route, for the log.
   * @param line - The line.
   * @param schema - What the line must be.
   * @returns The event, in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for a line that is not JSON or not an event.
   */
  private parseLine<T>(url: string, line: string, schema: ZodType<T>): T {
    let payload: unknown;
    try {
      payload = JSON.parse(line);
    } catch (error) {
      this.logger.error(`POST ${url} streamed a line that is not JSON`, { cause: error });
      throw engineUnavailable();
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error(
        `POST ${url} streamed an event outside the /v0 contract: ` +
          JSON.stringify(parsed.error.issues),
      );
      throw engineUnavailable();
    }

    return parsed.data;
  }

  /**
   * Run one code & git mining operation over a clone the engine keeps (CL.4,
   * [#617](https://github.com/NobuData/ouroboros/issues/617)).
   *
   * Unlike every other call here, a `code_*` refusal is **answered** rather than thrown: a ref
   * that names nothing, a path not in the tree or a good commit that is not an ancestor is
   * something the caller tells its own caller, in the engine's sentence (built from the request,
   * never from the token). Anything else — a transport failure, the deadline, a `401`, a `5xx`
   * that is not a fetch failure, a body outside the contract — is `engine_unavailable`, as ever.
   *
   * @param operation - The route segment.
   * @param body - The request, in the engine's `snake_case`.
   * @param schema - What a `200` must be.
   * @param timeoutMs - The deadline — a first clone of a large repository takes a while.
   * @returns The answer, or the engine's refusal.
   * @throws {UpstreamError} `engine_unavailable` for everything that is not one of the two.
   */
  async code<T>(
    operation: CodeOperation,
    body: Record<string, unknown>,
    schema: ZodType<T>,
    timeoutMs: number,
  ): Promise<EngineCodeAnswer<T>> {
    const url = engineRouteUrl(this.config.engineUrl, engineCodeRoute(operation));
    const init: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    };
    const response = await this.send(url, init, timeoutMs);

    if (!response.ok && response.status !== ENGINE_UNAUTHORIZED) {
      let refusal: unknown;
      try {
        refusal = await response.json();
      } catch {
        refusal = undefined;
      }
      const parsed = codeRefusalSchema.safeParse(refusal);
      if (parsed.success) {
        return { ok: false, refusal: { status: response.status, ...parsed.data } };
      }
      this.logger.error(`POST ${url} responded ${response.status} without a code_* refusal`);
      throw engineUnavailable();
    }
    if (!response.ok) {
      await this.refuse(response, url, init);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      this.logger.error(`POST ${url} answered with a body that is not JSON`, { cause: error });
      throw engineUnavailable();
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error(
        `POST ${url} answered outside the /v0 contract: ${JSON.stringify(parsed.error.issues)}`,
      );
      throw engineUnavailable();
    }
    return { ok: true, data: parsed.data };
  }

  /**
   * Submit an investigation to the engine's loop (CM.1,
   * [#620](https://github.com/NobuData/ouroboros/issues/620)).
   *
   * The engine answers `202` and works in the background, reporting through the internal
   * research surface. A process that already holds the investigation answers
   * `already_running`, so submitting twice starts nothing twice.
   *
   * @param request - What to investigate, under which playbook and budget.
   * @returns The engine task that took it.
   * @throws {UpstreamError} `engine_unavailable` — the engine is unreachable, every worker is
   *   busy (`503`), or it refused the playbook. The investigation is left as it was.
   */
  async investigate(request: EngineInvestigateRequest): Promise<EngineInvestigationAccepted> {
    return this.call(ENGINE_INVESTIGATE_ROUTE, investigationAcceptedSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(investigateRequestBody(request)),
    });
  }

  /**
   * Run one registry skill over an input (CM.5,
   * [#624](https://github.com/NobuData/ouroboros/issues/624)).
   *
   * Like {@link code}, two refusals are **answered** rather than thrown: the model could not be
   * reached (`skill_model_failed`) or answered outside the contract twice
   * (`skill_output_invalid`). The pipeline tells its caller which. Anything else is
   * `engine_unavailable`.
   *
   * @param request - The skill version, its input and the output wanted.
   * @param timeoutMs - The deadline; a run is one or two model answers over a whole brief.
   * @returns The validated result, or the refusal.
   * @throws {UpstreamError} `engine_unavailable` for everything that is not one of the two.
   */
  async runSkill(
    request: EngineSkillRunRequest,
    timeoutMs: number = ENGINE_SKILL_TIMEOUT_MS,
  ): Promise<EngineSkillAnswer> {
    const url = engineRouteUrl(this.config.engineUrl, ENGINE_SKILLS_RUN_ROUTE);
    const init: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(skillRunRequestBody(request)),
    };
    const response = await this.send(url, init, timeoutMs);

    if (!response.ok && response.status !== ENGINE_UNAUTHORIZED) {
      let refusal: unknown;
      try {
        refusal = await response.json();
      } catch {
        refusal = undefined;
      }
      const parsed = skillRefusalSchema.safeParse(refusal);
      if (parsed.success) {
        const { code, message, details } = parsed.data;

        return {
          ok: false,
          refusal: { code, message, reason: details?.reason ?? details?.problem ?? null },
        };
      }
      this.logger.error(`POST ${url} responded ${response.status} without a skill_* refusal`);
      throw engineUnavailable();
    }
    if (!response.ok) {
      await this.refuse(response, url, init);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      this.logger.error(`POST ${url} answered with a body that is not JSON`, { cause: error });
      throw engineUnavailable();
    }
    const parsed = skillRunResultSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error(
        `POST ${url} answered outside the /v0 contract: ${JSON.stringify(parsed.error.issues)}`,
      );
      throw engineUnavailable();
    }
    return { ok: true, data: parsed.data };
  }

  /**
   * Ask the engine to execute (or resume) a run — the run supervisor's resubmission of a run
   * whose worker went quiet (#160). The engine starts it under a new epoch in the background and
   * answers at once; it declines, without failing, when it has no executor or already holds the
   * run.
   *
   * @param runId - `runs.id`.
   * @returns Whether it took the run, and why not.
   * @throws {UpstreamError} `engine_unavailable` — unreachable, a non-2xx answer, or a body
   *   outside the contract.
   */
  async executeRun(runId: string): Promise<EngineExecuteAccepted> {
    return this.call(engineExecuteRunRoute(runId), executeAcceptedSchema, { method: "POST" });
  }

  /**
   * Ask the engine to claim a workspace's next admissible queue item and execute the run it
   * opens from it (#160). It declines, without failing, when it has no executor or nothing is
   * claimable.
   *
   * @param workspace - The workspace — `organization.id`.
   * @returns Whether it claimed, the run it opened, and why not.
   * @throws {UpstreamError} `engine_unavailable` — unreachable, a non-2xx answer, or a body
   *   outside the contract.
   */
  async claimWork(workspace: string): Promise<EngineClaimOutcome> {
    return this.call(ENGINE_EXECUTION_CLAIMS_ROUTE, claimOutcomeSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspace }),
    });
  }

  /**
   * Make one call, with the deadline, the retry and the parsing every call needs.
   *
   * @param route - A route relative to `OURO_ENGINE_URL`, from `engine.contract.ts`.
   * @param schema - What the answer must be. Parsed rather than asserted; see that file.
   * @param init - Method, headers and body for anything that is not a plain `GET`.
   * @param timeoutMs - The deadline; {@link ENGINE_TIMEOUT_MS} but for an estimate that names
   *   a model.
   * @returns The parsed body, in this service's names.
   * @throws {UpstreamError} `engine_unavailable` for a transport failure, a deadline, a
   *   non-2xx status, a body that is not JSON, or a body that is not the contract. One
   *   answer, because a client can act on exactly one of them.
   */
  private async call<T>(
    route: string,
    schema: ZodType<T>,
    init: RequestInit = {},
    timeoutMs: number = ENGINE_TIMEOUT_MS,
  ): Promise<T> {
    const url = engineRouteUrl(this.config.engineUrl, route);
    const response = await this.send(url, init, timeoutMs);

    if (!response.ok) {
      await this.refuse(response, url, init);
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch (error) {
      this.logger.error(`${this.describe(init)} ${url} answered with a body that is not JSON`, {
        cause: error,
      });
      throw engineUnavailable("the engine's answer was not JSON");
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      // The engine's contract allows fields to be *added*, and this parse ignores those —
      // so reaching here means a field this service reads is missing or has changed type,
      // which is a contract break rather than a version skew. The issues are logged; the
      // body they came from is not, because it is data from another service.
      this.logger.error(
        `${this.describe(init)} ${url} answered outside the /v0 contract: ` +
          JSON.stringify(parsed.error.issues),
      );
      throw engineUnavailable("the engine's answer did not match its contract");
    }

    return parsed.data;
  }

  /**
   * Turn a non-2xx answer into the one failure a caller sees.
   *
   * @param response - The answer.
   * @param url - What was called, for the log.
   * @param init - How, for the log.
   * @returns Never.
   * @throws {UpstreamError} `engine_unavailable`, always.
   */
  private async refuse(response: Response, url: string, init: RequestInit): Promise<never> {
    // The body is never read: it is the engine's error envelope, written for this
    // service, and forwarding any of it would publish an internal contract as this
    // API's. Cancelling gives the socket back to undici's pool immediately rather than
    // when the garbage collector gets to it.
    await response.body?.cancel();

    if (response.status === ENGINE_UNAUTHORIZED) {
      // Named separately because it is the one failure here that is *this deployment's*
      // to fix and would otherwise be indistinguishable from an engine that is simply
      // unwell. `docs/ARCHITECTURE.md` § 3.2's third acceptance criterion.
      this.logger.error(
        `${this.describe(init)} ${url} was refused: OURO_ENGINE_SHARED_SECRET does not ` +
          "match the value ouroboros-engine holds. The client is told the engine is " +
          "unavailable, never that it was unauthorised.",
      );
    } else {
      this.logger.error(`${this.describe(init)} ${url} responded ${response.status}`);
    }

    throw engineUnavailable(refusalDiagnosis(response.status));
  }

  /**
   * Perform the request, retrying once when nothing was delivered.
   *
   * @param url - The absolute URL to call.
   * @param init - Method, headers and body.
   * @param timeoutMs - The deadline; {@link ENGINE_TIMEOUT_MS} for every call but an analysis.
   * @param signal - The caller's own abort, joined to the deadline; an abort is not retried.
   * @returns Whatever the engine answered, whether or not it is a success.
   * @throws {UpstreamError} `engine_unavailable` when the last attempt did not produce an
   *   answer at all — a refused connection, an unresolvable name, or the deadline.
   */
  private async send(
    url: string,
    init: RequestInit,
    timeoutMs: number = ENGINE_TIMEOUT_MS,
    signal?: AbortSignal,
  ): Promise<Response> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        // Built per attempt, deliberately: a signal that has already fired aborts the
        // retry before it is sent, which would make the second attempt a formality.
        const deadline = AbortSignal.timeout(timeoutMs);

        return await this.fetchImpl(url, {
          ...init,
          headers: { ...this.headers(), ...init.headers },
          signal: signal === undefined ? deadline : AbortSignal.any([deadline, signal]),
        });
      } catch (error) {
        const retryable = attempt < MAX_ATTEMPTS && isRetryable(error);

        this.logger.error(
          `${this.describe(init)} ${url} failed (attempt ${attempt}${retryable ? ", retrying" : ""})`,
          describeForLog(error),
        );

        if (!retryable) {
          throw engineUnavailable(transportDiagnosis(error, timeoutMs));
        }
      }
    }
  }

  /**
   * The headers every call carries.
   *
   * @returns The shared secret and the media type this service accepts. The secret is read
   *   per call rather than cached, so nothing here holds a copy of it beyond the call —
   *   and it is never logged, right or wrong.
   */
  private headers(): Record<string, string> {
    return {
      [INTERNAL_KEY_HEADER]: this.config.engineSharedSecret,
      accept: "application/json",
    };
  }

  /**
   * How a call is named in a log line.
   *
   * @param init - The request's options.
   * @returns Its method, upper-cased, defaulting to `GET` as `fetch` itself does.
   */
  private describe(init: RequestInit): string {
    return (init.method ?? "GET").toUpperCase();
  }
}

/**
 * A non-2xx answer, worded for the issue panel (#2207).
 *
 * @param status - The status the engine answered.
 * @returns `the engine refused this service's shared secret` for a `401`, which is the
 *   deployment's to fix, and `the engine responded <status>` otherwise.
 */
export function refusalDiagnosis(status: number): string {
  return status === ENGINE_UNAUTHORIZED
    ? "the engine refused this service's shared secret"
    : `the engine responded ${String(status)}`;
}

/**
 * A transport failure, worded for the issue panel (#2207). Names no address: the engine's URL
 * is internal topology, for the reason `engine.errors.ts` gives.
 *
 * @param error - Whatever `fetch` rejected with.
 * @param timeoutMs - The deadline the call had.
 * @returns `no answer within 150 s`, `the call was cancelled`, or
 *   `the engine could not be reached (ECONNREFUSED)`.
 */
export function transportDiagnosis(error: unknown, timeoutMs: number): string {
  if (error instanceof Error && error.name === "TimeoutError") {
    return `no answer within ${String(Math.round(timeoutMs / 1000))} s`;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return "the call was cancelled";
  }

  const code = failureCode(error);

  return code === undefined
    ? "the engine could not be reached"
    : `the engine could not be reached (${code})`;
}

/**
 * Was this failure one that proves the request was never delivered?
 *
 * `fetch` reports a transport failure as a `TypeError` reading "fetch failed" and hangs the
 * real cause — the one carrying the code — off `cause`, which is why the code is read with
 * `errors/failure.ts`'s lookup rather than off the error directly.
 *
 * @param error - Whatever `fetch` rejected with.
 * @returns `true` when the code is one of {@link RETRYABLE_CONNECT_CODES}. A deadline is
 *   never retryable: it arrives as a `TimeoutError` with no code at all, and the time it
 *   consumed is time the caller has already spent.
 */
export function isRetryable(error: unknown): boolean {
  const code = failureCode(error);

  return code !== undefined && RETRYABLE_CONNECT_CODES.has(code);
}
