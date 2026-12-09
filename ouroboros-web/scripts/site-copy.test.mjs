// The landing page says what ships now; what does not ship is on /coming-soon and nowhere else.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(WEB_ROOT, f), "utf8");
const LANDING = ["app/page.tsx", "app/layout.tsx", "app/compare-section.tsx"].map(read).join("\n");

test("the landing page makes none of the withdrawn or not-yet-true claims", () => {
  const withdrawn = [
    /SOC\s?2/i, /ISO\s?27001/i, /SAML/i, /SCIM/i, /data residency/i, /zero data retention/i, /SIEM/i,
    /zero configuration/i, /one CLI tool/i, /Start free/i, /no card/i, /four minutes/i,
    /and merges it/i, /auto-merge/i, /second-model/i, /Teams/, /Jira/i, /Linear,/i,
    /hardware-in-the-loop/i, /\bHIL\b/, /vLLM/i,
  ];
  for (const claim of withdrawn) assert.doesNotMatch(LANDING, claim, `the landing page still says ${claim}`);
});

// Claims FR.5 (#2126) found untrue against the code on 8 December 2026, each with the reason.
test("the landing page makes none of the claims FR.5 could not trace", () => {
  const untraced = [
    // One runner going offline raises no alert; only a pool with queued builds and no runner does.
    /when a runner goes offline/i,
    // The runner image is Linux only; macOS runners are native.
    /natively or as a container/i,
    // IDE take-over is #316, still open; today the run pauses and you check out its branch.
    /in your IDE/i,
    // Live figures carry no label; only demo and simulated data are badged.
    /labelled live or demo/i,
    // "Where people step in" is on Insights, not the Build Analyzer.
    /Where people step in/,
  ];
  for (const claim of untraced) assert.doesNotMatch(LANDING, claim, `the landing page still says ${claim}`);
  // Best-of-n and coordinator runs have no tracking issue; #1857 covers concurrent runs only.
  for (const claim of [/best-of-n/i, /coordinator runs/i]) {
    assert.doesNotMatch(read("app/coming-soon.ts"), claim, `Coming soon still says ${claim}`);
  }
});

test("the landing page states no price", () => {
  assert.doesNotMatch(LANDING, /[$€£]\s?\d/);
  assert.match(read("app/page.tsx"), /href="\/coming-soon#pricing">Pricing — coming soon</);
  const soon = read("app/coming-soon.ts");
  assert.match(soon, /Pricing is coming soon/);
  assert.doesNotMatch(soon, /[$€£]\s?\d/);
});

test("the comparison matrix is well formed and claims only yes or soon for Ouroboros", async () => {
  const { COMPARE_ROWS, COMPETITORS, COMPARE_AS_OF } = await import("../app/compare.ts");
  assert.match(COMPARE_AS_OF, /^\d{1,2} \w+ \d{4}$/);
  assert.ok(COMPARE_ROWS.length >= 10);
  for (const row of COMPARE_ROWS) {
    assert.equal(row.others.length, COMPETITORS.length, `${row.capability} has the wrong number of cells`);
    assert.ok(["yes", "soon"].includes(row.ours), `${row.capability} has an unknown Ouroboros mark`);
    for (const m of row.others) assert.ok(["yes", "partial", "none", "unknown"].includes(m));
  }
  assert.match(read("app/compare-section.tsx"), /COMPARE_AS_OF/);
  assert.match(read("app/compare-section.tsx"), /COMPARE_SOURCES\[c\]/);
  assert.match(read("app/page.tsx"), /<CompareSection \/>/);
});

test("every competitor column names the documentation it was read from", async () => {
  const { COMPARE_SOURCES, COMPETITORS } = await import("../app/compare.ts");
  assert.deepEqual(Object.keys(COMPARE_SOURCES).sort(), [...COMPETITORS].sort());
  for (const c of COMPETITORS) assert.match(COMPARE_SOURCES[c], /^https:\/\/\S+$/, `${c} has no source`);
});

test("a shipped feature is not listed as coming soon", async () => {
  const { SOON_GROUPS } = await import("../app/coming-soon.ts");
  const { COMPARE_ROWS } = await import("../app/compare.ts");
  // #2115 (code-review) and #2116 (fix-code) are closed and in the application.
  const shipped = ["2115", "2116"];
  for (const item of SOON_GROUPS.flatMap((g) => g.items)) {
    assert.ok(!shipped.some((n) => item.href?.endsWith(`/issues/${n}`)), `${item.title} has shipped`);
  }
  assert.equal(COMPARE_ROWS.find((r) => r.capability === "AI code review on the pull request")?.ours, "yes");
  assert.match(read("app/page.tsx"), /<CompareSection \/>/);
});

test("every Coming soon entry links to the work that tracks it", async () => {
  const { SOON_GROUPS } = await import("../app/coming-soon.ts");
  assert.ok(SOON_GROUPS.length >= 2);
  for (const g of SOON_GROUPS) {
    for (const item of g.items) {
      assert.match(item.href ?? "", /^https:\/\/github\.com\/NobuData\/ouroboros\/issues\/\d+$/, `${item.title} has no tracking link`);
    }
  }
});
