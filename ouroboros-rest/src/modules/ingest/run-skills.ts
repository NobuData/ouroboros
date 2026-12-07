/**
 * The registry skills a run's skill-mode stages may fall back to (#2118, FQ.5).
 *
 * A workflow's `llm` stage in `skill` mode names a skill by slug (`config.skill`). The engine
 * resolves it at run time: the bound repository's own `.claude/skills/<slug>/SKILL.md` or
 * `.github/skills/<slug>/SKILL.md` wins, and otherwise the workspace's published registry copy
 * runs. The engine never calls back for the registry copy — the run-start answer carries it, one
 * entry per skill the pinned document names, read here.
 *
 * A skill the workspace does not have, has disabled, or has never published is left out; the
 * engine then fails that stage with a reason rather than running it without its skill.
 */

import type { RegistrySkill } from "../skills/product-skills";

/** A pinned workflow document, as far as this reads it. */
interface DocumentNode {
  readonly type?: unknown;
  readonly config?: { readonly mode?: unknown; readonly skill?: unknown };
}

/** The run-start answer's entry for one skill — the registry copy, ready to run. */
export interface ExecutionSkillResource {
  /** The slug the stage names. */
  readonly slug: string;
  /** The workspace's published version in force. */
  readonly version: number;
  /** Its markdown — frontmatter excluded. */
  readonly body: string;
}

/**
 * The skills a pinned workflow's skill-mode stages name, each once.
 *
 * @param document - The pinned version's `definition` — anything; a document with no `nodes`
 *   array names none.
 * @returns The slugs, in the order the stages name them.
 */
export function boundSkills(document: unknown): string[] {
  const raw =
    typeof document === "object" && document !== null
      ? (document as { readonly nodes?: unknown }).nodes
      : undefined;
  const nodes = Array.isArray(raw) ? (raw as DocumentNode[]) : [];
  const skills: string[] = [];

  for (const node of nodes) {
    const skill = node.config?.skill;

    if (
      node.type === "llm" &&
      node.config?.mode === "skill" &&
      typeof skill === "string" &&
      skill !== "" &&
      !skills.includes(skill)
    ) {
      skills.push(skill);
    }
  }

  return skills;
}

/**
 * The registry copy of each skill a pinned workflow names, for the run-start answer's `skills`.
 *
 * @param document - The pinned version's `definition`.
 * @param resolve - The workspace's published, enabled version of one skill, or `undefined`.
 * @returns One entry per skill the workspace can run; the others are omitted.
 */
export async function registrySkills(
  document: unknown,
  resolve: (slug: string) => Promise<RegistrySkill | undefined>,
): Promise<ExecutionSkillResource[]> {
  const skills: ExecutionSkillResource[] = [];

  for (const slug of boundSkills(document)) {
    const skill = await resolve(slug);

    if (skill !== undefined) skills.push({ slug, version: skill.version, body: skill.body });
  }

  return skills;
}
