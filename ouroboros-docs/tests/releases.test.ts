import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

/**
 * The Releases page and the release train behind it (EQ.1,
 * [#1610](https://github.com/NobuData/ouroboros/issues/1610)).
 *
 * The page is not only documentation: `.github/workflows/release.yml` publishes a release's
 * section of it as the GitHub release's notes, through `scripts/release.sh notes`. These cases
 * hold the page, the workflow, the manifest schema and the service to the same names.
 */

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

/** The page under test, by the path the workflow reads it from. */
const PAGE_PATH = "ouroboros-docs/docs/administration/releases.mdx";
const PAGE = source(PAGE_PATH);
const WORKFLOW = source(".github/workflows/release.yml");

/** The manifest schema, and its verdicts. */
const SCHEMA = JSON.parse(source("schemas/release/v1.json")) as object;
const EXPECTED = JSON.parse(source("schemas/release/fixtures/expected.json")) as {
  cases: { document: string; valid: boolean }[];
};

describe("the release manifest schema (schemas/release/v1.json)", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const validate = ajv.compile(SCHEMA);

  it.each(EXPECTED.cases)("gives $document the verdict valid=$valid", ({ document, valid }) => {
    const doc: unknown = JSON.parse(source(`schemas/release/fixtures/${document}`));
    expect(validate(doc)).toBe(valid);
  });

  it("names every top-level field the page's table documents", () => {
    const properties = Object.keys((SCHEMA as { properties: object }).properties).filter(
      (key) => key !== "manifestVersion",
    );
    for (const field of properties) expect(PAGE).toContain(`| \`${field}\` |`);
  });
});

describe("the Releases page", () => {
  it("is the page the release workflow takes its notes from", () => {
    expect(WORKFLOW).toContain(`scripts/release.sh notes "$VERSION" ${PAGE_PATH}`);
  });

  it("gives every release section its operator notes, as the workflow requires", () => {
    const sections = PAGE.split(/^## /m).slice(1);
    const releases = sections.filter((section) => /^v\d+\.\d+\.\d+\n/.test(section));
    for (const section of releases) expect(section).toMatch(/^### Operator notes$/m);
  });

  it("names the workflow, the variable and the heartbeat field as they are built", () => {
    expect(WORKFLOW).toMatch(/^name: ouroboros · stack release$/m);
    expect(PAGE).toContain("`ouroboros · stack release`");
    expect(PAGE).toContain('<EnvVar name="OURO_VERSION" />');
    expect(PAGE).toContain("jq -r .release");
    expect(PAGE).toContain("`unreleased`");
    expect(source("ouroboros-rest/src/modules/app/app.service.ts")).toContain(
      'export const UNRELEASED = "unreleased";',
    );
    expect(source("ouroboros-rest/openapi.yaml")).toContain(
      "required: [service, version, release, status, uptimeSeconds]",
    );
  });

  it("states the versioning rule the release script enforces", () => {
    expect(source("scripts/release.sh")).toContain("so the minor must increment");
    expect(PAGE).toContain("increments the minor number");
  });

  it("triggers the release on a v tag, and refuses one off main", () => {
    expect(WORKFLOW).toMatch(/tags:\n\s+- "v\*"/);
    expect(WORKFLOW).toContain("git merge-base --is-ancestor");
  });
});
