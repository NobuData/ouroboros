import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The typography roles (#2033, FM.1 — `docs/ROADMAP_UIUX_APP_SHELL.md` decisions P1 and P2):
 *
 * - the display face (`--f-disp`) has two jobs, the wordmark and the page title;
 * - every label — card titles, section heads, table heads, stat labels, tabs, nav — is the UI
 *   face in sentence case, so no rule sets `text-transform: uppercase`.
 *
 * Both drift back one innocent-looking declaration at a time, so this guard names the few
 * rules allowed to break them and fails on any other. In the manner of `styles.test.ts`, it
 * reads the shipped sheets with their comments removed: a comment quoting the mockup's
 * `--f-disp` heading is prose, not a rule.
 */

const APP_DIR = join(import.meta.dirname, "..", "app");

/** A rule in a sheet: where it is and what it selects. */
interface Rule {
  /** Path of the sheet, relative to `app/`. */
  readonly sheet: string;
  /** The selector list, whitespace collapsed. */
  readonly selector: string;
  /** The declarations between the braces. */
  readonly body: string;
}

/**
 * The rules allowed to set the display face, each with its reason. Keyed `sheet selector`.
 * `h1` carries it for every page title, so a title rule never needs to name it again.
 */
const DISPLAY_FACE_ALLOWLIST: Readonly<Record<string, string>> = {
  "globals.css h1": "the page title: every h1 takes the display face from the heading reset",
  "shell/shell.css .shell-brand__wordmark": "the wordmark",
  "login/login.css .login-brand__line": "the sign-in brand lockup, the product's one brand moment",
};

/**
 * The rules allowed to uppercase their text, each with its reason. Empty: every label is
 * authored in sentence case. A string that really is capitals — an acronym, a size code —
 * is written that way at its source rather than transformed.
 */
const UPPERCASE_ALLOWLIST: Readonly<Record<string, string>> = {};

/** A declaration that sets the display face. */
const DISPLAY_FACE = /var\(\s*--f-disp\s*\)/;

/** A declaration that uppercases text. */
const UPPERCASE = /text-transform\s*:\s*uppercase/i;

/**
 * Every leaf rule of a stylesheet, comments removed. At-rule wrappers (`@media`, `@supports`)
 * are walked through, since only the innermost braces hold declarations.
 *
 * @param sheet Path of the sheet, relative to `app/`, used to key the rules.
 * @param css The sheet's text.
 * @returns Its rules, in source order.
 */
function rulesOf(sheet: string, css: string): Rule[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  return [...code.matchAll(/([^{};]*)\{([^{}]*)\}/g)].map((match) => ({
    sheet,
    selector: match[1]!.replace(/\s+/g, " ").trim(),
    body: match[2]!,
  }));
}

/**
 * The rules that break a role and are not on its allowlist.
 *
 * @param rules Rules to check.
 * @param pattern The declaration the role forbids.
 * @param allowlist The rules allowed it, keyed `sheet selector`.
 * @returns `sheet selector` for each offending rule.
 */
function offenders(
  rules: readonly Rule[],
  pattern: RegExp,
  allowlist: Readonly<Record<string, string>>,
): string[] {
  return rules
    .filter((rule) => pattern.test(rule.body))
    .map((rule) => `${rule.sheet} ${rule.selector}`)
    .filter((key) => !(key in allowlist));
}

/**
 * Every stylesheet under `app/`, recursively, as paths relative to `app/`.
 *
 * @param dir Directory to walk.
 * @param prefix Path already walked.
 * @returns Relative paths of every `.css` file.
 */
function stylesheets(dir: string = APP_DIR, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return stylesheets(join(dir, entry.name), relative);
    return entry.name.endsWith(".css") ? [relative] : [];
  });
}

const RULES = stylesheets().flatMap((sheet) => rulesOf(sheet, readFileSync(join(APP_DIR, sheet), "utf8")));

describe("typography roles", () => {
  it("reads enough rules for the checks below to mean something", () => {
    expect(RULES.length).toBeGreaterThan(1000);
  });

  it("sets the display face only on the wordmark and the page title", () => {
    expect(offenders(RULES, DISPLAY_FACE, DISPLAY_FACE_ALLOWLIST)).toEqual([]);
  });

  it("uppercases no label", () => {
    expect(offenders(RULES, UPPERCASE, UPPERCASE_ALLOWLIST)).toEqual([]);
  });

  it("keeps every allowlisted rule real, so a stale entry cannot hide a new one", () => {
    const keys = new Set(RULES.map((rule) => `${rule.sheet} ${rule.selector}`));
    for (const key of [...Object.keys(DISPLAY_FACE_ALLOWLIST), ...Object.keys(UPPERCASE_ALLOWLIST)]) {
      expect(keys).toContain(key);
    }
  });

  it("is red on a planted display-face heading", () => {
    const planted = rulesOf("planted.css", "h3 { font-family: var(--f-disp) }");
    expect(offenders(planted, DISPLAY_FACE, DISPLAY_FACE_ALLOWLIST)).toEqual(["planted.css h3"]);
  });

  it("is red on a planted uppercase label, inside a media query", () => {
    const planted = rulesOf("planted.css", "@media (min-width: 1px) { .x__label { text-transform: uppercase; } }");
    expect(offenders(planted, UPPERCASE, UPPERCASE_ALLOWLIST)).toEqual(["planted.css .x__label"]);
  });

  it("ignores a display face quoted in a comment", () => {
    const quoted = rulesOf("quoted.css", "/* the mockup: h3 { font-family: var(--f-disp) } */ h3 { margin: 0 }");
    expect(offenders(quoted, DISPLAY_FACE, DISPLAY_FACE_ALLOWLIST)).toEqual([]);
  });
});
