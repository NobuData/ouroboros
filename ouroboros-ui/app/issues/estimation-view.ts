/**
 * The words of the issue panel's **Estimation** block
 * ([#2207](https://github.com/NobuData/ouroboros/issues/2207)) — pure, so every line is tested
 * without rendering.
 *
 * An issue being sized used to read only *estimating…*. The block says which model the request
 * named (or why none), when it started, how many engine calls it made and why the last one
 * failed, from the summary `GET /api/v1/backlog/{id}` returns as `estimation`.
 */

import type { IssueEstimation } from "@/app/api/backlog";

import { age } from "./table";

/** The block's eyebrow. */
export const ESTIMATION_EYEBROW = "Estimation";

/** What each outcome reads as. */
export const ESTIMATION_OUTCOME_LABEL: Readonly<Record<IssueEstimation["outcome"], string>> = {
  queued: "Waiting for the estimator",
  running: "Running",
  sized: "Sized",
  needs_human: "Gave up — needs a human",
  no_route: "Not run — no model route",
};

/** The rows' labels. */
export const ESTIMATION_ROW_LABELS = {
  status: "Status",
  since: "Started",
  requested: "Requested",
  model: "Model",
  calls: "Engine calls",
  error: "Last error",
} as const;

/** What the model row reads before a model has been chosen. */
export const MODEL_NOT_CHOSEN = "Not chosen yet";

/** The note under a stuck estimation. */
export const ESTIMATION_STUCK_NOTE =
  "This issue has been estimating for over two minutes with no progress. " +
  "Re-estimate it to ask again; the service log has the full error.";

/**
 * When it started, as the block prints it.
 *
 * @param since The record's `since`.
 * @param nowSeconds What time it is, in whole seconds since the epoch.
 * @returns `3m ago`, or `—` for an instant that cannot be read.
 */
export function sinceLabel(since: string, nowSeconds: number): string {
  const at = Date.parse(since);

  return Number.isNaN(at) ? "—" : `${age(Math.max(0, nowSeconds - at / 1000))} ago`;
}

/**
 * The model row.
 *
 * @param estimation The summary.
 * @returns The model's name, or why there is none, or {@link MODEL_NOT_CHOSEN}.
 */
export function modelLabel(estimation: IssueEstimation): string {
  return estimation.model ?? estimation.modelUnavailable ?? MODEL_NOT_CHOSEN;
}

/**
 * Whether the time row is a request's time rather than a start's.
 *
 * @param estimation The summary.
 * @returns The row's label.
 */
export function sinceRowLabel(estimation: IssueEstimation): string {
  return estimation.outcome === "queued"
    ? ESTIMATION_ROW_LABELS.requested
    : ESTIMATION_ROW_LABELS.since;
}
