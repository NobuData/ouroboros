import { ApiHarness } from "../../testing/harness.fixture";
import { bodyOf } from "../../testing/integration.fixture";
import { SCHEMA_NAME } from "../db/schema";
import { INTERNAL_KEY_HEADER } from "../engine/engine.contract";
import type { ErrorEnvelope } from "../errors/error.envelope";
import { INGEST_ERRORS } from "./ingest.errors";
import {
  WORKFLOW_TAG,
  WORKFLOW_VERSION,
  seedIngestBench,
  type IngestBench,
} from "./ingest.fixture";
import type { RunOpenedResource } from "./ingest.resources";
import { RunBranchCleanupRepository } from "./run-branch-cleanup.repository";
import { RUN_PUSH_ERRORS } from "./run-push.errors";

/**
 * A run whose subject is an existing pull request, through the real routes and the real schema
 * (FQ.1, [#2114](https://github.com/NobuData/ouroboros/issues/2114)).
 *
 * The unit suites decide each rule from stand-ins; this one holds the acceptance criterion they
 * cannot — **a push to any ref other than the pull request's head branch is refused** — against
 * rows V160 and V161 actually store: the run is opened by `POST /internal/runs` from a leased
 * queue item, so its subject, its link and its branch are whatever the open wrote, and every
 * push is asked of `POST /internal/runs/{id}/push`.
 *
 * No push here reaches GitHub. Every refusal asserted is one the grant makes from rows before
 * any credential is opened; the head branch itself is shown to pass the branch rules by being
 * refused *later*, for changes no guardrail has judged — the next rule in the documented order.
 */

const RUNS = "/internal/runs";
const HEAD_BRANCH = "feature/watchdog";
const PR_NUMBER = 514;
const HEAD_SHA = "b7e41d0b7e41d0b7e41d0b7e41d0b7e41d0b7e41";
const CLAIM_TOKEN = "0b6a1c55-3f2e-4a7d-9c1e-2d8f4b6a9e10";

describe("a run about a pull request pushes that pull request's branch only (#2114)", () => {
  let api: ApiHarness;

  beforeAll(async () => {
    api = await ApiHarness.start({ OURO_LIVE_EXECUTION_ENABLED: "true" });
  });

  afterAll(() => api.close());
  afterEach(() => api.truncate());

  /** Post as the engine. */
  function post(path: string, body: object): ReturnType<ApiHarness["anonymous"]> {
    return api
      .anonymous("post", path)
      .set(INTERNAL_KEY_HEADER, api.configuration.engineSharedSecret)
      .send(body);
  }

  /**
   * The bench's repository as `owner/name`, as the push grant names it.
   *
   * @param bench - The bench.
   * @returns The slug.
   */
  async function repositorySlug(bench: IngestBench): Promise<string> {
    const { rows } = await api.sql.query<{ slug: string }>(
      `select o.login || '/' || r.name as slug
         from ${SCHEMA_NAME}.github_repos r
         join ${SCHEMA_NAME}.github_orgs o on o.id = r.org_id
        where r.id = $1`,
      [bench.workspace.repoId],
    );

    return rows[0].slug;
  }

  /**
   * Mirror pull request #514 of the bench's repository, queue a workflow against it under a
   * live lease, and open its run through the real route.
   *
   * @param bench - The bench.
   * @param headRepository - Where the head branch lives; the bench's own repository unless a
   *   case makes it a fork, or `null` for one the host no longer names.
   * @param started - Whether to give the run an epoch; a case that asks for no push needs none.
   * @returns The run's id, as opened, and the mirror row's id.
   */
  async function openOnPullRequest(
    bench: IngestBench,
    headRepository?: string | null,
    started = true,
  ): Promise<{ run: RunOpenedResource; pullRequestId: string }> {
    const head = headRepository === undefined ? await repositorySlug(bench) : headRepository;
    const { rows: mirrored } = await api.sql.query<{ id: string }>(
      `insert into ${SCHEMA_NAME}.pull_requests
         (organization_id, source_id, external_number, external_url, title, head_branch,
          base_branch, head_repository)
       values ($1, $2, $3, 'https://github.com/acme/helios/pull/514',
               'can: fix flaky telemetry frame order under ISR load', $4, 'main', $5)
       returning id`,
      [bench.workspace.id, bench.source, PR_NUMBER, HEAD_BRANCH, head],
    );
    const pullRequestId = mirrored[0].id;
    const { rows: queued } = await api.sql.query<{ id: string }>(
      `insert into ${SCHEMA_NAME}.queue_items
         (organization_id, github_repo_id, issue_number, issue_title, effort, workflow_tag,
          workflow_version, workflow_pin_reason, position, subject_type, pull_request_id,
          claimed_at, claim_expires_at, claimed_by, claim_token, claim_key)
       values ($1, $2, $3, 'can: fix flaky telemetry frame order under ISR load', 'm', $4, $5,
               'explicit', 1, 'pull_request', $6,
               now(), now() + interval '5 minutes', 'engine-worker-a', $7, 'claim-1')
       returning id`,
      [
        bench.workspace.id,
        bench.workspace.repoId,
        PR_NUMBER,
        WORKFLOW_TAG,
        WORKFLOW_VERSION,
        pullRequestId,
        CLAIM_TOKEN,
      ],
    );

    const opened = await post(RUNS, {
      idempotencyKey: "open-on-pr-514",
      pullRequest: { source: bench.source, number: PR_NUMBER },
      repository: bench.workspace.repoId,
      workflow: { tag: WORKFLOW_TAG, version: WORKFLOW_VERSION },
      model: "claude-fable-5",
      // A branch the caller names is ignored for a pull request's run: see the first case.
      branchName: "main",
      queueItem: { id: queued[0].id, claimToken: CLAIM_TOKEN },
    }).expect(201);
    const run = bodyOf<RunOpenedResource>(opened);

    if (started) {
      await markStarted(run.id);
    }

    return { run, pullRequestId };
  }

  /**
   * Give a run the start's epoch, set directly: starting a run opens the repository's credential,
   * which this suite has none of and the push rules under test never reach. V147's
   * `runs_exec_started_whole` holds the three together — an epoch has a worker and a heartbeat.
   *
   * @param runId - The run.
   */
  async function markStarted(runId: string): Promise<void> {
    await api.sql.query(
      `update ${SCHEMA_NAME}.runs
          set exec_epoch = 1, exec_worker = 'engine-worker-a', exec_heartbeat_at = now()
        where id = $1`,
      [runId],
    );
  }

  /**
   * Ask to push a branch of the run.
   *
   * @param runId - The run.
   * @param branch - The branch asked for.
   * @param force - Whether the request asks to force.
   * @returns The request.
   */
  function push(runId: string, branch: string, force = false) {
    return post(`${RUNS}/${runId}/push`, {
      idempotency_key: `push-${branch}-${String(force)}`,
      epoch: 1,
      branch,
      head_sha: HEAD_SHA,
      change_set_seq: 1,
      ...(force ? { force: true } : {}),
    });
  }

  it("opens the run on the pull request's head branch, linked to it, whatever the caller named", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { run, pullRequestId } = await openOnPullRequest(bench);

    expect(run.branchName).toBe(HEAD_BRANCH);
    expect(run.issueNumber).toBe(PR_NUMBER);

    const { rows } = await api.sql.query<{
      subject_type: string;
      pull_request_id: string;
      pr_number: number | null;
      queued: string;
    }>(
      `select subject_type, pull_request_id, pr_number,
              (select count(*) from ${SCHEMA_NAME}.queue_items) as queued
         from ${SCHEMA_NAME}.runs where id = $1`,
      [run.id],
    );

    expect(rows[0]).toMatchObject({
      subject_type: "pull_request",
      pull_request_id: pullRequestId,
      // It opened no pull request of its own.
      pr_number: null,
    });
    // The queue item it was confirmed on is consumed with the open.
    expect(Number(rows[0].queued)).toBe(0);
    // And the pull request does not record it as the loop that opened it.
    const { rows: mirror } = await api.sql.query<{ run_id: string | null }>(
      `select run_id from ${SCHEMA_NAME}.pull_requests where id = $1`,
      [pullRequestId],
    );
    expect(mirror[0].run_id).toBeNull();
  });

  it.each([
    ["the repository's default branch", "main"],
    [
      "a branch the run could have cut for itself",
      "ouro/run-5eed0009-0000-4000-8000-000000000514-514",
    ],
    ["another feature branch", "feature/other"],
    ["a branch that only looks like the head branch", "feature/watchdog-2"],
    ["the head branch under another case", "Feature/Watchdog"],
    ["a tag-shaped name", "v1.2.3"],
  ])(
    "refuses a push to %s with branch_mismatch, naming the one branch it has",
    async (_what, branch) => {
      const bench = await seedIngestBench(api, await api.signUp());
      const { run } = await openOnPullRequest(bench);

      const refused = bodyOf<ErrorEnvelope>(await push(run.id, branch).expect(409));

      expect(refused.code).toBe(RUN_PUSH_ERRORS.branchMismatch);
      expect(refused.details).toMatchObject({ branch, run_branch: HEAD_BRANCH });
    },
  );

  it("refuses a force push of the head branch itself", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { run } = await openOnPullRequest(bench);

    const refused = bodyOf<ErrorEnvelope>(await push(run.id, HEAD_BRANCH, true).expect(409));

    expect(refused.code).toBe(RUN_PUSH_ERRORS.forcePushRefused);
  });

  it("lets the head branch past every branch rule — it is refused only for unjudged changes", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { run } = await openOnPullRequest(bench);

    const refused = bodyOf<ErrorEnvelope>(await push(run.id, HEAD_BRANCH).expect(409));

    // Not branch_mismatch, not not_a_run_branch, not fork_pull_request: the next rule in order.
    expect(refused.code).toBe(RUN_PUSH_ERRORS.changesNotEvaluated);
  });

  it.each<[string, string | null]>([
    ["a fork", "a-contributor/helios"],
    ["a repository the host no longer names", null],
  ])("refuses every push to a pull request from %s — it is read-only", async (_what, head) => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { run } = await openOnPullRequest(bench, head);

    const refused = bodyOf<ErrorEnvelope>(await push(run.id, HEAD_BRANCH).expect(409));

    expect(refused.code).toBe(RUN_PUSH_ERRORS.forkPullRequest);
    expect(refused.message).toContain("read-only");
    // Any other ref of such a run is still refused as the wrong branch, before the fork rule.
    expect(bodyOf<ErrorEnvelope>(await push(run.id, "main").expect(409)).code).toBe(
      RUN_PUSH_ERRORS.branchMismatch,
    );
  });

  it("leaves the run with no branch at all once its pull request's mirror row is deleted", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { run, pullRequestId } = await openOnPullRequest(bench);

    await api.sql.query(`delete from ${SCHEMA_NAME}.pull_requests where id = $1`, [pullRequestId]);

    const refused = bodyOf<ErrorEnvelope>(await push(run.id, HEAD_BRANCH).expect(409));

    expect(refused.code).toBe(RUN_PUSH_ERRORS.branchMismatch);
    expect(refused.details).toMatchObject({ run_branch: "" });
  });

  it("refuses to open a run on a pull request that merged after it was queued", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { rows: mirrored } = await api.sql.query<{ id: string }>(
      `insert into ${SCHEMA_NAME}.pull_requests
         (organization_id, source_id, external_number, external_url, title, head_branch,
          base_branch, state, merged_at)
       values ($1, $2, $3, 'https://github.com/acme/helios/pull/514', 'Merged meanwhile', $4,
               'main', 'merged', now())
       returning id`,
      [bench.workspace.id, bench.source, PR_NUMBER, HEAD_BRANCH],
    );
    const { rows: queued } = await api.sql.query<{ id: string }>(
      `insert into ${SCHEMA_NAME}.queue_items
         (organization_id, github_repo_id, issue_number, issue_title, effort, workflow_tag,
          workflow_version, workflow_pin_reason, position, subject_type, pull_request_id,
          claimed_at, claim_expires_at, claimed_by, claim_token, claim_key)
       values ($1, $2, $3, 'Merged meanwhile', 'm', $4, $5, 'explicit', 1, 'pull_request', $6,
               now(), now() + interval '5 minutes', 'engine-worker-a', $7, 'claim-1')
       returning id`,
      [
        bench.workspace.id,
        bench.workspace.repoId,
        PR_NUMBER,
        WORKFLOW_TAG,
        WORKFLOW_VERSION,
        mirrored[0].id,
        CLAIM_TOKEN,
      ],
    );

    const refused = bodyOf<ErrorEnvelope>(
      await post(RUNS, {
        idempotencyKey: "open-on-merged-pr",
        pullRequest: { source: bench.source, number: PR_NUMBER },
        repository: bench.workspace.repoId,
        workflow: { tag: WORKFLOW_TAG, version: WORKFLOW_VERSION },
        model: "claude-fable-5",
        queueItem: { id: queued[0].id, claimToken: CLAIM_TOKEN },
      }).expect(409),
    );

    expect(refused.code).toBe(INGEST_ERRORS.pullRequestNotOpen);
  });

  it("leaves a run about an issue on its own branch rule: a named branch is not a run branch", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const opened = bodyOf<RunOpenedResource>(
      await post(RUNS, {
        ...bench.open,
        idempotencyKey: "open-issue",
        branchName: HEAD_BRANCH,
      }).expect(201),
    );
    await markStarted(opened.id);

    const refused = bodyOf<ErrorEnvelope>(await push(opened.id, HEAD_BRANCH).expect(409));

    expect(refused.code).toBe(RUN_PUSH_ERRORS.notARunBranch);
  });

  it("lists an ended run's verification branch as pending until it is recorded deleted (#2149)", async () => {
    const bench = await seedIngestBench(api, await api.signUp());
    const { run } = await openOnPullRequest(bench, undefined, false);
    const branches = api.nest.get(RunBranchCleanupRepository);
    const record = (action: string, branch: string, at: string) =>
      api.sql.query(
        `insert into ${SCHEMA_NAME}.audit_events
           (organization_id, actor_kind, action, subject_type, subject_id, detail, occurred_at)
         values ($1, 'system', $2, 'run', $3, jsonb_build_object('branch', $4::text), $5)`,
        [bench.workspace.id, action, run.id, branch, at],
      );
    const pending = async () => (await branches.pending(10)).map((row) => row.id);
    const own = `ouro/run-${run.id}-${String(PR_NUMBER)}`;

    // The head branch is not the run's to delete.
    await record("run.push_granted", HEAD_BRANCH, "2026-12-07T10:00:00Z");
    await record("run.push_granted", own, "2026-12-07T10:00:01Z");
    // Still executing: the farm may be building it.
    await expect(pending()).resolves.toEqual([]);

    await api.sql.query(
      `update ${SCHEMA_NAME}.runs set status = 'canceled', finished_at = now() where id = $1`,
      [run.id],
    );
    await expect(pending()).resolves.toEqual([run.id]);

    await record("run.branch_deleted", own, "2026-12-07T10:00:02Z");
    await expect(pending()).resolves.toEqual([]);

    // A push in flight at the cancel, reported after the delete.
    await record("run.branch_pushed", own, "2026-12-07T10:00:03Z");
    await expect(pending()).resolves.toEqual([run.id]);
  });
});
