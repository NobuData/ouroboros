import { failed, passed, skipped } from "./check";
import { buildReport, countResults, renderText, scrub } from "./report";

const RESULTS = [
  passed("node-env", "NODE_ENV is production"),
  failed(
    "auth-origin",
    "BETTER_AUTH_URL is http://rest:4000 — must be the UI origin (https://app.example.com)",
    "set BETTER_AUTH_URL=https://app.example.com",
  ),
  skipped("custody", "custody not checked"),
];

describe("renderText", () => {
  it("prints a mark per line, the remedy and docs link on anything but a pass, and a summary", () => {
    expect(renderText(RESULTS)).toBe(
      [
        "✓ NODE_ENV is production",
        "✗ BETTER_AUTH_URL is http://rest:4000 — must be the UI origin (https://app.example.com)" +
          " — set BETTER_AUTH_URL=https://app.example.com   → cli/preflight#auth-origin",
        "– custody not checked   → cli/preflight#custody",
        "1 failed · 1 passed · 1 skipped",
        "",
      ].join("\n"),
    );
  });

  it("leaves the skipped count out when nothing was skipped", () => {
    expect(renderText(RESULTS.slice(0, 1))).toMatch(/^0 failed · 1 passed\n$/m);
  });
});

describe("buildReport", () => {
  it("counts, stamps and flags the results", () => {
    const report = buildReport(RESULTS, undefined, new Date("2026-12-06T00:00:00Z"));

    expect(report).toEqual({
      reportVersion: 1,
      generatedAt: "2026-12-06T00:00:00.000Z",
      release: "unreleased",
      ok: false,
      counts: { pass: 1, fail: 1, skip: 1 },
      checks: RESULTS,
    });
  });

  it("is ok with no failure", () => {
    expect(buildReport([RESULTS[0], RESULTS[2]], "v0.4.0").ok).toBe(true);
    expect(countResults([])).toEqual({ pass: 0, fail: 0, skip: 0 });
  });
});

describe("scrub", () => {
  it("replaces every occurrence of every secret, longest first", () => {
    expect(scrub("a hunter2-long and hunter2-long-er b", ["hunter2-long", "hunter2-long-er"])).toBe(
      "a [redacted] and [redacted] b",
    );
  });

  it("ignores values too short to be secrets", () => {
    expect(scrub("the abc of it", ["abc"])).toBe("the abc of it");
  });
});
