/**
 * The engine asks to publish a review run's findings (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)). `run-review.service.ts` is the
 * contract; this is its one route, behind the internal key like every engine call.
 */

import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  VERSION_NEUTRAL,
} from "@nestjs/common";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";

import { InternalOnly } from "../internal/internal.decorators";
import { RUN_REVIEW_ROUTE, RUNS_PATH } from "../internal/internal.paths";
import { RunIdParams } from "./ingest.dto";
import { PublishReviewDto } from "./run-review.dto";
import type { ReviewPublishedResource } from "./run-review.resources";
import { RunReviewService } from "./run-review.service";

@InternalOnly()
@AllowAnonymous()
@Controller({ path: RUNS_PATH, version: VERSION_NEUTRAL })
export class RunReviewController {
  /** @param reviews - Where the contract is. */
  constructor(private readonly reviews: RunReviewService) {}

  /**
   * Publish the run's findings as one comment-only review and one summary — dry-run or not
   * (#2146) — or answer why nothing was posted (a source without inline reviews).
   *
   * @param params - The run.
   * @param request - The epoch, the head commit, the model and the findings.
   * @returns Whether the host holds the review now, and how it and the summary landed.
   */
  @Post(RUN_REVIEW_ROUTE)
  @HttpCode(HttpStatus.OK)
  async publish(
    @Param() params: RunIdParams,
    @Body() request: PublishReviewDto,
  ): Promise<ReviewPublishedResource> {
    return this.reviews.publish(params.id, request);
  }
}
