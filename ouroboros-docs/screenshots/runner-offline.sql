-- A pool with no online runner (FG.3, #1846) — the state `user-guide.inbox.runner-offline` is
-- captured in.
--
-- **Throwaway stacks only.** Apply it to the isolated seeded stack (a freshly seeded
-- `postgres:17-alpine`, never a database anybody keeps) before capturing that id:
--
--   PGPASSWORD=… psql -h localhost -p <port> -U ouroboros -d ouroboros -f screenshots/runner-offline.sql
--
-- The dev seed's fleet always has a runner online in each pool, so the farm never files a runner
-- alert there. This makes the outage the product watches for, and leaves filing the card to
-- `ouroboros-rest`'s runner-alert sweep, which runs about once a minute:
--
--   1. `anvil-mac`, `pool-b`'s one active runner, stops answering three minutes ago and is
--      marked `offline`, as the presence sweep would mark it (`bigiron` is draining and does not
--      count);
--   2. a HIL run of `helios-firmware` is queued in `pool-b` a minute ago, with no runner.
--
-- Within a minute Needs You shows **Pool pool-b has no online runner — 1 job(s) are waiting**.
-- The job is younger than the ten-minute wait alert; capture within nine minutes or a second
-- card, **A job has waited over 10 minutes in pool pool-b**, joins it.
--
-- Capture `administration.build-farm.runner-outdated` (and any other Build Farm id) **before**
-- applying this: it shows `anvil-mac` idle, and after this the row reads offline.
--
-- Idempotent: the job is keyed, and a second application changes nothing but the runner's
-- last-seen time.

begin;

-- 1. pool-b's only active runner goes silent.
update ouroboros.runners runner
   set status = 'offline',
       last_seen_at = now() - make_interval(mins => 3)
  from ouroboros.organization org
 where runner.organization_id = org."id"
   and org."slug" = 'acme-robotics'
   and runner.name = 'anvil-mac';

-- 2. A build queued in pool-b with nowhere to run. Its number is the workspace's next one.
insert into ouroboros.build_jobs
  (id, organization_id, number, pool_id, github_repo_id, git_ref, commit_sha,
   label, title, executor, command, status, queued_at, origin)
select '5eed0028-0000-4000-8000-000000001846'::uuid, org."id",
       (select coalesce(max(job.number), 0) + 1
          from ouroboros.build_jobs job
         where job.organization_id = org."id"),
       pool.id, repo.id, 'refs/heads/main',
       substr(md5('ouroboros-farm-1846') || md5('1846'), 1, 40),
       'HIL test rig', 'Run the OTA rollback suite on the bench unit',
       'shell', 'make hil-sweep RIG=rig-02', 'queued',
       now() - make_interval(mins => 1), 'live'
  from ouroboros.organization org
  join ouroboros.runner_pools pool on pool.organization_id = org."id" and pool.name = 'pool-b'
  join ouroboros.github_orgs gh    on gh.organization_id = org."id" and gh.login = 'acme-robotics'
  join ouroboros.github_repos repo on repo.org_id = gh.id and repo.name = 'helios-firmware'
 where org."slug" = 'acme-robotics'
   and not exists (select 1 from ouroboros.build_jobs job
                    where job.id = '5eed0028-0000-4000-8000-000000001846'::uuid);

commit;
