-- ===========================================================================
-- V162 — Needs-You kind for a pull request that reached its fix-round limit (#2116, FQ.3)
-- ===========================================================================
--
-- One decision kind, declared at version 1 the way V159 declared the farm's runner alerts:
--
--   kind_id          severity  asks
--   ──────────────────────────────────────────────────────────────────────────────────────────
--   fix_round_limit  warn      a review found more to fix on a pull request that has already
--                              had the limit of automatic fix rounds
--
-- `code-review` queues `fix-code` when it finds something, and `fix-code` queues `code-review`
-- on what it pushed. A round limit per pull request is what stops the two from going round for
-- ever: at the limit ouroboros-rest queues no further fix round and files this card instead, one
-- per pull request (its idempotency key is the pull request's), linking the pull request and the
-- review run that stopped.
--
-- It is *news with one question*: the only thing a person can answer is `acknowledge`; whether
-- to run another round by hand, fix it themselves or close the pull request is done on the pull
-- request's own page, which the card opens. A pull request merged or closed on its host closes
-- the card itself (`source_resolved`).
--
-- V093's `decision_kinds_kind_id_known` names the shipped vocabulary, so it is widened to the
-- new id first (same list, same custom:<slug> escape).
--
-- To undo (forward only — for a rehearsal against a copy):
--   delete from ouroboros.decision_kinds where kind_id = 'fix_round_limit';
--   and restore V159's check on decision_kinds_kind_id_known.

alter table ouroboros.decision_kinds
  drop constraint decision_kinds_kind_id_known,
  add constraint decision_kinds_kind_id_known
    check (kind_id in ('merge_approval', 'protected_path_allow_once',
                       'claim_waiver', 'plan_sign_off', 'fact_review',
                       'run_needs_human', 'split_approval',
                       'resize_review', 'spend_approval',
                       'regression_drift_detected', 'bisect_complete',
                       'research_brief_ready',
                       'snippet_install_approval',
                       'snippet_version_yanked',
                       'runner_pool_offline', 'job_waiting_no_runner',
                       'fix_round_limit')
           or kind_id ~ '^custom:[a-z0-9][a-z0-9_-]{0,62}$');

insert into ouroboros.decision_kinds
  (kind_id, version, severity_default, question_template, why_template, payload_schema, actions,
   resolution_semantics, ref_shape, escalation_window, merge_class)
values
  ('fix_round_limit', 1, 'warn',
   'Continue fixing after {limit} automatic fix rounds?',
   '{subject}: the latest review found {findings}, and {workflow} has already run {rounds} times on this pull request, so no further round was started. Run it again from the pull request, fix what is left by hand, or close the pull request.',
   '{
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "title": "fix_round_limit v1",
      "type": "object",
      "properties": {
        "subject":  {"type": "string", "minLength": 1, "maxLength": 120,
                     "description": "The pull request, as its title names it."},
        "workflow": {"type": "string", "minLength": 1, "maxLength": 64,
                     "description": "The slug of the workflow that was not queued again."},
        "rounds":   {"type": "integer", "minimum": 1,
                     "description": "How many runs of that workflow the pull request has had."},
        "limit":    {"type": "integer", "minimum": 1,
                     "description": "The round limit."},
        "findings": {"type": "string", "minLength": 1, "maxLength": 120,
                     "description": "What the latest review found, as a phrase."}
      },
      "required": ["subject", "workflow", "rounds", "limit", "findings"],
      "additionalProperties": false
    }',
   '[
      {"id": "open_verification", "label": "Open pull request →", "style": "primary",
       "required_role": "viewer",
       "consequence_text": "Opens the pull request; nothing is decided.",
       "takes_note": false, "handler_binding": "navigate.pr_verification"},
      {"id": "acknowledge", "label": "Acknowledge", "style": "ghost",
       "required_role": "member",
       "consequence_text": "Marks the card as seen. No fix round is started and the pull request is not changed.",
       "takes_note": false, "handler_binding": "pr.acknowledge_round_limit"}
    ]',
   '{"answered_by": ["acknowledge"], "closes_source": [], "auto_resolvable": false}',
   '{"required": ["pr"], "optional": ["run"], "tags": []}',
   interval '30 minutes', false);
