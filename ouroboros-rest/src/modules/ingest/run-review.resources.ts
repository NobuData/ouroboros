/**
 * What publishing a review run's findings answers (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)).
 */

import type { PrCommentMode, PrReviewMode } from "../ticket-sources/ticket-source.pr";

/** Why nothing was posted, when nothing was. */
export type ReviewUnpublishedReason = "dry_run" | "reviews_unsupported";

/** `POST /internal/runs/:id/review` → `200`. */
export interface ReviewPublishedResource {
  /** Whether the host now holds this head commit's review and the summary. */
  readonly published: boolean;
  /**
   * Why nothing was posted: `dry_run` (the repository is in dry-run — nothing reaches the host)
   * or `reviews_unsupported` (the source declares no inline reviews). `null` when `published`.
   */
  readonly reason: ReviewUnpublishedReason | null;
  /**
   * `created` when this request posted the review; `unchanged` when the head commit already had
   * one, or when there were no findings to post inline. `null` when nothing was posted.
   */
  readonly review: PrReviewMode | null;
  /** What happened to the one summary comment. `null` when nothing was posted. */
  readonly summary: PrCommentMode | null;
  /** The summary comment's page on the host, when the host said. */
  readonly url: string | null;
}
