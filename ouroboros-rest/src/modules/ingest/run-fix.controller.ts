/**
 * The engine's two calls for a fix run (FQ.3,
 * [#2116](https://github.com/NobuData/ouroboros/issues/2116)). `run-fix.service.ts` is the
 * contract; these are its routes, behind the internal key like every engine call.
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
import { RUN_FEEDBACK_ROUTE, RUN_FIX_REPORT_ROUTE, RUNS_PATH } from "../internal/internal.paths";
import { RunIdParams } from "./ingest.dto";
import { CollectFeedbackDto, PublishFixReportDto } from "./run-fix.dto";
import type { FeedbackResource, FixReportResource } from "./run-fix.resources";
import { RunFixService } from "./run-fix.service";

@InternalOnly()
@AllowAnonymous()
@Controller({ path: RUNS_PATH, version: VERSION_NEUTRAL })
export class RunFixController {
  /** @param fixes - Where the contract is. */
  constructor(private readonly fixes: RunFixService) {}

  /**
   * Collect the pull request's description, review comments and conversation as one numbered
   * list, each item tiered by its author's trust.
   *
   * @param params - The run.
   * @param request - The epoch.
   * @returns The list, how many entries did not fit, and the round.
   */
  @Post(RUN_FEEDBACK_ROUTE)
  @HttpCode(HttpStatus.OK)
  async collect(
    @Param() params: RunIdParams,
    @Body() request: CollectFeedbackDto,
  ): Promise<FeedbackResource> {
    return this.fixes.collect(params.id, request);
  }

  /**
   * Leave the run's report as one comment — or answer why nothing was posted (dry-run) — and
   * record the push as a revision.
   *
   * @param params - The run.
   * @param request - The epoch, the pushed commit, the model and every item's outcome.
   * @returns Whether the host holds the comment now, and how it landed.
   */
  @Post(RUN_FIX_REPORT_ROUTE)
  @HttpCode(HttpStatus.OK)
  async report(
    @Param() params: RunIdParams,
    @Body() request: PublishFixReportDto,
  ): Promise<FixReportResource> {
    return this.fixes.report(params.id, request);
  }
}
