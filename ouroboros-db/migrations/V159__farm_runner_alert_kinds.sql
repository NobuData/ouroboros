-- ===========================================================================
-- V159 — Needs-You kinds for a pool with no runner and a job that waits (#1846, FG.3)
-- ===========================================================================
--
-- Two decision kinds, declared at version 1 the way V124 declared the regression-watch kinds:
--
--   kind_id                severity  asks
--   ──────────────────────────────────────────────────────────────────────────────────────────
--   runner_pool_offline    err       a pool has no online runner while jobs are queued in it
--   job_waiting_no_runner  warn      a job has waited past the alert window with no runner
--
-- Both are *news*: the only thing a person can answer is `acknowledge`, and the farm closes the
-- card itself (`source_resolved`) once a runner returns or the queue drains. A card links to the
-- fleet page. Neither kind carries a typed ref — a pool is not one of the four ref types.
--
-- To undo (forward only — for a rehearsal against a copy):
--   delete from ouroboros.decision_kinds where kind_id in ('runner_pool_offline', 'job_waiting_no_runner');

insert into ouroboros.decision_kinds
  (kind_id, version, severity_default, question_template, why_template, payload_schema, actions,
   resolution_semantics, ref_shape, escalation_window, merge_class)
values
  ('runner_pool_offline', 1, 'err',
   'Pool {pool} has no online runner — {queued} job(s) are waiting',
   'Every runner of pool {pool} is offline, draining or busy-capped, so {queued} queued job(s) cannot start. This closes by itself when a runner comes back.',
   '{
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "title": "runner_pool_offline v1",
      "type": "object",
      "properties": {
        "pool":   {"type": "string", "minLength": 1, "maxLength": 100,
                   "description": "The pool''s name."},
        "queued": {"type": "integer", "minimum": 1,
                   "description": "Jobs queued in the pool with no runner."}
      },
      "required": ["pool", "queued"],
      "additionalProperties": false
    }',
   '[
      {"id": "open_fleet", "label": "Open fleet →", "style": "primary",
       "required_role": "viewer",
       "consequence_text": "Opens the fleet page; nothing is decided.",
       "takes_note": false, "handler_binding": "navigate.fleet"},
      {"id": "acknowledge", "label": "Acknowledge", "style": "ghost",
       "required_role": "member",
       "consequence_text": "Marks the alert as seen. The pool is not changed.",
       "takes_note": false, "handler_binding": "farm.acknowledge_alert"}
    ]',
   '{"answered_by": ["acknowledge"], "closes_source": [], "auto_resolvable": false}',
   '{"required": [], "optional": [], "tags": []}',
   interval '30 minutes', false),

  ('job_waiting_no_runner', 1, 'warn',
   'A job has waited over {minutes} minutes in pool {pool}',
   '{waiting} job(s) of pool {pool} have waited more than {minutes} minutes without a runner to take them. This closes by itself when they start.',
   '{
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "title": "job_waiting_no_runner v1",
      "type": "object",
      "properties": {
        "pool":    {"type": "string", "minLength": 1, "maxLength": 100,
                    "description": "The pool''s name."},
        "waiting": {"type": "integer", "minimum": 1,
                    "description": "Jobs queued in the pool for longer than the window."},
        "minutes": {"type": "integer", "minimum": 1,
                    "description": "The alert window, in minutes."}
      },
      "required": ["pool", "waiting", "minutes"],
      "additionalProperties": false
    }',
   '[
      {"id": "open_fleet", "label": "Open fleet →", "style": "primary",
       "required_role": "viewer",
       "consequence_text": "Opens the fleet page; nothing is decided.",
       "takes_note": false, "handler_binding": "navigate.fleet"},
      {"id": "acknowledge", "label": "Acknowledge", "style": "ghost",
       "required_role": "member",
       "consequence_text": "Marks the alert as seen. The queue is not changed.",
       "takes_note": false, "handler_binding": "farm.acknowledge_alert"}
    ]',
   '{"answered_by": ["acknowledge"], "closes_source": [], "auto_resolvable": false}',
   '{"required": [], "optional": [], "tags": []}',
   interval '1 hour', false);
