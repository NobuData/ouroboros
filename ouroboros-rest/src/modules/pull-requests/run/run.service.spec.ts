import type { BacklogQueueService } from "../../backlog/queue.service";
import type { QueueItemSummary } from "../../dashboard/resources";
import type { PullRequestState } from "../../db/schema";
import { DomainError } from "../../errors/error.envelope";
import type { WorkflowRegistryService } from "../../workflows/registry.service";
import type { PrSyncService } from "../pr-sync.service";
import { PULL_REQUEST_RUN_ERRORS } from "./run.errors";
import type {
  PullRequestHome,
  PullRequestRunRepository,
  QueueablePullRequest,
  WorkflowTrigger,
} from "./run.repository";
import { PullRequestRunService } from "./run.service";

/**
 * Queueing a workflow on a pull request (FQ.1, #2114): what the request must be before anything
 * is queued, and that the write and its waiting reasons are the queue's own.
 */

const ORG = "acme-robotics-id";
const PR_ID = "5eed007c-0000-4000-8000-000000000514";
const REPO_ID = "9f1c0a5e-0f6d-4a1b-9d5e-2b8f3c7a4e10";
const SOURCE_ID = "5eed0030-0000-4000-8000-000000000001";
const REPOSITORY = "acme-robotics/helios-firmware";

const HOME: PullRequestHome = {
  sourceId: SOURCE_ID,
  githubRepoId: REPO_ID,
  repository: REPOSITORY,
};

const PULL_REQUEST: QueueablePullRequest = {
  id: PR_ID,
  sourceId: SOURCE_ID,
  number: 514,
  title: "can: fix flaky telemetry frame order under ISR load",
  state: "open",
  headRepository: REPOSITORY,
};

/** A published trigger that declares the pull-request subject. */
const ON_PULL_REQUESTS: WorkflowTrigger = {
  status: "active",
  version: 3,
  trigger: { event: "ticket_queued", subject: "pull_request", conditions: {} },
};

const ITEM = {
  id: "7a1c0b90-0000-4000-8000-000000000514",
  issueNumber: 514,
  subject: { type: "pull_request", number: 514, pullRequestId: PR_ID },
  waiting: null,
} as unknown as QueueItemSummary;

interface RigOptions {
  offered?: string[];
  workflow?: WorkflowTrigger | undefined;
  pullRequest?: QueueablePullRequest | undefined;
  homeOfSource?: PullRequestHome | undefined;
  homeOfRepository?: PullRequestHome | undefined;
  item?: QueueItemSummary | undefined;
  sync?: jest.Mock;
}

/** The service over stand-ins. */
function rig(options: RigOptions = {}) {
  const store = {
    workflowTrigger: jest
      .fn()
      .mockResolvedValue("workflow" in options ? options.workflow : ON_PULL_REQUESTS),
    pullRequest: jest
      .fn()
      .mockResolvedValue("pullRequest" in options ? options.pullRequest : PULL_REQUEST),
    homeOfSource: jest
      .fn()
      .mockResolvedValue("homeOfSource" in options ? options.homeOfSource : HOME),
    homeOfRepository: jest
      .fn()
      .mockResolvedValue("homeOfRepository" in options ? options.homeOfRepository : HOME),
  };
  const workflows = {
    offered: jest.fn().mockResolvedValue({
      slugs: options.offered ?? ["standard-fix", "code-review", "fix-code"],
      source: "registry",
    }),
  };
  const sync = {
    sync: options.sync ?? jest.fn().mockResolvedValue({ prId: PR_ID, state: "open" }),
  };
  const queue = {
    queuePullRequest: jest.fn().mockResolvedValue("item" in options ? options.item : ITEM),
  };
  const service = new PullRequestRunService(
    store as unknown as PullRequestRunRepository,
    workflows as unknown as WorkflowRegistryService,
    sync as unknown as PrSyncService,
    queue as unknown as BacklogQueueService,
  );

  return { service, store, workflows, sync, queue };
}

/** The code and status a refusal carries. */
async function refusal(work: Promise<unknown>): Promise<{ code: string; status: number }> {
  try {
    await work;
  } catch (error) {
    if (error instanceof DomainError) {
      return { code: error.envelope().code, status: error.getStatus() };
    }
    throw error;
  }
  throw new Error("expected a refusal");
}

const BY_ID = { pullRequestId: PR_ID, workflow: "code-review" };
const BY_NUMBER = { repositoryId: REPO_ID, number: 514, workflow: "code-review" };

describe("queueing a workflow on a pull request", () => {
  it("queues the pull request named by id, under the workflow's version in force", async () => {
    const { service, sync, queue } = rig();
    const caller = { userId: "user-ken", roles: ["member"] };

    await expect(service.queuePullRequest(ORG, BY_ID, caller)).resolves.toEqual({
      item: ITEM,
      pullRequest: { id: PR_ID, number: 514, fork: false },
    });
    expect(sync.sync).toHaveBeenCalledWith(ORG, SOURCE_ID, 514);
    expect(queue.queuePullRequest).toHaveBeenCalledWith(
      ORG,
      {
        pullRequestId: PR_ID,
        githubRepoId: REPO_ID,
        number: 514,
        title: PULL_REQUEST.title,
        workflow: "code-review",
        workflowVersion: 3,
      },
      caller,
    );
  });

  it("queues a pull request named by number, mirroring it first", async () => {
    const { service, store, sync, queue } = rig();

    await service.queuePullRequest(ORG, BY_NUMBER);

    expect(store.homeOfRepository).toHaveBeenCalledWith(ORG, REPO_ID);
    expect(sync.sync).toHaveBeenCalledWith(ORG, SOURCE_ID, 514);
    // Read back by the id the sync answered — which is how a number never seen before is found.
    expect(store.pullRequest).toHaveBeenCalledWith(ORG, PR_ID);
    expect(queue.queuePullRequest).toHaveBeenCalledTimes(1);
  });

  it("syncs before it judges, so the state it reads is the host's word now", async () => {
    const { service, store, sync } = rig();

    await service.queuePullRequest(ORG, BY_NUMBER);

    expect(sync.sync.mock.invocationCallOrder[0]).toBeLessThan(
      store.pullRequest.mock.invocationCallOrder[0],
    );
  });

  it.each<[string, string | null]>([
    ["a fork", "a-contributor/helios-firmware"],
    ["a repository the host no longer names", null],
  ])("queues a pull request from %s, and says it is read-only", async (_what, headRepository) => {
    const { service, queue } = rig({ pullRequest: { ...PULL_REQUEST, headRepository } });

    const queued = await service.queuePullRequest(ORG, BY_ID);

    expect(queued.pullRequest.fork).toBe(true);
    expect(queue.queuePullRequest).toHaveBeenCalledTimes(1);
  });

  it("answers the queue's own item, waiting reason and all", async () => {
    const waiting = { ...ITEM, waiting: { reason: "needs_confirmation", scope: "item" } };
    const { service } = rig({ item: waiting as unknown as QueueItemSummary });

    await expect(service.queuePullRequest(ORG, BY_ID)).resolves.toMatchObject({
      item: { waiting: { reason: "needs_confirmation", scope: "item" } },
    });
  });

  describe("the pull request", () => {
    it.each<[string, Record<string, unknown>]>([
      ["neither form", { workflow: "code-review" }],
      ["both forms", { ...BY_ID, ...BY_NUMBER }],
      ["a repository without a number", { repositoryId: REPO_ID, workflow: "code-review" }],
      ["a number without a repository", { number: 514, workflow: "code-review" }],
      ["an id and a stray number", { ...BY_ID, number: 514 }],
    ])("refuses a body naming %s, and queues nothing", async (_what, body) => {
      const { service, sync, queue } = rig();

      await expect(refusal(service.queuePullRequest(ORG, body as never))).resolves.toEqual({
        code: PULL_REQUEST_RUN_ERRORS.referenceInvalid,
        status: 422,
      });
      expect(sync.sync).not.toHaveBeenCalled();
      expect(queue.queuePullRequest).not.toHaveBeenCalled();
    });

    it("refuses an id this workspace does not hold", async () => {
      const { service, sync } = rig({ pullRequest: undefined });

      await expect(refusal(service.queuePullRequest(ORG, BY_ID))).resolves.toEqual({
        code: PULL_REQUEST_RUN_ERRORS.notFound,
        status: 404,
      });
      expect(sync.sync).not.toHaveBeenCalled();
    });

    it("refuses a repository that is not connected, by number", async () => {
      const { service, sync } = rig({ homeOfRepository: undefined });

      await expect(refusal(service.queuePullRequest(ORG, BY_NUMBER))).resolves.toEqual({
        code: PULL_REQUEST_RUN_ERRORS.repositoryNotFound,
        status: 404,
      });
      expect(sync.sync).not.toHaveBeenCalled();
    });

    it("refuses a mirrored pull request whose repository is not connected", async () => {
      const { service } = rig({ homeOfSource: undefined });

      await expect(refusal(service.queuePullRequest(ORG, BY_ID))).resolves.toEqual({
        code: PULL_REQUEST_RUN_ERRORS.repositoryNotFound,
        status: 404,
      });
    });

    it("passes on the host's refusal of the sync, and queues nothing", async () => {
      const host = new Error("the host has no pull request #999");
      const { service, queue } = rig({ sync: jest.fn().mockRejectedValue(host) });

      await expect(service.queuePullRequest(ORG, { ...BY_NUMBER, number: 999 })).rejects.toBe(host);
      expect(queue.queuePullRequest).not.toHaveBeenCalled();
    });

    it.each<PullRequestState>(["merged", "closed"])(
      "refuses a pull request that is %s",
      async (state) => {
        const { service, queue } = rig({ pullRequest: { ...PULL_REQUEST, state } });

        await expect(refusal(service.queuePullRequest(ORG, BY_ID))).resolves.toEqual({
          code: PULL_REQUEST_RUN_ERRORS.notOpen,
          status: 409,
        });
        expect(queue.queuePullRequest).not.toHaveBeenCalled();
      },
    );

    it.each<PullRequestState>(["open", "verifying", "blocked", "armed"])(
      "queues a pull request that is %s",
      async (state) => {
        const { service, queue } = rig({ pullRequest: { ...PULL_REQUEST, state } });

        await service.queuePullRequest(ORG, BY_ID);

        expect(queue.queuePullRequest).toHaveBeenCalledTimes(1);
      },
    );

    it("refuses one the queue already holds", async () => {
      const { service } = rig({ item: undefined });

      await expect(refusal(service.queuePullRequest(ORG, BY_ID))).resolves.toEqual({
        code: PULL_REQUEST_RUN_ERRORS.alreadyQueued,
        status: 409,
      });
    });
  });

  describe("the workflow", () => {
    it("refuses one the workspace does not offer, before reading the pull request", async () => {
      const { service, store, sync } = rig({ offered: ["standard-fix"] });

      await expect(refusal(service.queuePullRequest(ORG, BY_ID))).resolves.toEqual({
        code: "queue_workflow_unknown",
        status: 422,
      });
      expect(store.pullRequest).not.toHaveBeenCalled();
      expect(sync.sync).not.toHaveBeenCalled();
    });

    it.each<[string, WorkflowTrigger | undefined]>([
      [
        "declares the issue subject",
        {
          ...ON_PULL_REQUESTS,
          trigger: { event: "ticket_queued", subject: "issue", conditions: {} },
        },
      ],
      [
        "declares no subject — an issue workflow",
        { ...ON_PULL_REQUESTS, trigger: { event: "ticket_queued", conditions: {} } },
      ],
      ["has nothing published", { status: "active", version: null, trigger: null }],
      ["has a trigger that does not parse", { ...ON_PULL_REQUESTS, trigger: { event: "nope" } }],
      ["is not a workflow of this workspace", undefined],
    ])("refuses a workflow that %s, and queues nothing", async (_what, workflow) => {
      const { service, sync, queue } = rig({ workflow });

      await expect(refusal(service.queuePullRequest(ORG, BY_ID))).resolves.toEqual({
        code: PULL_REQUEST_RUN_ERRORS.workflowSubjectMismatch,
        status: 422,
      });
      expect(sync.sync).not.toHaveBeenCalled();
      expect(queue.queuePullRequest).not.toHaveBeenCalled();
    });

    it("names the subject the refused workflow does run on", async () => {
      const { service } = rig({
        workflow: { ...ON_PULL_REQUESTS, trigger: { event: "ticket_queued", conditions: {} } },
      });

      await expect(service.queuePullRequest(ORG, BY_ID)).rejects.toMatchObject({
        details: { workflow: "code-review", subject: "issue", required: "pull_request" },
      });
    });
  });
});
