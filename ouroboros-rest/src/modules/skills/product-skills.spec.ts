/**
 * The skill workflow pack's shipped skills (#2118): the drift check against `.claude/skills/`,
 * the shipped files' shape, and the registry's ensure/resolve.
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { DatabaseService } from "../db/db.service";
import { PRODUCT_SKILL_SOURCES, type ProductSkillSlug } from "./product-skills.generated";
import {
  PRODUCT_SKILL_CHANGE_NOTE,
  ProductSkillRegistry,
  isProductSkillSlug,
  productSkill,
} from "./product-skills";
import type { SkillsRepository } from "./skills.repository";

/** The module root. */
const MODULE_ROOT = resolve(__dirname, "../../..");

/** The renderer. */
const SCRIPT = join(MODULE_ROOT, "scripts", "product-skills.mjs");

/** The repository's skills directory. */
const SKILLS_ROOT = resolve(MODULE_ROOT, "..", ".claude", "skills");

/** The generated module. */
const GENERATED = join(MODULE_ROOT, "src", "modules", "skills", "product-skills.generated.ts");

const SLUGS = Object.keys(PRODUCT_SKILL_SOURCES) as ProductSkillSlug[];

describe("the shipped product skills are .claude/skills, verbatim", () => {
  it("ships the pack's three skills", () => {
    expect(SLUGS).toStrictEqual(["implement", "code-review", "fix-code"]);
  });

  it.each(SLUGS)("%s is exactly its SKILL.md", (slug) => {
    const source = readFileSync(join(SKILLS_ROOT, slug, "SKILL.md"), "utf8").replace(
      /\r\n?/g,
      "\n",
    );

    expect(PRODUCT_SKILL_SOURCES[slug]).toBe(source);
  });

  it("the renderer's --check passes on the committed module", () => {
    const run = spawnSync(process.execPath, [SCRIPT, "--check"], { encoding: "utf8" });

    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });

  it("the renderer's --check is red when the generated module is edited alone", () => {
    const original = readFileSync(GENERATED, "utf8");
    const scratch = mkdtempSync(join(tmpdir(), "product-skills-"));
    const backup = join(scratch, "generated.ts");

    copyFileSync(GENERATED, backup);
    try {
      writeFileSync(GENERATED, original.replace("# Implement", "# Implement, edited"), "utf8");
      const run = spawnSync(process.execPath, [SCRIPT, "--check"], { encoding: "utf8" });

      expect(run.status).toBe(1);
      expect(run.stderr).toContain("has drifted from .claude/skills");
    } finally {
      copyFileSync(backup, GENERATED);
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  it("refuses an unknown argument", () => {
    const run = spawnSync(process.execPath, [SCRIPT, "--write"], { encoding: "utf8" });

    expect(run.status).toBe(2);
  });

  it.each(SLUGS)("%s names no other repository", (slug) => {
    expect(PRODUCT_SKILL_SOURCES[slug]).not.toMatch(/apiome/i);
  });

  it.each(SLUGS)("%s parses into a frontmatter the registry stores", (slug) => {
    const { frontmatter, body } = productSkill(slug);

    expect(frontmatter.name).toBe(slug);
    expect(frontmatter.description.length).toBeLessThanOrEqual(300);
    expect(body.trim()).not.toBe("");
  });

  it("knows its own slugs and nothing else", () => {
    expect(isProductSkillSlug("implement")).toBe(true);
    expect(isProductSkillSlug("zephyr-conventions")).toBe(false);
    expect(isProductSkillSlug("toString")).toBe(false);
  });
});

/** A skill row as the fake repository holds it. */
interface FakeSkill {
  id: string;
  slug: string;
  enabled: boolean;
  current_version: number | null;
  body: string;
}

/**
 * The registry's statements over a list.
 *
 * @param rows - The workspace's skills.
 * @returns The fake repository, database and the rows.
 */
function fakes(rows: FakeSkill[]) {
  const trx = { marker: "trx" };
  const database = {
    transaction: jest.fn(async (work: (handle: unknown) => Promise<unknown>) => work(trx)),
  };
  const repository = {
    findBySlug: jest.fn((_org: string, slug: string) =>
      Promise.resolve(rows.find((row) => row.slug === slug)),
    ),
    versionAt: jest.fn((id: string, version: number) => {
      const row = rows.find((candidate) => candidate.id === id);

      return Promise.resolve(
        row?.current_version === version ? { version, body: row.body } : undefined,
      );
    }),
    create: jest.fn((_org: string, input: { slug: string; body: string }) => {
      rows.push({
        id: `skill-${String(rows.length + 1)}`,
        slug: input.slug,
        enabled: true,
        current_version: null,
        body: input.body,
      });

      return Promise.resolve(`skill-${String(rows.length)}`);
    }),
    draftOf: jest.fn(() => Promise.resolve({ id: "draft" })),
    publish: jest.fn((id: string) => {
      const row = rows.find((candidate) => candidate.id === id) as FakeSkill;

      row.current_version = 1;

      return Promise.resolve();
    }),
  };

  return {
    registry: new ProductSkillRegistry(
      database as unknown as DatabaseService,
      repository as unknown as SkillsRepository,
    ),
    repository,
    rows,
  };
}

describe("ProductSkillRegistry", () => {
  it("ships a missing product skill as a published, generated org skill", async () => {
    const { registry, repository } = fakes([]);

    await expect(registry.ensure("org", "code-review")).resolves.toBe(true);

    const [, input] = repository.create.mock.calls[0] as [string, Record<string, unknown>];
    expect(input).toMatchObject({
      slug: "code-review",
      name: "code-review",
      scope: "org",
      origin: "generated",
      draft: false,
      body: productSkill("code-review").body,
    });
    expect(input.frontmatter).toMatchObject({ "disable-model-invocation": true });
    expect(repository.publish).toHaveBeenCalledWith(
      "skill-1",
      "draft",
      expect.objectContaining({ changeNote: PRODUCT_SKILL_CHANGE_NOTE, publishedBy: null }),
      expect.anything(),
    );
  });

  it("never overwrites a workspace's own copy — the fork stands", async () => {
    const { registry, repository } = fakes([
      { id: "s1", slug: "implement", enabled: true, current_version: 4, body: "# ours" },
    ]);

    await expect(registry.ensure("org", "implement")).resolves.toBe(false);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("treats a concurrent ship as done", async () => {
    const { registry, repository } = fakes([]);
    repository.create.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "23505" }));

    await expect(registry.ensure("org", "fix-code")).resolves.toBe(false);
  });

  it("does not swallow any other failure", async () => {
    const { registry, repository } = fakes([]);
    repository.create.mockRejectedValueOnce(new Error("boom"));

    await expect(registry.ensure("org", "fix-code")).rejects.toThrow("boom");
  });

  it("resolves the published version in force", async () => {
    const { registry } = fakes([
      { id: "s1", slug: "implement", enabled: true, current_version: 4, body: "# ours" },
    ]);

    await expect(registry.resolve("org", "implement")).resolves.toStrictEqual({
      slug: "implement",
      version: 4,
      body: "# ours",
    });
  });

  it.each([
    ["absent", []],
    ["disabled", [{ id: "s1", slug: "implement", enabled: false, current_version: 1, body: "x" }]],
    [
      "never published",
      [{ id: "s1", slug: "implement", enabled: true, current_version: null, body: "x" }],
    ],
  ])("resolves nothing for a skill that is %s", async (_name, rows) => {
    const { registry } = fakes(rows);

    await expect(registry.resolve("org", "implement")).resolves.toBeUndefined();
  });
});
