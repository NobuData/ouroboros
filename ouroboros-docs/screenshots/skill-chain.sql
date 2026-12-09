-- A review run and a fix run, for `user-guide.pr.code-review-findings` and `user-guide.pr.fix-round`
-- (#2148).
--
-- **Throwaway stacks only.** Apply it to the isolated seeded stack, never a database anybody keeps:
--
--   PGPASSWORD=… psql -h localhost -p <port> -U ouroboros -d ouroboros -f screenshots/skill-chain.sql
--
-- The dev seed has no run that reviewed or fixed a pull request: a `code-review` or `fix-code`
-- run needs a live executor. So this writes, by hand, the transcript entries those runs write, in
-- the shape the engine writes them, onto two completed seeded runs:
--
--   * `…000335` — a review of PR #514: the fetch entry, the findings (one critical, two
--     suggestions, one with a suggested change) and what became of the review;
--   * `…000210` — a fix round on PR #514: the collected feedback items (one from an author who is
--     not trusted), then the outcomes and the push.
--
-- Idempotent: each entry is keyed on (run, seq), and a second application changes nothing.

begin;

insert into ouroboros.run_events (run_id, seq, ts, actor, body, payload)
values
  ('5eed0009-0000-4000-8000-000000000335', 1, now() - interval '9 minutes', 'system',
   'Fetched pull request #514 at 5f0c1b6: 3 changed files (+41 -9) against main', null),
  ('5eed0009-0000-4000-8000-000000000335', 2, now() - interval '8 minutes', 'system',
   'The review found 1 critical, 2 suggestions and 0 nits.',
   '{"review": {"findings": [
      {"path": "firmware/can/isr.c", "line": 88, "severity": "critical",
       "body": "The frame counter is read before the ISR mask is raised, so a frame that arrives between the read and the mask is counted twice and the ordering check passes on a duplicate.",
       "replacement": "    uint32_t seq = atomic_load_explicit(&frame_seq, memory_order_acquire);"},
      {"path": "firmware/can/ring.c", "line": 41, "severity": "suggestion",
       "body": "The drain loop re-reads the head index on every pass; read it once into a local so the loop cannot see it move."},
      {"path": "tests/can/test_order.py", "line": 17, "severity": "suggestion",
       "body": "The test sleeps for a fixed 50 ms to wait for the ISR; wait on the frame count instead, so the test cannot pass by being slow.",
       "replacement": "    wait_for(lambda: rig.frames_seen() >= 64, timeout=2.0)"}
   ]}}'::jsonb),
  ('5eed0009-0000-4000-8000-000000000335', 3, now() - interval '7 minutes', 'system',
   'Posted one review and its summary on pull request #514', null),
  ('5eed006e-0000-4000-8000-000000000210', 1, now() - interval '9 minutes', 'system',
   'Collected 3 feedback items from pull request #514',
   '{"feedback": {"items": [
      {"number": 1, "source": "review_comment", "author": "ouroboros-review", "path": "firmware/can/isr.c", "line": 88, "trust": "trusted",
       "body": "The frame counter is read before the ISR mask is raised, so a frame that arrives between the read and the mask is counted twice."},
      {"number": 2, "source": "review_comment", "author": "ouroboros-review", "path": "firmware/can/ring.c", "line": 41, "trust": "trusted",
       "body": "The drain loop re-reads the head index on every pass; read it once into a local."},
      {"number": 3, "source": "conversation", "author": "passerby", "trust": "untrusted", "body": null}
   ]}}'::jsonb),
  ('5eed006e-0000-4000-8000-000000000210', 2, now() - interval '5 minutes', 'system',
   'The model accounted for 3 feedback items',
   '{"fixes": {"resolutions": [
      {"number": 1, "source": "review_comment", "author": "ouroboros-review", "path": "firmware/can/isr.c", "line": 88, "outcome": "fixed",
       "note": "Raised the mask before the read."},
      {"number": 2, "source": "review_comment", "author": "ouroboros-review", "path": "firmware/can/ring.c", "line": 41, "outcome": "declined",
       "note": "The head index is already read once; the loop re-reads the tail."},
      {"number": 3, "source": "conversation", "author": "passerby", "outcome": "untrusted", "note": null}
   ]}}'::jsonb),
  ('5eed006e-0000-4000-8000-000000000210', 3, now() - interval '4 minutes', 'system',
   'Pushed 5f0c1b6 to pull request #514; its report was posted as one comment.', null)
on conflict (run_id, seq) do nothing;

commit;
