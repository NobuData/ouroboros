-- ===========================================================================
-- V160 — the subject of a queue item and a run: an issue or a pull request (#2114, FQ.1)
-- ===========================================================================
--
-- Until this migration every queue item and every run was about an issue: `github_repo_id` and
-- `issue_number` named it, and the run cut a branch of its own. FQ.1 lets a workflow be queued
-- against an **existing pull request** — the run checks out that pull request's head branch and
-- may push to that branch and no other. Both tables therefore say what kind of thing their
-- number names.
--
--   column            on            written by                       what it says
--   ──────────────────────────────────────────────────────────────────────────────────────────
--   subject_type      queue_items   the enqueue                      'issue' (every row before
--                     runs          the open-run write               V160, and the default) or
--                                   (POST /internal/runs)            'pull_request'
--   pull_request_id   queue_items   the enqueue of a pull request    the mirrored pull request
--                     runs          the open-run write               the item or run is about
--
-- **`issue_number` and `issue_title` are the subject's number and title.** For a pull-request
-- subject they hold the pull request's number and title. A host numbers issues and pull requests
-- from one sequence per repository, so `(github_repo_id, issue_number)` still names one thing;
-- `subject_type` says which kind. Renaming the two columns would touch every read of the two
-- busiest tables for no change in what is stored, so they keep their names and this header and
-- the column comments carry the meaning.
--
-- **A pull request links its runs through `runs.pull_request_id`.** `pull_requests.run_id` (V052)
-- stays what it was: the one loop that *opened* the pull request. A run whose subject is a pull
-- request never writes it.
--
-- **The queue's natural key learns the subject.** V009 holds an issue once per workspace's queue;
-- a pull request numbered like a queued issue of another repository is a different piece of
-- work, so the key becomes `(organization_id, subject_type, issue_number)` under its old name
-- (the probes in tests/ name it).
--
-- **A queue item cannot outlive its pull request; a run can.** Deleting the mirror row removes
-- the queue items waiting on it (cascade — there is nothing left to run on) and releases the link
-- of the runs that acted on it (set null — a run is history). That is why the two checks differ:
-- a queue item's link is present exactly when its subject is a pull request, while a run's link
-- may only be present when its subject is one.
--
-- To undo (forward only — for a rehearsal against a copy):
--   recreate runs_with_stage with V156's body;
--   recreate queue_items_organization_issue_key on (organization_id, issue_number);
--   alter table ouroboros.runs drop column pull_request_id, drop column subject_type;
--   alter table ouroboros.queue_items drop column pull_request_id, drop column subject_type;
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- queue_items
-- ---------------------------------------------------------------------------
alter table ouroboros.queue_items
  add column subject_type text not null default 'issue',
  add column pull_request_id uuid,
  add constraint queue_items_subject_type
    check (subject_type in ('issue', 'pull_request')),
  add constraint queue_items_subject_pull_request
    check ((subject_type = 'pull_request') = (pull_request_id is not null)),
  add constraint queue_items_pull_request_fk
    foreign key (pull_request_id, organization_id)
    references ouroboros.pull_requests ("id", organization_id) on delete cascade;

comment on column ouroboros.queue_items.subject_type is
  'What this item''s issue_number names: an issue (the default, and every row before V160) or a pull_request (#2114, FQ.1). Set at enqueue, never changed.';
comment on column ouroboros.queue_items.pull_request_id is
  'The mirrored pull request this item is queued against — set exactly when subject_type is pull_request (#2114). Composite with organization_id, so only a pull request of the same workspace; deleting the pull request removes the item.';
comment on column ouroboros.queue_items.issue_number is
  'The subject''s number on its host: an issue number, or a pull request number when subject_type is pull_request (#2114).';
comment on constraint queue_items_subject_pull_request on ouroboros.queue_items is
  'A queue item names a pull request exactly when its subject is one (#2114).';

alter table ouroboros.queue_items
  drop constraint queue_items_organization_issue_key,
  add constraint queue_items_organization_issue_key
    unique (organization_id, subject_type, issue_number);

comment on constraint queue_items_organization_issue_key on ouroboros.queue_items is
  'A workspace''s queue holds each subject once (V009), per kind of subject since V160 (#2114): an issue and a pull request that share a number are two pieces of work. Immediate, so a duplicate enqueue fails at the statement.';

create index queue_items_pull_request_idx
  on ouroboros.queue_items (pull_request_id, organization_id)
  where pull_request_id is not null;

comment on index ouroboros.queue_items_pull_request_idx is
  'What queue_items_pull_request_fk cascades through when a pull request is deleted (#2114). Partial: most items are queued against an issue.';

-- ---------------------------------------------------------------------------
-- runs
-- ---------------------------------------------------------------------------
alter table ouroboros.runs
  add column subject_type text not null default 'issue',
  add column pull_request_id uuid,
  add constraint runs_subject_type
    check (subject_type in ('issue', 'pull_request')),
  add constraint runs_subject_pull_request
    check (pull_request_id is null or subject_type = 'pull_request'),
  add constraint runs_pull_request_fk
    foreign key (pull_request_id, organization_id)
    references ouroboros.pull_requests ("id", organization_id) on delete set null (pull_request_id);

comment on column ouroboros.runs.subject_type is
  'What this run''s issue_number names: an issue (the default, and every run before V160) or a pull_request (#2114, FQ.1). Set once at open.';
comment on column ouroboros.runs.pull_request_id is
  'The mirrored pull request this run acted on — only a run whose subject_type is pull_request has one (#2114). This is how a pull request lists its runs; pull_requests.run_id stays the one loop that opened it. Set once at open; set null if the mirror row is deleted.';
comment on column ouroboros.runs.issue_number is
  'The subject''s number on its host: an issue number, or a pull request number when subject_type is pull_request (#2114).';
comment on constraint runs_subject_pull_request on ouroboros.runs is
  'Only a run whose subject is a pull request links one (#2114). One-directional, unlike the queue''s: a run outlives its pull request''s mirror row, and SET NULL names the one column, V047''s reason.';

create index runs_pull_request_idx
  on ouroboros.runs (pull_request_id, organization_id)
  where pull_request_id is not null;

comment on index ouroboros.runs_pull_request_idx is
  'The runs that acted on a pull request (#2114), and what runs_pull_request_fk releases the link through. Partial: most runs are about an issue.';

-- ---------------------------------------------------------------------------
-- `runs_with_stage` carries the new columns too — V049's reason (V156's body, plus two).
-- ---------------------------------------------------------------------------
create or replace view ouroboros.runs_with_stage as
select run.id,
       run.organization_id,
       run.github_repo_id,
       run.issue_number,
       run.issue_title,
       run.workflow_tag,
       run.model,
       run.status,
       coalesce(current_stage.stage_label, run.stage_label) as stage_label,
       coalesce(current_stage.stage_index, run.stage_index) as stage_index,
       coalesce(current_stage.stage_total, run.stage_total) as stage_total,
       run.started_at,
       run.finished_at,
       run.pr_number,
       run.checks_passed,
       run.checks_total,
       run.created_at,
       run.updated_at,
       run.loop_seq,
       run.branch_name,
       run.workflow_version_pin,
       run.simulated,
       run.event_seq,
       run.event_bytes,
       run.event_cap,
       run.event_byte_cap,
       run.events_elided_at,
       run.merge_strategy,
       run.reserved_build_job_id,
       run.event_hint,
       run.change_set_seq,
       run.playbook_id,
       run.events_swept_at,
       run.origin,
       run.queue_item_id,
       run.exec_epoch,
       run.exec_worker,
       run.exec_heartbeat_at,
       run.exec_base_commit,
       run.exec_checkpoint,
       run.exec_checkpoint_at,
       run.started_by,
       run.default_pool_id,
       run.subject_type,
       run.pull_request_id
  from ouroboros.runs run
  left join ouroboros.run_stage_current current_stage
    on current_stage.run_id = run.id;

comment on view ouroboros.runs_with_stage is
  'runs, with the stage meter resolved from stage history (#298, the amendment on #64, extended by #299, #300, #303, #407, #482, #1313, #91, #160, #1310, #1834 and #2114). Identical to runs for a run with no run_stages rows, which is what lets a read move over one at a time and what keeps mockup 02 rendering while the legacy columns are still on the table. Their removal is a later migration.';
