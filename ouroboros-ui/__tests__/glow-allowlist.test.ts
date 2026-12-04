import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Glow means live (#2036, FM.4): `--accent-glow` paints only what is happening now — a live
 * dot, the live-loops pill, a running stage, a streaming indicator. Everything else is a flat
 * fill, an `--accent-line` border or a shadow token.
 *
 * {@link LIVE} names every selector permitted to read the token. A new use anywhere else turns
 * this red; so does an entry that no longer reads it, so the list cannot go stale. To add one,
 * name the selector here and say which live thing it marks.
 */

const APP_DIR = join(import.meta.dirname, "..", "app");
const TOKEN = "--accent-glow";
/** The sheet that defines the token. */
const SHEET = "tokens.css";

/** Each permitted `sheet selector`, and the live thing it marks. */
const LIVE: Readonly<Record<string, string>> = {
  "ui/ui.css @keyframes ou-chip-pulse": "a live dot on a chip",
  "shell/shell.css .shell-pill__dot--live": "the live-loops pill's dot",
  "farm/log-pane.css .log-pane__cursor--live": "a log that is streaming",
  "runs/runs.css .run-step--active .run-step__node": "the running stage of a run",
  "runs/runs.css @keyframes run-step-pulse": "the running stage's pulse",
  "prs/prs.css .prv-step--live": "the revision under verification",
  "prs/prs.css @keyframes prv-step-pulse": "the live dot of a running step or gate",
  "test-results/tests.css .tests-timeline__card--live": "the build in flight",
  "test-results/tests.css @keyframes tests-timeline-pulse": "the build in flight's pulse",
};

/**
 * Every file under `app/` with one of the given extensions, recursively.
 *
 * @param extensions Suffixes to keep.
 * @param prefix Path already walked.
 * @returns Paths relative to `app/`.
 */
function files(extensions: readonly string[], prefix = ""): string[] {
  return readdirSync(join(APP_DIR, prefix), { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return files(extensions, relative);
    return extensions.some((extension) => entry.name.endsWith(extension)) ? [relative] : [];
  });
}

/**
 * The selectors in a stylesheet whose declarations read the glow, by any property — so an
 * alias such as `--halo: var(--accent-glow)` is caught where it is made. A rule inside
 * `@keyframes` is named by its animation; `@media` and the like are looked through.
 *
 * @param css A stylesheet.
 * @returns Each selector once, whitespace collapsed, in source order.
 */
function glowing(css: string): string[] {
  const found = new Set<string>();
  const open: string[] = [];
  let text = "";

  /** Records the innermost rule if the text just read mentions the token. */
  const check = (): void => {
    if (!text.includes(TOKEN)) return;
    const keyframes = open.find((prelude) => prelude.startsWith("@keyframes"));
    found.add(keyframes ?? open.at(-1) ?? "");
  };

  for (const character of css.replace(/\/\*[\s\S]*?\*\//g, " ")) {
    if (character === "{") {
      open.push(text.replace(/\s+/g, " ").trim());
    } else if (character === ";" || character === "}") {
      check();
      if (character === "}") open.pop();
    } else {
      text += character;
      continue;
    }
    text = "";
  }

  return [...found];
}

const USES = files([".css"])
  .filter((name) => name !== SHEET)
  .flatMap((name) =>
    glowing(readFileSync(join(APP_DIR, name), "utf8")).map((selector) => `${name} ${selector}`),
  );

describe("the accent glow", () => {
  it("is read only by the selectors that mark a live thing", () => {
    expect(USES.filter((use) => !(use in LIVE))).toEqual([]);
  });

  it("has no allowlist entry that stopped glowing", () => {
    expect(Object.keys(LIVE).filter((entry) => !USES.includes(entry))).toEqual([]);
  });

  it("is not reached for from a component, where no selector would name it", () => {
    const reading = files([".ts", ".tsx"]).filter((name) =>
      readFileSync(join(APP_DIR, name), "utf8").includes(`var(${TOKEN}`),
    );

    expect(reading).toEqual([]);
  });

  it("keeps the sign-in brand moment, which glows in the tint and not in the live token", () => {
    const login = readFileSync(join(APP_DIR, "login/login.css"), "utf8");

    expect(login).toMatch(
      /\.login-brand__line:nth-child\(3\) \{[^}]*text-shadow: 0 0 1\.5rem var\(--accent-tint\)/,
    );
  });
});

describe("the guard itself", () => {
  it("catches a glow planted on a static card", () => {
    expect(glowing(".card { box-shadow: 0 0 1rem var(--accent-glow); }")).toEqual([".card"]);
  });

  it("catches one with no closing semicolon, behind a media query, or through an alias", () => {
    expect(glowing("@media (x) { .a { color: red; filter: drop-shadow(0 0 1px var(--accent-glow)) } }")).toEqual([".a"]);
    expect(glowing(".b { --halo: var(--accent-glow); }")).toEqual([".b"]);
  });

  it("names an animation by its keyframes, once", () => {
    const css =
      "@keyframes p { from { box-shadow: 0 0 var(--accent-glow); } to { box-shadow: 0 0 var(--accent-glow); } }";

    expect(glowing(css)).toEqual(["@keyframes p"]);
  });

  it("ignores a comment that only mentions the token", () => {
    expect(glowing("/* var(--accent-glow) */ .c { color: var(--ink); }")).toEqual([]);
  });
});
