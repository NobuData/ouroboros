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
  /** Whether the host now holds this run's report comment. */
  readonly published: boolean;
  /** Why nothing was posted: `dry_run`. `null` when `published`. */
  readonly reason: "dry_run" | null;
  /** How the comment landed. `null` when nothing was posted. */
  readonly comment: PrCommentMode | null;
  /** The comment's page on the host, when the host said. */
  readonly url: string | null;
  /**
   * Whether the pull request's mirror was brought up to the pushed head, so the push is a revision.
   * `false` when nothing was pushed, or when the sync failed — the next sync records it.
   */
  readonly synced: boolean;
}
