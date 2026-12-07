-- ===========================================================================
-- V163 — the skill workflow pack (#2118, FQ.5)
-- ===========================================================================
--
-- The template registry (V068) ships loop archetypes. The workflows this repository is built
-- with — `implement`, `code-review`, `fix-code` — lived only in `.claude/skills/`. This
-- migration ships them as product templates, bound to a **skill** rather than to a copied
-- prompt, and records on every agent stage which copy of the skill ran.
--
-- ---------------------------------------------------------------------------
-- 1. skill_frontmatter_typed accepts the Claude skill keys the shipped bodies carry
-- ---------------------------------------------------------------------------
--
-- The three skills are materialized into an organization's Knowledge registry verbatim
-- (ouroboros-rest `ProductSkillRegistry`), so their frontmatter must store. `code-review` and
-- `fix-code` carry `disable-model-invocation: true`, which V069's closed key set refused.
-- The function is replaced with the same rules plus three optional keys a SKILL.md commonly
-- carries: `disable-model-invocation` (boolean), `allowed-tools` and `argument-hint`
-- (non-blank strings). Widening only: every row V069 accepted is still accepted.
--
-- ---------------------------------------------------------------------------
-- 2. run_stages records which skill copy an agent stage ran
-- ---------------------------------------------------------------------------
--
-- A skill-mode `llm` stage runs the repository's own copy when the checked-out commit carries
-- `.claude/skills/<slug>/SKILL.md` or `.github/skills/<slug>/SKILL.md`, and the organization's
-- registry copy otherwise. The engine reports the choice on the stage's `active` transition:
--
--   skill_slug     the skill the node names
--   skill_source   `repository` | `registry`
--   skill_path     repository: the file's path in the commit
--   skill_blob     repository: its git blob id (40 hex)
--   skill_version  registry: the published skill version
--
-- All null on a prompt-mode stage. Full discovery and import of repository skills stay with
-- EY.1 (#1692).
--
-- ---------------------------------------------------------------------------
-- 3. Three global templates, chained
-- ---------------------------------------------------------------------------
--
--   implement    issue        → skill `implement` → build → test → gate → Open draft PR
--                                 (open_pr_automerge, chain: code-review)
--   code-review  pull_request → skill `code-review` → post_review (chain: fix-code)
--   fix-code     pull_request → skill `fix-code` → build → test → gate → push_fixes
--                                 (chain: code-review)
--
-- The skill's shell steps (lint, typecheck, build, test) are farm `infra` stages on the
-- workspace's default pool, never agent shell. A command-less infra stage runs the pool's
-- default command, so the pack carries one `build` and one `test` stage — named for the check
-- runs the gate reads.
--
-- Onboarding offers only issue-subject templates as tiles; choosing `implement` instantiates
-- every template its `chain` options reach, under their exact slugs (ouroboros-rest
-- `templates.service.ts`), because run chaining resolves a chain target by exact slug.
-- Later skills join the pack as further rows.
--
-- To undo (forward only — for a rehearsal against a copy):
--   delete from workflow_templates
--    where organization_id is null and slug in ('implement', 'code-review', 'fix-code');
--   alter table run_stages drop constraint run_stages_skill_provenance,
--     drop column skill_slug, drop column skill_source, drop column skill_path,
--     drop column skill_blob, drop column skill_version;
--   then re-run V069's skill_frontmatter_typed definition.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. skill_frontmatter_typed
-- ---------------------------------------------------------------------------
create or replace function ouroboros.skill_frontmatter_typed(fm jsonb) returns boolean
language plpgsql immutable parallel safe as $$
declare
  prov jsonb;
begin
  -- Early returns, as V069: jsonb_object_keys raises on a non-object.
  if fm is null or jsonb_typeof(fm) <> 'object' then
    return false;
  end if;

  -- A closed set of keys. V069's six, plus the Claude skill keys a shipped SKILL.md carries.
  if exists (select 1 from jsonb_object_keys(fm) as k
              where k not in ('name', 'description', 'scope', 'triggers', 'load', 'provenance',
                              'disable-model-invocation', 'allowed-tools', 'argument-hint'))
  then
    return false;
  end if;

  -- name and description: non-blank strings.
  if fm ? 'name'
     and (jsonb_typeof(fm -> 'name') <> 'string' or btrim(fm ->> 'name') = '') then
    return false;
  end if;
  if fm ? 'description'
     and (jsonb_typeof(fm -> 'description') <> 'string' or btrim(fm ->> 'description') = '') then
    return false;
  end if;

  -- The declared scope: the same vocabulary as skills.scope.
  if fm ? 'scope'
     and (jsonb_typeof(fm -> 'scope') <> 'string'
          or fm ->> 'scope' not in ('org', 'repo', 'workflow')) then
    return false;
  end if;

  -- Triggers: one to thirty-two non-blank strings.
  if fm ? 'triggers' then
    if jsonb_typeof(fm -> 'triggers') <> 'array'
       or jsonb_array_length(fm -> 'triggers') not between 1 and 32
       or exists (select 1 from jsonb_array_elements(fm -> 'triggers') as t
                   where jsonb_typeof(t) <> 'string' or btrim(t #>> '{}') = '') then
      return false;
    end if;
  end if;

  -- The load hint: always injected, or injected when a trigger matches — which needs one.
  if fm ? 'load' then
    if jsonb_typeof(fm -> 'load') <> 'string'
       or fm ->> 'load' not in ('always', 'on_trigger') then
      return false;
    end if;
    if fm ->> 'load' = 'on_trigger' and not fm ? 'triggers' then
      return false;
    end if;
  end if;

  -- Import provenance: the rules file, and optionally the heading it was split from.
  if fm ? 'provenance' then
    prov := fm -> 'provenance';
    if jsonb_typeof(prov) <> 'object' then
      return false;
    end if;
    if exists (select 1 from jsonb_object_keys(prov) as k where k not in ('source', 'section'))
    then
      return false;
    end if;
    if jsonb_typeof(prov -> 'source') is distinct from 'string'
       or btrim(prov ->> 'source') = '' then
      return false;
    end if;
    if prov ? 'section'
       and (jsonb_typeof(prov -> 'section') <> 'string' or btrim(prov ->> 'section') = '') then
      return false;
    end if;
  end if;

  -- Claude skill keys (#2118): a boolean, and two non-blank strings.
  if fm ? 'disable-model-invocation'
     and jsonb_typeof(fm -> 'disable-model-invocation') <> 'boolean' then
    return false;
  end if;
  if fm ? 'allowed-tools'
     and (jsonb_typeof(fm -> 'allowed-tools') <> 'string'
          or btrim(fm ->> 'allowed-tools') = '') then
    return false;
  end if;
  if fm ? 'argument-hint'
     and (jsonb_typeof(fm -> 'argument-hint') <> 'string'
          or btrim(fm ->> 'argument-hint') = '') then
    return false;
  end if;

  return true;
end;
$$;

comment on function ouroboros.skill_frontmatter_typed(jsonb) is
  'True when a skill version''s frontmatter is the typed document BE.1 (#405) stores: a jsonb object whose keys are drawn from name, description (non-blank strings), scope (org|repo|workflow), triggers (1–32 non-blank strings), load (always|on_trigger — on_trigger requires triggers), provenance ({source, section?}, non-blank strings) and the Claude skill keys disable-model-invocation (boolean), allowed-tools and argument-hint (non-blank strings, #2118). Anything else is refused.';

-- ---------------------------------------------------------------------------
-- 2. run_stages skill provenance
-- ---------------------------------------------------------------------------
alter table ouroboros.run_stages
  add column skill_slug    text,
  add column skill_source  text,
  add column skill_path    text,
  add column skill_blob    text,
  add column skill_version integer,
  -- Every comparison is guarded by an `is not null` first: a CHECK that evaluates to null
  -- passes, so an unguarded `skill_version >= 1` would let a registry row with no version in.
  add constraint run_stages_skill_provenance check (
    (skill_slug is null and skill_source is null and skill_path is null
       and skill_blob is null and skill_version is null)
    or (skill_slug is not null
        and skill_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(skill_slug) <= 128
        and ((skill_source is not distinct from 'repository'
                and skill_path is not null and btrim(skill_path) <> ''
                and length(skill_path) <= 512
                and skill_blob is not null and skill_blob ~ '^[0-9a-f]{40}$'
                and skill_version is null)
             or (skill_source is not distinct from 'registry'
                   and skill_version is not null and skill_version >= 1
                   and skill_path is null and skill_blob is null))));

comment on column ouroboros.run_stages.skill_slug is
  'The skill a skill-mode agent stage ran (#2118); null on a prompt-mode or non-agent stage.';
comment on column ouroboros.run_stages.skill_source is
  'Which copy ran: repository (the commit''s .claude/skills or .github/skills SKILL.md) or registry (the organization''s published skill).';
comment on column ouroboros.run_stages.skill_path is
  'repository: the SKILL.md path in the checked-out commit.';
comment on column ouroboros.run_stages.skill_blob is
  'repository: the SKILL.md git blob id — what exactly ran.';
comment on column ouroboros.run_stages.skill_version is
  'registry: the organization''s published skill version that ran.';

-- ---------------------------------------------------------------------------
-- 3. The pack
-- ---------------------------------------------------------------------------
insert into ouroboros.workflow_templates
    (slug, version, name, description, stage_dots, effort_range, caption, definition, tier,
     unlock_rule, sort_order)
values
  -- implement: issue → branch → implement → farm build and test → draft pull request.
  ('implement', 1, 'Implement', 'Runs your implement skill on an issue, then reviews and fixes the PR.',
   '["implement", "build", "test", "PR", "review", "fix"]',
   array['s', 'm', 'l'],
   'the workflow this product is built with',
   $implement_v1$
   {
     "dsl_version": "1.0",
     "trigger": { "event": "ticket_queued", "subject": "issue", "conditions": {} },
     "nodes": [
       {
         "id": "issue-queued", "type": "trigger", "title": "Issue queued",
         "description": "Runs when an issue reaches the queue.",
         "position": { "x": 24, "y": 40 }, "config": {}
       },
       {
         "id": "implement", "type": "llm", "title": "Implement",
         "description": "Follows the implement skill: the repository's own copy when it has one.",
         "position": { "x": 306, "y": 40 },
         "config": {
           "mode": "skill",
           "skill": "implement",
           "prompt_template": "Implement the issue below by following the implement skill above, on the checked-out ticket branch. Build and test commands run as farm stages after you finish: do not run them yourself. Update the documentation, CHANGELOG and roadmap the skill names. Never commit credentials or tokens.",
           "routing": { "inherit_task": "implement" },
           "limits": { "max_retries": 3, "token_budget": 400000 },
           "permissions": { "push_fixup": true, "touch_ci": false }
         }
       },
       {
         "id": "build", "type": "infra", "title": "Build",
         "description": "Builds the repository on the default pool.",
         "position": { "x": 588, "y": 40 }, "config": { "runner_pool": "$default" }
       },
       {
         "id": "test", "type": "infra", "title": "Test",
         "description": "Runs the repository's test suite on the default pool.",
         "position": { "x": 870, "y": 40 }, "config": { "runner_pool": "$default" }
       },
       {
         "id": "checks-green", "type": "flow", "title": "Checks green?",
         "description": "Holds until build and test pass; a failure returns to the implement stage.",
         "position": { "x": 870, "y": 230 },
         "config": {
           "kind": "gate",
           "predicate": { "kind": "checks", "op": "all_passed", "names": ["build", "test"] }
         }
       },
       {
         "id": "open-pr", "type": "term", "title": "Open draft PR",
         "description": "Opens a draft pull request, then hands it to the code-review workflow.",
         "position": { "x": 588, "y": 230 },
         "config": {
           "action": "open_pr_automerge",
           "options": { "merge_method": "squash", "delete_branch": true, "chain": "code-review" }
         }
       }
     ],
     "edges": [
       { "from": "issue-queued", "to": "implement", "kind": "default" },
       { "from": "implement", "to": "build", "kind": "default" },
       { "from": "build", "to": "test", "kind": "default" },
       { "from": "test", "to": "checks-green", "kind": "default" },
       { "from": "checks-green", "to": "open-pr", "kind": "branch", "label": "pass →",
         "condition": { "kind": "checks", "op": "all_passed" } },
       { "from": "checks-green", "to": "implement", "kind": "loop", "label": "fail ↺",
         "condition": { "kind": "checks", "op": "any_failed" } }
     ]
   }
   $implement_v1$::jsonb,
   'starter', null, 5),

  -- code-review: one comment-only review of a pull request, chained from implement.
  ('code-review', 1, 'Code review', 'Reviews a pull request with your code-review skill.',
   '["review", "comment"]',
   array['xs', 's', 'm', 'l'],
   'follows implement on the pull request it opens',
   $code_review_v1$
   {
     "dsl_version": "1.0",
     "trigger": { "event": "ticket_queued", "subject": "pull_request", "conditions": {} },
     "nodes": [
       {
         "id": "start", "type": "trigger", "title": "Pull request queued",
         "description": "Runs when a pull request reaches the queue or a chain hands one over.",
         "position": { "x": 24, "y": 40 }, "config": {}
       },
       {
         "id": "analyze", "type": "llm", "title": "Review",
         "description": "Follows the code-review skill: the repository's own copy when it has one.",
         "position": { "x": 306, "y": 40 },
         "config": {
           "mode": "skill",
           "skill": "code-review",
           "prompt_template": "Review this pull request by following the code-review skill above. Read the diff below and the changed files in the working tree, and report only problems in what the pull request changes. For each finding say what is wrong and why, and give replacement text when a concrete fix fits on the commented line. Do not edit any file.",
           "routing": { "inherit_task": "review" },
           "limits": { "max_retries": 1, "token_budget": 400000 },
           "permissions": { "push_fixup": false, "touch_ci": false }
         }
       },
       {
         "id": "publish", "type": "term", "title": "Post the review",
         "description": "Posts one comment-only review; findings hand the pull request to fix-code.",
         "position": { "x": 588, "y": 40 },
         "config": { "action": "post_review", "options": { "chain": "fix-code" } }
       }
     ],
     "edges": [
       { "from": "start", "to": "analyze", "kind": "default" },
       { "from": "analyze", "to": "publish", "kind": "default" }
     ]
   }
   $code_review_v1$::jsonb,
   'starter', null, 6),

  -- fix-code: applies the review's findings on the pull request's own branch.
  ('fix-code', 1, 'Fix code', 'Applies review comments on the pull request with your fix-code skill.',
   '["fix", "build", "test", "push"]',
   array['xs', 's', 'm', 'l'],
   'follows a review with findings',
   $fix_code_v1$
   {
     "dsl_version": "1.0",
     "trigger": { "event": "ticket_queued", "subject": "pull_request", "conditions": {} },
     "nodes": [
       {
         "id": "start", "type": "trigger", "title": "Pull request queued",
         "description": "Runs when a review with findings hands a pull request over.",
         "position": { "x": 24, "y": 40 }, "config": {}
       },
       {
         "id": "fix", "type": "llm", "title": "Apply the feedback",
         "description": "Follows the fix-code skill: the repository's own copy when it has one.",
         "position": { "x": 306, "y": 40 },
         "config": {
           "mode": "skill",
           "skill": "fix-code",
           "prompt_template": "Apply the review feedback on this pull request by following the fix-code skill above. The numbered list below is every request collected from the pull request. Change only what an item requires, on the checked-out branch. Build and test commands run as farm stages after you finish: do not run them yourself. Never commit credentials or tokens.",
           "routing": { "inherit_task": "implement" },
           "limits": { "max_retries": 2, "token_budget": 400000 },
           "permissions": { "push_fixup": true, "touch_ci": false }
         }
       },
       {
         "id": "build", "type": "infra", "title": "Build",
         "description": "Builds the branch on the default pool.",
         "position": { "x": 588, "y": 40 }, "config": { "runner_pool": "$default" }
       },
       {
         "id": "test", "type": "infra", "title": "Test",
         "description": "Runs the test suite on the default pool.",
         "position": { "x": 870, "y": 40 }, "config": { "runner_pool": "$default" }
       },
       {
         "id": "checks-green", "type": "flow", "title": "Checks green?",
         "description": "Holds until build and test pass; a failure returns to the fix stage.",
         "position": { "x": 870, "y": 230 },
         "config": {
           "kind": "gate",
           "predicate": { "kind": "checks", "op": "all_passed", "names": ["build", "test"] }
         }
       },
       {
         "id": "publish", "type": "term", "title": "Push the fixes",
         "description": "Pushes to the pull request's branch, then hands it back to code-review.",
         "position": { "x": 588, "y": 230 },
         "config": { "action": "push_fixes", "options": { "chain": "code-review" } }
       }
     ],
     "edges": [
       { "from": "start", "to": "fix", "kind": "default" },
       { "from": "fix", "to": "build", "kind": "default" },
       { "from": "build", "to": "test", "kind": "default" },
       { "from": "test", "to": "checks-green", "kind": "default" },
       { "from": "checks-green", "to": "publish", "kind": "branch", "label": "pass →",
         "condition": { "kind": "checks", "op": "all_passed" } },
       { "from": "checks-green", "to": "fix", "kind": "loop", "label": "fail ↺",
         "condition": { "kind": "checks", "op": "any_failed" } }
     ]
   }
   $fix_code_v1$::jsonb,
   'starter', null, 7);
