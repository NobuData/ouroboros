/**
 * Issues left `unsized` for want of a route are sized when the route appears.
 *
 * FS.4 ([#2160](https://github.com/NobuData/ouroboros/issues/2160)). Estimation names the model an
 * issue would run on, read from the workspace's `implement` and `docs` routes
 * (`estimation.context.ts`). With neither, the issue is left `unsized`, and before this nothing
 * asked again until a person pressed **Re-estimate all**. So a workspace that connected its source
 * before its model route saw an unsized backlog.
 *
 * ```
 * routes saved ─▶ does a model resolve now? ─ no ─▶ nothing
 *                          └ yes ─▶ every unsized issue ─▶ EstimationOrchestrator.enqueue
 * ```
 *
 * **It does not claim the rows.** The orchestrator claims each one as it starts it, and its queue
 * refuses an issue it already holds, so a second save while the first is draining adds nothing.
 *
 * **It never delays the save.** The listener returns at once; what fails here is logged and the
 * issues stay `unsized` for the next save, a re-sync or **Re-estimate all**.
 */

import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";

import { describeForLog } from "../errors/failure";
import { RouteSaveListeners, type RouteSaveListener } from "../routing/route.listeners";
import { EstimationContextService } from "./estimation.context";
import { EstimationOrchestrator } from "./estimation.orchestrator";
import { EstimationRepository } from "./estimation.repository";

@Injectable()
export class UnsizedBacklogEstimator implements RouteSaveListener, OnModuleInit, OnModuleDestroy {
  /** Where what was queued, and what failed, is said. */
  private readonly logger = new Logger(UnsizedBacklogEstimator.name);

  /** Unregisters this listener, once registered. */
  private unregister?: () => void;

  /**
   * @param routes - Announces committed route saves.
   * @param context - Says whether any model resolves for the workspace now.
   * @param issues - Reads the unsized issues.
   * @param orchestrator - Sizes them.
   */
  constructor(
    private readonly routes: RouteSaveListeners,
    private readonly context: EstimationContextService,
    private readonly issues: EstimationRepository,
    private readonly orchestrator: EstimationOrchestrator,
  ) {}

  /** Start listening for route saves. */
  onModuleInit(): void {
    this.unregister = this.routes.add(this);
  }

  /** Stop listening. */
  onModuleDestroy(): void {
    this.unregister?.();
  }

  /**
   * @param organizationId - The workspace whose routes changed. Returns at once; the work runs on.
   */
  routesSaved(organizationId: string): void {
    void this.estimateUnsized(organizationId).catch((error: unknown) => {
      this.logger.error(
        `Could not queue the unsized issues of workspace ${organizationId} after a route save.`,
        describeForLog(error),
      );
    });
  }

  /**
   * Queue every unsized issue of a workspace, when a model resolves for it.
   *
   * @param organizationId - The workspace.
   * @returns How many issues were queued: zero when nothing resolves or nothing is unsized.
   */
  async estimateUnsized(organizationId: string): Promise<number> {
    const unsized = await this.issues.unsizedIssues(organizationId);

    if (unsized.length === 0) {
      return 0;
    }

    if ((await this.context.forWorkspace(organizationId)) === undefined) {
      return 0;
    }

    const queued = unsized.filter((id) => this.orchestrator.enqueue(id)).length;

    if (queued > 0) {
      this.logger.log(
        `Routes saved for workspace ${organizationId}: queued ${String(queued)} unsized ` +
          "issue(s) for estimation.",
      );
    }

    return queued;
  }
}
