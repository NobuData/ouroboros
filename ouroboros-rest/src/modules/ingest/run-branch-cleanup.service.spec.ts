import { Logger } from "@nestjs/common";

import type { AuditService } from "../audit/audit.service";
import { RUN_BRANCH_DELETED_EVENT } from "../audit/audit.events";
import type { GithubClientFactory } from "../github/github.client.factory";
import { GITHUB_FAILURES, GithubApiError } from "../github/github.errors";
import type { PendingBranchRun, RunBranchCleanupRepository } from "./run-branch-cleanup.repository";
import {
  BRANCH_CLEANUP_BATCH,
  DELETE_BRANCH_ROUTE,
  RunBranchCleanupService,
} from "./run-branch-cleanup.service";
import type { RunExecutionRepository } from "./run-execution.repository";
import { BRANCH_ROUTE } from "./run-push.service";

/**
 * Deleting an ended pull-request run's verification branch (#2149): the one ref it names, what
 * counts as gone, what is asked again and what is recorded as refused.
 */

const RUN: PendingBranchRun = {
  id: "5eed0009-0000-4000-8000-000000000514",
  organization_id: "org-1",
  github_repo_id: "repo-1",
  issue_number: 514,
  started_by: "user-1",
};
const BRANCH = `ouro/run-${RUN.id}-514`;
const ADDRESS = { owner: "acme", repo: "helios" };

/** A GitHub failure with a status, as the client classifies one. */
function failure(
  reason: (typeof GITHUB_FAILURES)[keyof typeof GITHUB_FAILURES],
  status?: number,
): GithubApiError {
  return new GithubApiError(reason, "route answered", undefined, status);
}

describe("the verification branch clean-up (#2149)", () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /**
   * The service over stand-ins.
   *
   * @param options - The pending runs, GitHub's answers and the repository.
   * @returns The service and what it was seen to do.
   */
  function rig(
    options: {
      pending?: PendingBranchRun[];
      request?: jest.Mock;
      repository?: { slug: string } | null;
      forOrganization?: jest.Mock;
    } = {},
  ) {
    const request = options.request ?? jest.fn().mockResolvedValue({ data: undefined });
    const record = jest.fn().mockResolvedValue("event-1");
    const pending = jest.fn().mockResolvedValue(options.pending ?? [RUN]);
    const service = new RunBranchCleanupService(
      { pending } as unknown as RunBranchCleanupRepository,
      {
        db: {},
        repositoryOf: jest
          .fn()
          .mockResolvedValue(
            options.repository === null
              ? undefined
              : (options.repository ?? { slug: "acme/helios" }),
          ),
      } as unknown as RunExecutionRepository,
      {
        forOrganization: options.forOrganization ?? jest.fn().mockResolvedValue({ request }),
      } as unknown as GithubClientFactory,
      { record } as unknown as AuditService,
    );

    return { service, request, record, pending };
  }

  /** The detail of the one row recorded. */
  function recorded(record: jest.Mock): unknown {
    expect(record).toHaveBeenCalledTimes(1);

    return (record.mock.calls[0] as [{ detail: unknown }])[0].detail;
  }

  it("deletes the run's own branch and records who started the run", async () => {
    const { service, request, record, pending } = rig();

    await expect(service.sweep()).resolves.toBe(1);

    expect(pending).toHaveBeenCalledWith(BRANCH_CLEANUP_BATCH);
    expect(request.mock.calls).toEqual([
      [DELETE_BRANCH_ROUTE, { ...ADDRESS, ref: `heads/${BRANCH}` }],
    ]);
    expect(record).toHaveBeenCalledWith({
      organizationId: "org-1",
      actorId: "user-1",
      action: RUN_BRANCH_DELETED_EVENT,
      subjectType: "run",
      subjectId: RUN.id,
      at: expect.any(Date) as Date,
      detail: { branch: BRANCH, outcome: "deleted" },
    });
  });

  it("stamps the record with the instant before GitHub was asked", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-07T10:00:00.000Z") });
    const request = jest.fn().mockImplementation(() => {
      jest.setSystemTime(new Date("2026-12-07T10:00:09.000Z"));
      return Promise.resolve({ data: undefined });
    });
    const { service, record } = rig({ request });

    await service.sweep();
    jest.useRealTimers();

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ at: new Date("2026-12-07T10:00:00.000Z") }),
    );
  });

  it("reads a 422 for a branch that is not there as deleted", async () => {
    const request = jest
      .fn()
      .mockRejectedValueOnce(failure(GITHUB_FAILURES.upstreamError, 422))
      .mockRejectedValueOnce(failure(GITHUB_FAILURES.notFound, 404));
    const { service, record } = rig({ request });

    await expect(service.sweep()).resolves.toBe(1);

    expect(request).toHaveBeenLastCalledWith(BRANCH_ROUTE, { ...ADDRESS, branch: BRANCH });
    expect(recorded(record)).toEqual({ branch: BRANCH, outcome: "deleted" });
  });

  it("records a 422 for a branch still there as refused", async () => {
    const request = jest
      .fn()
      .mockRejectedValueOnce(failure(GITHUB_FAILURES.upstreamError, 422))
      .mockResolvedValueOnce({ data: {} });
    const { service, record } = rig({ request });

    await expect(service.sweep()).resolves.toBe(0);

    expect(recorded(record)).toEqual({
      branch: BRANCH,
      outcome: "failed",
      reason: "upstream_error",
    });
  });

  it.each([
    ["a token without the permission", failure(GITHUB_FAILURES.unauthorized, 403)],
    ["a repository the token cannot see", failure(GITHUB_FAILURES.notFound, 404)],
  ])("records %s as refused, once", async (_name, error) => {
    const { service, record } = rig({ request: jest.fn().mockRejectedValue(error) });

    await expect(service.sweep()).resolves.toBe(0);

    expect(recorded(record)).toMatchObject({ outcome: "failed", reason: error.failure });
  });

  it("records a workspace with no credential as refused", async () => {
    const { service, record } = rig({
      forOrganization: jest.fn().mockRejectedValue(failure(GITHUB_FAILURES.notConfigured)),
    });

    await service.sweep();

    expect(recorded(record)).toMatchObject({ outcome: "failed", reason: "not_configured" });
  });

  it("records a repository that has left the workspace without asking GitHub", async () => {
    const { service, request, record } = rig({ repository: null });

    await service.sweep();

    expect(request).not.toHaveBeenCalled();
    expect(recorded(record)).toMatchObject({ reason: "repository_not_found" });
  });

  it.each([
    ["a rate limit", failure(GITHUB_FAILURES.rateLimited, 429)],
    ["a server error", failure(GITHUB_FAILURES.upstreamError, 503)],
    ["a call with no answer", failure(GITHUB_FAILURES.upstreamError)],
  ])("leaves %s for a later tick", async (_name, error) => {
    const { service, record } = rig({ request: jest.fn().mockRejectedValue(error) });

    await expect(service.sweep()).resolves.toBe(0);

    expect(record).not.toHaveBeenCalled();
  });

  it("carries on past a run that fails unexpectedly", async () => {
    const request = jest
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue({ data: undefined });
    const { service, record } = rig({ pending: [RUN, { ...RUN, id: "other" }], request });

    await expect(service.sweep()).resolves.toBe(1);

    expect(record).toHaveBeenCalledTimes(1);
  });
});
