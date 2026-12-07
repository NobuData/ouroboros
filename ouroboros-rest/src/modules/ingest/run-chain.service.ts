/**
 * Chained workflows — FQ.2 ([#2115](https://github.com/NobuData/ouroboros/issues/2115)): a run
 * that starts the next workflow on its pull request, with no person in between.
 *
 * A terminal may name a workflow in its `options.chain`. When a run **finishes at that terminal**,
 * the named workflow is queued on the terminal's pull request:
 *
 * ```
 * terminal            the pull request                      queued when
 * open_pr_automerge   the draft PR the run opened           the run finished at it
 * needs_review        the draft PR the run opened           the run finished at it
 * post_review         the PR the run reviewed               the review kept ≥ 1 critical or suggestion
 * ```
 *
 * So an `implement` workflow's terminal chains `code-review`, and `code-review`'s `post_review`
 * chains `fix-code`. A clean review, or one with nits only, queues nothing.
 *
 * The chain is read from **the version the run is pinned to** — the document it actually executed
 * — at the terminal the finish names, never from whatever is published now: editing a workflow
 * does not re-route a run already in flight.
 *
 * **Queued through the same door as a person's click.** The chain calls
 * `PullRequestRunService.queuePullRequest`, so the chained workflow is held to everything a queued
 * one is: it must be one of the workspace's active workflows, published, with a `pull_request`
 * trigger; the pull request must still be open; and the queue holds at most one item per pull
 * request.
 *
 * **Confirmed on behalf of whoever started the run.** A chain exists so that nobody has to click,
 * and an item nobody confirmed waits as `needs_confirmation`. The chained item is therefore
 * stamped with the originating run's `started_by` — the person whose confirmation put the first
 * run in motion — and is never confirmed when that run had no person behind it.
 *
 * **Best effort, and said out loud.** A chain is followed after the finish has committed and can
 * never undo it. Whatever happens — queued, or skipped because the workflow is not published here,
 * the pull request closed, or something already waits for it — is written to the originating run's
 * transcript as a `system` line, so the console shows why the next run did or did not start.
 */

import { Injectable, Logger } from "@nestjs/common";

import type { Run } from "../db/schema";
import { DomainError } from "../errors/error.envelope";
import { describeForLog } from "../errors/failure";
import { PullRequestRunService } from "../pull-requests/run/run.service";
import { TicketSourceError } from "../ticket-sources/ticket-source.errors";
import { CHAINING_TERM_ACTIONS, WorkflowSlugSchema } from "../workflows/dsl.schema";
import { IngestRepository } from "./ingest.repository";
import { RunExecutionRepository } from "./run-execution.repository";
import { RunPullRequestRepository } from "./run-pull-request.repository";
import { actionableFindings, countsPhrase, type ReviewCounts } from "./run-review.format";

/** A terminal action that may chain. */
type ChainingAction = (typeof CHAINING_TERM_ACTIONS)[number];

/** What a chain did. */
export type ChainOutcome =
  /** The terminal names no chain, or its condition did not hold. */
  | { readonly kind: "off" }
  /** The next workflow is in the queue. */
  | { readonly kind: "queued"; readonly workflow: string; readonly queueItemId: string }
  /** The chain was on and could not be followed. */
  | { readonly kind: "skipped"; readonly workflow: string; readonly reason: string };

/** The run fields a chain reads. */
export type ChainRun = Pick<
  Run,
  | "id"
  | "organization_id"
  | "workflow_tag"
  | "workflow_version_pin"
  | "started_by"
  | "pull_request_id"
>;

/** How a run finished, as far as a chain is concerned. */
export interface ChainFinish {
  /** The terminal the run ended at — `stage_key` of its finish. */
  readonly stageKey: string | undefined;
  /** A review run's findings by severity, when the finish carried them. */
  readonly findings: ReviewCounts | undefined;
}

@Injectable()
export class RunChainService {
  /** Where a chain that failed outside its known refusals is logged. */
  private readonly logger = new Logger(RunChainService.name);

  /**
   * @param runs - The pinned workflow document and the transaction.
   * @param execution - The transcript line.
   * @param pullRequests - The draft pull request a run opened.
   * @param pullRequestRuns - The queue write a person's *Run workflow* uses.
   */
  constructor(
    private readonly runs: IngestRepository,
    private readonly execution: RunExecutionRepository,
    private readonly pullRequests: RunPullRequestRepository,
    private readonly pullRequestRuns: PullRequestRunService,
  ) {}

  /**
   * A run finished without failing: follow the chain of the terminal it ended at, if it has one.
   *
   * @param run - The run.
   * @param finish - The terminal it ended at, and a review's findings.
   * @returns What the chain did. Never throws.
   */
  async finished(run: ChainRun, finish: ChainFinish): Promise<ChainOutcome> {
    try {
      const terminal = await this.terminal(run, finish.stageKey);

      if (terminal === undefined) {
        return { kind: "off" };
      }

      const target = await this.target(run, terminal.action, finish.findings);

      if (target === undefined) {
        return { kind: "off" };
      }

      const outcome = await this.queue(run, terminal.chain, target.pullRequestId);

      await this.note(
        run.id,
        outcome.kind === "queued"
          ? `Queued \`${terminal.chain}\` on this run's pull request: ${target.because}.`
          : `\`${terminal.chain}\` was not queued on this run's pull request: ${outcome.reason}`,
        { chain: { terminal: finish.stageKey, workflow: terminal.chain, outcome: outcome.kind } },
      );

      return outcome;
    } catch (error) {
      // Nothing a chain does may fail the finish that triggered it.
      this.logger.error(
        `Run ${run.id}: the chain of its terminal could not be followed.`,
        describeForLog(error),
      );

      return { kind: "off" };
    }
  }

  /**
   * The chaining terminal a run ended at, in the version the run is pinned to.
   *
   * @param run - The run.
   * @param stageKey - The node its finish named.
   * @returns The terminal's action and the workflow it chains, or `undefined` when the run has no
   *   pin, the version is gone, the node is not a terminal that may chain, or it names no chain.
   */
  private async terminal(
    run: ChainRun,
    stageKey: string | undefined,
  ): Promise<{ action: ChainingAction; chain: string } | undefined> {
    const version = run.workflow_version_pin;

    if (version === null || stageKey === undefined) {
      return undefined;
    }

    const pinned = await this.runs.transaction((trx) =>
      this.runs.pinnedDefinition(trx, run.organization_id, run.workflow_tag, version),
    );
    const nodes = (pinned?.definition as { nodes?: unknown } | undefined)?.nodes;
    const node = (Array.isArray(nodes) ? nodes : []).find(
      (candidate: unknown) => (candidate as { id?: unknown } | null)?.id === stageKey,
    ) as
      { type?: unknown; config?: { action?: unknown; options?: { chain?: unknown } } } | undefined;
    const action = CHAINING_TERM_ACTIONS.find((known) => known === node?.config?.action);
    const chain = WorkflowSlugSchema.safeParse(node?.config?.options?.chain);

    return node?.type === "term" && action !== undefined && chain.success
      ? { action, chain: chain.data }
      : undefined;
  }

  /**
   * The pull request a terminal's chain is queued on, and why it fires.
   *
   * @param run - The run.
   * @param action - The terminal's action.
   * @param findings - A review's findings, when the finish carried them.
   * @returns The pull request and the reason, or `undefined` when the chain does not fire: a
   *   review with nothing to fix, or a run with no pull request of the kind the terminal means.
   */
  private async target(
    run: ChainRun,
    action: ChainingAction,
    findings: ReviewCounts | undefined,
  ): Promise<{ pullRequestId: string; because: string } | undefined> {
    if (action === "post_review") {
      return run.pull_request_id === null ||
        findings === undefined ||
        actionableFindings(findings) === 0
        ? undefined
        : {
            pullRequestId: run.pull_request_id,
            because: `the review found ${countsPhrase(findings)}`,
          };
    }

    // The pull request this run opened — never the one a pull-request run was started on, which
    // it did not open and which whatever started that run is already working through.
    const opened = await this.runs.transaction((trx) => this.pullRequests.linked(trx, run));

    return opened === undefined
      ? undefined
      : { pullRequestId: opened.id, because: `it opened pull request #${String(opened.number)}` };
  }

  /**
   * Queue the workflow, confirmed on behalf of the run's starter.
   *
   * @param run - The originating run.
   * @param workflow - The slug to queue.
   * @param pullRequestId - The pull request.
   * @returns `queued`, or `skipped` with the refusal's own sentence.
   */
  private async queue(
    run: ChainRun,
    workflow: string,
    pullRequestId: string,
  ): Promise<Exclude<ChainOutcome, { kind: "off" }>> {
    try {
      const queued = await this.pullRequestRuns.queuePullRequest(
        run.organization_id,
        { pullRequestId, workflow },
        { onBehalfOf: run.started_by },
      );

      return { kind: "queued", workflow, queueItemId: queued.item.id };
    } catch (error) {
      if (error instanceof DomainError) {
        return { kind: "skipped", workflow, reason: error.message };
      }

      if (TicketSourceError.is(error)) {
        return {
          kind: "skipped",
          workflow,
          reason: `the pull request could not be read from its host (${error.errorClass}).`,
        };
      }

      throw error;
    }
  }

  /**
   * Write one `system` line on the run's transcript.
   *
   * @param runId - The run.
   * @param body - The sentence.
   * @param payload - The terminal, the workflow and what happened, structured.
   */
  private async note(runId: string, body: string, payload: Record<string, unknown>): Promise<void> {
    await this.runs.transaction(async (trx) => {
      await this.runs.lockRun(trx, runId);
      await this.execution.appendSystemEvent(trx, runId, body, payload);
    });
  }
}
