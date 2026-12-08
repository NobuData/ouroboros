-- ===========================================================================
-- V165 — every workspace has the `implement` and `docs` task kinds
-- ===========================================================================
--
-- The issue estimator names the model an issue would be run on, read from the workspace's route
-- for `implement` (and `docs`). With neither routed, issues stay `unsized`. Model routing can
-- only create a route for a task kind the workspace already has, and nothing in the product adds
-- one, so a new workspace could not create either route (FS.4, #2160). As V142 and V144 did for
-- `copilot-workflow` and `estimate`:
--
--   who                         what it gets                         by
--   ─────────────────────────────────────────────────────────────────────────────────────
--   every existing workspace    the kinds it does not already have   this migration
--   every new workspace         both                                 the trigger below
--   their routes and hops       not here                             Model routing's save
--
-- **Kinds, not routes.** A route needs a model alias the workspace may not have yet.
--
-- **Sort order.** One past the workspace's last row, and never below 1002, so they sit after
-- V142's (1000) and V144's (1001) kinds and clear of a matrix a workspace builds. A workspace
-- that already has a kind of either name keeps it, with its own place and description.
--
-- **Trigger order.** Postgres fires a table's triggers by name, so this one runs after
-- `organization_seed_copilot_task_kind` and `organization_seed_estimate_task_kind`.
--
-- Revert forward:
--   drop trigger organization_seed_routable_task_kinds on ouroboros.organization;
--   drop function ouroboros.organization_seed_routable_task_kinds(),
--                 ouroboros.routable_task_kinds_seed(text);
-- ===========================================================================

create function ouroboros.routable_task_kinds_seed(p_organization_id text)
returns void language plpgsql as $$
declare
  v_kind record;
begin
  -- One statement per kind, so the second reads the first's sort order.
  for v_kind in
    select * from (values
      (1, 'implement', 'Write the change, run tests, iterate to green'),
      (2, 'docs',      'Update READMEs, changelogs, operator manual')
    ) as kinds (position, name, description)
    order by position
  loop
    insert into ouroboros.task_kinds (organization_id, name, description, sort_order)
    select p_organization_id,
           v_kind.name,
           v_kind.description,
           greatest(1001 + v_kind.position, coalesce(max(kind.sort_order), 0) + 1)
      from ouroboros.task_kinds kind
     where kind.organization_id = p_organization_id
    having not exists (select 1 from ouroboros.task_kinds existing
                        where existing.organization_id = p_organization_id
                          and existing.name = v_kind.name);
  end loop;
end;
$$;

comment on function ouroboros.routable_task_kinds_seed(text) is
  'Gives a workspace the implement and docs task kinds the issue estimator reads routes for, unless it already has them (FS.4, #2160).';

create function ouroboros.organization_seed_routable_task_kinds()
returns trigger language plpgsql as $$
begin
  perform ouroboros.routable_task_kinds_seed(new."id");
  return null;
end;
$$;

comment on function ouroboros.organization_seed_routable_task_kinds() is
  'Gives every new workspace the implement and docs task kinds (FS.4, #2160).';

create trigger organization_seed_routable_task_kinds
  after insert on ouroboros.organization
  for each row execute function ouroboros.organization_seed_routable_task_kinds();

-- And every workspace that already exists.
select ouroboros.routable_task_kinds_seed("id") from ouroboros.organization;
