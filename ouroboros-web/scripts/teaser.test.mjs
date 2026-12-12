// The site is a teaser (#2211): the logo, one line, a Coming soon marquee, and a link to the
// invitation-only Lite page — and nothing else.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(WEB_ROOT, f), "utf8");

test("the teaser carries the tagline and the Coming soon marquee", () => {
  const teaser = read("app/teaser.ts");
  assert.match(
    teaser,
    /"Changing the way you build your software, assisted by AI, not replaced"/,
  );
  assert.match(teaser, /MARQUEE_TEXT = "Coming soon"/);

  const page = read("app/page.tsx");
  assert.match(page, /\{TAGLINE\}/);
  assert.match(page, /role="marquee"/);
});

test("the logo is the brand lockup, in both themes", () => {
  assert.match(read("app/page.tsx"), /<ThemedLogo\s+name="lockup"/);
  for (const asset of ["logo-lockup.png", "logo-lockup-light.png", "logo-mark.png", "logo-mark-light.png"]) {
    assert.ok(fs.existsSync(path.join(WEB_ROOT, "public", asset)), `public/${asset} is missing`);
  }
});

test("the marquee holds still for visitors who prefer reduced motion", () => {
  const css = read("app/globals.css");
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /\.marquee-track\s*\{\s*animation:\s*none;/);
});

test("the old Coming soon page redirects to the teaser", () => {
  const config = read("next.config.ts");
  assert.match(config, /source:\s*"\/coming-soon",\s*destination:\s*"\/"/);
  assert.ok(!fs.existsSync(path.join(WEB_ROOT, "app/coming-soon")), "app/coming-soon still exists");
});

test("the teaser makes no product claims", () => {
  const page = read("app/page.tsx") + read("app/layout.tsx");
  for (const claim of [/build farm/i, /pull request/i, /self-hosted/i, /pricing/i, /Infinity in Autonomy/]) {
    assert.doesNotMatch(page, claim, `the teaser still says ${claim}`);
  }
});

test("the teaser points to /lite as invitation only", () => {
  const page = read("app/page.tsx");
  assert.match(page, /<Link href="\/lite">/);
  assert.match(page, /Invitation only/);
});
