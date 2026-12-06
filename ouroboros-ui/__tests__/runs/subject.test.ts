import { describe, expect, it } from "vitest";

import { subjectKey, subjectKind } from "@/app/runs/subject";

/**
 * What a run or a queued item is about (#2114), and how every surface names it. An issue and a
 * pull request share one number space on their host, so the key says which it is.
 */

describe("what a run is about", () => {
  it("is an issue when the answer names no subject — every run before pull-request runs", () => {
    expect(subjectKind({})).toBe("issue");
    expect(subjectKind({ subject: undefined })).toBe("issue");
  });

  it("is what the contract's subject says", () => {
    expect(subjectKind({ subject: { type: "issue", number: 482, pullRequestId: null } })).toBe(
      "issue",
    );
    expect(
      subjectKind({
        subject: { type: "pull_request", number: 514, pullRequestId: "5eed003a" },
      }),
    ).toBe("pull_request");
  });
});

describe("a subject's key", () => {
  it("is the bare number for an issue, as every row has always drawn it", () => {
    expect(subjectKey(482)).toBe("#482");
    expect(subjectKey(482, "issue")).toBe("#482");
  });

  it("says PR for a pull request, so the two cannot be mistaken for each other", () => {
    expect(subjectKey(514, "pull_request")).toBe("PR #514");
  });
});
