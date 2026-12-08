/**
 * Who hears that a workspace's routes changed.
 *
 * FS.4 ([#2160](https://github.com/NobuData/ouroboros/issues/2160)). A route that appears can make
 * work possible that was waiting for one: issues the estimator left `unsized` because no model
 * resolved. Routing cannot import estimation (estimation imports routing), so routing announces and
 * estimation registers: the shape `pull-requests/gates/gate.listeners.ts` uses.
 *
 * Told **after** the save's transaction commits, so a listener reads the routes as they now stand.
 * A listener that throws is logged and costs only itself: the save has already succeeded.
 */

import { Injectable, Logger } from "@nestjs/common";

import { describeForLog } from "../errors/failure";

/** Whoever wants to hear that routes were saved. */
export interface RouteSaveListener {
  /**
   * @param organizationId - The workspace whose routes changed.
   */
  routesSaved(organizationId: string): void;
}

/** The registry. See this file's header. */
@Injectable()
export class RouteSaveListeners {
  /** Where a listener's failure is named. */
  private readonly logger = new Logger(RouteSaveListeners.name);

  /** Everyone registered. */
  private readonly listeners = new Set<RouteSaveListener>();

  /**
   * Register a listener.
   *
   * @param listener - Who wants to hear.
   * @returns A function that unregisters it.
   */
  add(listener: RouteSaveListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Tell every listener. A listener that throws is logged; the others still hear.
   *
   * @param organizationId - The workspace whose routes changed.
   */
  emit(organizationId: string): void {
    for (const listener of this.listeners) {
      try {
        listener.routesSaved(organizationId);
      } catch (error) {
        this.logger.error(
          `A route-save listener failed for workspace ${organizationId}.`,
          describeForLog(error),
        );
      }
    }
  }
}
