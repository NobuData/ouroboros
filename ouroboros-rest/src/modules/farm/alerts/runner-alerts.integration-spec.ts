/**
 * Runner alerts, against a migrated database (#1846, FG.3).
 *
 *   - a pool whose last runner went offline, with a job queued, files **one** `runner_pool_offline`
 *     item however often the farm is swept;
 *   - the item resolves itself (`source_resolved`) when a runner returns;
 *   - a runner that returns and goes offline again, with the same job still queued, files a new
 *     item;
 *   - a job queued past the window files **one** `job_waiting_no_runner` item and resolves itself
 *     when the job starts.
 *
 * ```bash
 * yarn test:integration
 * ```
 */

import { ApiHarness, type Workspace } from "../../../testing/harness.fixture";
import { DecisionSourceWatcher } from "../../decisions/decision.watchers";
import { JOB_WAIT_ALERT_MINUTES, JOB_WAITING_KIND, POOL_OFFLINE_KIND } from "./runner-alerts";
import { RunnerAlertsService } from "./runner-alerts.service";

describe("runner alerts", () => {
  let api: ApiHarness;

  beforeAll(async () => {
    api = await ApiHarness.start();
  });

  afterAll(() => api.close());

  afterEach(() => api.truncate());

  /** A workspace with pool-a, one runner in it (status as given) and a repository. */
  async function farm(runnerStatus: "online" | "offline"): Promise<Workspace> {
    const owner = await api.signIn();
    const workspace = await api.workspace(owner);

    await api.sql.query(
      `insert into ouroboros.runner_pools
         (organization_id, name, executor, image, max_concurrency, default_command)
       values ($1, 'pool-a', 'container', 'img:0.17', 1, 'make all')`,
      [workspace.id],
    );
    await api.sql.query(
      `insert into ouroboros.runners
         (organization_id, pool_id, name, arch, status, last_seen_at, security_mode,
          cert_serial, enrolled_at, telemetry)
       select $1, pool.id, 'forge-01', 'linux/arm64', $2, now(), 'mtls',
              '4a110e97', now() - make_interval(days => 60), '{}'::jsonb
         from ouroboros.runner_pools pool
        where pool.organization_id = $1 and pool.name = 'pool-a'`,
      [workspace.id, runnerStatus],
    );
    await api.sql.query(
      `with org as (
         insert into ouroboros.github_orgs (organization_id, login, enabled)
         values ($1, 'acme-robotics', true) returning id)
       insert into ouroboros.github_repos (org_id, name, enabled)
       select id, 'helios-firmware', true from org`,
      [workspace.id],
    );

    return workspace;
  }

  /** Queue one job in pool-a, queued the given number of minutes ago. */
  async function queueJob(workspace: Workspace, minutesAgo: number): Promise<void> {
    await api.sql.query(
      `insert into ouroboros.build_jobs
         (organization_id, number, pool_id, github_repo_id, git_ref, commit_sha, label, title,
          executor, image, command, status, queued_at)
       select $1, 1, pool.id, repo.id, 'refs/heads/main', lpad('1', 40, '0'), 'build', 'A build',
              pool.executor, pool.image, 'make all', 'queued',
              now() - make_interval(mins => $2::integer)
         from ouroboros.runner_pools pool
         join ouroboros.github_orgs org on org.organization_id = $1
         join ouroboros.github_repos repo on repo.org_id = org.id
        where pool.organization_id = $1 and pool.name = 'pool-a'`,
      [workspace.id, minutesAgo],
    );
  }

  /** The workspace's items of one kind, as `[status, count]`. */
  async function items(workspace: Workspace, kind: string): Promise<string[]> {
    const { rows } = await api.sql.query<{ status: string }>(
      `select status from ouroboros.decision_items
        where organization_id = $1 and kind_id = $2 order by created_at`,
      [workspace.id, kind],
    );

    return rows.map((row) => row.status);
  }

  it("files one pool-offline item however often it sweeps, and closes it when a runner returns", async () => {
    const workspace = await farm("offline");
    await queueJob(workspace, 1);
    const alerts = api.nest.get(RunnerAlertsService);

    await alerts.sweep();
    await alerts.sweep();
    await alerts.sweep();

    expect(await items(workspace, POOL_OFFLINE_KIND)).toHaveLength(1);
    expect(await items(workspace, JOB_WAITING_KIND)).toHaveLength(0);

    await api.sql.query(
      `update ouroboros.runners set status = 'online' where organization_id = $1`,
      [workspace.id],
    );
    await api.nest.get(DecisionSourceWatcher).sweep(workspace.id);

    expect(await items(workspace, POOL_OFFLINE_KIND)).toEqual(["resolved"]);
  });

  it("files a new pool-offline item when a returned runner goes offline again", async () => {
    const workspace = await farm("offline");
    await queueJob(workspace, 1);
    const alerts = api.nest.get(RunnerAlertsService);
    const watcher = api.nest.get(DecisionSourceWatcher);
    const setRunner = (status: "online" | "offline", secondsAhead: number) =>
      api.sql.query(
        `update ouroboros.runners
            set status = $2, last_seen_at = now() + make_interval(secs => $3::integer)
          where organization_id = $1`,
        [workspace.id, status, secondsAhead],
      );

    await alerts.sweep();
    await setRunner("online", 30);
    await watcher.sweep(workspace.id);
    await setRunner("offline", 60);
    await alerts.sweep();
    await alerts.sweep();

    expect(await items(workspace, POOL_OFFLINE_KIND)).toEqual(["resolved", "open"]);
  });

  it("files a job-waiting item for a job queued past the window, and closes it when the job starts", async () => {
    const workspace = await farm("online");
    await queueJob(workspace, JOB_WAIT_ALERT_MINUTES + 5);
    const alerts = api.nest.get(RunnerAlertsService);

    await alerts.sweep();
    await alerts.sweep();

    expect(await items(workspace, JOB_WAITING_KIND)).toHaveLength(1);
    expect(await items(workspace, POOL_OFFLINE_KIND)).toHaveLength(0);

    await api.sql.query(
      `update ouroboros.build_jobs set status = 'canceled', finished_at = now()
        where organization_id = $1`,
      [workspace.id],
    );
    await api.nest.get(DecisionSourceWatcher).sweep(workspace.id);

    expect(await items(workspace, JOB_WAITING_KIND)).toEqual(["resolved"]);
  });

  it("raises nothing for a job that has only just been queued behind a live runner", async () => {
    const workspace = await farm("online");
    await queueJob(workspace, 1);

    expect(await api.nest.get(RunnerAlertsService).sweep()).toBe(0);
  });
});
