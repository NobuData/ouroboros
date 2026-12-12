import { describe, expect, it } from "vitest";

import type { IssueEstimation } from "@/app/api/backlog";
import {
  ESTIMATION_ROW_LABELS,
  MODEL_NOT_CHOSEN,
  modelLabel,
  sinceLabel,
  sinceRowLabel,
} from "@/app/issues/estimation-view";

/** A running estimation; each case overrides what it is about. */
function estimation(over: Partial<IssueEstimation> = {}): IssueEstimation {
  return {
    outcome: "running",
    since: "2026-12-09T15:00:00.000Z",
    endedAt: null,
    model: null,
    modelUnavailable: null,
    attempts: 0,
    lastError: null,
    stuck: false,
    ...over,
  };
}

const NOW = Date.parse("2026-12-09T15:03:00.000Z") / 1000;

describe("the Estimation block's words (#2207)", () => {
  it("names the model, else why there is none, else that none is chosen yet", () => {
    expect(modelLabel(estimation({ model: "claude-sonnet-5-5" }))).toBe("claude-sonnet-5-5");
    expect(modelLabel(estimation({ modelUnavailable: "No route resolves." }))).toBe(
      "No route resolves.",
    );
    expect(modelLabel(estimation())).toBe(MODEL_NOT_CHOSEN);
  });

  it("reads the time as a request's while queued and a start's otherwise", () => {
    expect(sinceRowLabel(estimation({ outcome: "queued" }))).toBe(ESTIMATION_ROW_LABELS.requested);
    expect(sinceRowLabel(estimation())).toBe(ESTIMATION_ROW_LABELS.since);
  });

  it("prints how long ago it started, and a dash for an unreadable instant", () => {
    expect(sinceLabel("2026-12-09T15:00:00.000Z", NOW)).toMatch(/^3m.* ago$/);
    expect(sinceLabel("not a date", NOW)).toBe("—");
  });
});
