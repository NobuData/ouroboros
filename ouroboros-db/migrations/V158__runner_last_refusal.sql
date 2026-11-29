-- ===========================================================================
-- V158 — the last hello a runner was refused (#1845, FG.2)
-- ===========================================================================
--
-- A runner whose agent is below the protocol floor or OURO_FARM_MIN_AGENT_VERSION is refused at
-- `hello` and exits, so until now the refusal lived only in the agent's and the gateway's logs.
-- The gateway now records it on the runner row so the fleet can show it.
--
--   column                what it says
--   ──────────────────────────────────────────────────────────────────────────────────────────
--   last_refusal_code     the `refuse` frame's code, e.g. `version.below_minimum`
--   last_refusal_detail   the sentence the agent was told
--   last_refusal_at       when it was refused
--
-- All three are set together and cleared together: a successful hello clears them, because a
-- machine that connected is no longer being refused. The refused agent's build is written to the
-- existing `agent_version` column so the table can say which build was turned away.

alter table ouroboros.runners
  add column last_refusal_code   text,
  add column last_refusal_detail text,
  add column last_refusal_at     timestamptz,
  add constraint runners_last_refusal_together check (
    (last_refusal_code is null) = (last_refusal_at is null)
    and (last_refusal_code is null) = (last_refusal_detail is null)
  );
