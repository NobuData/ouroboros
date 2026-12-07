import type { Run } from "../db/schema";
import { DomainError } from "../errors/error.envelope";
import { PrSyncService } from "../pull-requests/pr-sync.service";
import { TicketSourceError } from "../ticket-sources/ticket-source.errors";
import { PR_REVIEW_EVENT } from "../ticket-sources/ticket-source.pr";
import {
  IN_MEMORY_DEFAULT_BRANCH,
  InMemoryPrHost,
  InMemoryPrTicketSourceProvider,
} from "../ticket-sources/providers/in-memory.pr.fixture";
import {
  IN_MEMORY_PROJECT,
  IN_MEMORY_TOKEN,
  InMemoryTracker,
} from "../ticket-sources/providers/in-memory.provider.fixture";
import type { PublishReviewDto } from "./run-review.dto";
import { REVIEW_SUMMARY_KEY, reviewKey } from "./run-review.format";
import { RunReviewService } from "./run-review.service";

/**
 * Publishing a review run's findings (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)) — the service over a **real**
 * `PrSyncService` and the in-memory PR host, so what is asserted is what a host would hold: one
 * review, posted as a comment, and one summary — under dry-run too (#2146); and no duplicate
 * when the same head commit is published twice.
 */

const ORG = "org-acme";
const RUN = "5eed0009-0000-4000-8000-000000000482";
const SOURCE = "source-github";
const REPO = "repo-helios";
const HEAD = "5f0c1b6f3b6f4f0e9c1d2a3b4c5d6e7f80910a1b";

/** A live review run at epoch 2, about a mirrored pull request. */
function run(overrides: Partial<Run> = {}): Run {
  return {
    id: RUN,
    organization_id: ORG,
    github_repo_id: REPO,
    issue_number: 7,
    workflow_tag: "code-review",
    workflow_version_pin: 3,
    status: "coding",
    exec_epoch: 2,
    subject_type: "pull_request",
    pull_request_id: "pr-7",
    ...overrides,
  } as Run;
}

/** A request with one finding of each severity, one of them with a replacement. */
function ask(overrides: Partial<PublishReviewDto> = {}): PublishReviewDto {
  return {
    idempotency_key: "review-1",
    epoch: 2,
    head_sha: HEAD,
    model: "claude-sonnet-5-5",
    dropped: 1,
    findings: [
      {
        path: "src/watchdog.c",
        line: 1,
        severity: "critical",
        body: "200 ms is past the window.",
        replacement: "kick every 100 ms",
      },
      { path: "src/watchdog.c", line: 1, severity: "suggestion", body: "Name the interval." },
      { path: "src/watchdog.c", line: 1, severity: "nit", body: "Trailing newline." },
    ],
    ...overrides,
  };
}

/** The code and status a refusal carries. */
async function refusal(promise: Promise<unknown>): Promise<{ code: string; status: number }> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) {
      return { code: error.envelope().code, status: error.getStatus() };
    }

    throw error;
  }

  throw new Error("expected a refusal");
}

/**
 * The service over a real PR plane and an in-memory host holding one open pull request.
 *
 * @param options - The locked run, whether the repository is in dry-run, and what the provider
 *   declares.
 * @returns The service, the host and the stand-ins.
 */
function rig(
  options: {
    row?: Run | undefined;
    dryRun?: boolean;
    inlineReviews?: boolean;
    target?: { sourceId: string; number: number } | undefined;
    source?: boolean;
  } = {},
) {
  const host = new InMemoryPrHost();

  host.push("loop/watchdog", [{ path: "src/watchdog.c", additions: 1, deletions: 0 }]);

  const number = host.open(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, {
    branch: "loop/watchdog",
    base: IN_MEMORY_DEFAULT_BRANCH,
    title: "Tighten the watchdog",
    body: null,
  }).number;
  const provider = new InMemoryPrTicketSourceProvider(new InMemoryTracker(), host, {
    pr: { inlineReviews: options.inlineReviews ?? true },
  });
  const mirror = {
    source: jest
      .fn()
      .mockResolvedValue(
        options.source === false
          ? undefined
          : { id: SOURCE, organizationId: ORG, kind: "github", config: {} },
      ),
  };
  const opener = {
    withCredentials: jest.fn((_source: unknown, work: (context: unknown) => Promise<unknown>) =>
      work({
        organizationId: ORG,
        sourceId: SOURCE,
        config: { project: IN_MEMORY_PROJECT },
        credentials: IN_MEMORY_TOKEN,
      }),
    ),
  };
  const policy = {
    dryRun: jest.fn(() => Promise.resolve(options.dryRun ?? false)),
    dryRunNow: jest.fn(() => Promise.resolve(options.dryRun ?? false)),
  };
  const prs = new PrSyncService(
    mirror as never,
    { find: () => provider } as never,
    opener as never,
    undefined,
    undefined,
    policy,
  );
  const row = "row" in options ? options.row : run();
  const runs = {
    transaction: jest.fn((work: (trx: unknown) => Promise<unknown>) => work("trx")),
    lockRun: jest.fn().mockResolvedValue(row),
  };
  const execution = {
    reviewTargetOf: jest
      .fn()
      .mockResolvedValue("target" in options ? options.target : { sourceId: SOURCE, number }),
  };

  return {
    service: new RunReviewService(runs as never, execution as never, prs),
    host,
    number,
    opener,
    policy,
    provider,
  };
}

describe("publishing a review run's findings", () => {
  it("posts exactly one review with inline suggestion blocks, and one summary with counts by severity", async () => {
    const { service, host, number } = rig();

    await expect(service.publish(RUN, ask())).resolves.toEqual({
      published: true,
      reason: null,
      review: "created",
      summary: "created",
      url: expect.stringContaining(`/pull/${String(number)}`) as string,
    });

    const [[, review]] = host.reviews(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number);
    const comments = host.comments(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number);

    expect(host.ledger().reviews).toHaveLength(1);
    expect(review.event).toBe(PR_REVIEW_EVENT);
    expect(review.commitSha).toBe(HEAD);
    expect(review.body).toContain(
      "Ouroboros code review of `5f0c1b6` — 1 critical, 1 suggestion, 1 nit.",
    );
    expect(review.body).toContain(`<!-- ouroboros:pr-comment ${reviewKey(HEAD)} -->`);
    expect(review.comments).toEqual([
      {
        path: "src/watchdog.c",
        line: 1,
        body: "**🔴 Critical** — 200 ms is past the window.\n\n```suggestion\nkick every 100 ms\n```",
      },
      { path: "src/watchdog.c", line: 1, body: "**🟡 Suggestion** — Name the interval." },
      { path: "src/watchdog.c", line: 1, body: "**🟢 Nit** — Trailing newline." },
    ]);

    expect(comments).toHaveLength(1);
    expect(comments[0][1]).toContain("| 🔴 Critical | 1 |");
    expect(comments[0][1]).toContain("1 more finding was left out");
    expect(comments[0][1]).toContain("workflow `code-review@v3` and model `claude-sonnet-5-5`");
    expect(comments[0][1]).toContain(`<!-- ouroboros:pr-comment ${REVIEW_SUMMARY_KEY} -->`);
  });

  it("posts the review and the summary under dry-run too — a comment changes no code (#2146)", async () => {
    const { service, host, number } = rig({ dryRun: true });

    await expect(service.publish(RUN, ask())).resolves.toMatchObject({
      published: true,
      reason: null,
      review: "created",
      summary: "created",
    });

    const [[, review]] = host.reviews(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number);

    expect(host.ledger().reviews).toHaveLength(1);
    expect(review.event).toBe(PR_REVIEW_EVENT);
    expect(host.comments(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number)).toHaveLength(1);
  });

  it("never asks dry-run: posting a review does not depend on it", async () => {
    const { service, policy } = rig({ dryRun: true });

    await service.publish(RUN, ask());

    expect(policy.dryRunNow).not.toHaveBeenCalled();
    expect(policy.dryRun).not.toHaveBeenCalled();
  });

  it("posts no duplicate when the same head commit is published a second time", async () => {
    const { service, host, number } = rig();

    await service.publish(RUN, ask());

    await expect(service.publish(RUN, ask({ idempotency_key: "review-2" }))).resolves.toMatchObject(
      {
        published: true,
        review: "unchanged",
        summary: "unchanged",
      },
    );
    expect(host.ledger().reviews).toHaveLength(1);
    expect(host.comments(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number)).toHaveLength(1);
  });

  it("updates the one summary, and still posts no second review, when a re-run finds something else", async () => {
    const { service, host, number } = rig();

    await service.publish(RUN, ask());

    await expect(
      service.publish(RUN, ask({ findings: [ask().findings[0]], dropped: 0 })),
    ).resolves.toMatchObject({ review: "unchanged", summary: "edited" });

    const comments = host.comments(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number);

    expect(host.ledger().reviews).toHaveLength(1);
    expect(comments).toHaveLength(1);
    expect(comments[0][1]).toContain("| 🟡 Suggestion | 0 |");
  });

  it("posts a second review for a new head commit, and keeps one summary", async () => {
    const { service, host, number } = rig();
    const next = "b".repeat(40);

    await service.publish(RUN, ask());
    await expect(service.publish(RUN, ask({ head_sha: next }))).resolves.toMatchObject({
      review: "created",
      summary: "edited",
    });

    expect(host.ledger().reviews).toHaveLength(2);
    expect(host.comments(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number)).toHaveLength(1);
  });

  it("posts the summary alone for a clean review — an empty review is not a review", async () => {
    const { service, host, number } = rig();

    await expect(service.publish(RUN, ask({ findings: [], dropped: 0 }))).resolves.toMatchObject({
      published: true,
      review: "unchanged",
      summary: "created",
    });

    expect(host.ledger().reviews).toEqual([]);
    expect(host.comments(IN_MEMORY_TOKEN, IN_MEMORY_PROJECT, number)[0][1]).toContain(
      "No findings on the lines this pull request changes.",
    );
  });

  it("answers reviews_unsupported, posting nothing, for a source without inline reviews", async () => {
    const { service, host } = rig({ inlineReviews: false });

    await expect(service.publish(RUN, ask())).resolves.toMatchObject({
      published: false,
      reason: "reviews_unsupported",
    });
    expect(host.ledger().reviews).toEqual([]);
    expect(host.ledger().comments).toEqual([]);
  });

  describe("refusals, before the host is asked", () => {
    it("answers 404 for a run that does not exist", async () => {
      const { service } = rig({ row: undefined });

      await expect(refusal(service.publish(RUN, ask()))).resolves.toEqual({
        code: "run_not_found",
        status: 404,
      });
    });

    it("fences a superseded epoch", async () => {
      const { service, opener } = rig();

      await expect(refusal(service.publish(RUN, ask({ epoch: 1 })))).resolves.toMatchObject({
        code: "fenced",
      });
      expect(opener.withCredentials).not.toHaveBeenCalled();
    });

    it("refuses a run that no longer executes", async () => {
      const { service } = rig({ row: run({ status: "failed" }) });

      await expect(refusal(service.publish(RUN, ask()))).resolves.toMatchObject({
        code: "run_not_executable",
      });
    });

    it("refuses a run about an issue", async () => {
      const { service, opener } = rig({
        row: run({ subject_type: "issue", pull_request_id: null }),
      });

      await expect(refusal(service.publish(RUN, ask()))).resolves.toEqual({
        code: "not_a_pull_request_run",
        status: 409,
      });
      expect(opener.withCredentials).not.toHaveBeenCalled();
    });

    it("refuses pr_source_unavailable when the pull request is no longer mirrored", async () => {
      const { service } = rig({ target: undefined });

      await expect(refusal(service.publish(RUN, ask()))).resolves.toEqual({
        code: "pr_source_unavailable",
        status: 409,
      });
    });

    it("refuses pr_source_unavailable when the source is gone", async () => {
      const { service } = rig({ source: false });

      await expect(refusal(service.publish(RUN, ask()))).resolves.toMatchObject({
        code: "pr_source_unavailable",
      });
    });
  });

  it("answers 502 review_failed with the host's class when the host refuses", async () => {
    const { service, provider } = rig();

    jest
      .spyOn(provider, "createReview")
      .mockRejectedValue(new TicketSourceError("validation", "Line must be part of the diff"));

    await expect(refusal(service.publish(RUN, ask()))).resolves.toEqual({
      code: "review_failed",
      status: 502,
    });
  });

  it("lets an unexpected failure through unchanged", async () => {
    const { service, provider } = rig();

    jest.spyOn(provider, "createReview").mockRejectedValue(new Error("socket hang up"));

    await expect(service.publish(RUN, ask())).rejects.toThrow("socket hang up");
  });
});
