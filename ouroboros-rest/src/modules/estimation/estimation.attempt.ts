/**
 * The record an issue keeps of its latest estimation (#2207) — pure, so every transition is
 * tested without a database.
 *
 * An issue being sized used to read only **estimating…**; which model it was sent to, how many
 * engine calls it made and why they failed went to the service log alone. The orchestrator now
 * builds one {@link EstimationAttemptDocument} per estimation with these functions and writes it
 * to `github_issues.estimation_attempt` (V166) as it goes, for the issue panel to show.
 *
 * **A summary, never the request.** Nothing here takes issue text, a prompt or an engine body:
 * the inputs are a model label, a count, an instant and a short reason. {@link MAX_NOTE_LENGTH}
 * bounds each sentence, and V166's size check bounds the whole.
 */

import type {
  EstimationAttemptDocument,
  EstimationAttemptOutcome,
  SizingStatus,
} from "../db/schema";
import { MODEL_DEFAULT_KINDS } from "./estimation.context";

/**
 * What {@link withModel} reads of `estimation.model.ts`'s `EstimationModelChoice` — the model's
 * label, or why there is none. Declared here rather than imported, so this pure module depends
 * on nothing that depends on the repository.
 */
export type ChosenModel =
  | { readonly model: { readonly label: string }; readonly unavailable?: undefined }
  | { readonly model?: undefined; readonly unavailable: string };

/** The longest sentence a record keeps; longer ones are cut with an ellipsis. */
export const MAX_NOTE_LENGTH = 500;

/** What a failed call is recorded as when the engine client gave no diagnosis. */
export const UNKNOWN_ENGINE_FAILURE = "the engine call failed";

/**
 * Why an issue was given back unsized: the workspace routes no model an estimate could name.
 * Built from {@link MODEL_DEFAULT_KINDS}, so it names the task kinds the estimator reads.
 */
export const NO_ROUTE_REASON =
  `This workspace has no model route for ${Object.values(MODEL_DEFAULT_KINDS).join(" or ")}, ` +
  "so there is no model an estimate could name. Add a route under Models, then re-estimate.";

/**
 * A sentence, cut to {@link MAX_NOTE_LENGTH}.
 *
 * @param text - The sentence.
 * @returns It, or its first {@link MAX_NOTE_LENGTH} characters ending in `…`.
 */
export function clip(text: string): string {
  return text.length <= MAX_NOTE_LENGTH ? text : `${text.slice(0, MAX_NOTE_LENGTH - 1)}…`;
}

/**
 * A new estimation, as it starts.
 *
 * @param now - When the estimator claimed the issue.
 * @returns The record: `running`, no model chosen yet, no calls made.
 */
export function startedAttempt(now: Date): EstimationAttemptDocument {
  return {
    outcome: "running",
    started_at: now.toISOString(),
    ended_at: null,
    model: null,
    model_unavailable: null,
    attempts: 0,
    last_error: null,
  };
}

/**
 * The record once a model has been chosen.
 *
 * @param record - The record so far.
 * @param choice - The model, or why there is none.
 * @returns The record naming the model's label, or the reason there is none.
 */
export function withModel(
  record: EstimationAttemptDocument,
  choice: ChosenModel,
): EstimationAttemptDocument {
  return choice.model === undefined
    ? { ...record, model: null, model_unavailable: clip(choice.unavailable) }
    : { ...record, model: clip(choice.model.label), model_unavailable: null };
}

/**
 * The record after a call to the engine failed.
 *
 * @param record - The record so far.
 * @param attempt - Which call it was, counting from 1.
 * @param reason - Why it failed, or `undefined` for {@link UNKNOWN_ENGINE_FAILURE}.
 * @returns The record with the count and the reason.
 */
export function withFailure(
  record: EstimationAttemptDocument,
  attempt: number,
  reason: string | undefined,
): EstimationAttemptDocument {
  return { ...record, attempts: attempt, last_error: clip(reason ?? UNKNOWN_ENGINE_FAILURE) };
}

/**
 * The record as the estimation ends.
 *
 * @param record - The record so far.
 * @param outcome - Where it ended: `sized` or `needs_human`.
 * @param now - When.
 * @param attempts - How many calls it made, when it is known here; otherwise the count already
 *   recorded is kept.
 * @returns The record, ended.
 */
export function endedAttempt(
  record: EstimationAttemptDocument,
  outcome: Exclude<EstimationAttemptOutcome, "running" | "no_route">,
  now: Date,
  attempts: number = record.attempts,
): EstimationAttemptDocument {
  return { ...record, outcome, ended_at: now.toISOString(), attempts };
}

/**
 * The record of an issue given back unsized because nothing can size it yet.
 *
 * @param now - When.
 * @returns The record: `no_route`, ended, no calls made, the reason as `model_unavailable`.
 */
export function noRouteAttempt(now: Date): EstimationAttemptDocument {
  return {
    ...startedAttempt(now),
    outcome: "no_route",
    ended_at: now.toISOString(),
    model_unavailable: NO_ROUTE_REASON,
  };
}

/**
 * How long an issue may read `estimating` without progress before a person may ask again (#2207).
 *
 * Shorter than the recovery sweep's `OURO_ESTIMATION_STALE_SECONDS`: the sweep re-queues by
 * itself and must not race work that is merely slow, while this only lets a person press
 * **Re-estimate**. Work this process is still doing is not duplicated either way — the queue
 * refuses a second job for an issue it holds.
 */
export const ESTIMATION_STUCK_AFTER_MS = 120_000;

/**
 * Has this issue read `estimating` for longer than {@link ESTIMATION_STUCK_AFTER_MS}?
 *
 * @param sizingStatus - Where the issue is.
 * @param touchedAt - When its row last changed.
 * @param now - The clock.
 * @returns `true` only for an `estimating` issue with no progress for that long.
 */
export function isStuck(sizingStatus: SizingStatus, touchedAt: Date, now: Date): boolean {
  return (
    sizingStatus === "estimating" && now.getTime() - touchedAt.getTime() > ESTIMATION_STUCK_AFTER_MS
  );
}

/** What the issue panel is told about an estimation — `IssueEstimation` in `openapi.yaml`. */
export interface IssueEstimation {
  /** `queued` while requested and not yet started; otherwise the record's outcome. */
  readonly outcome: EstimationAttemptOutcome | "queued";
  /** When it started, or — while `queued` — when it was requested. ISO-8601. */
  readonly since: string;
  /** When it ended, or `null`. */
  readonly endedAt: string | null;
  /** The model the request named, or `null`. */
  readonly model: string | null;
  /** Why it named none, or `null`. */
  readonly modelUnavailable: string | null;
  /** Engine calls made so far. */
  readonly attempts: number;
  /** The last failed call's short reason, or `null`. */
  readonly lastError: string | null;
  /** Whether it has read `estimating` with no progress for longer than two minutes. */
  readonly stuck: boolean;
}

/**
 * An issue's estimation, as the panel is told it.
 *
 * @param sizingStatus - Where the issue is.
 * @param record - `github_issues.estimation_attempt`, or `null`.
 * @param touchedAt - When the row last changed: the request's time for a `queued` issue, and
 *   what `stuck` is measured from.
 * @param now - The clock.
 * @returns The summary; `null` when there is no record and nothing is waiting. A record that
 *   says `running` on an issue that is no longer `estimating` is shown as it stands — the
 *   status is the truth, and the record what the last estimation got to.
 */
export function issueEstimation(
  sizingStatus: SizingStatus,
  record: EstimationAttemptDocument | null,
  touchedAt: Date,
  now: Date,
): IssueEstimation | null {
  const stuck = isStuck(sizingStatus, touchedAt, now);

  if (record === null) {
    return sizingStatus === "estimating"
      ? {
          outcome: "queued",
          since: touchedAt.toISOString(),
          endedAt: null,
          model: null,
          modelUnavailable: null,
          attempts: 0,
          lastError: null,
          stuck,
        }
      : null;
  }

  return {
    outcome: record.outcome,
    since: record.started_at,
    endedAt: record.ended_at,
    model: record.model,
    modelUnavailable: record.model_unavailable,
    attempts: record.attempts,
    lastError: record.last_error,
    stuck,
  };
}
