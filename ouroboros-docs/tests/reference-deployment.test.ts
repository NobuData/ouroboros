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

/** The evidence log's path under the repository root. */
const LOG_PATH = "docs/reference-deployment/LOG.md";

/** The evidence log (EQ.3, #1612). */
const LOG = source(LOG_PATH);

/** The operator's summary page. */
const PAGE = source("ouroboros-docs/docs/administration/reference-deployment.mdx");

/** The entry kinds the log's own rules allow, from its *How this log is kept* table. */
const KINDS = [
  "install",
  "preflight",
  "incident",
  "upgrade",
  "restore",
  "resources",
  "size",
  "correction",
];

/** One log entry's heading: its date and kind. */
interface Entry {
  readonly date: string;
  readonly kind: string;
}

/** Every dated entry heading in the log, in file order. */
const ENTRIES: Entry[] = [...LOG.matchAll(/^## (\d{4}-\d{2}-\d{2}) — ([a-z]+): .+$/gm)].map(
  (match) => ({ date: match[1], kind: match[2] }),
);

/** Every fenced JSON block in the log, as text. */
const JSON_BLOCKS = [...LOG.matchAll(/^```json\n([\s\S]*?)\n```$/gm)].map((match) => match[1]);

describe("the reference deployment's evidence log (#1612)", () => {
  it("says in its first paragraph what the deployment is not", () => {
    const firstParagraph = LOG.split("\n\n")[1].replace(/\s+/g, " ");
    expect(firstParagraph).toContain("not a customer deployment");
    expect(firstParagraph).toContain("not a Kubernetes deployment");
    expect(firstParagraph).toContain("not a high-availability deployment");
  });

  it("documents every entry kind it uses, and uses no other", () => {
    for (const kind of KINDS) {
      expect(LOG, kind).toContain(`| \`${kind}\` |`);
    }
    expect(ENTRIES.length).toBeGreaterThan(0);
    for (const entry of ENTRIES) {
      expect(KINDS, `${entry.date} ${entry.kind}`).toContain(entry.kind);
    }
  });

  it("heads every entry with a date and a kind", () => {
    const afterRule = LOG.slice(LOG.indexOf("\n---\n"));
    const headings = [...afterRule.matchAll(/^## .+$/gm)];
    expect(headings.length).toBe(ENTRIES.length);
  });

  it("is appended in date order", () => {
    const dates = ENTRIES.map((entry) => entry.date);
    expect(dates).toEqual([...dates].sort());
  });

  it("holds a passing preflight report as JSON", () => {
    const reports = JSON_BLOCKS.map((block) => JSON.parse(block) as { ok?: boolean; reportVersion?: number });
    expect(reports.length).toBeGreaterThan(0);
    for (const report of reports) {
      expect(report.reportVersion).toBe(1);
    }
    expect(reports.some((report) => report.ok === true)).toBe(true);
  });

  it("carries no secret value", () => {
    expect(LOG).not.toMatch(/change-me/);
    expect(LOG).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    expect(LOG).not.toMatch(/\b(gh[pousr]_[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{16,})/);
  });
});

describe("the reference deployment page (#1612)", () => {
  it("links the evidence log", () => {
    expect(PAGE).toContain(`https://github.com/NobuData/ouroboros/blob/main/${LOG_PATH}`);
  });

  it("says what the deployment is not", () => {
    const text = PAGE.replace(/\s+/g, " ");
    expect(text).toContain("**not** a customer deployment, a Kubernetes deployment or a high-availability deployment");
  });

  it("covers topology, size, duration and findings", () => {
    for (const heading of ["Topology", "Size", "Duration", "Resource use", "Findings"]) {
      expect(PAGE, heading).toMatch(new RegExp(`^## ${heading}$`, "m"));
    }
  });

  it("names the domain the log names", () => {
    expect(PAGE).toContain("`ouroboros.build`");
    expect(LOG).toContain("`ouroboros.build`");
  });

  it("is linked from the deploy overview as the tested topology", () => {
    const overview = source("ouroboros-docs/docs/administration/deploy/overview.mdx");
    expect(overview).toContain("](../reference-deployment.mdx)");
    expect(overview.replace(/\s+/g, " ")).toMatch(/is the tested one/);
  });
});
