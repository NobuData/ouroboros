/**
 * The model route sizing needs, and what the page says when there is none (#2160).
 *
 * The estimator names the model an issue would run on, read from the workspace's route for the
 * `implement` or `docs` task kind. With neither, every issue stays `unsized`, whatever a reader
 * presses; a route is what changes it, and the service then sizes the waiting issues by itself.
 * So the page names the two task kinds and links to **Model routing**.
 */

import type { Reading } from "@/app/api/reading";
import type { RoutingMatrix } from "@/app/api/routing";
import { MODELS_PATH } from "@/app/paths";

/** The task kinds whose route sizing reads. One of them is enough. */
export const ESTIMATION_TASK_KINDS: readonly string[] = ["implement", "docs"];

/** The notice over the backlog. */
export const NO_ROUTE_NOTICE =
  "No model route for implement or docs, so issues stay unsized. " +
  "They are sized by themselves once either has one.";

/** The detail panel's title over an unsized issue while there is no route. */
export const NO_ROUTE_PANEL_TITLE = "Not sized: no model route";

/** The note under {@link NO_ROUTE_PANEL_TITLE}. */
export const NO_ROUTE_PANEL_NOTE =
  "Sizing needs a route for the implement or docs task. Add one on Model routing and this " +
  "issue is sized by itself.";

/** The link both places draw. */
export const MODEL_ROUTING_LABEL = "Open Model routing →";

/** Where it goes. */
export const MODEL_ROUTING_HREF = MODELS_PATH;

/**
 * Whether the workspace has no route that sizing can read.
 *
 * @param matrix The routing matrix, or why it could not be read.
 * @returns `true` only when the matrix was read and neither task kind has a route. An unread
 *   matrix answers `false`: the page does not claim a route is missing when it does not know.
 */
export function estimationRouteMissing(matrix: Reading<RoutingMatrix>): boolean {
  if (!matrix.ok) return false;

  return !matrix.value.taskKinds.some(
    (kind) => ESTIMATION_TASK_KINDS.includes(kind.name) && kind.route !== null,
  );
}
