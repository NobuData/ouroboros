/**
 * Write a skill the product ships into a workspace's registry, published by nobody.
 *
 * Two features ship skill bodies: the research pipeline's `create-roadmap` and `create-issues`
 * (CM.5, #624) and the skill workflow pack's `implement`, `code-review` and `fix-code` (#2118).
 * Both write the shipped text as the workspace's first version (`origin: generated`, org scope)
 * the first time it is needed, and from then on the workspace's copy is the one in force — a
 * workspace that publishes its own version has forked the shipped one, and nothing overwrites it.
 */

import type { Transaction } from "kysely";

import type { DatabaseService } from "../db/db.service";
import type { Database } from "../db/schema";
import type { SkillsRepository } from "./skills.repository";

/** PostgreSQL's unique-violation code — two requests creating the same skill at once. */
export const UNIQUE_VIOLATION = "23505";

/** One shipped skill, as it is written. */
export interface ShippedSkillInput {
  /** The slug a workflow names it with. */
  readonly slug: string;
  /** The registry row's name. */
  readonly name: string;
  /** The registry row's one-line description (≤ 300 characters). */
  readonly description: string;
  /** The typed frontmatter (`skill_frontmatter_typed`). */
  readonly frontmatter: Record<string, unknown>;
  /** The markdown. */
  readonly body: string;
  /** The published version's change note. */
  readonly changeNote: string;
}

/**
 * Create a skill from shipped text and publish it as version 1, in one transaction.
 *
 * @param database - The pool, for the transaction when no outer one is given.
 * @param skills - The registry's statements.
 * @param organizationId - The workspace.
 * @param shipped - What to write.
 * @param outer - A transaction to write in, when the caller holds one.
 * @throws When the insert fails — a `23505` when another request shipped the same slug first,
 *   which a caller treats as success (see {@link isUniqueViolation}).
 */
export async function shipSkill(
  database: DatabaseService,
  skills: SkillsRepository,
  organizationId: string,
  shipped: ShippedSkillInput,
  outer?: Transaction<Database>,
): Promise<void> {
  const write = async (trx: Transaction<Database>): Promise<void> => {
    const skillId = await skills.create(
      organizationId,
      {
        slug: shipped.slug,
        name: shipped.name,
        description: shipped.description,
        scope: "org",
        repoRef: null,
        workflowId: null,
        origin: "generated",
        draft: false,
        frontmatter: shipped.frontmatter,
        body: shipped.body,
      },
      trx,
    );
    const draft = await skills.draftOf(skillId, trx, true);

    if (draft === undefined) throw new Error(`The first draft of ${shipped.slug} vanished.`);

    await skills.publish(
      skillId,
      draft.id,
      {
        changeNote: shipped.changeNote,
        publishedBy: null,
        publishedAt: new Date(),
        name: shipped.name,
        description: shipped.description,
      },
      trx,
    );
  };

  if (outer === undefined) await database.transaction(write);
  else await write(outer);
}

/**
 * Whether an error is a unique violation — another request created the same row first.
 *
 * @param error - What was thrown.
 * @returns True for PostgreSQL's `23505`.
 */
export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === UNIQUE_VIOLATION;
}
