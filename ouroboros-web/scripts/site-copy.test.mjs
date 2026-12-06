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
