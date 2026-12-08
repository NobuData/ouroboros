-- ===========================================================================
-- V164 — the shipped implement stage stops asking for a CHANGELOG (#2157, FS.1)
-- ===========================================================================
--
-- V163's `implement` template tells its skill-mode stage to "Update the documentation,
-- CHANGELOG and roadmap the skill names". This repository keeps no CHANGELOG, and the engine
-- now writes its own preamble before every skill-mode stage's skill (ouroboros-engine
-- `execution/skill_preamble.py`): the tools the stage is offered, that the engine commits,
-- pushes and opens the pull request, that farm stages run the checks, and how to hand a person
-- a question. This migration ships the stage's prompt without the CHANGELOG instruction.
--
-- **Old versions still load.** workflow_templates is immutable (V068), so this inserts the next
-- version of the global `implement` template, as V156 and V157 did: only the `implement`
-- node's `prompt_template` changes. A workspace's published versions and an organization's
-- template override are not touched; code-review and fix-code are unchanged.
--
-- To undo (forward only — for a rehearsal against a copy):
--   delete from workflow_templates
--    where organization_id is null and slug = 'implement' and version = 2;
-- ===========================================================================

insert into ouroboros.workflow_templates
    (organization_id, slug, version, name, description, stage_dots, effort_range, caption,
     definition, tier, unlock_rule, sort_order)
select null, latest.slug, latest.version + 1, latest.name, latest.description, latest.stage_dots,
       latest.effort_range, latest.caption,
       jsonb_set(latest.definition, '{nodes}',
                 (select jsonb_agg(case
                                     when node->>'id' = 'implement'
                                     then jsonb_set(node, '{config,prompt_template}',
                                            to_jsonb($implement_prompt_v2$Implement the issue below by following the implement skill above, on the checked-out ticket branch. Build and test commands run as farm stages after you finish: do not run them yourself. Update the documentation and roadmap the skill names. Never commit credentials or tokens.$implement_prompt_v2$::text))
                                     else node
                                   end
                                   order by position)
                    from jsonb_array_elements(latest.definition->'nodes')
                           with ordinality as nodes(node, position))),
       latest.tier, latest.unlock_rule, latest.sort_order
  from (select distinct on (slug) *
          from ouroboros.workflow_templates
         where organization_id is null and slug = 'implement'
         order by slug, version desc) latest;
