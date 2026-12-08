import Link from "next/link";

import { MODEL_ROUTING_HREF, MODEL_ROUTING_LABEL, NO_ROUTE_NOTICE } from "./estimation-route";

/**
 * The notice over the backlog while no route lets an issue be sized (#2160), with the link to
 * where one is added. Drawn above the table, so it stands over the rows and the empty states alike.
 *
 * @returns The notice.
 */
export function RouteNotice() {
  return (
    <p className="issues-route" role="status">
      {NO_ROUTE_NOTICE} <Link href={MODEL_ROUTING_HREF}>{MODEL_ROUTING_LABEL}</Link>
    </p>
  );
}
