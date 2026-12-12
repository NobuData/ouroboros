import {
  clip,
  endedAttempt,
  ESTIMATION_STUCK_AFTER_MS,
  isStuck,
  issueEstimation,
  MAX_NOTE_LENGTH,
  NO_ROUTE_REASON,
  noRouteAttempt,
  startedAttempt,
  UNKNOWN_ENGINE_FAILURE,
  withFailure,
  withModel,
} from "./estimation.attempt";

const START = new Date("2026-12-09T15:00:00.000Z");
const LATER = new Date("2026-12-09T15:03:00.000Z");

describe("an estimation's record (#2207)", () => {
  it("starts running, with no model and no calls", () => {
    expect(startedAttempt(START)).toEqual({
      outcome: "running",
      started_at: "2026-12-09T15:00:00.000Z",
      ended_at: null,
      model: null,
      model_unavailable: null,
      attempts: 0,
      last_error: null,
    });
  });

  it("names the chosen model by its label, or why there is none", () => {
    const started = startedAttempt(START);
    const named = withModel(started, {
      model: {
        alias: "fast",
        label: "claude-haiku-5-5",
        resolutionVersion: "v1",
        costCapCents: null,
      },
    } as never);

    expect(named).toMatchObject({ model: "claude-haiku-5-5", model_unavailable: null });
    expect(withModel(named, { unavailable: "No route resolves." })).toMatchObject({
      model: null,
      model_unavailable: "No route resolves.",
    });
  });

  it("counts a failed call with its reason, or a generic one", () => {
    const started = startedAttempt(START);

    expect(withFailure(started, 1, "the engine responded 503")).toMatchObject({
      attempts: 1,
      last_error: "the engine responded 503",
    });
    expect(withFailure(started, 2, undefined).last_error).toBe(UNKNOWN_ENGINE_FAILURE);
  });

  it("ends with an outcome and an instant, keeping the count unless given one", () => {
    const failed = withFailure(startedAttempt(START), 1, "x");

    expect(endedAttempt(failed, "needs_human", LATER)).toMatchObject({
      outcome: "needs_human",
      ended_at: "2026-12-09T15:03:00.000Z",
      attempts: 1,
    });
    expect(endedAttempt(failed, "sized", LATER, 2).attempts).toBe(2);
  });

  it("records an issue given back for want of a route, ended, with the reason", () => {
    expect(noRouteAttempt(START)).toMatchObject({
      outcome: "no_route",
      ended_at: "2026-12-09T15:00:00.000Z",
      attempts: 0,
      model_unavailable: NO_ROUTE_REASON,
    });
    expect(NO_ROUTE_REASON).toContain("implement or docs");
  });

  it("cuts a long sentence so the record stays a summary", () => {
    const long = "x".repeat(MAX_NOTE_LENGTH + 50);

    expect(clip(long)).toHaveLength(MAX_NOTE_LENGTH);
    expect(clip(long).endsWith("…")).toBe(true);
    expect(clip("short")).toBe("short");
    expect(withFailure(startedAttempt(START), 1, long).last_error).toHaveLength(MAX_NOTE_LENGTH);
  });
});

describe("a stuck estimation", () => {
  it("is one estimating with no progress for longer than two minutes", () => {
    const touched = START;

    expect(
      isStuck("estimating", touched, new Date(START.getTime() + ESTIMATION_STUCK_AFTER_MS)),
    ).toBe(false);
    expect(
      isStuck("estimating", touched, new Date(START.getTime() + ESTIMATION_STUCK_AFTER_MS + 1)),
    ).toBe(true);
    expect(
      isStuck("sized", touched, new Date(START.getTime() + 10 * ESTIMATION_STUCK_AFTER_MS)),
    ).toBe(false);
  });
});

describe("what the panel is told", () => {
  it("is nothing for an issue with no record that is not waiting", () => {
    expect(issueEstimation("sized", null, START, LATER)).toBeNull();
  });

  it("is queued, since the request, for an estimating issue with no record", () => {
    expect(issueEstimation("estimating", null, START, LATER)).toEqual({
      outcome: "queued",
      since: "2026-12-09T15:00:00.000Z",
      endedAt: null,
      model: null,
      modelUnavailable: null,
      attempts: 0,
      lastError: null,
      stuck: true,
    });
  });

  it("is the record, in this API's names", () => {
    const record = endedAttempt(
      withFailure(withModel(startedAttempt(START), { unavailable: "none" }), 1, "boom"),
      "needs_human",
      LATER,
    );

    expect(issueEstimation("needs_human", record, LATER, LATER)).toEqual({
      outcome: "needs_human",
      since: "2026-12-09T15:00:00.000Z",
      endedAt: "2026-12-09T15:03:00.000Z",
      model: null,
      modelUnavailable: "none",
      attempts: 1,
      lastError: "boom",
      stuck: false,
    });
  });
});
