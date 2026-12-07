import type { Transaction } from "kysely";

import type { Database, QueueItem, Run, RunStage } from "../db/schema";
import { DomainError } from "../errors/error.envelope";
import { LIFECYCLE_ERRORS } from "../lifecycle/lifecycle.errors";
import { ACTIVE_STATES, statesOf } from "../lifecycle/lifecycle.fixture";
import type { GuardrailCheck, GuardrailMode } from "../db/schema";
import type { GuardrailRequest, GuardrailScheduler } from "./ingest.guardrails";
import { INGEST_ERRORS } from "./ingest.errors";
import { requestDigest } from "./ingest.idempotency";
import type { IngestRepository, PullRequestResolution } from "./ingest.repository";
import {
  IngestService,
  RECEIPT_KEY_CONSTRAINT,
  originOf,
  stageResource,
  withGuardrailModes,
} from "./ingest.service";
import type { ChangeSetResource } from "./ingest.resources";

/**
 * The five steps, and the decisions between them.
 *
 * Driven against a stubbed repository rather than a database, because everything asserted
 * here is a decision this service makes *before or instead of* a statement: which refusal a
 * request earns, whether a replay does any work at all, whether a change-set report triggers
 * an evaluation, and where `simulated` comes from. `ingest.repository.spec.ts` holds the
 * statements and `ingest.integration-spec.ts` holds the whole thing against PostgreSQL.
 *
 * The stub answers, it does not assert. What a test cares about is stated in the test.
 */

const RUN = "5eed0009-0000-4000-8000-000000000482";
const WORKSPACE = "acme-robotics-id";
const REPOSITORY = "5eed0003-0000-4000-8000-000000000001";
const SOURCE = "8f14e45f-ceea-467a-9f0a-4a1c7c3b2d55";

/** The workflow document a run pins in these tests — two stages, one of them limited. */
const DEFINITION = {
  dsl_version: "1.0",
  trigger: { event: "ticket_queued", conditions: {} },
  nodes: [
    {
      id: "queued",
      type: "trigger",
      title: "Issue queued",
      position: { x: 0, y: 0 },
      config: {},
    },
    {
      id: "implement",
      type: "llm",
      title: "Code the change",
      position: { x: 1, y: 0 },
      config: {
        mode: "prompt",
        prompt_template: "…",
        routing: { inherit_task: "implement" },
        limits: { max_retries: 2, token_budget: 400_000 },
        permissions: { push_fixup: true, touch_ci: false },
      },
    },
  ],
  edges: [{ from: "queued", to: "implement", kind: "default" }],
};

/** A `runs` row, as the lock returns one. */
function run(over: Partial<Run> = {}): Run {
  return {
    id: RUN,
    organization_id: WORKSPACE,
    github_repo_id: REPOSITORY,
    issue_number: 482,
    issue_title: "Fix flaky CAN-bus telemetry test",
    workflow_tag: "standard-fix",
    model: "claude-fable-5",
    status: "coding",
    stage_label: "Code the change",
    stage_index: 1,
    stage_total: 2,
    started_at: new Date("2026-09-22T14:25:01.000Z"),
    finished_at: null,
    pr_number: null,
    checks_passed: null,
    checks_total: null,
    created_at: new Date("2026-09-22T14:25:01.000Z"),
    updated_at: new Date("2026-09-22T14:25:01.000Z"),
    loop_seq: 1847,
    branch_name: "loop/482-canbus-flake",
    workflow_version_pin: 14,
    simulated: true,
    event_seq: 7,
    event_bytes: "1024",
    event_cap: 20_000,
    event_byte_cap: "33554432",
    events_elided_at: null,
    merge_strategy: "squash",
    reserved_build_job_id: null,
    event_hint: 20,
    change_set_seq: 2,
    playbook_id: null,
    events_swept_at: null,
    origin: "simulated",
    queue_item_id: null,
    exec_epoch: 0,
    exec_worker: null,
    exec_heartbeat_at: null,
    exec_base_commit: null,
    exec_checkpoint: null,
    exec_checkpoint_at: null,
    started_by: null,
    default_pool_id: null,
    subject_type: "issue",
    pull_request_id: null,
    ...over,
  };
}

/** A `run_stages` row, as an insert or an update returns one. */
function stage(over: Partial<RunStage> = {}): RunStage {
  return {
    id: "5eed002a-0000-4000-8000-000000000004",
    run_id: RUN,
    stage_key: "implement",
    stage_label: "Code the change",
    position: 2,
    attempt: 1,
    status: "active",
    started_at: new Date("2026-09-22T14:30:00.000Z"),
    finished_at: null,
    max_attempts: 3,
    token_budget: 400_000,
    returned_from_stage_key: null,
    returned_from_kind: null,
    return_reason: null,
    note: null,
    skill_slug: null,
    skill_source: null,
    skill_path: null,
    skill_blob: null,
    skill_version: null,
    created_at: new Date("2026-09-22T14:30:00.000Z"),
    updated_at: new Date("2026-09-22T14:30:00.000Z"),
    ...over,
  };
}

/** A repository that answers, and a record of what it was asked to write. */
function stubRepository() {
  const written = { receipts: [] as unknown[], events: 0, files: 0, usage: 0, reservations: 0 };
  // Every method returns a resolved promise rather than being `async`: they contain no
  // `await`, and the service is what decides the order they run in.
  const repository = {
    db: {} as never,
    transaction: <T>(work: (trx: Transaction<Database>) => Promise<T>): Promise<T> =>
      work({} as Transaction<Database>),

    ticketsByKey: jest.fn(
      (
        _writer: unknown,
        _source: string,
        _key: string,
      ): Promise<{ organizationId: string; externalId: string; title: string }[]> =>
        Promise.resolve([
          {
            organizationId: WORKSPACE,
            externalId: "482",
            title: "Fix flaky CAN-bus telemetry test",
          },
        ]),
    ),
    pullRequestByNumber: jest.fn(
      (
        _writer: unknown,
        _source: string,
        _number: number,
      ): Promise<PullRequestResolution | undefined> => Promise.resolve(undefined),
    ),
    repositoryBelongsTo: jest.fn((_w: unknown, _o: string, _r: string) => Promise.resolve(true)),
    pinnedDefinition: jest.fn(
      (
        _w: unknown,
        _o: string,
        _t: string,
        _v: number,
      ): Promise<{ definition: unknown } | undefined> =>
        Promise.resolve({ definition: DEFINITION }),
    ),
    buildJobBelongsTo: jest.fn((_w: unknown, _o: string, _j: string) => Promise.resolve(true)),

    lockRun: jest.fn((_w: unknown, _r: string): Promise<Run | undefined> => Promise.resolve(run())),
    insertRun: jest.fn((_w: unknown, _row: Record<string, unknown>) => Promise.resolve(run())),
    publishOpened: jest.fn((_w: unknown, _run: Run) => Promise.resolve()),
    queuedPlaybook: jest.fn((_w: unknown, _pin: Record<string, unknown>): Promise<string | null> =>
      Promise.resolve(null),
    ),
    lockQueueItem: jest.fn((_w: unknown, _id: string): Promise<QueueItem | undefined> =>
      Promise.resolve(undefined),
    ),
    removeQueueItem: jest.fn((_w: unknown, _item: QueueItem) => Promise.resolve()),
    setReservation: jest.fn((_w: unknown, _r: string, _j: string | null) => {
      written.reservations += 1;

      return Promise.resolve();
    }),

    findReceipt: jest.fn(
      (
        _w: unknown,
        _o: string,
        _op: string,
        _k: string,
      ): Promise<{ request_digest: string; response: unknown } | undefined> =>
        Promise.resolve(undefined),
    ),
    insertReceipt: jest.fn((_writer: unknown, receipt: Record<string, unknown>) => {
      written.receipts.push(receipt);

      return Promise.resolve();
    }),

    stageState: jest.fn(
      (_w: unknown, _r: string, _k: string): Promise<{ attempt?: number; status?: string }> =>
        Promise.resolve({}),
    ),
    stageAttempt: jest.fn(
      (
        _w: unknown,
        _r: string,
        _k: string,
        _a: number,
      ): Promise<{ status: string; started_at: Date | null } | undefined> =>
        Promise.resolve(undefined),
    ),
    insertStage: jest.fn((_w: unknown, _row: Record<string, unknown>) => Promise.resolve(stage())),
    updateStage: jest.fn(
      (_w: unknown, _r: string, _k: string, _a: number, _change: Record<string, unknown>) =>
        Promise.resolve(stage({ status: "succeeded" })),
    ),

    appendEvents: jest.fn((_writer: unknown, _run: string, rows: readonly unknown[]) => {
      written.events += rows.length;

      return Promise.resolve(rows.map((_row, index) => ({ seq: 8 + index, marker: false })));
    }),
    raiseEventHint: jest.fn((_w: unknown, _r: string, _h: number) => Promise.resolve()),
    eventCounters: jest.fn((_w: unknown, _r: string) =>
      Promise.resolve({ hint: 22, elided: false }),
    ),

    replaceFiles: jest.fn((_writer: unknown, _run: string, files: readonly unknown[]) => {
      written.files = files.length;

      return Promise.resolve();
    }),
    changeSetTotals: jest.fn((_w: unknown, _r: string) =>
      Promise.resolve({ files: 2, additions: 59, deletions: 12 }),
    ),
    allocateChangeSetSeq: jest.fn((_w: unknown, _r: string) => Promise.resolve(3)),

    lastCommitSeq: jest.fn((_w: unknown, _r: string) => Promise.resolve(1)),
    knownCommitShas: jest.fn((_w: unknown, _r: string, _shas: readonly string[]) =>
      Promise.resolve(new Set<string>()),
    ),
    appendCommits: jest.fn((_writer: unknown, _run: string, rows: readonly unknown[]) =>
      Promise.resolve(rows.length),
    ),

    insertTokenUsage: jest.fn((_w: unknown, _usage: Record<string, unknown>) => {
      written.usage += 1;

      return Promise.resolve();
    }),
    spendTotals: jest.fn((_w: unknown, _r: string) =>
      Promise.resolve({
        tokensIn: 164_000,
        tokensOut: 48_000,
        costCents: "114.0000",
        unpricedEvents: 0,
      }),
    ),
  };

  return { repository: repository as unknown as IngestRepository, spy: repository, written };
}

/**
 * A scheduler that counts, remembers what it was asked, and fails what it is told to — each
 * failure under the mode a test names (AR.1, #315), `block` otherwise.
 */
function stubGuardrails(
  failures: GuardrailCheck[] = [],
  modes: Partial<Record<GuardrailCheck, GuardrailMode>> = {},
): GuardrailScheduler & { calls: number; requests: GuardrailRequest[] } {
  return {
    calls: 0,
    requests: [],
    evaluate(_writer, request) {
      this.calls += 1;
      this.requests.push(request);

      return Promise.resolve({
        checks: 4,
        failures,
        failed: failures.map((check) => ({
          check,
          mode: modes[check] ?? "block",
          evidence: { detail: `${check} failed.` },
        })),
      });
    },
  };
}

/** The error code a rejected promise carries. */
async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    return (error as DomainError).envelope().code;
  }

  throw new Error("expected a refusal");
}

/** A well-formed body for each operation. */
const OPEN = {
  idempotencyKey: "sim-482-open",
  ticket: { source: SOURCE, externalKey: "#482" },
  repository: REPOSITORY,
  workflow: { tag: "standard-fix", version: 14 },
  model: "claude-fable-5",
};

/** The queue item a claim leased for {@link OPEN} (#91). */
function leasedItem(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id: "5eed0008-0000-4000-8000-000000000001",
    organization_id: WORKSPACE,
    github_repo_id: REPOSITORY,
    issue_number: 482,
    issue_title: "Fix flaky CAN-bus telemetry test",
    effort: "m",
    workflow_tag: "standard-fix",
    workflow_version: 14,
    workflow_pin_reason: null,
    playbook_id: null,
    position: 3,
    est_minutes: 90,
    enqueued_at: new Date("2026-10-15T09:00:00.000Z"),
    created_at: new Date("2026-10-15T09:00:00.000Z"),
    updated_at: new Date("2026-10-15T09:00:00.000Z"),
    claimed_at: new Date(Date.now() - 60_000),
    claim_expires_at: new Date(Date.now() + 240_000),
    claimed_by: "engine-worker-a",
    claim_token: "0b6a1c55-3f2e-4a7d-9c1e-2d8f4b6a9e10",
    claim_key: "worker-a-claim-1",
    confirmed_at: new Date("2026-10-15T09:00:00.000Z"),
    confirmed_by: null,
    subject_type: "issue",
    pull_request_id: null,
    ...overrides,
  };
}

const LEASE = {
  id: "5eed0008-0000-4000-8000-000000000001",
  claimToken: "0b6a1c55-3f2e-4a7d-9c1e-2d8f4b6a9e10",
};

describe("opening a run from a claimed queue item (#91)", () => {
  it("consumes the item: the run records it, and it is removed in the open's transaction", async () => {
    const { repository, spy } = stubRepository();
    const held = leasedItem();
    spy.lockQueueItem.mockResolvedValueOnce(held);

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
      { ...OPEN, queueItem: LEASE },
      false,
    );

    expect(spy.lockQueueItem.mock.calls[0][1]).toBe(LEASE.id);
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ queue_item_id: LEASE.id });
    expect(spy.removeQueueItem.mock.calls[0][1]).toBe(held);
  });

  it("records who confirmed the item as the run's starter, before the item is consumed (#1310)", async () => {
    const { repository, spy } = stubRepository();
    spy.lockQueueItem.mockResolvedValueOnce(leasedItem({ confirmed_by: "user-ken" }));

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
      { ...OPEN, queueItem: LEASE },
      false,
    );

    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ started_by: "user-ken" });
    expect(spy.insertRun.mock.invocationCallOrder[0]).toBeLessThan(
      spy.removeQueueItem.mock.invocationCallOrder[0],
    );
  });

  it("opens an ordinary run, and removes nothing, without one", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN, false);

    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ queue_item_id: null, started_by: null });
    expect(spy.lockQueueItem).not.toHaveBeenCalled();
    expect(spy.removeQueueItem).not.toHaveBeenCalled();
  });

  it.each([
    ["the item is gone", undefined],
    ["the token is not the lease's", leasedItem({ claim_token: "another-token" })],
    ["the lease ran out", leasedItem({ claim_expires_at: new Date(Date.now() - 1_000) })],
  ])("refuses with queue_claim_lost when %s, and opens nothing", async (_why, held) => {
    const { repository, spy } = stubRepository();
    spy.lockQueueItem.mockResolvedValueOnce(held);

    await expect(
      new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
        { ...OPEN, queueItem: LEASE },
        false,
      ),
    ).rejects.toMatchObject({ code: "queue_claim_lost" });
    expect(spy.insertRun).not.toHaveBeenCalled();
    expect(spy.removeQueueItem).not.toHaveBeenCalled();
  });

  it.each([
    ["workspace", { organization_id: "another-workspace" }],
    ["repository", { github_repo_id: "5eed0003-0000-4000-8000-000000000099" }],
    ["issue", { issue_number: 483 }],
    ["workflow", { workflow_tag: "docs-loop" }],
    ["workflow version", { workflow_version: 13 }],
  ] as const)(
    "refuses an item for another %s with queue_item_mismatch, and opens nothing",
    async (field, change) => {
      const { repository, spy } = stubRepository();
      spy.lockQueueItem.mockResolvedValueOnce(leasedItem(change));

      await expect(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
          { ...OPEN, queueItem: LEASE },
          false,
        ),
      ).rejects.toMatchObject({ code: "queue_item_mismatch", details: { field } });
      expect(spy.insertRun).not.toHaveBeenCalled();
    },
  );

  it("takes an item queued without a pinned version under whatever version the run pins", async () => {
    const { repository, spy } = stubRepository();
    spy.lockQueueItem.mockResolvedValueOnce(leasedItem({ workflow_version: null }));

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
      { ...OPEN, queueItem: LEASE },
      false,
    );

    expect(spy.removeQueueItem).toHaveBeenCalled();
  });
});

/** FQ.1 (#2114): a run whose subject is an existing pull request. */
describe("opening a run on a pull request (#2114)", () => {
  const PULL_REQUEST: PullRequestResolution = {
    id: "5eed007c-0000-4000-8000-000000000514",
    organizationId: WORKSPACE,
    number: 514,
    title: "can: fix flaky telemetry frame order under ISR load",
    headBranch: "feature/watchdog",
    state: "open",
  };
  const { ticket: _ticket, ...WITHOUT_TICKET } = OPEN;
  const OPEN_ON_PR = {
    ...WITHOUT_TICKET,
    pullRequest: { source: SOURCE, number: 514 },
    queueItem: LEASE,
  };
  const PR_ITEM = {
    issue_number: 514,
    subject_type: "pull_request" as const,
    pull_request_id: PULL_REQUEST.id,
  };

  /** A repository holding the pull request and its leased queue item. */
  function rig(pullRequest: PullRequestResolution | undefined = PULL_REQUEST) {
    const stub = stubRepository();
    stub.spy.pullRequestByNumber.mockResolvedValue(pullRequest);
    stub.spy.lockQueueItem.mockResolvedValue(leasedItem(PR_ITEM));

    return {
      ...stub,
      service: new IngestService(stub.repository, stubGuardrails(), ACTIVE_STATES),
    };
  }

  it("resolves the workspace, number and title from the mirror row, and reads no ticket", async () => {
    const { service, spy } = rig();

    await service.openRun(OPEN_ON_PR, false);

    expect(spy.pullRequestByNumber.mock.calls[0].slice(1)).toEqual([SOURCE, 514]);
    expect(spy.ticketsByKey).not.toHaveBeenCalled();
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({
      organization_id: WORKSPACE,
      issue_number: 514,
      issue_title: PULL_REQUEST.title,
      subject_type: "pull_request",
      pull_request_id: PULL_REQUEST.id,
    });
  });

  it("opens the run on the pull request's head branch, never on a branch the caller named", async () => {
    const { service, spy } = rig();

    await service.openRun({ ...OPEN_ON_PR, branchName: "main" }, false);

    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ branch_name: "feature/watchdog" });
  });

  it("does not record the run as a loop that opened a pull request", async () => {
    const { service, spy } = rig();

    await service.openRun(OPEN_ON_PR, false);

    expect(spy.insertRun.mock.calls[0][1]).not.toHaveProperty("pr_number");
  });

  it("asks no playbook: a playbook launches issues", async () => {
    const { service, spy } = rig();

    await service.openRun(OPEN_ON_PR, false);

    expect(spy.queuedPlaybook).not.toHaveBeenCalled();
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ playbook_id: null });
  });

  it("consumes the queue item it was confirmed on", async () => {
    const { service, spy } = rig();

    await service.openRun(OPEN_ON_PR, false);

    expect(spy.removeQueueItem).toHaveBeenCalledTimes(1);
  });

  it("leaves an issue run exactly as it was: a ticket, its own branch, an issue subject", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
      { ...OPEN, branchName: "ouro/run-custom" },
      false,
    );

    expect(spy.pullRequestByNumber).not.toHaveBeenCalled();
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({
      issue_number: 482,
      branch_name: "ouro/run-custom",
      subject_type: "issue",
      pull_request_id: null,
    });
  });

  it.each([
    [
      "both a ticket and a pull request",
      { ...OPEN, pullRequest: OPEN_ON_PR.pullRequest, queueItem: LEASE },
    ],
    [
      "a pull request without its queue item",
      { ...WITHOUT_TICKET, pullRequest: OPEN_ON_PR.pullRequest },
    ],
    ["neither", WITHOUT_TICKET],
  ])("refuses a body naming %s with run_subject_ambiguous", async (_what, body) => {
    const { service, spy } = rig();

    await expect(service.openRun(body, false)).rejects.toMatchObject({
      code: "run_subject_ambiguous",
    });
    expect(spy.insertRun).not.toHaveBeenCalled();
  });

  it("refuses a pull request the mirror does not hold", async () => {
    const stub = stubRepository();
    const service = new IngestService(stub.repository, stubGuardrails(), ACTIVE_STATES);

    await expect(service.openRun(OPEN_ON_PR, false)).rejects.toMatchObject({
      code: "pull_request_not_found",
      details: { source: SOURCE, number: 514 },
    });
    expect(stub.spy.insertRun).not.toHaveBeenCalled();
  });

  it.each(["merged", "closed"] as const)(
    "refuses a pull request that has %s since it was queued, and opens nothing",
    async (state) => {
      const { service, spy } = rig({ ...PULL_REQUEST, state });

      await expect(service.openRun(OPEN_ON_PR, false)).rejects.toMatchObject({
        code: "pull_request_not_open",
        details: { number: 514, state },
      });
      expect(spy.insertRun).not.toHaveBeenCalled();
      expect(spy.removeQueueItem).not.toHaveBeenCalled();
    },
  );

  it("refuses an issue's queue item of the same number with queue_item_mismatch", async () => {
    const { service, spy } = rig();
    spy.lockQueueItem.mockResolvedValue(leasedItem({ issue_number: 514 }));

    await expect(service.openRun(OPEN_ON_PR, false)).rejects.toMatchObject({
      code: "queue_item_mismatch",
      details: { field: "subject" },
    });
    expect(spy.insertRun).not.toHaveBeenCalled();
  });
});

describe("opening a run", () => {
  it("resolves the workspace from the ticket and never from the body", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN, false);

    // The workspace the run is written with is the ticket's, and the request never named one.
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ organization_id: WORKSPACE });
    expect(JSON.stringify(OPEN)).not.toContain(WORKSPACE);
  });

  it("publishes run.opened for the run it inserted, on the same transaction (#487)", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN, false);

    expect(spy.publishOpened).toHaveBeenCalledTimes(1);
    expect(spy.publishOpened.mock.calls[0][0]).toBe(spy.insertRun.mock.calls[0][0]);
    expect(spy.publishOpened.mock.calls[0][1]).toEqual(run());
  });

  it("takes simulated from the principal, not from anything the caller sent", async () => {
    const { repository, spy } = stubRepository();
    const service = new IngestService(repository, stubGuardrails(), ACTIVE_STATES);

    await service.openRun(OPEN, true);
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ simulated: true, origin: "simulated" });

    await service.openRun({ ...OPEN, idempotencyKey: "second" }, false);
    expect(spy.insertRun.mock.calls[1][1]).toMatchObject({ simulated: false, origin: "live" });
  });

  it("snapshots the pin's first stage and its node count onto V008's columns", async () => {
    // The honest values at the moment a run opens: the first stage of the pinned document,
    // none of them entered, and as many as the document draws.
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN, false);

    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({
      stage_label: "Issue queued",
      stage_index: 0,
      stage_total: 2,
      workflow_version_pin: 14,
    });
  });

  it("inherits the playbook of the queued row it claims, under that row's pin (#415)", async () => {
    const { repository, spy } = stubRepository();
    spy.queuedPlaybook.mockResolvedValueOnce("5eed0046-0000-4000-8000-000000000001");

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN, false);

    expect(spy.queuedPlaybook.mock.calls[0][1]).toMatchObject({
      organizationId: WORKSPACE,
      workflowVersion: 14,
    });
    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({
      playbook_id: "5eed0046-0000-4000-8000-000000000001",
    });
  });

  it("opens an ordinary run with no playbook when no queued row names one", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN, false);

    expect(spy.insertRun.mock.calls[0][1]).toMatchObject({ playbook_id: null });
  });

  it("refuses a ticket that is not mirrored", async () => {
    const { repository, spy } = stubRepository();
    spy.ticketsByKey.mockResolvedValueOnce([]);

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.ticketNotFound);
  });

  it("refuses a key that names two tickets rather than picking one", async () => {
    const { repository, spy } = stubRepository();
    spy.ticketsByKey.mockResolvedValueOnce([
      { organizationId: WORKSPACE, externalId: "482", title: "a" },
      { organizationId: WORKSPACE, externalId: "483", title: "b" },
    ]);

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.ticketAmbiguous);
  });

  it("names the V008/V030 disagreement rather than inventing a number", async () => {
    // `runs.issue_number` is an integer and a ticket's identity is text. Hashing one would
    // produce a number the console renders and no tracker recognises.
    const { repository, spy } = stubRepository();
    spy.ticketsByKey.mockResolvedValueOnce([
      { organizationId: WORKSPACE, externalId: "PROJ-142", title: "a" },
    ]);

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.ticketNotNumbered);
  });

  it("refuses a repository belonging to another workspace", async () => {
    const { repository, spy } = stubRepository();
    spy.repositoryBelongsTo.mockResolvedValueOnce(false);

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.repositoryNotFound);
  });

  it("refuses a pin nobody published, and one nothing can read", async () => {
    const missing = stubRepository();
    missing.spy.pinnedDefinition.mockResolvedValueOnce(undefined);
    expect(
      await codeOf(
        new IngestService(missing.repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.workflowPinNotFound);

    const unreadable = stubRepository();
    unreadable.spy.pinnedDefinition.mockResolvedValueOnce({ definition: { nodes: 3 } });
    expect(
      await codeOf(
        new IngestService(unreadable.repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.workflowPinUnreadable);
  });
});

describe("replaying a key", () => {
  it("returns the stored answer and does no work at all", async () => {
    // *Duplicate keys are no-ops returning the original result, not errors.* An executor
    // retries because it did not hear the answer; telling it "you already sent that" without
    // telling it what it was told leaves it where it was.
    const { repository, spy } = stubRepository();
    const stored = { id: RUN, loopSeq: 1847 };
    spy.findReceipt.mockResolvedValueOnce({
      request_digest: requestDigest(OPEN),
      response: stored,
    });

    const answer = await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
      OPEN,
      false,
    );

    expect(answer).toEqual(stored);
    expect(spy.insertRun).not.toHaveBeenCalled();
    expect(spy.insertReceipt).not.toHaveBeenCalled();
    // A replay opened nothing, so it publishes nothing (#487).
    expect(spy.publishOpened).not.toHaveBeenCalled();
  });

  it("refuses a key presented with a different body", async () => {
    // The failure a stored response introduces: the caller would otherwise be told its report
    // landed, and it would not have.
    const { repository, spy } = stubRepository();
    spy.findReceipt.mockResolvedValueOnce({
      request_digest: requestDigest({ ...OPEN, model: "something-else" }),
      response: {},
    });

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
          OPEN as never,
          false,
        ),
      ),
    ).toBe(INGEST_ERRORS.idempotencyKeyReused);
  });

  it("answers a concurrent first delivery with the winner's receipt", async () => {
    // Two deliveries of one key can both pass the replay check and race to insert. The loser
    // is a replay that arrived a moment too early, so it is answered as one rather than as a
    // `500` — which is the one answer an executor cannot act on.
    const { repository, spy } = stubRepository();
    const stored = { id: RUN, loopSeq: 1847 };
    spy.insertReceipt.mockRejectedValueOnce(
      Object.assign(new Error("duplicate key"), {
        code: "23505",
        constraint: RECEIPT_KEY_CONSTRAINT,
      }),
    );
    spy.findReceipt
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ request_digest: requestDigest(OPEN), response: stored });

    expect(
      await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(
        OPEN as never,
        false,
      ),
    ).toEqual(stored);
  });

  it("rethrows a constraint that is not the receipt key", async () => {
    const { repository, spy } = stubRepository();
    spy.insertReceipt.mockRejectedValueOnce(
      Object.assign(new Error("nope"), { code: "23503", constraint: "runs_repo_in_organization" }),
    );

    await expect(
      new IngestService(repository, stubGuardrails(), ACTIVE_STATES).openRun(OPEN as never, false),
    ).rejects.toThrow("nope");
  });

  it("records a receipt for every operation, in the same transaction", async () => {
    const { repository, spy, written } = stubRepository();
    const service = new IngestService(repository, stubGuardrails(), ACTIVE_STATES);

    await service.openRun(OPEN, false);
    await service.transitionStage(RUN, {
      idempotencyKey: "a",
      stageKey: "implement",
      status: "active",
    } as never);
    await service.appendEvents(RUN, {
      idempotencyKey: "b",
      events: [{ hint: 21, actor: "system", body: "x" }],
    } as never);
    await service.reportFiles(RUN, { idempotencyKey: "c", files: [] });
    await service.reportCommits(RUN, {
      idempotencyKey: "d",
      commits: [{ sha: "a41c9e2", message: "m", committedAt: "2026-09-22T14:30:12.000Z" }],
    });
    await service.reportResources(RUN, { idempotencyKey: "e" });

    expect(written.receipts).toHaveLength(6);
    expect(written.receipts.map((receipt) => (receipt as { operation: string }).operation)).toEqual(
      [
        "run.create",
        "run.stage_transition",
        "run.events",
        "run.files",
        "run.commits",
        "run.resources",
      ],
    );
    expect(spy.insertReceipt.mock.calls.every((call) => call[1].run_id === RUN)).toBe(true);
  });
});

describe("a stage transition", () => {
  /** A transition body with the defaults these tests perturb. */
  const MOVE = { idempotencyKey: "k", stageKey: "implement", status: "active" };

  it("refuses a stage the pinned document does not name", async () => {
    const { repository } = stubRepository();

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
          ...MOVE,
          stageKey: "deploy",
        } as never),
      ),
    ).toBe(INGEST_ERRORS.stageNotInPin);
  });

  it("refuses a move the state machine forbids, with the four values that locate it", async () => {
    const { repository, spy } = stubRepository();
    spy.stageState.mockResolvedValueOnce({ attempt: 1, status: "pending" });
    spy.stageAttempt.mockResolvedValueOnce({ status: "pending", started_at: null });

    try {
      await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
        ...MOVE,
        status: "succeeded",
      } as never);
      throw new Error("expected a refusal");
    } catch (error) {
      expect((error as DomainError).envelope()).toMatchObject({
        code: INGEST_ERRORS.stageTransitionInvalid,
        details: { stageKey: "implement", attempt: 1, from: "pending", to: "succeeded" },
      });
    }
  });

  it("refuses an attempt past the pinned limit", async () => {
    // `attempt 4/3` would be a stepper saying something untrue about the document it is
    // running.
    const { repository } = stubRepository();

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
          ...MOVE,
          attempt: 4,
        } as never),
      ),
    ).toBe(INGEST_ERRORS.attemptLimitExceeded);
  });

  it("does not refuse an attempt on a stage the pin gives no limit", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
      ...MOVE,
      stageKey: "queued",
    } as never);

    expect(spy.insertStage.mock.calls[0][1]).toMatchObject({
      stage_key: "queued",
      max_attempts: null,
      token_budget: null,
    });
  });

  it("refuses a loop return reported on a first attempt", async () => {
    // The note opens *"attempt N−1"* and there is no attempt 0 for a gate to have failed.
    const { repository } = stubRepository();

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
          ...MOVE,
          returnedFrom: { stageKey: "queued", kind: "gate", reason: "failed_tests" },
        } as never),
      ),
    ).toBe(INGEST_ERRORS.stageReturnNotARetry);
  });

  it("writes the pin's label, position and limits onto the row", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(
      RUN,
      MOVE as never,
    );

    expect(spy.insertStage.mock.calls[0][1]).toMatchObject({
      stage_label: "Code the change",
      position: 2,
      max_attempts: 3,
      token_budget: 400_000,
      attempt: 1,
      status: "active",
    });
  });

  it("sets the clock the status implies, and no other", async () => {
    const { repository, spy } = stubRepository();
    const at = "2026-09-22T14:30:00.000Z";

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
      ...MOVE,
      status: "pending",
      at,
    } as never);
    expect(spy.insertStage.mock.calls[0][1]).toMatchObject({
      started_at: null,
      finished_at: null,
    });

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
      ...MOVE,
      status: "active",
      at,
    } as never);
    expect(spy.insertStage.mock.calls[1][1]).toMatchObject({
      started_at: new Date(at),
      finished_at: null,
    });
  });

  it("records which copy of its skill a skill-mode stage runs (#2118)", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
      ...MOVE,
      skill: {
        slug: "implement",
        source: "repository",
        path: ".claude/skills/implement/SKILL.md",
        blob: "0123456789abcdef0123456789abcdef01234567",
        version: 9,
      },
    } as never);

    expect(spy.insertStage.mock.calls[0][1]).toMatchObject({
      skill_slug: "implement",
      skill_source: "repository",
      skill_path: ".claude/skills/implement/SKILL.md",
      skill_blob: "0123456789abcdef0123456789abcdef01234567",
      // A repository copy has no registry version, whatever the request said.
      skill_version: null,
    });
  });

  it("writes no skill provenance for a stage that reports none", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(
      RUN,
      MOVE as never,
    );

    expect(spy.insertStage.mock.calls[0][1]).toMatchObject({
      skill_slug: null,
      skill_source: null,
      skill_path: null,
      skill_blob: null,
      skill_version: null,
    });
  });

  it("records a registry copy on an attempt that already has a row", async () => {
    const { repository, spy } = stubRepository();
    spy.stageState.mockResolvedValueOnce({ attempt: 1, status: "pending" });
    spy.stageAttempt.mockResolvedValueOnce({ status: "pending", started_at: null });

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
      ...MOVE,
      at: "2026-09-22T14:40:00.000Z",
      skill: { slug: "code-review", source: "registry", version: 2, path: "ignored" },
    } as never);

    expect(spy.updateStage.mock.calls[0][4]).toEqual({
      status: "active",
      started_at: new Date("2026-09-22T14:40:00.000Z"),
      skill_slug: "code-review",
      skill_source: "registry",
      skill_path: null,
      skill_blob: null,
      skill_version: 2,
    });
  });

  it("does not move a start that has already happened", async () => {
    // A clock is set once, so `pending → active → succeeded` records when the attempt began
    // rather than when it ended — and `run_stages_finished_after_started` stays satisfiable.
    const { repository, spy } = stubRepository();
    const began = new Date("2026-09-22T14:30:00.000Z");
    spy.stageState.mockResolvedValueOnce({ attempt: 1, status: "active" });
    spy.stageAttempt.mockResolvedValueOnce({ status: "active", started_at: began });

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).transitionStage(RUN, {
      ...MOVE,
      status: "succeeded",
      at: "2026-09-22T14:40:00.000Z",
    } as never);

    expect(spy.updateStage.mock.calls[0][4]).toEqual({
      status: "succeeded",
      finished_at: new Date("2026-09-22T14:40:00.000Z"),
    });
  });

  it("returns the note the database composed, and composes none itself", async () => {
    const { repository, spy } = stubRepository();
    spy.stageState.mockResolvedValueOnce({ attempt: 1, status: "failed" });
    spy.insertStage.mockResolvedValueOnce(
      stage({
        attempt: 2,
        returned_from_stage_key: "queued",
        returned_from_kind: "gate",
        return_reason: "failed_tests",
        note: "attempt 1 failed tests — loop returned from gate ↺",
      }),
    );

    const answer = await new IngestService(
      repository,
      stubGuardrails(),
      ACTIVE_STATES,
    ).transitionStage(RUN, {
      ...MOVE,
      attempt: 2,
      returnedFrom: { stageKey: "queued", kind: "gate", reason: "failed_tests" },
    } as never);

    expect(answer.note).toBe("attempt 1 failed tests — loop returned from gate ↺");
    expect(answer.returnedFrom).toEqual({
      stageKey: "queued",
      kind: "gate",
      reason: "failed_tests",
    });
  });
});

describe("appending to the transcript", () => {
  it("refuses a batch that does not continue the accepted order", async () => {
    // The run stands at hint 20; a batch opening at 20 overtook one already accepted.
    const { repository } = stubRepository();

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).appendEvents(RUN, {
          idempotencyKey: "k",
          events: [{ hint: 20, actor: "system", body: "x" }],
        } as never),
      ),
    ).toBe(INGEST_ERRORS.eventsOutOfOrder);
  });

  it("refuses a batch whose own hints do not increase", async () => {
    // A different bug from the one above: this executor's numbering is broken rather than its
    // deliveries having raced.
    const { repository } = stubRepository();

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).appendEvents(RUN, {
          idempotencyKey: "k",
          events: [
            { hint: 21, actor: "system", body: "a" },
            { hint: 21, actor: "system", body: "b" },
          ],
        } as never),
      ),
    ).toBe(INGEST_ERRORS.eventsOutOfOrder);
  });

  it("writes nothing when the order is refused", async () => {
    const { repository, written } = stubRepository();

    await codeOf(
      new IngestService(repository, stubGuardrails(), ACTIVE_STATES).appendEvents(RUN, {
        idempotencyKey: "k",
        events: [{ hint: 1, actor: "system", body: "x" }],
      } as never),
    );

    expect(written.events).toBe(0);
  });

  it("reports the store's sequence numbers, not the caller's hints", async () => {
    const { repository } = stubRepository();

    const answer = await new IngestService(
      repository,
      stubGuardrails(),
      ACTIVE_STATES,
    ).appendEvents(RUN, {
      idempotencyKey: "k",
      events: [
        { hint: 21, actor: "system", body: "a" },
        { hint: 22, actor: "system", body: "b" },
      ],
    } as never);

    expect(answer).toEqual({
      submitted: 2,
      stored: 2,
      firstSeq: 8,
      lastSeq: 9,
      hint: 22,
      elided: false,
    });
  });

  it("does not count the cap's elision marker as one of the caller's entries", async () => {
    // The marker is the database's row, not an event. A caller told `stored: 1` for a batch of
    // two, with a range that skips nothing, can tell what happened.
    const { repository, spy } = stubRepository();
    spy.appendEvents.mockResolvedValueOnce([
      { seq: 8, marker: false },
      { seq: 9, marker: true },
    ]);
    spy.eventCounters.mockResolvedValueOnce({ hint: 22, elided: true });

    const answer = await new IngestService(
      repository,
      stubGuardrails(),
      ACTIVE_STATES,
    ).appendEvents(RUN, {
      idempotencyKey: "k",
      events: [
        { hint: 21, actor: "system", body: "a" },
        { hint: 22, actor: "system", body: "b" },
      ],
    } as never);

    expect(answer).toMatchObject({
      submitted: 2,
      stored: 1,
      firstSeq: 8,
      lastSeq: 8,
      elided: true,
    });
  });
});

describe("reporting a change-set", () => {
  it("triggers evaluation, carrying the report's own number", async () => {
    const { repository, spy } = stubRepository();
    const guardrails = stubGuardrails();

    const answer = await new IngestService(repository, guardrails, ACTIVE_STATES).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "a.c", status: "modified", additions: 3 }],
    } as never);

    expect(guardrails.calls).toBe(1);
    expect(answer).toEqual({
      changeSetSeq: 3,
      files: 2,
      additions: 59,
      deletions: 12,
      guardrailChecks: 4,
      guardrailFailures: [],
      guardrailWarnings: [],
      guardrailVerdicts: [],
      needsHuman: false,
    });
    expect(spy.allocateChangeSetSeq).toHaveBeenCalled();
  });

  it("hands the evaluator the change-set with its hunks, and the store paths and counts only", async () => {
    // The hunks are what the secrets check scans, and they go no further than the evaluator:
    // `replaceFiles` is given the four columns `run_files` has, and nothing a diff line could
    // ride in on.
    const { repository, spy } = stubRepository();
    const guardrails = stubGuardrails();
    const hunks = [{ newStart: 10, lines: [{ kind: "add", text: "int x = 1;" }] }];

    await new IngestService(repository, guardrails, ACTIVE_STATES).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [
        { path: "a.c", status: "modified", additions: 1, hunks },
        { path: "b.c", status: "added", additions: 2 },
      ],
    } as never);

    expect(guardrails.requests[0]).toEqual({
      runId: RUN,
      changeSetSeq: 3,
      files: 2,
      changeSet: [{ path: "a.c", hunks }, { path: "b.c" }],
    });
    expect(spy.replaceFiles.mock.calls[0][2]).toEqual([
      { path: "a.c", status: "modified", additions: 1, deletions: 0 },
      { path: "b.c", status: "added", additions: 2, deletions: 0 },
    ]);
  });

  it("flags the run for a person when a check fails, and names the check", async () => {
    // A failure under the default `block` mode asks for a person; the executor halts the stage.
    const { repository } = stubRepository();

    const answer = await new IngestService(
      repository,
      stubGuardrails(["secrets", "ci_config"]),
      ACTIVE_STATES,
    ).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "a.c", status: "modified", additions: 3 }],
    } as never);

    expect(answer.guardrailFailures).toEqual(["secrets", "ci_config"]);
    expect(answer.guardrailWarnings).toEqual([]);
    expect(answer.guardrailVerdicts).toEqual([
      { check: "secrets", mode: "block", evidence: { detail: "secrets failed." } },
      { check: "ci_config", mode: "block", evidence: { detail: "ci_config failed." } },
    ]);
    expect(answer.needsHuman).toBe(true);
  });

  it("does not ask for a person when every failure is warn-mode, and reports them as warnings (#315)", async () => {
    const { repository } = stubRepository();

    const answer = await new IngestService(
      repository,
      stubGuardrails(["secrets"], { secrets: "warn" }),
      ACTIVE_STATES,
    ).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "a.c", status: "modified", additions: 3 }],
    } as never);

    expect(answer.guardrailFailures).toEqual(["secrets"]);
    expect(answer.guardrailWarnings).toEqual(["secrets"]);
    expect(answer.guardrailVerdicts).toEqual([
      { check: "secrets", mode: "warn", evidence: { detail: "secrets failed." } },
    ]);
    expect(answer.needsHuman).toBe(false);
  });

  it("asks for a person when one block failure stands beside a warning (#315)", async () => {
    const { repository } = stubRepository();

    const answer = await new IngestService(
      repository,
      stubGuardrails(["allowed_paths", "secrets"], { secrets: "warn" }),
      ACTIVE_STATES,
    ).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "a.c", status: "modified", additions: 3 }],
    } as never);

    expect(answer.guardrailFailures).toEqual(["allowed_paths", "secrets"]);
    expect(answer.guardrailWarnings).toEqual(["secrets"]);
    expect(answer.guardrailVerdicts.map((failure) => failure.mode)).toEqual(["block", "warn"]);
    expect(answer.needsHuman).toBe(true);
  });

  it("triggers none for a run with no file changes, and allocates no number", async () => {
    // The acceptance criterion's other half. A report naming no files is not a change-set, so
    // there is nothing to number and nothing to judge.
    const { repository, spy } = stubRepository();
    const guardrails = stubGuardrails();

    const answer = await new IngestService(repository, guardrails, ACTIVE_STATES).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [],
    });

    expect(guardrails.calls).toBe(0);
    expect(answer.guardrailChecks).toBe(0);
    expect(answer.guardrailFailures).toEqual([]);
    expect(answer.guardrailWarnings).toEqual([]);
    expect(answer.guardrailVerdicts).toEqual([]);
    expect(answer.needsHuman).toBe(false);
    expect(answer.changeSetSeq).toBe(2);
    expect(spy.allocateChangeSetSeq).not.toHaveBeenCalled();
  });

  it("tells the gate engine the run was judged, once the report has committed", async () => {
    const { repository } = stubRepository();
    const gates = { notify: jest.fn().mockResolvedValue(undefined) };
    const service = new IngestService(repository, stubGuardrails(), ACTIVE_STATES, gates);

    await service.reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "a.c", status: "modified", additions: 3 }],
    } as never);
    await service.reportFiles(RUN, { idempotencyKey: "k2", files: [] });

    // The empty report judged nothing, so it moves no gate.
    expect(gates.notify).toHaveBeenCalledTimes(1);
    expect(gates.notify).toHaveBeenCalledWith(WORKSPACE, {
      kind: "guardrail_evaluated",
      runId: RUN,
    });
  });

  it("asks for an allow-once card after an allowed_paths refusal commits, and only then (#461)", async () => {
    const { repository } = stubRepository();
    const protectedPaths = { verdictFailed: jest.fn().mockResolvedValue(undefined) };
    const report = {
      idempotencyKey: "k",
      files: [{ path: "boot/rollback_flag.c", status: "modified", additions: 1 }],
    } as never;

    await new IngestService(
      repository,
      stubGuardrails(["allowed_paths"]),
      ACTIVE_STATES,
      undefined,
      protectedPaths as never,
    ).reportFiles(RUN, report);
    await new IngestService(
      repository,
      stubGuardrails(["secrets"]),
      ACTIVE_STATES,
      undefined,
      protectedPaths as never,
    ).reportFiles(RUN, { ...(report as object), idempotencyKey: "k2" } as never);

    expect(protectedPaths.verdictFailed).toHaveBeenCalledTimes(1);
    expect(protectedPaths.verdictFailed).toHaveBeenCalledWith(RUN);
  });

  it("files no allow-once card for a warn-mode allowed_paths failure — the run did not stop (#315)", async () => {
    const { repository } = stubRepository();
    const protectedPaths = { verdictFailed: jest.fn().mockResolvedValue(undefined) };

    await new IngestService(
      repository,
      stubGuardrails(["allowed_paths"], { allowed_paths: "warn" }),
      ACTIVE_STATES,
      undefined,
      protectedPaths as never,
    ).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "boot/rollback_flag.c", status: "modified", additions: 1 }],
    } as never);

    expect(protectedPaths.verdictFailed).not.toHaveBeenCalled();
  });

  it("still replaces the stored change-set when the report is empty", async () => {
    // A run that reverted everything it did has an empty change-set, not a stale one.
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [],
    });

    expect(spy.replaceFiles).toHaveBeenCalledWith({}, RUN, []);
  });

  it("defaults a file's counts to zero rather than leaving them absent", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).reportFiles(RUN, {
      idempotencyKey: "k",
      files: [{ path: "gone.c", status: "deleted" }],
    } as never);

    expect(spy.replaceFiles.mock.calls[0][2]).toEqual([
      { path: "gone.c", status: "deleted", additions: 0, deletions: 0 },
    ]);
  });
});

describe("reporting commits", () => {
  it("numbers only the commits that are new, so the sequence stays dense", async () => {
    const { repository, spy } = stubRepository();
    spy.knownCommitShas.mockResolvedValueOnce(new Set(["a41c9e2"]));

    const answer = await new IngestService(
      repository,
      stubGuardrails(),
      ACTIVE_STATES,
    ).reportCommits(RUN, {
      idempotencyKey: "k",
      commits: [
        { sha: "a41c9e2", message: "m", committedAt: "2026-09-22T14:30:12.000Z" },
        { sha: "7f03b8d", message: "n", committedAt: "2026-09-22T14:34:47.000Z" },
      ],
    });

    expect(spy.appendCommits.mock.calls[0][2]).toEqual([
      expect.objectContaining({ sha: "7f03b8d", seq: 2 }),
    ]);
    expect(answer).toEqual({ submitted: 2, appended: 1, duplicates: 1, lastSeq: 2 });
  });

  it("numbers a sha repeated inside one batch only once", async () => {
    // `run_commits_run_seq_key` would refuse the second copy's *number* rather than the copy,
    // and a number handed to a row that is never written is a gap in the card's ordering.
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).reportCommits(RUN, {
      idempotencyKey: "k",
      commits: [
        { sha: "7f03b8d", message: "n", committedAt: "2026-09-22T14:34:47.000Z" },
        { sha: "7f03b8d", message: "n", committedAt: "2026-09-22T14:34:47.000Z" },
      ],
    });

    expect(spy.appendCommits.mock.calls[0][2]).toHaveLength(1);
  });
});

describe("reporting resources", () => {
  it("attributes spend to the run's own workspace", async () => {
    const { repository, spy } = stubRepository();

    await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).reportResources(RUN, {
      idempotencyKey: "k",
      spend: { provider: "anthropic", model: "claude-fable-5", tokensIn: 10, tokensOut: 2 },
    });

    expect(spy.insertTokenUsage.mock.calls[0][1]).toMatchObject({
      organization_id: WORKSPACE,
      run_id: RUN,
      cost_cents: null,
    });
  });

  it("takes a reservation, releases one on null, and says nothing when absent", async () => {
    const { repository, spy } = stubRepository();
    const service = new IngestService(repository, stubGuardrails(), ACTIVE_STATES);

    await service.reportResources(RUN, {
      idempotencyKey: "a",
      reservedBuildJob: "job",
    });
    expect(spy.setReservation).toHaveBeenLastCalledWith({}, RUN, "job");

    await service.reportResources(RUN, { idempotencyKey: "b", reservedBuildJob: null });
    expect(spy.setReservation).toHaveBeenLastCalledWith({}, RUN, null);

    await service.reportResources(RUN, { idempotencyKey: "c" });
    expect(spy.setReservation).toHaveBeenCalledTimes(2);
  });

  it("refuses a build job of another workspace", async () => {
    const { repository, spy } = stubRepository();
    spy.buildJobBelongsTo.mockResolvedValueOnce(false);

    expect(
      await codeOf(
        new IngestService(repository, stubGuardrails(), ACTIVE_STATES).reportResources(RUN, {
          idempotencyKey: "k",
          reservedBuildJob: "job",
        }),
      ),
    ).toBe(INGEST_ERRORS.buildJobNotFound);
  });

  it("answers with the run's totals, not with the delta it was sent", async () => {
    const { repository } = stubRepository();

    expect(
      await new IngestService(repository, stubGuardrails(), ACTIVE_STATES).reportResources(RUN, {
        idempotencyKey: "k",
        spend: { provider: "anthropic", model: "m", tokensIn: 10, tokensOut: 2 },
      }),
    ).toEqual({
      tokensIn: 164_000,
      tokensOut: 48_000,
      costCents: "114.0000",
      unpricedEvents: 0,
      reservedBuildJobId: null,
    });
  });
});

describe("a run that is not there", () => {
  it.each([
    [
      "a stage transition",
      (service: IngestService) =>
        service.transitionStage(RUN, {
          idempotencyKey: "k",
          stageKey: "implement",
          status: "active",
        } as never),
    ],
    [
      "an event batch",
      (service: IngestService) =>
        service.appendEvents(RUN, {
          idempotencyKey: "k",
          events: [{ hint: 21, actor: "system", body: "x" }],
        } as never),
    ],
    [
      "a change-set report",
      (service: IngestService) => service.reportFiles(RUN, { idempotencyKey: "k", files: [] }),
    ],
    [
      "a commit report",
      (service: IngestService) =>
        service.reportCommits(RUN, {
          idempotencyKey: "k",
          commits: [{ sha: "a41c9e2", message: "m", committedAt: "2026-09-22T14:30:12.000Z" }],
        }),
    ],
    [
      "a resource report",
      (service: IngestService) => service.reportResources(RUN, { idempotencyKey: "k" }),
    ],
  ])("refuses %s with run_not_found", async (_name, call) => {
    const { repository, spy } = stubRepository();
    spy.lockRun.mockResolvedValueOnce(undefined);

    expect(await codeOf(call(new IngestService(repository, stubGuardrails(), ACTIVE_STATES)))).toBe(
      INGEST_ERRORS.runNotFound,
    );
  });
});

describe("the execution epoch's fence (#160)", () => {
  const WRITES: [string, (service: IngestService, epoch?: number) => Promise<unknown>][] = [
    [
      "a stage transition",
      (service, epoch) =>
        service.transitionStage(RUN, {
          idempotencyKey: "k",
          stageKey: "implement",
          status: "active",
          epoch,
        } as never),
    ],
    [
      "an event batch",
      (service, epoch) =>
        service.appendEvents(RUN, {
          idempotencyKey: "k",
          events: [{ hint: 21, actor: "system", body: "x" }],
          epoch,
        } as never),
    ],
    [
      "a change-set report",
      (service, epoch) => service.reportFiles(RUN, { idempotencyKey: "k", files: [], epoch }),
    ],
    [
      "a commit report",
      (service, epoch) =>
        service.reportCommits(RUN, {
          idempotencyKey: "k",
          commits: [{ sha: "a41c9e2", message: "m", committedAt: "2026-09-22T14:30:12.000Z" }],
          epoch,
        }),
    ],
    [
      "a resource report",
      (service, epoch) => service.reportResources(RUN, { idempotencyKey: "k", epoch }),
    ],
  ];

  it.each(WRITES)("refuses %s under a superseded epoch, before the replay", async (_name, call) => {
    const { repository, spy } = stubRepository();
    spy.lockRun.mockResolvedValueOnce(run({ exec_epoch: 3 }));

    expect(
      await codeOf(call(new IngestService(repository, stubGuardrails(), ACTIVE_STATES), 2)),
    ).toBe(INGEST_ERRORS.fenced);
    expect(spy.findReceipt).not.toHaveBeenCalled();
  });

  it.each(WRITES)("lets %s through under the run's epoch, or with none", async (_name, call) => {
    for (const epoch of [3, undefined]) {
      const { repository, spy } = stubRepository();
      spy.lockRun.mockResolvedValueOnce(run({ exec_epoch: 3 }));

      await call(new IngestService(repository, stubGuardrails(), ACTIVE_STATES), epoch).catch(
        () => undefined,
      );

      expect(spy.findReceipt).toHaveBeenCalled();
    }
  });
});

describe("mapping a stage row", () => {
  it("renders times as ISO strings and an absent return as null", () => {
    // Everything on this surface is stored in a `jsonb` receipt and handed back verbatim on a
    // replay, so a `Date` here would make the first answer and its replay differ in type.
    const answer = stageResource(stage());

    expect(answer.startedAt).toBe("2026-09-22T14:30:00.000Z");
    expect(answer.finishedAt).toBeNull();
    expect(answer.returnedFrom).toBeNull();
  });
});

describe("a workspace that is not active (#489)", () => {
  /** A service whose one workspace stands where the test says. */
  function serviceIn(state: "paused" | "pending_delete", repository: IngestRepository) {
    return new IngestService(repository, stubGuardrails(), statesOf(new Map([[WORKSPACE, state]])));
  }

  it("opens no run while paused — the queue does not advance", async () => {
    const { repository, spy } = stubRepository();

    expect(await codeOf(serviceIn("paused", repository).openRun(OPEN, false))).toBe(
      LIFECYCLE_ERRORS.workspacePaused,
    );
    expect(spy.insertRun).not.toHaveBeenCalled();
  });

  it("opens no run while pending deletion", async () => {
    const { repository, spy } = stubRepository();

    expect(await codeOf(serviceIn("pending_delete", repository).openRun(OPEN, false))).toBe(
      LIFECYCLE_ERRORS.workspacePendingDelete,
    );
    expect(spy.insertRun).not.toHaveBeenCalled();
  });

  it("still answers a replay, which opens nothing new", async () => {
    const { repository, spy } = stubRepository();
    const stored = { id: RUN, loopSeq: 1847 };
    spy.findReceipt.mockResolvedValueOnce({
      request_digest: requestDigest(OPEN),
      response: stored,
    });

    await expect(serviceIn("paused", repository).openRun(OPEN, false)).resolves.toEqual(stored);
  });

  it("starts no stage while paused — the next stage holds", async () => {
    const { repository, spy } = stubRepository();

    expect(
      await codeOf(
        serviceIn("paused", repository).transitionStage(RUN, {
          idempotencyKey: "k",
          stageKey: "implement",
          status: "active",
        } as never),
      ),
    ).toBe(LIFECYCLE_ERRORS.workspacePaused);
    expect(spy.insertStage).not.toHaveBeenCalled();
    expect(spy.updateStage).not.toHaveBeenCalled();
  });

  it("lets the stage in flight finish while paused", async () => {
    const { repository, spy } = stubRepository();
    spy.stageState.mockResolvedValueOnce({ attempt: 1, status: "active" });
    spy.stageAttempt.mockResolvedValueOnce({ status: "active", started_at: new Date() });

    await serviceIn("paused", repository).transitionStage(RUN, {
      idempotencyKey: "k",
      stageKey: "implement",
      status: "succeeded",
    } as never);

    expect(spy.updateStage).toHaveBeenCalledTimes(1);
  });

  it("lets a pending stage be skipped while paused — skipping starts nothing", async () => {
    const { repository, spy } = stubRepository();
    spy.stageState.mockResolvedValueOnce({ attempt: 1, status: "pending" });
    spy.stageAttempt.mockResolvedValueOnce({ status: "pending", started_at: null });

    await serviceIn("paused", repository).transitionStage(RUN, {
      idempotencyKey: "k",
      stageKey: "implement",
      status: "skipped",
    } as never);

    expect(spy.updateStage).toHaveBeenCalledTimes(1);
  });
});

describe("originOf", () => {
  it("makes an engine's run live and a simulator's simulated — never seeded (DJ.1, #1313)", () => {
    expect(originOf(false)).toBe("live");
    expect(originOf(true)).toBe("simulated");
  });
});

describe("withGuardrailModes (#315)", () => {
  it("reads a receipt stored before modes as every failure blocking, with no warnings", () => {
    const legacy = {
      changeSetSeq: 2,
      files: 1,
      additions: 1,
      deletions: 0,
      guardrailChecks: 4,
      guardrailFailures: ["allowed_paths"],
      needsHuman: true,
    } as unknown as ChangeSetResource;

    expect(withGuardrailModes(legacy)).toEqual({
      ...legacy,
      guardrailWarnings: [],
      guardrailVerdicts: [{ check: "allowed_paths", mode: "block" }],
    });
  });

  it("returns a receipt that already carries the fields as it is", () => {
    const current: ChangeSetResource = {
      changeSetSeq: 2,
      files: 1,
      additions: 1,
      deletions: 0,
      guardrailChecks: 4,
      guardrailFailures: ["secrets"],
      guardrailWarnings: ["secrets"],
      guardrailVerdicts: [{ check: "secrets", mode: "warn" }],
      needsHuman: false,
    };

    expect(withGuardrailModes(current)).toEqual(current);
  });
});
