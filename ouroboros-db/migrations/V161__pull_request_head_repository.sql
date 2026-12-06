-- ===========================================================================
-- V161 — the repository a pull request's head branch lives in (#2114, FQ.1)
-- ===========================================================================
--
-- FQ.1 lets a run push to the head branch of the pull request it is about — and a pull request
-- from a **fork** must stay read-only: its head branch is in somebody else's repository, which
-- the workspace's credential has no business writing to. Until this migration the mirror could
-- not tell the two apart: the host reports the head repository on every pull, and V052's columns
-- dropped it.
--
--   column            written by                        what it says
--   ──────────────────────────────────────────────────────────────────────────────────────────
--   head_repository   the mirror sync, on every sync    `owner/name` of the repository the head
--                     (PrMirrorRepository.applySync)    branch is in; null when the host no
--                                                       longer has it (a deleted fork) and for
--                                                       rows mirrored before V161
--
-- **Null reads as "not ours".** The push grant allows a pull request's head branch only when
-- `head_repository` equals the repository the pull request targets, so a row that does not say —
-- a deleted fork, or a row not synced since this migration — is refused rather than guessed at.
-- Queueing a run on a pull request syncs it first, so a row a run is about always says.
--
-- No view enumerates `pull_requests`' columns (V152's note), so none is recreated.
--
-- To undo (forward only — for a rehearsal against a copy):
--   alter table ouroboros.pull_requests drop column head_repository;
-- ===========================================================================

alter table ouroboros.pull_requests
  add column head_repository text,
  add constraint pull_requests_head_repository_shape
    check (head_repository is null or head_repository ~ '^[^/[:space:]]+/[^/[:space:]]+$');

comment on column ouroboros.pull_requests.head_repository is
  'owner/name of the repository this PR''s head branch lives in (#2114, FQ.1). Equal to the repository the PR targets for a same-repository PR; anything else — a fork, or null for a deleted fork or a row not synced since V161 — makes the PR read-only to a run: it may be reviewed, never pushed to. Written by the mirror sync from the host''s PR on every sync.';
comment on constraint pull_requests_head_repository_shape on ouroboros.pull_requests is
  'A head repository is written owner/name or not at all (#2114) — the form the push grant compares against the target repository.';
