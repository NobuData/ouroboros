import { ApiHarness } from "../../testing/harness.fixture";
import { bodyOf } from "../../testing/integration.fixture";
import { SCHEMA_NAME } from "../db/schema";
import { INTERNAL_KEY_HEADER } from "../engine/engine.contract";
import { seedIngestBench } from "../ingest/ingest.fixture";
import type { RunOpenedResource } from "../ingest/ingest.resources";
import {
  IN_MEMORY_DEFAULT_BRANCH,
  InMemoryPrHost,
  InMemoryPrTicketSourceProvider,
  pullUrl,
} from "../ticket-sources/providers/in-memory.pr.fixture";
import {
  IN_MEMORY_PROJECT,
  IN_MEMORY_TOKEN,
  InMemoryTracker,
} from "../ticket-sources/providers/in-memory.provider.fixture";
import { TicketSourceRegistry } from "../ticket-sources/ticket-source.registry";
import { TicketSourcesService } from "../ticket-sources/ticket-sources.service";
import { VaultService } from "../vault/vault.service";
import { PrMirrorRepository } from "./pr-sync.repository";
import { PrSyncService } from "./pr-sync.service";
import { PrSweepRepository } from "./pr-sweep.repository";
import { PrSweepService } from "./pr-sweep.service";

/**
 * The pull-request sweep against a migrated database (FS.3,
 * [#2159](https://github.com/NobuData/ouroboros/issues/2159)), on the in-memory git host.
 *
 * The criterion is *"a pull request merged on the fake host is `merged` in the mirror and its run
 * is `merged` within one sweep; a second sweep changes nothing"*, which is a claim about V052's
 * state graph, V008's `runs` check (`merged` ⇔ `finished_at`) and the webhook outbox, none of which
 * a unit suite crosses.
 *
 * ```bash
 * yarn test:integration
 * ```
 */
describe("the pull-request sweep, against a migrated database", () => {
  let api: ApiHarness;

  beforeAll(async () => {
    api = await ApiHarness.start({ OURO_BACKLOG_SYNC_INTERVAL_SECONDS: "86400" });
  });

  afterAll(() => api.close());

  afterEach(() => api.truncate());

  /**
   * The one row a statement returns.
   *
   * @param text - The statement.
   * @param values - Its parameters.
   * @returns The first row.
   */
  async function one<T extends object>(text: string, values: unknown[]): Promise<T> {
    const { rows } = await api.sql.query<T>(text, values);

    return rows[0];
  }

  /**
   * An opened run; a git-host source on the in-memory host; an open PR on it that the run opened,
   * mirrored as `verifying`; and a sweep over the real repositories.
   *
   * @returns Everything a case needs.
   */
  async function scene() {
    const owner = await api.signUp();
    const bench = await seedIngestBench(api, owner);
    const org = bench.workspace.id;
    const run = bodyOf<RunOpenedResource>(
      await api
        .anonymous("post", "/internal/runs")
        .set(INTERNAL_KEY_HEADER, api.configuration.engineSharedSecret)
        .send({ idempotencyKey: "open", ...bench.open })
        .expect(201),
    );
    const source = await one<{ id: string }>(
      `insert into ${SCHEMA_NAME}.ticket_sources (organization_id, kind, display_name, config)
       values ($1, 'custom', 'Sandbox host', $2::jsonb) returning id`,
      [org, JSON.stringify({ project: IN_MEMORY_PROJECT })],
    );
    const sealed = await api.nest.get(VaultService).encryptText(org, source.id, IN_MEMORY_TOKEN);

    await api.sql.query(
      `update ${SCHEMA_NAME}.ticket_sources set credentials_encrypted = $2 where id = $1`,
      [source.id, sealed],
    );

    const host = new InMemoryPrHost();

    host.push("loop/482-canbus-flake", [
      { path: "drivers/can/telemetry_buf.c", additions: 40, deletions: 12 },
    ]);

    const opened = host.open(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, {
      branch: "loop/482-canbus-flake",
      base: IN_MEMORY_DEFAULT_BRANCH,
      title: "fix(can): preserve ISR frame order in telemetry path",
      body: null,
    });
    const pr = await one<{ id: string }>(
      `insert into ${SCHEMA_NAME}.pull_requests
              (organization_id, source_id, external_number, external_url, title, head_branch,
               base_branch, state, run_id)
       values ($1, $2, $3, $4, 'fix(can): preserve ISR frame order in telemetry path',
               'loop/482-canbus-flake', 'main', 'verifying', $5)
       returning id`,
      [org, source.id, opened.number, pullUrl(IN_MEMORY_PROJECT, opened.number), run.id],
    );

    await api.sql.query(
      `insert into ${SCHEMA_NAME}.pr_revisions (pr_id, revision_seq, head_sha, pushed_at)
       values ($1, 1, $2, now())`,
      [pr.id, host.headOf(opened)],
    );

    const sync = new PrSyncService(
      api.nest.get(PrMirrorRepository),
      new TicketSourceRegistry([new InMemoryPrTicketSourceProvider(new InMemoryTracker(), host)]),
      api.nest.get(TicketSourcesService),
    );
    const sweep = new PrSweepService(api.nest.get(PrSweepRepository), sync);

    return { sourceId: source.id, runId: run.id, prId: pr.id, number: opened.number, host, sweep };
  }

  /**
   * The PR's state and merge stamp, and its run's status, finish and merged-event count.
   *
   * @param prId - The PR.
   * @param runId - Its run.
   * @returns What the database holds.
   */
  async function facts(prId: string, runId: string) {
    const pr = await one<{ state: string; merged_at: Date | null; updated_at: Date }>(
      `select state, merged_at, updated_at from ${SCHEMA_NAME}.pull_requests where id = $1`,
      [prId],
    );
    const run = await one<{ status: string; finished_at: Date | null; pr_number: number | null }>(
      `select status, finished_at, pr_number from ${SCHEMA_NAME}.runs where id = $1`,
      [runId],
    );
    const events = await one<{ count: string }>(
      `select count(*)::text as count from ${SCHEMA_NAME}.webhook_outbox
        where event_type = 'run.merged' and payload ->> 'runId' = $1`,
      [runId],
    );

    return { pr, run, mergedEvents: Number(events.count) };
  }

  it("mirrors a merge made on the host and finalises the run within one sweep", async () => {
    const { runId, prId, number, host, sweep } = await scene();

    host.merge(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number, "squash", "fix(can): frame order");

    await expect(sweep.sweep()).resolves.toMatchObject({
      synced: 1,
      merged: 1,
      runsMerged: 1,
      failed: 0,
      pending: false,
    });

    const after = await facts(prId, runId);

    expect(after.pr.state).toBe("merged");
    expect(after.pr.merged_at).not.toBeNull();
    expect(after.run).toMatchObject({ status: "merged", pr_number: number });
    expect(after.run.finished_at).not.toBeNull();
    expect(after.mergedEvents).toBe(1);
  });

  it("changes nothing on a second sweep", async () => {
    const { runId, prId, number, host, sweep } = await scene();

    host.merge(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number, "squash", "fix(can): frame order");
    await sweep.sweep();

    const first = await facts(prId, runId);

    // The merged PR has left the open states, so the next sweep does not ask about it at all.
    await expect(sweep.sweep()).resolves.toMatchObject({ synced: 0, merged: 0, runsMerged: 0 });
    await expect(facts(prId, runId)).resolves.toEqual(first);
  });

  it("mirrors a close and leaves the run as it was", async () => {
    const { runId, prId, number, host, sweep } = await scene();
    const before = await facts(prId, runId);

    host.pull(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number).state = "closed";

    await expect(sweep.sweep()).resolves.toMatchObject({ synced: 1, closed: 1, runsMerged: 0 });

    const after = await facts(prId, runId);

    expect(after.pr.state).toBe("closed");
    expect(after.run).toEqual(before.run);
    expect(after.mergedEvents).toBe(0);
  });

  it("leaves an open PR open, and the run running", async () => {
    const { runId, prId, sweep } = await scene();
    const before = await facts(prId, runId);

    await expect(sweep.sweep()).resolves.toMatchObject({ synced: 1, merged: 0, closed: 0 });

    const after = await facts(prId, runId);

    expect(after.pr.state).toBe("verifying");
    expect(after.run).toEqual(before.run);
  });

  it("does not sweep a paused source's PRs", async () => {
    const { sourceId, prId, runId, number, host, sweep } = await scene();

    await api.sql.query(
      `update ${SCHEMA_NAME}.ticket_sources set status = 'paused' where id = $1`,
      [sourceId],
    );
    host.merge(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number, "squash", "fix(can): frame order");

    await expect(sweep.sweep()).resolves.toMatchObject({ synced: 0 });
    await expect(facts(prId, runId)).resolves.toMatchObject({ pr: { state: "verifying" } });
  });
});
