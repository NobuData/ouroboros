-- ===========================================================================
-- V166 — what an issue's latest estimation did (#2207)
-- ===========================================================================
--
-- An issue being sized read only **estimating…**: which model it was sent to, how many engine
-- attempts it made and why they failed were written to the REST service log and nowhere a person
-- could see them. `estimation_attempt` keeps a summary of the latest estimation on the issue, for
-- the issue panel to show:
--
--   key                 what it holds
--   ─────────────────────────────────────────────────────────────────────────────────────
--   outcome             running · sized · needs_human · no_route
--   started_at          when the estimator claimed the issue (ISO-8601)
--   ended_at            when it reached its outcome, or null while running
--   model               the model the request named, or null
--   model_unavailable   why it named none, or null
--   attempts            engine calls made so far
--   last_error          the last failed call's short reason, or null
--
-- **A summary, never the request.** No prompt, issue text or engine response is kept here; the
-- size bound below is what makes that hard to break by accident.
--
-- Null for an issue no estimation has run on since this migration, and set back to null when an
-- estimation is requested, so a queued issue is told apart from a running one.
--
-- Revert forward:
--   alter table ouroboros.github_issues drop column estimation_attempt;
-- ===========================================================================

alter table ouroboros.github_issues
  add column estimation_attempt jsonb,
  add constraint github_issues_estimation_attempt_shape check (
    estimation_attempt is null
    or (
      jsonb_typeof(estimation_attempt) = 'object'
      and estimation_attempt->>'outcome' in ('running', 'sized', 'needs_human', 'no_route')
      and jsonb_typeof(estimation_attempt->'started_at') = 'string'
      and jsonb_typeof(estimation_attempt->'attempts') = 'number'
      and pg_column_size(estimation_attempt) <= 4096
    )
  );

comment on column ouroboros.github_issues.estimation_attempt is
  'The latest estimation of this issue, summarised for the issue panel (#2207): outcome (running, sized, needs_human or no_route), started_at, ended_at, model, model_unavailable, attempts and last_error. Never the request or the engine''s answer. Null until an estimation runs, and set back to null when one is requested.';
