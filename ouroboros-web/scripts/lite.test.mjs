// Ouroboros Lite (/lite) describes what Lite does today, in the terminal and in the page of
// `ouro ui`. What Lite's OOE (docs/OOE.md in ouroboros-lite) plans stays in that document. Lite is invitation only and its repository private, so /lite links into the public
// Ouroboros project instead.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(WEB_ROOT, f), "utf8");
const LITE = ["app/lite.ts", "app/lite/page.tsx"].map(read).join("\n");

test("the Lite page describes none of Lite's OOE as shipped", () => {
  // Lite's open roadmaps (docs/OOE.md and docs/roadmaps/ in ouroboros-lite), as of Lite 0.134.1.
  const planned = [
    // Roadmap 19: a conversation in the page that ends in a roadmap. The current OOE.
    /research session/i, /save as roadmap/i,
    // Roadmaps 08, 10, 11, 13, 16, 17, 21 and 22: not started.
    /stacked branch/i, /several servers/i, /\bfarm\b/i, /lessons/i, /plan step/i, /enterprise/i,
    /planning studio/i, /epic film/i,
    // The sandbox leaves the network open: sandbox.network is not ticketed yet.
    /sandbox\.network/,
  ];
  for (const claim of planned) assert.doesNotMatch(LITE, claim, `the Lite page still says ${claim}`);
});

test("the Lite page says which protections are off until you turn them on", () => {
  const page = read("app/lite/page.tsx");
  assert.match(page, /A container per step<\/b> — opt-in, off by default/);
  assert.match(page, /What a container doesn&rsquo;t stop/);
});

test("the Lite page links nothing inside Lite's private repository", () => {
  const page = read("app/lite/page.tsx");
  // The repository may be named for the clone command, but never in an href.
  assert.doesNotMatch(page, /href=\{LITE_REPO_URL\}/);
  assert.doesNotMatch(LITE, /ouroboros-lite\/(blob|tree)\//);
  assert.doesNotMatch(LITE, /ouroboros-lite#readme/);
  assert.doesNotMatch(page, /\/coming-soon/);
});

test("the Lite page says it is invitation only and where to ask", async () => {
  const { CONTACT_URL, LITE_INVITE, OUROBOROS_REPO_URL } = await import("../app/lite.ts");
  assert.equal(OUROBOROS_REPO_URL, "https://github.com/NobuData/ouroboros");
  assert.ok(CONTACT_URL.startsWith(`${OUROBOROS_REPO_URL}/`));
  assert.match(LITE_INVITE, /contact us through the Ouroboros project for an invitation/i);
  const page = read("app/lite/page.tsx");
  assert.match(page, /INVITATION ONLY/);
  assert.match(page, /href=\{CONTACT_URL\}/);
  assert.match(page, /href=\{OUROBOROS_REPO_URL\}/);
});

test("every Lite feature links to a section of the Lite page", async () => {
  const { LITE_FEATURES } = await import("../app/lite.ts");
  const anchors = [...read("app/lite/page.tsx").matchAll(/id="([\w-]+)"/g)].map((m) => m[1]);
  for (const f of LITE_FEATURES) {
    const id = f.href.split("#")[1];
    assert.ok(f.href.startsWith("/lite#") && anchors.includes(id), `${f.title} links to a missing section ${f.href}`);
  }
});

test("the Lite page shows ouro ui beside the command line", async () => {
  const { LITE_UI_SHOTS, LITE_UI_TAGLINE } = await import("../app/lite.ts");
  assert.equal(LITE_UI_TAGLINE, "CLI or UI — you decide.");
  const page = read("app/lite/page.tsx");
  assert.match(page, /<h2>\{LITE_UI_TAGLINE\}<\/h2>/);
  assert.match(page, /id="ui"/);
  assert.ok(LITE_UI_SHOTS.length > 0);
  for (const shot of LITE_UI_SHOTS) {
    assert.ok(shot.alt && shot.caption, `${shot.file} has no alt text or caption`);
    for (const theme of ["dark", "light"]) {
      const file = `public/lite/ui-${shot.file}-${theme}.png`;
      assert.ok(fs.existsSync(path.join(WEB_ROOT, file)), `${file} is missing`);
    }
  }
});

test("the Lite page brings its own stylesheet", () => {
  assert.match(read("app/lite/page.tsx"), /import "\.\/lite\.css";/);
  assert.ok(fs.existsSync(path.join(WEB_ROOT, "app/lite/lite.css")));
});
