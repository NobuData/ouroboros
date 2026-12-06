import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** The repository root, two levels above this file (`ouroboros-docs/tests/`). */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Reads a file relative to the repository root.
 *
 * @param path the file's path under the repository root.
 * @returns its text.
 */
function source(path: string): string {
  return readFileSync(join(REPO_ROOT, path), "utf8");
}

/** The page under test. */
const PAGE = source("ouroboros-docs/docs/cli/preflight.mdx");

/** The check ids the preflight reports, from `CHECK_IDS` in its source. */
const CHECK_IDS = (() => {
  const block = /export const CHECK_IDS = \[([\s\S]*?)\] as const/.exec(
    source("ouroboros-rest/src/preflight/check.ts"),
  )?.[1];
  if (!block) throw new Error("check.ts declares no CHECK_IDS");
  return [...block.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
})();

describe("the preflight page (#1611)", () => {
  it("has a section for every check the preflight reports, which its docs links point at", () => {
    expect(CHECK_IDS.length).toBeGreaterThanOrEqual(15);
    for (const id of CHECK_IDS) {
      expect(PAGE, id).toMatch(new RegExp(`^### \`${id}\`$`, "m"));
    }
  });

  it("has no section for a check the preflight does not report", () => {
    const sections = [...PAGE.matchAll(/^### `([a-z-]+)`$/gm)].map((match) => match[1]);
    expect(sections.sort()).toEqual([...CHECK_IDS].sort());
  });

  it("gives the exit statuses the preflight uses", () => {
    const preflight = source("ouroboros-rest/src/preflight/preflight.ts");
    for (const [name, status] of [
      ["EXIT_OK", "0"],
      ["EXIT_FAILED", "1"],
      ["EXIT_INVALID", "2"],
    ]) {
      expect(preflight).toContain(`export const ${name} = ${status};`);
      expect(PAGE).toContain(`| \`${status}\` |`);
    }
  });
});

describe("HOSTING.md's things to verify (#1611)", () => {
  const hosting = source("HOSTING.md");
  const section = hosting.slice(hosting.indexOf("## Things to verify before going live"));

  it("links each of the five items to a preflight check", () => {
    const items = section.split(/^\d\. /m).slice(1, 6);
    expect(items).toHaveLength(5);
    for (const item of items) {
      const linked = [...item.matchAll(/cli\/preflight\.mdx#([a-z-]+)/g)].map((m) => m[1]);
      expect(linked.length, item.slice(0, 60)).toBeGreaterThan(0);
      for (const id of linked) expect(CHECK_IDS).toContain(id);
    }
  });
});

describe("the go-live checklist (#1611)", () => {
  const checklist = source("ouroboros-docs/docs/administration/deploy/checklist.mdx");

  it("names only checks the preflight reports", () => {
    const linked = [...checklist.matchAll(/cli\/preflight\.mdx#([a-z-]+)/g)].map((m) => m[1]);
    expect(linked.length).toBeGreaterThanOrEqual(10);
    for (const id of linked) expect(CHECK_IDS).toContain(id);
  });
});
