/**
 * The development seed's workflow documents, lifted out of the migration — test support shared
 * by `dsl.seed.spec.ts` ([#136](https://github.com/NobuData/ouroboros/issues/136)) and
 * `code.seed.spec.ts` ([#165](https://github.com/NobuData/ouroboros/issues/165)).
 *
 * `ouroboros-db/migrations/R__dev_seed_workflows.sql` writes five workflows' definitions into a
 * development database as dollar-quoted JSON. Two suites need those documents as values — the
 * validator's, which checks every one of them is a workflow this service accepts, and the code
 * view's, which prints every one of them — so the reading lives here once rather than twice.
 *
 * **Why it reads the migration rather than a copy.** That module is SQL and Flyway
 * configuration; it declares no dependencies and has no validator to run. Resolving it from
 * `__dirname` is what `src/testing/migration.fixture.ts` already does for the integration
 * harness, for the same reason: `yarn test` runs from `ouroboros-rest/` and `turbo run test`
 * from the repository root, and a relative path would find the file under exactly one of them.
 *
 * **The routing seed's task kinds are read here too** (W.3,
 * [#179](https://github.com/NobuData/ouroboros/issues/179)): the code view checks a workflow's
 * `route.task` names against them, so the suites that pin what a development workspace shows need
 * the matrix `R__dev_seed_routing.sql` writes, not a copy of it.
 *
 * **And the shipped workflow templates** (BA.2, [#381](https://github.com/NobuData/ouroboros/issues/381)):
 * `V068__workflow_templates.sql` writes the four onboarding tiles' definitions the same way, and
 * `dsl.templates.spec.ts` holds them to the same validator.
 *
 * **And the live slice** (DI.5, [#1314](https://github.com/NobuData/ouroboros/issues/1314)):
 * `R__dev_seed_live_slice.sql` publishes `live-slice` in a workspace of its own and routes its two
 * model stages through task kinds of that workspace's own, so the same two suites read that seed
 * too — its document for the validator and the printer, its task kinds for the code view's check.
 *
 * `*.fixture.ts` is left out of the build, so none of this ships.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** The seed migration, resolved from this file rather than from the working directory. */
export const SEED_PATH = resolve(
  __dirname,
  "../../../../ouroboros-db/migrations/R__dev_seed_workflows.sql",
);

/** The knowledge seed migration, which writes the development workspace's skills (#409). */
export const KNOWLEDGE_SEED_PATH = resolve(
  __dirname,
  "../../../../ouroboros-db/migrations/R__dev_seed_workspace_knowledge.sql",
);

/** The routing seed migration, which writes the development workspace's task kinds. */
export const ROUTING_SEED_PATH = resolve(
  __dirname,
  "../../../../ouroboros-db/migrations/R__dev_seed_routing.sql",
);

/** The live-slice seed migration, which publishes `live-slice` and routes its stages (#1314). */
export const LIVE_SLICE_SEED_PATH = resolve(
  __dirname,
  "../../../../ouroboros-db/migrations/R__dev_seed_live_slice.sql",
);

/**
 * The dollar-quoted tag each document is written under, what it is, and the workflow slug it
 * belongs to.
 *
 * Named rather than discovered, so that a document *removed* from the seed fails too — a scan
 * for whatever happens to be in the file would quietly assert nothing about it.
 */
export const SEED_DOCUMENT_TAGS = [
  ["standard_fix_v14", "mockup 04's canvas, and the version standard-fix runs", "standard-fix"],
  ["standard_fix_v1", "the six-node predecessor its first thirteen versions carry", "standard-fix"],
  ["feature_loop_v1", "feature-loop, the rail's 7 stages", "feature-loop"],
  ["deps_refresh_v1", "deps-refresh, the rail's one needs-review loop", "deps-refresh"],
  ["docs_loop_v1", "docs-loop, the rail's shortest", "docs-loop"],
  ["hotfix_p0_v1", "hotfix-p0, the paused loop behind the rail's err-dot", "hotfix-p0"],
] as const;

/**
 * The dollar-quoted tag the live-slice seed writes its one document under, what it is, and its
 * workflow slug — named for `SEED_DOCUMENT_TAGS`' reason.
 */
export const LIVE_SLICE_DOCUMENT_TAGS = [
  ["live_slice_v1", "live-slice, the slice workspace's one published loop (#1314)", "live-slice"],
] as const;

/** The migration that ships the onboarding workflow templates (#381). */
export const TEMPLATES_PATH = resolve(
  __dirname,
  "../../../../ouroboros-db/migrations/V068__workflow_templates.sql",
);

/**
 * The dollar-quoted tag each shipped template definition is written under, what the tile
 * promises, and the template slug it belongs to. Named for `SEED_DOCUMENT_TAGS`' reason.
 */
export const TEMPLATE_DOCUMENT_TAGS = [
  ["quick_fixes_v1", "Quick fixes — small bugs and cleanups, fully hands-off", "quick-fixes"],
  [
    "feature_builder_v1",
    "Feature builder — plans bigger changes, asks before merging",
    "feature-builder",
  ],
  ["docs_chores_v1", "Docs & chores — on your cheapest model", "docs-chores"],
  ["deep_refactor_v1", "Deep refactor — the locked, advanced tile", "deep-refactor"],
] as const;

/** The migration that ships the skill workflow pack's templates (#2118). */
export const PACK_TEMPLATES_PATH = resolve(
  __dirname,
  "../../../../ouroboros-db/migrations/V163__skill_workflow_pack.sql",
);

/**
 * The dollar-quoted tag each skill workflow pack template is written under, what it does, and
 * its template slug. Named for `SEED_DOCUMENT_TAGS`' reason.
 */
export const PACK_TEMPLATE_DOCUMENT_TAGS = [
  ["implement_v1", "Implement — the implement skill on an issue, then a draft PR", "implement"],
  ["code_review_v1", "Code review — the code-review skill on a pull request", "code-review"],
  ["fix_code_v1", "Fix code — the fix-code skill on a reviewed pull request", "fix-code"],
] as const;

/**
 * Every skill workflow pack template written under one dollar-quoted tag in
 * `V163__skill_workflow_pack.sql`, parsed.
 *
 * @param tag - The tag, without its dollar signs.
 * @returns One parsed document per block, in file order.
 * @throws {SyntaxError} When a block is not JSON.
 */
export function packTemplateDocuments(tag: string): unknown[] {
  return dollarQuotedDocuments(readFileSync(PACK_TEMPLATES_PATH, "utf8"), tag);
}

/** The seed's text, once read. */
let seed: string | undefined;

/**
 * The seed migration's text.
 *
 * @returns The file, read on first use and reused after.
 */
export function seedText(): string {
  seed ??= readFileSync(SEED_PATH, "utf8");
  return seed;
}

/**
 * Every document written under one dollar-quoted tag, parsed.
 *
 * A tag opens and closes each block, so the odd-indexed pieces of a split on it are the
 * bodies. All of them are returned rather than the first: a tag used twice — the canvas was,
 * before the migration factored it into a CTE — must not be able to drift against itself.
 *
 * @param tag - The tag, without its dollar signs.
 * @returns One parsed document per block, in file order.
 * @throws {SyntaxError} When a block is not JSON, which is the failure the seed suites exist to
 *   catch and is more useful raised at the file than reported as an invalid document.
 */
export function seededDocuments(tag: string): unknown[] {
  return dollarQuotedDocuments(seedText(), tag);
}

/**
 * Every document written under one dollar-quoted tag in `R__dev_seed_live_slice.sql`, parsed.
 *
 * @param tag - The tag, without its dollar signs.
 * @returns One parsed document per block, in file order.
 * @throws {SyntaxError} When a block is not JSON.
 */
export function liveSliceDocuments(tag: string): unknown[] {
  return dollarQuotedDocuments(readFileSync(LIVE_SLICE_SEED_PATH, "utf8"), tag);
}

/**
 * Every shipped template definition written under one dollar-quoted tag in
 * `V068__workflow_templates.sql`, parsed.
 *
 * @param tag - The tag, without its dollar signs.
 * @returns One parsed document per block, in file order.
 * @throws {SyntaxError} When a block is not JSON.
 */
export function templateDocuments(tag: string): unknown[] {
  return dollarQuotedDocuments(readFileSync(TEMPLATES_PATH, "utf8"), tag);
}

/**
 * A shipped template as V156 republishes it (FE.1, #1834): V068's v1 document with every build
 * and test (`infra`) stage that names no pool bound to `runner_pool: "$default"` — the workspace
 * default pool. V156 writes v2 with `jsonb_set` rather than as a literal, so no parse of a
 * migration sees it; `tests/constraints.sql` asserts the stored v2 is exactly this transform.
 *
 * @param tag - V068's dollar-quoted tag, without its dollar signs — `quick_fixes_v1`.
 * @returns The v2 document.
 */
export function defaultPoolTemplateDocument(tag: string): Record<string, unknown> {
  const document = templateDocuments(tag)[0] as { nodes: Record<string, unknown>[] };

  return {
    ...document,
    nodes: document.nodes.map((node) => {
      const config = (node.config ?? {}) as Record<string, unknown>;

      return node.type === "infra" && config.runner_pool === undefined
        ? { ...node, config: { ...config, runner_pool: "$default" } }
        : node;
    }),
  };
}

/**
 * Every document written under one dollar-quoted tag in some SQL text, parsed. A tag opens and
 * closes each block, so the odd-indexed pieces of a split on it are the bodies.
 *
 * @param sql - The migration's text.
 * @param tag - The tag, without its dollar signs.
 * @returns One parsed document per block, in file order; empty when the tag is absent.
 * @throws {SyntaxError} When a block is not JSON.
 */
function dollarQuotedDocuments(sql: string, tag: string): unknown[] {
  const pieces = sql.split(`$${tag}$`);
  const bodies: string[] = [];
  for (let index = 1; index < pieces.length; index += 2) bodies.push(pieces[index]);

  return bodies.map((body) => JSON.parse(body) as unknown);
}

/**
 * A seeded workspace's task kinds, in routing-matrix order.
 *
 * Read out of the `values` list of the seed's `insert into ouroboros.task_kinds`, whose rows are
 * `(sort_order, 'name', 'description')`, so a kind added to the seed changes what the suites
 * reading this expect. The development workspace's are `R__dev_seed_routing.sql`'s; the live-slice
 * workspace's (#1314) are written in the same shape by `R__dev_seed_live_slice.sql`.
 *
 * @param path - The seed migration to read; the routing seed by default.
 * @returns The names, by `sort_order`.
 * @throws {Error} When the statement, or any row of it, cannot be found — a reshaped seed, which is
 *   more useful raised here than read as a matrix with no kinds.
 */
export function seededTaskKinds(path: string = ROUTING_SEED_PATH): string[] {
  const sql = readFileSync(path, "utf8");
  const statement =
    /insert into ouroboros\.task_kinds\b[\s\S]*?\) as seed \(sort_order, name, description\)/.exec(
      sql,
    );
  const rows = [...(statement?.[0] ?? "").matchAll(/^\s*\((\d+),\s*'([^']+)',/gm)];

  if (rows.length === 0) {
    throw new Error(`No task_kinds rows found in ${path}; has the seed been reshaped?`);
  }

  return rows
    .map((row) => ({ order: Number(row[1]), name: row[2] }))
    .sort((a, b) => a.order - b.order)
    .map((row) => row.name);
}

/**
 * The skill slugs a development workspace's stage catalog suggests — the knowledge seed's skills
 * that are not drafts, by slug, which is what `SkillsRepository.catalogSlugs` reads (#410). Read
 * from the migration, as {@link seededTaskKinds} is, so the two cannot drift.
 *
 * @returns The slugs, sorted.
 * @throws {Error} When the seed's `insert into ouroboros.skills` statement cannot be found.
 */
export function seededSkillSlugs(): string[] {
  const sql = readFileSync(KNOWLEDGE_SEED_PATH, "utf8");
  const statement = /insert into ouroboros\.skills\b[\s\S]*?\) as seed \(ordinal, slug/.exec(sql);
  const rows = [
    ...(statement?.[0] ?? "").matchAll(
      /\(\d+,\s*'([a-z0-9-]+)',\s*'[^']*',\s*'(?:org|repo|workflow)',\s*(?:true|false),\s*(?:true|false),\s*(true|false),/g,
    ),
  ];

  if (rows.length === 0) {
    throw new Error(`No skills rows found in ${KNOWLEDGE_SEED_PATH}; has the seed been reshaped?`);
  }

  return rows
    .filter((row) => row[2] === "false")
    .map((row) => row[1])
    .sort();
}
