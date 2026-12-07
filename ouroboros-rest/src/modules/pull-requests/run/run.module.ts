/**
 * Queueing a workflow on a pull request (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)) — one route,
 * `POST /api/v1/pull-requests/queue`.
 *
 * A module of its own rather than a provider of `PullRequestsModule`, because it is where the PR
 * plane meets the queue: it imports `PullRequestsModule` for the mirror sync, `BacklogModule` for
 * the queue write (and, through it, admission's confirmation and waiting reasons) and
 * `WorkflowsModule` for the workspace's offered workflows. Neither of the first two imports the
 * other, and this keeps it so.
 */

import { Module } from "@nestjs/common";

import { BacklogModule } from "../../backlog/backlog.module";
import { DbModule } from "../../db/db.module";
import { WorkflowsModule } from "../../workflows/workflows.module";
import { PullRequestsModule } from "../pull-requests.module";
import { PullRequestRunController } from "./run.controller";
import { PullRequestRunRepository } from "./run.repository";
import { PullRequestRunService } from "./run.service";

@Module({
  imports: [DbModule, BacklogModule, PullRequestsModule, WorkflowsModule],
  controllers: [PullRequestRunController],
  providers: [PullRequestRunRepository, PullRequestRunService],
  // The ingest surface queues through it when a run's workflow chains another (FQ.2, #2115).
  exports: [PullRequestRunService],
})
export class PullRequestRunsModule {}
