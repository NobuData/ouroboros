// The landing page says what ships now; what does not ship is on /coming-soon and nowhere else.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(WEB_ROOT, f), "utf8");
const LANDING = ["app/page.tsx", "app/layout.tsx", "app/compare-section.tsx", "app/lite-section.tsx"].map(read).join("\n");
const LITE = ["app/lite.ts", "app/lite/page.tsx", "app/lite-section.tsx"].map(read).join("\n");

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
      assert.match(item.href ?? "", /^https:\/\/github\.com\/NobuData\/ouroboros(-lite)?\/issues\/\d+$/, `${item.title} has no tracking link`);
    }
  }
});

// Ouroboros Lite: /lite and the landing page's #lite describe what Lite does today. What Lite's
// OOE (docs/OOE.md in ouroboros-lite: remote run parity, sessions, artifacts, credentials) plans
// is on /coming-soon#lite-next and nowhere else.
test("the Lite pages describe none of Lite's OOE as shipped", () => {
  const planned = [
    // RSP1.1 (#162): the server does not serve GET /v1/status yet, so remote status does not work.
    /--remote[^\n]*status/, /v1\/status/,
    // Epic 4 (#158): reconnect, re-attach and cancel from the laptop.
    /\bre-?attach/i, /ouro [^\n]*\b(follow|cancel)\b/,
    // Epics 8 and 9 (#160, #161): sessions and their artifacts.
    /\bsessions?\b/i, /OURO_ARTIFACTS_DIR/, /\bdownload/i, /walk away/i,
    // Epic 10 (#197): the token and the config directory set by you.
    /OURO_SERVER_TOKEN/, /OURO_CONFIG_DIR/, /Docker secret/i,
    // Not ticketed; only an idea in Lite's IDEAS.md.
    /web (client|UI)|\bGUI\b/i, /parallel tickets/i,
  ];
  for (const claim of planned) assert.doesNotMatch(LITE, claim, `a Lite page still says ${claim}`);
});

test("every epic of Lite's OOE is on Coming soon, linked to its parent issue", async () => {
  const { SOON_GROUPS } = await import("../app/coming-soon.ts");
  const lite = SOON_GROUPS.find((g) => g.id === "lite-next");
  assert.ok(lite, "Coming soon has no lite-next group");
  const epics = ["155", "156", "157", "158", "159", "160", "161", "197"];
  const linked = lite.items.map((i) => i.href?.match(/ouroboros-lite\/issues\/(\d+)$/)?.[1]);
  assert.deepEqual([...linked].sort(), [...epics].sort());
  assert.match(read("app/lite/page.tsx"), /href="\/coming-soon#lite-next"/);
  assert.match(read("app/lite-section.tsx"), /href="\/coming-soon#lite-next"/);
});

test("the landing page shows Ouroboros Lite and links its page", async () => {
  const page = read("app/page.tsx");
  assert.match(page, /<LiteSection \/>/);
  assert.match(page, /href="#lite"/);
  assert.match(page, /href="\/lite"/);
  const { LITE_FEATURES } = await import("../app/lite.ts");
  const anchors = [...read("app/lite/page.tsx").matchAll(/id="([\w-]+)"/g)].map((m) => m[1]);
  for (const f of LITE_FEATURES) {
    const id = f.href.split("#")[1];
    assert.ok(f.href.startsWith("/lite#") && anchors.includes(id), `${f.title} links to a missing section ${f.href}`);
  }
});
