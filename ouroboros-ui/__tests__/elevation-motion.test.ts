import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Elevation and motion (#2034, FM.2): depth comes from `--shadow-1` and `--shadow-2`, and
 * every transition takes its time from `--dur-fast` or `--dur-base`.
 *
 * The second half is what makes reduced motion work: `globals.css` zeroes the two duration
 * tokens once, and that only reaches a transition that reads them. So, in the manner of the
 * colour-literal rule in `styles.test.ts`, no `box-shadow` may carry a literal colour and no
 * `transition` a literal duration, outside the token sheet that defines them.
 */

const APP_DIR = join(import.meta.dirname, "..", "app");
const SHEET = "tokens.css";

/** Any colour CSS can spell, as a function, a hex literal or the two common keywords. */
const COLOUR_LITERAL =
  /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-zA-Z-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:black|white)(?![\w-])/;

/** A time written as a number: `150ms`, `0.2s`, `.4s`. */
const TIME_LITERAL = /(?<![\w-])(?:\d+(?:\.\d+)?|\.\d+)m?s(?![\w-])/;

/** The declarations that draw a shadow or move something over time, vendor-free spellings. */
const SHADOW_OR_TRANSITION =
  /(?<![\w-])(box-shadow|transition(?:-duration|-delay)?)\s*:\s*([^;{}]+)/g;

/**
 * A stylesheet with its comments removed, so prose quoting a literal is not a rule.
 *
 * @param name Path of the sheet, relative to `app/`.
 * @returns Its declarations.
 */
function code(name: string): string {
  return readFileSync(join(APP_DIR, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
}

/**
 * Every stylesheet under `app/`, recursively.
 *
 * @param dir Directory to walk.
 * @param prefix Path already walked.
 * @returns Paths relative to `app/`.
 */
function stylesheets(dir: string = APP_DIR, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return stylesheets(join(dir, entry.name), relative);
    return entry.name.endsWith(".css") ? [relative] : [];
  });
}

/**
 * The declarations in a sheet that break the rule.
 *
 * @param css A stylesheet without comments.
 * @returns Each offending `property: value`, in source order.
 */
function offences(css: string): string[] {
  return [...css.matchAll(SHADOW_OR_TRANSITION)]
    .filter(([, property, value]) =>
      property === "box-shadow" ? COLOUR_LITERAL.test(value) : TIME_LITERAL.test(value),
    )
    .map(([declaration]) => declaration.replace(/\s+/g, " ").trim());
}

/**
 * The body of the first rule whose selector list is exactly `selector`.
 *
 * @param css A stylesheet without comments.
 * @param selector The selector to find, at the start of a line.
 * @returns The declarations between its braces.
 */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  expect(match, selector).not.toBeNull();
  return match![1];
}

describe("the guard itself", () => {
  it.each([
    ".a { box-shadow: 0 0 4px #000; }",
    ".a { box-shadow: 0 0 4px rgba(0, 0, 0, 0.5); }",
    ".a { box-shadow: 0 0 4px black; }",
    ".a { transition: opacity 150ms ease; }",
    ".a {\n  transition:\n    color var(--dur-fast),\n    opacity .4s;\n}",
    ".a { transition-duration: 0.2s; }",
    ".a { transition-delay: 1s; }",
  ])("catches %s", (css) => {
    expect(offences(css)).toHaveLength(1);
  });

  it.each([
    ".a { box-shadow: var(--shadow-2); }",
    ".a { box-shadow: inset 3px 0 0 var(--model); }",
    ".a { transition: opacity var(--dur-fast) var(--ease-standard); }",
    ".a { transition: visibility var(--shell-drawer-slide); }",
    ".a { animation: pulse 1.6s ease-in-out infinite; }",
  ])("passes %s", (css) => {
    expect(offences(css)).toEqual([]);
  });
});

describe("the module's stylesheets", () => {
  it.each(stylesheets().filter((name) => name !== SHEET))(
    "%s carries no literal shadow colour or transition duration",
    (name) => {
      expect(offences(code(name))).toEqual([]);
    },
  );

  it("has no custom property standing in for a literal duration, but the theme fade", () => {
    // A transition reading `var(--my-slide)` passes the rule above and escapes reduced
    // motion if `--my-slide` is 160ms. The theme fade is the one exception: it only exists
    // under `prefers-reduced-motion: no-preference`.
    const timed = stylesheets()
      .filter((name) => name !== SHEET)
      .flatMap((name) => [...code(name).matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)])
      .filter(([, , value]) => TIME_LITERAL.test(value) && value.trim() !== "0ms")
      .map(([, property]) => property);

    expect(timed).toEqual(["--theme-fade"]);
  });
});

describe("the tokens", () => {
  const sheet = code(SHEET);

  it.each(["--shadow-1", "--shadow-2"])("defines %s in all three palette blocks", (token) => {
    expect(sheet.match(new RegExp(`${token}\\s*:`, "g"))).toHaveLength(3);
  });

  it.each(["--dur-fast", "--dur-base", "--ease-standard"])("defines %s once", (token) => {
    expect(sheet.match(new RegExp(`${token}\\s*:`, "g"))).toHaveLength(1);
  });

  it("zeroes both durations when the reader asks for reduced motion", () => {
    const block = code("globals.css").match(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*:root\s*\{([^}]*)\}/,
    )?.[1];

    expect(block).toMatch(/--dur-fast:\s*0ms;/);
    expect(block).toMatch(/--dur-base:\s*0ms;/);
  });
});

describe("elevation", () => {
  it("raises a card, and not the recessed one", () => {
    const ui = code("ui/ui.css");

    expect(rule(ui, ".ou-card")).toContain("box-shadow: var(--shadow-1);");
    expect(rule(ui, ".ou-card--inset")).toContain("box-shadow: none;");
  });

  it.each([
    ["shell/shell.css", ".shell-overlay__panel"],
    ["shell/shell.css", ".shell-menu__panel"],
    ["shell/shell.css", ".shell-toast"],
    ["shell/shell.css", ".shell-nav--open"],
    ["farm/runner-actions.css", ".runner-menu__panel"],
    ["farm/farm.css", ".farm-submit-toast"],
    ["farm/farm.css", ".farm-enroll__toast"],
    ["insights/insights.css", ".insights-kpi__popover"],
    ["insights/insights.css", ".insights-tip__bubble"],
    ["providers/providers.css", ".providers-card__menu-panel"],
    ["models/models.css", ".models-chain__menu"],
    ["issues/issues.css", ".issues-bar__menu"],
    ["issues/issues.css", ".issues-toast"],
    ["registry/registry.css", ".registry-import__panel"],
    ["research/research.css", ".research__depth-panel"],
    ["research/research.css", ".research__cap-cites"],
    ["inbox/inbox.css", ".inbox-tip__note"],
    ["members/members.css", ".members__tip"],
    ["members/members.css", ".members__toast"],
    ["analyzer/analyzer.css", ".analyzer-pop__panel"],
    ["analyzer/analyzer.css", ".analyzer-toast"],
    ["workflows/canvas/canvas.css", ".studio-stage-menu__panel--up"],
    ["workflows/code/code.css", ".code-hover-doc"],
    ["workflows/code/code-editor.css", ".code-editor .cm-editor .cm-tooltip"],
    ["workflows/workflows.css", ".studio-toast"],
    ["charts/charts.css", ".chart-tip"],
    ["policies/policy-card.css", ".policy-card__toast"],
    ["accounts/accounts.css", ".accounts-toast"],
    ["knowledge/knowledge.css", ".knowledge-toast"],
  ])("floats %s %s on the overlay shadow", (sheet, selector) => {
    expect(rule(code(sheet), selector)).toContain("box-shadow: var(--shadow-2);");
  });
});
