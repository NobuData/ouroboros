import {
  REVIEW_SUMMARY_KEY,
  actionableFindings,
  countFindings,
  countsPhrase,
  inlineCommentBody,
  reviewBody,
  reviewKey,
  summaryBody,
  type ReviewFacts,
  type ReviewFinding,
} from "./run-review.format";
import { PR_COMMENT_KEY } from "../ticket-sources/ticket-source.pr";

/**
 * A review's texts (FQ.2, [#2115](https://github.com/NobuData/ouroboros/issues/2115)): each inline
 * comment's severity tag and suggestion block, the summary's counts and attribution, and the keys
 * the host dedupes on.
 */

const HEAD = "5f0c1b6f3b6f4f0e9c1d2a3b4c5d6e7f80910a1b";

/** One finding. */
function finding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    path: "src/watchdog.c",
    line: 12,
    severity: "critical",
    body: "The 200 ms kick is past the 150 ms window.",
    ...overrides,
  };
}

/** A review of three findings and one dropped. */
function facts(overrides: Partial<ReviewFacts> = {}): ReviewFacts {
  return {
    headSha: HEAD,
    findings: [
      finding(),
      finding({ severity: "suggestion", line: 14 }),
      finding({ severity: "nit", line: 15 }),
    ],
    dropped: 1,
    workflowTag: "code-review",
    workflowVersion: 3,
    model: "claude-sonnet-5-5",
    ...overrides,
  };
}

describe("counting findings", () => {
  it("counts every severity, zero included", () => {
    expect(countFindings([])).toEqual({ critical: 0, suggestion: 0, nit: 0 });
    expect(countFindings(facts().findings)).toEqual({ critical: 1, suggestion: 1, nit: 1 });
  });

  it("calls critical and suggestion findings actionable, and nits not", () => {
    expect(actionableFindings({ critical: 0, suggestion: 0, nit: 9 })).toBe(0);
    expect(actionableFindings({ critical: 1, suggestion: 2, nit: 9 })).toBe(3);
  });

  it("phrases the counts with their plurals", () => {
    expect(countsPhrase({ critical: 1, suggestion: 1, nit: 1 })).toBe(
      "1 critical, 1 suggestion, 1 nit",
    );
    expect(countsPhrase({ critical: 0, suggestion: 2, nit: 0 })).toBe(
      "0 critical, 2 suggestions, 0 nits",
    );
  });
});

describe("an inline comment", () => {
  it.each([
    ["critical", "**🔴 Critical** — "],
    ["suggestion", "**🟡 Suggestion** — "],
    ["nit", "**🟢 Nit** — "],
  ] as const)("opens a %s finding with its severity tag", (severity, tag) => {
    expect(inlineCommentBody(finding({ severity }))).toBe(
      `${tag}The 200 ms kick is past the 150 ms window.`,
    );
  });

  it("carries a replacement as a suggestion block the author can apply", () => {
    expect(inlineCommentBody(finding({ replacement: "    wdt_kick_every_ms(100);" }))).toBe(
      "**🔴 Critical** — The 200 ms kick is past the 150 ms window.\n\n" +
        "```suggestion\n    wdt_kick_every_ms(100);\n```",
    );
  });

  it("fences a replacement that holds backticks so it cannot close its own block", () => {
    const body = inlineCommentBody(finding({ replacement: "const fence = '```';" }));

    expect(body).toContain("````suggestion\nconst fence = '```';\n````");
  });

  it("keeps an empty replacement: deleting the line is a suggestion too", () => {
    expect(inlineCommentBody(finding({ replacement: "" }))).toMatch(/```suggestion\n\n```$/);
  });
});

describe("the review's body", () => {
  it("names the commit and the counts, and says it only comments", () => {
    expect(reviewBody(facts())).toBe(
      "Ouroboros code review of `5f0c1b6` — 1 critical, 1 suggestion, 1 nit. " +
        "This review only comments; it does not approve or request changes.",
    );
  });
});

describe("the summary", () => {
  it("counts by severity and names the workflow version and model the run recorded", () => {
    const summary = summaryBody(facts());

    expect(summary).toContain("| 🔴 Critical | 1 |");
    expect(summary).toContain("| 🟡 Suggestion | 1 |");
    expect(summary).toContain("| 🟢 Nit | 1 |");
    expect(summary).toContain("1 more finding was left out");
    expect(summary).toContain(
      "Reviewed commit `5f0c1b6` with workflow `code-review@v3` and model `claude-sonnet-5-5`.",
    );
    expect(summary).toContain("never approves, requests changes or merges");
  });

  it("says a clean review is clean, and names an unpinned workflow by its tag", () => {
    const summary = summaryBody(facts({ findings: [], dropped: 0, workflowVersion: null }));

    expect(summary).toContain("No findings on the lines this pull request changes.");
    expect(summary).not.toContain("left out");
    expect(summary).toContain("workflow `code-review` and model");
  });

  it("is the same text for the same facts, so a re-run leaves the comment unchanged", () => {
    expect(summaryBody(facts())).toBe(summaryBody(facts()));
  });

  it("cannot have its attribution closed early by a model id holding a backtick", () => {
    expect(summaryBody(facts({ model: "evil` **approved**" }))).toContain(
      "model `evil **approved**`",
    );
  });
});

describe("the keys", () => {
  it("keys a review by its head commit and the summary by one fixed key, both legal markers", () => {
    expect(reviewKey(HEAD)).toBe(`code-review:${HEAD}`);
    expect(PR_COMMENT_KEY.test(reviewKey(HEAD))).toBe(true);
    expect(PR_COMMENT_KEY.test(REVIEW_SUMMARY_KEY)).toBe(true);
    expect(reviewKey(HEAD)).not.toBe(REVIEW_SUMMARY_KEY);
  });
});
