import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The account menu's release read (EQ.1, [#1610](https://github.com/NobuData/ouroboros/issues/1610)).
 *
 * The action takes no arguments and reads REST's anonymous heartbeat, so the security case is
 * that there is nothing to forge; what remains is the answer and the quiet failure.
 */

/** What the heartbeat answers, per case. */
const get = vi.fn();

vi.mock("@/app/api/server", () => ({ anonymousApi: () => ({ GET: get }) }));

const { readStackRelease } = await import("@/app/shell/release-actions");

/**
 * A heartbeat answer as openapi-fetch resolves it.
 *
 * @param release What REST reports.
 * @returns The `{ data, response }` pair.
 */
function heartbeat(release: string) {
  return {
    data: { service: "ouroboros-rest", version: "0.43.16", release, status: "ok", uptimeSeconds: 1 },
    response: new Response(null, { status: 200 }),
  };
}

describe("readStackRelease", () => {
  beforeEach(() => {
    get.mockReset();
  });

  it("reads the heartbeat, and only the heartbeat", async () => {
    get.mockResolvedValue(heartbeat("v0.1.0"));

    await readStackRelease();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/api/v1");
  });

  it("answers with the release REST reports", async () => {
    get.mockResolvedValue(heartbeat("v0.1.0"));

    await expect(readStackRelease()).resolves.toBe("v0.1.0");
  });

  it("passes unreleased through as it is", async () => {
    get.mockResolvedValue(heartbeat("unreleased"));

    await expect(readStackRelease()).resolves.toBe("unreleased");
  });

  it("answers null when REST refuses", async () => {
    get.mockResolvedValue({
      error: { code: "internal", message: "down" },
      response: new Response(null, { status: 503 }),
    });

    await expect(readStackRelease()).resolves.toBeNull();
  });

  it("answers null when REST cannot be reached", async () => {
    get.mockRejectedValue(new TypeError("fetch failed"));

    await expect(readStackRelease()).resolves.toBeNull();
  });
});
