/**
 * Template packs: a template and the templates its terminal stages chain to (#2118, FQ.5).
 *
 * The skill workflow pack ships `implement` (issue subject), `code-review` and `fix-code`
 * (pull-request subject). `implement`'s terminal hands its pull request to `code-review`, which
 * hands a review with findings to `fix-code`, which hands its fixes back to `code-review`. Run
 * chaining (`run-chain.service.ts`) finds each target as a workspace workflow by **exact** slug.
 *
 * So onboarding treats a template as the root of a pack:
 *
 *   * only templates whose trigger is on **issues** are tiles — a pull-request workflow cannot run
 *     a first loop on the issue the wizard picks;
 *   * choosing a tile instantiates every template its `chain` options reach, transitively, under
 *     their exact slugs.
 *
 * Pure functions over a template's DSL document; the pack is read from data, so a later skill
 * joins by shipping a template row, with no list here to extend.
 */

import { isProductSkillSlug } from "../skills/product-skills";
import type { ProductSkillSlug } from "../skills/product-skills.generated";

/** The slice of a template row this file reads. */
export interface PackTemplate {
  readonly slug: string;
  readonly definition: unknown;
}

/** The slice of a DSL node this file reads. */
interface NodeShape {
  readonly type?: unknown;
  readonly config?: {
    readonly mode?: unknown;
    readonly skill?: unknown;
    readonly options?: { readonly chain?: unknown };
  };
}

/**
 * A document's nodes, tolerating anything that is not a document.
 *
 * @param definition - A DSL document.
 * @returns Its nodes, or none.
 */
function nodesOf(definition: unknown): readonly NodeShape[] {
  const nodes = (definition as { nodes?: unknown } | null)?.nodes;

  return Array.isArray(nodes) ? (nodes as NodeShape[]) : [];
}

/**
 * What a template's workflow runs on.
 *
 * @param definition - The template's DSL document.
 * @returns `pull_request` when its trigger says so; `issue` otherwise — the DSL's default.
 */
export function templateSubject(definition: unknown): "issue" | "pull_request" {
  const trigger = (definition as { trigger?: { subject?: unknown } } | null)?.trigger;

  return trigger?.subject === "pull_request" ? "pull_request" : "issue";
}

/**
 * Whether a template is a wizard tile — one whose workflow can run on the issue the wizard picks.
 *
 * @param template - The template.
 * @returns True for an issue-subject template.
 */
export function isTileTemplate(template: PackTemplate): boolean {
  return templateSubject(template.definition) === "issue";
}

/**
 * The workflow slugs a template's terminal stages chain to.
 *
 * @param definition - The template's DSL document.
 * @returns Each distinct `options.chain` of a `term` node, in node order.
 */
export function chainTargets(definition: unknown): string[] {
  const targets = nodesOf(definition)
    .filter((node) => node.type === "term")
    .map((node) => node.config?.options?.chain)
    .filter((chain): chain is string => typeof chain === "string" && chain !== "");

  return [...new Set(targets)];
}

/**
 * A template and every template its chains reach, transitively.
 *
 * @param root - The template picked.
 * @param offered - Every template the workspace is offered, tiles or not.
 * @returns The root first, then each reached template once, breadth first. A chain target no
 *   template provides is skipped — the run's chain is then skipped with a transcript line, as it
 *   is for any workflow that is missing.
 */
export function templatePack<T extends PackTemplate>(root: T, offered: readonly T[]): T[] {
  const pack: T[] = [root];
  const seen = new Set([root.slug]);

  for (let index = 0; index < pack.length; index += 1) {
    for (const target of chainTargets(pack[index].definition)) {
      const template = offered.find((candidate) => candidate.slug === target);

      if (template !== undefined && !seen.has(target)) {
        seen.add(target);
        pack.push(template);
      }
    }
  }

  return pack;
}

/**
 * The product skills a set of templates' agent stages are bound to.
 *
 * @param templates - The templates.
 * @returns Each distinct shipped skill a skill-mode `llm` node names, in order. A skill the
 *   product does not ship is the workspace's own to author, and is not listed.
 */
export function packProductSkills(templates: readonly PackTemplate[]): ProductSkillSlug[] {
  const skills = templates
    .flatMap((template) => nodesOf(template.definition))
    .filter((node) => node.type === "llm" && node.config?.mode === "skill")
    .map((node) => node.config?.skill)
    .filter(
      (skill): skill is ProductSkillSlug => typeof skill === "string" && isProductSkillSlug(skill),
    );

  return [...new Set(skills)];
}
