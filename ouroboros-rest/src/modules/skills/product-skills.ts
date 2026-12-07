/**
 * The skills the skill workflow pack ships, and the registry reads a run makes of them (#2118).
 *
 * The pack's templates (V163) bind each agent stage to a skill by slug — `implement`,
 * `code-review`, `fix-code` — rather than copying a prompt. Those skills are **product skills**:
 * their text is the repository's own `.claude/skills/<slug>/SKILL.md`, carried in
 * `product-skills.generated.ts`, and they are written into a workspace's Knowledge registry when
 * the workspace instantiates the pack ({@link ProductSkillRegistry.ensure}). From then on the
 * workspace's copy is the one in force: editing and publishing it is the fork, and the next run
 * of the workflow follows it. Nothing ever overwrites a workspace's copy.
 *
 * At run time the engine prefers the bound repository's own skill of the same name; the
 * registry copy {@link ProductSkillRegistry.resolve} answers is the fallback.
 */

import { Injectable } from "@nestjs/common";

import { DatabaseService } from "../db/db.service";
import { PRODUCT_SKILL_SOURCES, type ProductSkillSlug } from "./product-skills.generated";
import { isUniqueViolation, shipSkill } from "./shipped-skill";
import { parseSkillDocument, type ParsedSkillDocument } from "./skills.frontmatter";
import { SkillsRepository } from "./skills.repository";

/** The change note a shipped product skill's first version carries. */
export const PRODUCT_SKILL_CHANGE_NOTE = "Shipped skill workflow pack";

/** A published skill version, as a run receives it. */
export interface RegistrySkill {
  /** The slug the stage names. */
  readonly slug: string;
  /** The published version in force. */
  readonly version: number;
  /** Its markdown. */
  readonly body: string;
}

/**
 * Whether a slug is one of the shipped product skills.
 *
 * @param slug - Any skill slug.
 * @returns True for `implement`, `code-review` and `fix-code`.
 */
export function isProductSkillSlug(slug: string): slug is ProductSkillSlug {
  return Object.prototype.hasOwnProperty.call(PRODUCT_SKILL_SOURCES, slug);
}

/**
 * A shipped product skill, parsed.
 *
 * @param slug - The skill.
 * @returns Its typed frontmatter and body.
 * @throws {Error} When the shipped SKILL.md does not parse — `product-skills.spec.ts` holds every
 *   shipped file to parsing, so this is a build that skipped the suite.
 */
export function productSkill(slug: ProductSkillSlug): ParsedSkillDocument {
  const parsed = parseSkillDocument(PRODUCT_SKILL_SOURCES[slug]);

  if (!parsed.ok) {
    throw new Error(
      `The shipped ${slug} skill does not parse: ${parsed.issues.map((i) => i.message).join("; ")}`,
    );
  }

  return parsed.document;
}

@Injectable()
export class ProductSkillRegistry {
  /**
   * @param database - The pool, for the transaction a first write takes.
   * @param skills - The registry's statements.
   */
  constructor(
    private readonly database: DatabaseService,
    private readonly skills: SkillsRepository,
  ) {}

  /**
   * Make sure a workspace has a product skill, writing the shipped version when it has none.
   *
   * A workspace that already has a skill of that slug — the shipped one, its own fork, or an
   * unrelated skill it authored under the same name — keeps it untouched.
   *
   * @param organizationId - The workspace.
   * @param slug - The product skill.
   * @returns True when this call wrote it; false when the workspace already had one.
   */
  async ensure(organizationId: string, slug: ProductSkillSlug): Promise<boolean> {
    if ((await this.skills.findBySlug(organizationId, slug)) !== undefined) return false;

    const { frontmatter, body } = productSkill(slug);

    try {
      await shipSkill(this.database, this.skills, organizationId, {
        slug,
        name: slug,
        description: frontmatter.description,
        frontmatter: { ...frontmatter },
        body,
        changeNote: PRODUCT_SKILL_CHANGE_NOTE,
      });
    } catch (error) {
      // Another request shipped it between the read and the write; theirs stands.
      if (!isUniqueViolation(error)) throw error;
      return false;
    }

    return true;
  }

  /**
   * The workspace's published, enabled version of a skill — what a skill-mode stage falls back
   * to when the repository carries no copy of its own.
   *
   * @param organizationId - The workspace.
   * @param slug - Any skill slug a stage names.
   * @returns The version in force, or `undefined` when the workspace has no such skill, it is
   *   disabled, or it has never been published.
   */
  async resolve(organizationId: string, slug: string): Promise<RegistrySkill | undefined> {
    const skill = await this.skills.findBySlug(organizationId, slug);

    if (skill === undefined || !skill.enabled || skill.current_version === null) return undefined;

    const version = await this.skills.versionAt(skill.id, skill.current_version);

    return version === undefined
      ? undefined
      : { slug, version: skill.current_version, body: version.body };
  }
}
