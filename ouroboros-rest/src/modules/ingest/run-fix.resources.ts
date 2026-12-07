/**
 * What the fix routes answer (FQ.3, [#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 */

import type { PrCommentMode } from "../ticket-sources/ticket-source.pr";
import type { FeedbackItem } from "./run-fix.format";

/** `POST /internal/runs/:id/feedback` → `200`. */
export interface FeedbackResource {
  /** The numbered list: the description first, then oldest first. May be empty. */
  readonly items: readonly FeedbackItem[];
  /** How many entries did not fit in the list. */
  readonly omitted: number;
  /**
   * Which run of this workflow on this pull request this is, from 1 — the fix round's number.
   */
  readonly round: number;
}

/** `POST /internal/runs/:id/fix-report` → `200`. */
export interface FixReportResource {
  /**
   * Whether the host now holds this run's report comment — always `true`: dry-run does not hold a
   * report back (#2146), and a host refusal is an error, not an answer.
   */
  readonly published: true;
  /** Always `null`; kept so the answer's shape stays the review's. */
  readonly reason: null;
  /** How the comment landed. */
  readonly comment: PrCommentMode;
  /** The comment's page on the host, when the host said. */
  readonly url: string | null;
  /**
   * Whether the pull request's mirror was brought up to the pushed head, so the push is a revision.
   * `false` when nothing was pushed, or when the sync failed — the next sync records it.
   */
  readonly synced: boolean;
}
