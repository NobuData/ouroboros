import { describe, expect, it } from "vitest";

import type { RoutingMatrix } from "@/app/api/routing";
import {
  MODEL_ROUTING_HREF,
  NO_ROUTE_NOTICE,
  NO_ROUTE_PANEL_NOTE,
  estimationRouteMissing,
} from "@/app/issues/estimation-route";

/** When the page says no route lets an issue be sized, and what it names (#2160). */

/** A matrix holding these kinds, each routed or not. */
function matrix(kinds: Record<string, boolean>) {
  return {
    ok: true as const,
    value: {
      taskKinds: Object.entries(kinds).map(([name, routed]) => ({
        name,
        route: routed ? {} : null,
      })),
    } as unknown as RoutingMatrix,
  };
}

describe("estimationRouteMissing", () => {
  it("is true while neither implement nor docs has a route", () => {
    expect(estimationRouteMissing(matrix({ implement: false, docs: false, plan: true }))).toBe(true);
    expect(estimationRouteMissing(matrix({}))).toBe(true);
  });

  it("is false once either has one", () => {
    expect(estimationRouteMissing(matrix({ implement: true, docs: false }))).toBe(false);
    expect(estimationRouteMissing(matrix({ implement: false, docs: true }))).toBe(false);
  });

  it("claims nothing when the routing could not be read", () => {
    expect(estimationRouteMissing({ ok: false, reason: "down" })).toBe(false);
  });
});

describe("the copy", () => {
  it("names both task kinds and where to route them", () => {
    for (const copy of [NO_ROUTE_NOTICE, NO_ROUTE_PANEL_NOTE]) {
      expect(copy).toContain("implement");
      expect(copy).toContain("docs");
    }

    expect(MODEL_ROUTING_HREF).toBe("/models");
  });
});
