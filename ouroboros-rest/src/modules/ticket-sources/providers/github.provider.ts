/**
 * `GithubTicketSourceProvider` — the first conforming plugin behind the Q.2 SPI.
 *
 * Q.3 ([#140](https://github.com/NobuData/ouroboros/issues/140)), decision **P5**.
 *
 * ```
 * validateConfig  ─▶ token + repo access probe          → settings "test connection"
 * fullSync        ─▶ paginate all open issues           → PRs filtered out
 * incrementalSync ─▶ issues?since=cursor&state=all      → { tickets[], nextCursor }
 * mapTicket       ─▶ #485 → { externalId: "485", externalKey: "#485", … }
 * errors          ─▶ rate limit → "rate limited until 14:20 UTC" (honest)
 * writes (AL.3)   ─▶ createTicket · linkDependency · ensureMilestone · ensureEpicContainer ·
 *                    attachToEpic — see `github.write.ts`
 * PRs (AX.1)      ─▶ createPR · getPR · syncPR · mergePR · commentPR · requestReview ·
 *                    prEvents — see `github.pr.ts`
 * ```
 *
 * ---------------------------------------------------------------------------
 * **Why this ticket exists at all, in the issue's own words.** *"An SPI with one hypothetical
 * implementation proves nothing."* Everything below is behaviour K.3
 * ([#101](https://github.com/NobuData/ouroboros/issues/101)) and K.4
 * ([#102](https://github.com/NobuData/ouroboros/issues/102)) already ship — and none of it is
 * special-cased in core: the sync loop calls four members it would call on a Jira provider, and
 * `ticket-sources.module.ts` is the only file outside this directory that knows the class
 * exists.
 *
 * **The one place the issue's filing-time note has been overtaken.** It was written on
 * 2026-08-09 expecting K.3 and K.4 to be unbuilt, and planned to implement their behaviour
 * SPI-first. Both shipped in the meantime, so this provider *reuses* them instead of
 * reimplementing them: `GithubClient` is K.3's paginating, rate-guarded, error-classifying
 * client, and `github.mapping.ts` imports K.4's payload contract. What that leaves this file is
 * the part that is genuinely new — the canonical model, the cursor, and the error taxonomy.
 * The cut-over of the *shipped* intake (`github_issues` → `tickets`, and the estimation
 * pipeline with it) is a migration in `ouroboros-db`, which this issue's **Affected systems**
 * does not name; it stays where V030's header put it, and `LoggingTicketIntake` still says so
 * out loud.
 *
 * ---------------------------------------------------------------------------
 * **No `@octokit/*` import appears here, and that is the boundary rather than an oversight.**
 *
 * `.dependency-cruiser.cjs`'s `no-octokit-outside-the-seam` permits the library in exactly one
 * file — `github/github.octokit.ts` — and that includes this directory. So the provider takes
 * {@link OCTOKIT_FACTORY}, the injectable seam K.3 cut, and is written against `OctokitLike`
 * like everything else downstream of it. `ticket-sources/boundary.spec.ts` watches the rule
 * fail on a tree that puts the import here.
 *
 * ---------------------------------------------------------------------------
 * **The credential is never held.** It arrives on {@link TicketSyncContext.credentials}, is
 * handed to the seam, and the reference dies with the call. Nothing here keeps it in a field —
 * a provider is a singleton, and a singleton with a token in it holds one across every request
 * the process serves — and nothing here puts it, or anything derived from it, in a log line or
 * in a `detail`. `github.provider.secrecy.spec.ts` is that sentence as a test.
 */

import { Inject, Injectable, Logger } from "@nestjs/common";

import { describeForLog } from "../../errors/failure";
import { GithubClient, type OctokitLike } from "../../github/github.client";
import { OCTOKIT_FACTORY, type OctokitFactory } from "../../github/github.client.factory";
import { GITHUB_FAILURES, GithubApiError } from "../../github/github.errors";
import { GithubRateLimiter, REMAINING_HEADER } from "../../github/github.rate-limit";
import { LEGACY_TOKEN, TOKEN_PREFIXES } from "../../github/github.token";
import { chunked } from "../../scheduling/cadence";
import type { TicketSourceConfigSchema } from "../ticket-source.config";
import type { RepoFile, RepoTree } from "../ticket-source.probe";
import type {
  CommitFileInput,
  CommitFileResult,
  RepoDocCapableProvider,
  RepoDocState,
  UpdatePrInput,
} from "../ticket-source.repo-doc";
import type { RepositoryAccess, RepositoryAccessProvider } from "../ticket-source.access";
import { pushPermission, REPOSITORY_ROUTE } from "../../github/github.permissions";
import {
  TicketSourceError,
  classifyHttpStatus,
  classifyWriteHttpStatus,
  type TicketSourceReadErrorClass,
} from "../ticket-source.errors";
import type {
  CreatePrInput,
  MergePrInput,
  MergePrResult,
  PrCommentInput,
  PrCommentResult,
  PrReviewInput,
  PrReviewResult,
  PrEventPage,
  PrFeedback,
  PrRef,
  PrSyncResult,
  PullRequestSnapshot,
  ReviewRequestResult,
} from "../ticket-source.pr";
import type {
  CanonicalTicket,
  PrCapableProvider,
  ProbeCapableProvider,
  TicketPage,
  TicketSourceCapabilities,
  TicketSourceValidation,
  TicketSyncContext,
  WriteCapableProvider,
} from "../ticket-source.provider";
import type {
  DependencyLinkResult,
  EpicContainerInput,
  EpicMirrorRef,
  MilestoneRef,
  TicketDraftInput,
  TicketWriteRef,
} from "../ticket-source.write";
import { GITHUB_SOURCE_SCHEMA, readGithubConfig, type GithubSourceConfig } from "./github.config";
import {
  ISSUES_ROUTE,
  cursorInstant,
  cursorOf,
  isPullRequest,
  mapGithubIssue,
} from "./github.mapping";
import { GITHUB_PR_CAPABILITIES, GithubPullRequests } from "./github.pr";
import { GITHUB_PROBE_CAPABILITIES, GithubRepoProbes, probeTargetOf } from "./github.probe";
import { GithubRepoDocs } from "./github.repo-doc";
import { GITHUB_WRITE_CAPABILITIES, GithubWriter, pushTarget } from "./github.write";

/**
 * The Nest token the provider's rate guard is bound under.
 *
 * A **second** `GithubRateLimiter` instance, deliberately not `GithubModule`'s. The two guards
 * watch two different tokens: `GithubModule`'s is the workspace's settings PAT, which K.4's
 * backlog poller spends and which M.4's `/api/v1/backlog/sync-status` reads to explain a pause;
 * this one is whatever credential a *source* was configured with. Sharing them would let a
 * ticket source's exhausted budget make the backlog page say `rate_limited` about a token that
 * is fine — a pause reported for the wrong reason is worse than no pause at all.
 */
export const GITHUB_SOURCE_BUDGET = "GITHUB_SOURCE_BUDGET";

/**
 * How the token above is bound, as a provider `ticket-sources.module.ts` can spread.
 *
 * Declared here rather than in the module so that `GithubRateLimiter` — a file under
 * `src/modules/github/` — is named by the provider that needs it rather than by the
 * registration point, which should only have to know a class and a token.
 */
export const GITHUB_SOURCE_BUDGET_PROVIDER = {
  provide: GITHUB_SOURCE_BUDGET,
  useFactory: (): GithubRateLimiter => new GithubRateLimiter(),
};

/** What a repository probe asks for, for `validateConfig`. */
export const REPO_ROUTE = "GET /repos/{owner}/{repo}";

/**
 * The most canonical tickets one sync may answer with.
 *
 * K.4's `MAX_ISSUES_PER_POLL`, and the same number for the same reason: the loop writes a page
 * in **one transaction**, so a page is as large as a transaction should be. What differs is how
 * it is spent — see {@link budgetPerRepo}.
 */
export const MAX_TICKETS_PER_SYNC = 500;

/** How many repositories `validateConfig` probes at once. K.4's `REPO_CONCURRENCY`. */
export const VALIDATION_CONCURRENCY = 3;

/** What one repository's walk produced, and how far it got. */
export interface RepoWalk {
  /** The usable, non-pull-request tickets, ascending by {@link CanonicalTicket.sourceUpdatedAt}. */
  readonly tickets: readonly CanonicalTicket[];
  /**
   * Whether the repository had more to give than this walk's share.
   *
   * True only when a further usable ticket actually existed — never merely because the share was
   * filled exactly — so `hasMore` books another cycle for work rather than for a check.
   */
  readonly capped: boolean;
  /**
   * The last instant this walk is known to have seen everything up to.
   *
   * The `sourceUpdatedAt` of the last ticket it collected, or null when it collected none.
   */
  readonly frontier: Date | null;
}

/**
 * The GitHub provider.
 *
 * Stateless by construction: every member takes what it needs as an argument, and the two
 * fields are an injected factory and an injected guard. See this file's header on why the
 * credential is not among them.
 */
@Injectable()
export class GithubTicketSourceProvider
  implements
    WriteCapableProvider,
    PrCapableProvider,
    ProbeCapableProvider,
    RepoDocCapableProvider,
    RepositoryAccessProvider
{
  /** V030's `ticket_sources.kind` value this provider answers for. */
  readonly kind = "github" as const;

  /** Where a payload this provider had to skip is reported. Never a credential — see the header. */
  private readonly logger = new Logger(GithubTicketSourceProvider.name);

  /**
   * @param octokit - K.3's injectable seam: the one way a client is built, and the reason no
   *   file here names the library.
   * @param budget - The rate guard, per {@link GITHUB_SOURCE_BUDGET}.
   */
  constructor(
    @Inject(OCTOKIT_FACTORY) private readonly octokit: OctokitFactory,
    @Inject(GITHUB_SOURCE_BUDGET) private readonly budget: GithubRateLimiter,
  ) {}

  /**
   * What this provider can do.
   *
   * @returns Labels yes — GitHub has them, so an empty chip-set means *nothing matched* rather
   *   than *no such concept*. Webhooks no: a delivery endpoint is Q.4's
   *   ([#141](https://github.com/NobuData/ouroboros/issues/141)) and the registry refuses a flag
   *   that disagrees with the member, so claiming it here would fail at boot. Writes yes — AL.3's
   *   ([#279](https://github.com/NobuData/ouroboros/issues/279)) {@link GITHUB_WRITE_CAPABILITIES}:
   *   native dependencies, milestones, and epics as parent issues. Pull requests yes — AX.1's
   *   ([#357](https://github.com/NobuData/ouroboros/issues/357)) {@link GITHUB_PR_CAPABILITIES}:
   *   every merge strategy, reviews, and a poll. Repository probes yes — BB.1's
   *   ([#384](https://github.com/NobuData/ouroboros/issues/384)) {@link GITHUB_PROBE_CAPABILITIES}.
   */
  capabilities(): TicketSourceCapabilities & {
    readonly bidirectionalWrites: true;
    readonly write: typeof GITHUB_WRITE_CAPABILITIES;
    readonly pr: typeof GITHUB_PR_CAPABILITIES;
    readonly probe: typeof GITHUB_PROBE_CAPABILITIES;
  } {
    return {
      webhooks: false,
      labels: true,
      bidirectionalWrites: true,
      write: GITHUB_WRITE_CAPABILITIES,
      pr: GITHUB_PR_CAPABILITIES,
      probe: GITHUB_PROBE_CAPABILITIES,
    };
  }

  /**
   * The settings this provider takes, as a form — Q.4's add-source dialog.
   *
   * @returns `github.config.ts`'s {@link GITHUB_SOURCE_SCHEMA}: the account, the repository
   *   list, and the token the management API routes to the vault. The same object every call,
   *   which is what lets the registry judge it once.
   */
  configSchema(): TicketSourceConfigSchema {
    return GITHUB_SOURCE_SCHEMA;
  }

  /**
   * Check a configuration and a token against GitHub — Q.4's **Test connection**.
   *
   * A real round-trip rather than a shape check: one `GET /repos/{owner}/{repo}` per enabled
   * repository, which is the question somebody pressing the button is actually asking — *can
   * this token see these repositories?* A token that is valid but cannot see a repository fails
   * here rather than at the first poll.
   *
   * @param config - The settings, in this provider's grammar. See `github.config.ts`.
   * @param credentials - The personal access token, or null while a source has none.
   * @returns What the probe found. **Never rejects**: a bad config, a refusal, a timeout and a
   *   closed socket are all results, because a form's error state must not depend on whether a
   *   caller remembered a `try`. That is why `readGithubConfig`'s throw is caught here rather
   *   than being allowed out.
   */
  async validateConfig(
    config: unknown,
    credentials: string | null,
  ): Promise<TicketSourceValidation> {
    let settings: GithubSourceConfig;

    try {
      settings = readGithubConfig(config);
    } catch (error) {
      return asValidationFailure(error);
    }

    const token = credentials === null ? "" : credentials.trim();

    if (token === "") {
      return {
        status: "failed",
        errorClass: "auth",
        detail: "this source has no GitHub token; add one so Ouroboros can read its backlog",
      };
    }

    // A bare `OctokitLike` rather than a `GithubClient`: there is no source row yet, so there is
    // no budget to attribute these calls to, and a guard keyed on nothing would be a guard that
    // either refused the next caller or learned nothing. One probe per repository, unretried.
    const octokit = this.octokit(token);

    for (const batch of chunked(settings.repos, VALIDATION_CONCURRENCY)) {
      const probed = await Promise.all(
        batch.map(async (repo) => probeRepo(octokit, settings.login, repo)),
      );
      const refused = probed.find((outcome) => outcome !== null);

      if (refused !== undefined && refused !== null) {
        return { status: "failed", errorClass: refused.errorClass, detail: refused.detail };
      }
    }

    const count = settings.repos.length;

    return {
      status: "ok",
      detail: `${settings.login} · ${String(count)} ${count === 1 ? "repository" : "repositories"}`,
    };
  }

  /**
   * Every open issue in the enabled repositories, from the beginning.
   *
   * `state=open`, which is this provider exercising the entitlement the SPI grants: *"a cold
   * import that dragged in a decade of closed issues would be a first sync nobody wants"*. What
   * a backlog holds is what is open.
   *
   * @param context - The source, opened.
   * @returns One page. {@link TicketPage.hasMore} is true while any repository had more to give.
   * @throws {TicketSourceError} When GitHub could not be asked or refused.
   */
  fullSync(context: TicketSyncContext): Promise<TicketPage> {
    return this.walk(context, undefined);
  }

  /**
   * Everything that has changed since a cursor.
   *
   * `state=all` rather than `state=open`, and that is the whole of how a close reaches the
   * mirror: an issue that was closed upstream stops being listed by `state=open`, and *"a ticket
   * that simply stops being listed sits in the mirror as open forever"*. With `all`, the close
   * arrives as the `state` change it is.
   *
   * @param context - The source, opened.
   * @param cursor - Exactly what this provider last returned: an ISO-8601 instant, handed to
   *   GitHub as `since`. A value that will not parse is treated as no cursor, so a corrupted
   *   watermark costs one wide poll rather than every subsequent one.
   * @returns One page.
   * @throws {TicketSourceError} When GitHub could not be asked or refused.
   */
  incrementalSync(context: TicketSyncContext, cursor: string): Promise<TicketPage> {
    return this.walk(context, cursorInstant(cursor));
  }

  /**
   * One issue payload, as a canonical ticket.
   *
   * @param raw - Whatever the issues endpoint returned for one element.
   * @returns The canonical row.
   * @throws {TicketSourceError} `upstream`, when the payload cannot be represented — including
   *   when it is a pull request, which is not a ticket. See `github.mapping.ts`.
   */
  mapTicket(raw: unknown): CanonicalTicket {
    return mapGithubIssue(raw);
  }

  /**
   * Create an issue in the source's first enabled repository — or answer the one an earlier call
   * with the same idempotency key created.
   *
   * @param context - The source, opened.
   * @param draft - What to create.
   * @returns The issue's identity, as a later sync will map it.
   * @throws {TicketSourceError} On a refusal, classified the write-side way.
   */
  createTicket(context: TicketSyncContext, draft: TicketDraftInput): Promise<TicketWriteRef> {
    return this.writing(context, (writer) => writer.createTicket(draft));
  }

  /**
   * Record that one issue blocks another — natively, or through the body-marker fallback when this
   * GitHub has no dependency API.
   *
   * @param context - The source, opened.
   * @param blocker - The issue that must be done first.
   * @param blocked - The issue that waits for it.
   * @returns The mode that ran, so the UI can say which.
   * @throws {TicketSourceError} On a refusal; `validation` for an issue linked to itself.
   */
  linkDependency(
    context: TicketSyncContext,
    blocker: TicketWriteRef,
    blocked: TicketWriteRef,
  ): Promise<DependencyLinkResult> {
    return this.writing(context, (writer) => writer.linkDependency(blocker, blocked));
  }

  /**
   * Find the milestone with this title, or create it.
   *
   * @param context - The source, opened.
   * @param name - Its title.
   * @returns The milestone. Never null: GitHub has milestones.
   * @throws {TicketSourceError} On a refusal; `validation` for a blank name.
   */
  ensureMilestone(
    context: TicketSyncContext,
    name: string,
    dueOn?: string | null,
  ): Promise<MilestoneRef | null> {
    return this.writing(context, (writer) => writer.ensureMilestone(name, dueOn));
  }

  /**
   * The push target's open milestones.
   *
   * @param context - The source, opened.
   * @returns Every open milestone, in GitHub's order. Never empty for want of the capability:
   *   GitHub has milestones.
   * @throws {TicketSourceError} On a refusal.
   */
  listMilestones(context: TicketSyncContext): Promise<MilestoneRef[]> {
    return this.writing(context, (writer) => writer.listMilestones());
  }

  /**
   * The repository a push lands in, as `owner/name`.
   *
   * @param config - The source's stored configuration.
   * @returns `login/<first enabled repository>`.
   * @throws {TicketSourceError} `not_found`, for a configuration `readGithubConfig` refuses — the
   *   class every other member answers a malformed configuration with.
   */
  pushTargetName(config: unknown): string {
    const target = pushTarget(readGithubConfig(config));

    return `${target.owner}/${target.repo}`;
  }

  /**
   * Find an epic's parent tracking issue, or create it.
   *
   * @param context - The source, opened.
   * @param epic - The planning epic; its id is the key.
   * @returns The mirror reference. Never null: GitHub maps epics to parent issues.
   * @throws {TicketSourceError} On a refusal; `validation` for a blank title.
   */
  ensureEpicContainer(
    context: TicketSyncContext,
    epic: EpicContainerInput,
  ): Promise<EpicMirrorRef | null> {
    return this.writing(context, (writer) => writer.ensureEpicContainer(epic));
  }

  /**
   * Make an issue a sub-issue of an epic's parent.
   *
   * @param context - The source, opened.
   * @param ticket - The issue.
   * @param mirror - The parent.
   * @throws {TicketSourceError} On a refusal; `validation` for a mirror that is not a parent issue.
   */
  attachToEpic(
    context: TicketSyncContext,
    ticket: TicketWriteRef,
    mirror: EpicMirrorRef,
  ): Promise<void> {
    return this.writing(context, (writer) => writer.attachToEpic(ticket, mirror));
  }

  /**
   * What the token's account may do on the push target — a permission lookup, never a write
   * (DK.1, #1318). The live-loop readiness preflight asks it before a run opens a pull request.
   *
   * @param context - The source, opened.
   * @returns The push target and its push permission (`null` when GitHub's answer did not say).
   * @throws {TicketSourceError} On a refusal; `auth` or `not_found` when the token cannot see it.
   */
  async repositoryAccess(context: TicketSyncContext): Promise<RepositoryAccess> {
    try {
      const target = pushTarget(readGithubConfig(context.config));
      const client = new GithubClient(
        context.organizationId,
        this.octokit(tokenOf(context)),
        this.budget,
      );
      const { data } = await client.request<unknown>(REPOSITORY_ROUTE, { ...target });

      return { repository: `${target.owner}/${target.repo}`, push: pushPermission(data) };
    } catch (error) {
      throw asTicketSourceWriteError(error);
    }
  }

  /**
   * The push target's default branch (CM.5, #624).
   *
   * @param context - The source, opened.
   * @returns Its name.
   * @throws {TicketSourceError} On a refusal.
   */
  defaultBranch(context: TicketSyncContext): Promise<string> {
    return this.documenting(context, (docs) => docs.defaultBranch());
  }

  /**
   * One file of the push target as a ref holds it.
   *
   * @param context - The source, opened.
   * @param path - Relative to the root.
   * @param ref - A branch name or commit sha.
   * @returns The file with its blob and last commit, or `null` when the ref holds none.
   * @throws {TicketSourceError} On a refusal; `validation` for a path this family refuses.
   */
  fileAt(context: TicketSyncContext, path: string, ref: string): Promise<RepoDocState | null> {
    return this.documenting(context, (docs) => docs.fileAt(path, ref));
  }

  /**
   * Commit one file to a branch of the push target, creating the branch when it is missing.
   *
   * @param context - The source, opened.
   * @param input - The file, its text, the message and the branches.
   * @returns The commit, and whether anything was written.
   * @throws {TicketSourceError} On a refusal, classified the write-side way.
   */
  commitFile(context: TicketSyncContext, input: CommitFileInput): Promise<CommitFileResult> {
    return this.documenting(context, (docs) => docs.commitFile(input));
  }

  /**
   * Change a PR's title or description.
   *
   * @param context - The source, opened.
   * @param prNumber - Its number.
   * @param input - The fields to change.
   * @throws {TicketSourceError} On a refusal; `not_found` for a number GitHub does not have.
   */
  updatePR(context: TicketSyncContext, prNumber: number, input: UpdatePrInput): Promise<void> {
    return this.documenting(context, (docs) => docs.updatePR(prNumber, input));
  }

  /**
   * Open a PR in the source's push target, or answer the open one for this branch and base.
   *
   * @param context - The source, opened.
   * @param input - The branches, title and description.
   * @returns The PR. Never null: GitHub creates PRs.
   * @throws {TicketSourceError} On a refusal, classified the write-side way.
   */
  createPR(context: TicketSyncContext, input: CreatePrInput): Promise<PrRef | null> {
    return this.pulling(context, (pulls) => pulls.createPR(input));
  }

  /**
   * One PR as GitHub reports it now.
   *
   * @param context - The source, opened.
   * @param prNumber - Its number.
   * @returns The snapshot.
   * @throws {TicketSourceError} On a refusal; `not_found` for a number GitHub does not have.
   */
  getPR(context: TicketSyncContext, prNumber: number): Promise<PullRequestSnapshot> {
    return this.pulling(context, (pulls) => pulls.getPR(prNumber));
  }

  /**
   * One PR, and a revision when its head moved.
   *
   * @param context - The source, opened.
   * @param prNumber - Its number.
   * @param knownHeadSha - The caller's latest head, or null.
   * @returns The snapshot and, when the head moved, the revision with its file snapshot.
   * @throws {TicketSourceError} On a refusal.
   */
  syncPR(
    context: TicketSyncContext,
    prNumber: number,
    knownHeadSha: string | null,
  ): Promise<PrSyncResult> {
    return this.pulling(context, (pulls) => pulls.syncPR(prNumber, knownHeadSha));
  }

  /**
   * Ask GitHub to merge a PR, delete its branch, and verify its closing keywords.
   *
   * @param context - The source, opened.
   * @param prNumber - Its number.
   * @param input - The strategy, message and branch deletion.
   * @returns What happened.
   * @throws {TicketSourceError} `validation` for a strategy GitHub is not declared to offer, before
   *   any request; GitHub's refusal, classified, otherwise.
   */
  mergePR(
    context: TicketSyncContext,
    prNumber: number,
    input: MergePrInput,
  ): Promise<MergePrResult> {
    return this.pulling(context, (pulls) => pulls.mergePR(prNumber, input));
  }

  /**
   * Publish a comment, editing the one an earlier publish under the same key left.
   *
   * @param context - The source, opened.
   * @param prNumber - The PR.
   * @param comment - The key and the Markdown.
   * @returns The comment's id and how it landed.
   * @throws {TicketSourceError} On a refusal; `validation` for a blank body or a bad key.
   */
  commentPR(
    context: TicketSyncContext,
    prNumber: number,
    comment: PrCommentInput,
  ): Promise<PrCommentResult> {
    return this.pulling(context, (pulls) => pulls.commentPR(prNumber, comment));
  }

  /**
   * Ask a login to review a PR.
   *
   * @param context - The source, opened.
   * @param prNumber - The PR.
   * @param user - The login.
   * @returns Who is asked. Never null: GitHub has reviews.
   * @throws {TicketSourceError} On a refusal; `validation` for something that is not a login.
   */
  requestReview(
    context: TicketSyncContext,
    prNumber: number,
    user: string,
  ): Promise<ReviewRequestResult | null> {
    return this.pulling(context, (pulls) => pulls.requestReview(prNumber, user));
  }

  /**
   * Post one review with inline comments — a comment, once per key (FQ.2,
   * [#2115](https://github.com/NobuData/ouroboros/issues/2115)).
   *
   * @param context - The source, opened.
   * @param prNumber - The PR.
   * @param review - The key, the head commit, the body and the inline comments.
   * @returns The review's id and whether this call posted it. Never null: GitHub has inline
   *   reviews.
   * @throws {TicketSourceError} On a refusal; `validation` for a review the SPI refuses or a line
   *   GitHub says the diff does not show.
   */
  createReview(
    context: TicketSyncContext,
    prNumber: number,
    review: PrReviewInput,
  ): Promise<PrReviewResult | null> {
    return this.pulling(context, (pulls) => pulls.createReview(prNumber, review));
  }

  /**
   * Everything written on a PR — read only (FQ.3, #2116).
   *
   * @param context - The source, opened.
   * @param prNumber - The PR.
   * @returns The description, the reviews, the inline comments and the conversation.
   * @throws {TicketSourceError} On a refusal.
   */
  listFeedback(context: TicketSyncContext, prNumber: number): Promise<PrFeedback> {
    return this.pulling(context, (pulls) => pulls.listFeedback(prNumber));
  }

  /**
   * Every PR changed since a cursor.
   *
   * @param context - The source, opened.
   * @param cursor - What this member last answered, or null.
   * @returns The events, oldest first.
   * @throws {TicketSourceError} On a refusal.
   */
  prEvents(context: TicketSyncContext, cursor: string | null): Promise<PrEventPage> {
    return this.pulling(context, (pulls) => pulls.prEvents(cursor));
  }

  /**
   * Whether this source's config lists a repository — the account and the name, both compared
   * case-insensitively because GitHub's are.
   *
   * @param config - `ticket_sources.config`, as stored. A config that does not parse covers
   *   nothing rather than throwing: the detector is asking which source to use, not validating.
   * @param repoRef - `owner/name`.
   * @returns True when the source's `login` is the owner and its `repos` include the name.
   */
  coversRepo(config: unknown, repoRef: string): boolean {
    return probeTargetOf(config, repoRef) !== undefined;
  }

  /**
   * The repository's languages — one `GET /repos/{owner}/{repo}/languages`.
   *
   * @param context - The source, opened.
   * @param repoRef - `owner/name`, covered by the source.
   * @returns Bytes per language.
   * @throws {TicketSourceError} On a refusal; `not_found` for a repository the source does not
   *   cover.
   */
  repoLanguages(context: TicketSyncContext, repoRef: string): Promise<Record<string, number>> {
    return this.probing(context, repoRef, (probes) => probes.languages());
  }

  /**
   * Every path on the default branch — one recursive trees request.
   *
   * @param context - The source, opened.
   * @param repoRef - `owner/name`, covered by the source.
   * @returns The tree; empty for a repository with no commits.
   * @throws {TicketSourceError} On a refusal; `not_found` for a repository the source does not
   *   cover.
   */
  repoTree(context: TicketSyncContext, repoRef: string): Promise<RepoTree> {
    return this.probing(context, repoRef, (probes) => probes.tree());
  }

  /**
   * One file on the default branch — one contents request.
   *
   * @param context - The source, opened.
   * @param repoRef - `owner/name`, covered by the source.
   * @param path - Relative to the root.
   * @returns The file, or null when there is none.
   * @throws {TicketSourceError} On a refusal; `not_found` for a repository the source does not
   *   cover; `validation` for a path that is not relative.
   */
  repoFile(context: TicketSyncContext, repoRef: string, path: string): Promise<RepoFile | null> {
    return this.probing(context, repoRef, (probes) => probes.file(path));
  }

  /**
   * Run one probe against a covered repository, classifying whatever it throws the read way.
   *
   * @param context - The source, opened.
   * @param repoRef - `owner/name`.
   * @param probe - The probe, given a prober for this call alone.
   * @returns What the probe answered.
   * @throws {TicketSourceError} Every failure, through {@link asTicketSourceError}.
   */
  private async probing<T>(
    context: TicketSyncContext,
    repoRef: string,
    probe: (probes: GithubRepoProbes) => Promise<T>,
  ): Promise<T> {
    const target = probeTargetOf(context.config, repoRef);

    if (target === undefined) {
      throw new TicketSourceError("not_found", "this source does not cover that repository");
    }

    try {
      const client = new GithubClient(
        context.organizationId,
        this.octokit(tokenOf(context)),
        this.budget,
      );

      return await probe(new GithubRepoProbes(client, target));
    } catch (error) {
      throw asTicketSourceError(error);
    }
  }

  /**
   * Run one repository-document operation against the source's push target, classifying whatever
   * it throws.
   *
   * @param context - The source, opened.
   * @param operation - The operation, given the document operations for this call alone.
   * @returns What the operation answered.
   * @throws {TicketSourceError} Every failure, through {@link asTicketSourceWriteError}.
   */
  private async documenting<T>(
    context: TicketSyncContext,
    operation: (docs: GithubRepoDocs) => Promise<T>,
  ): Promise<T> {
    try {
      const settings = readGithubConfig(context.config);
      const client = new GithubClient(
        context.organizationId,
        this.octokit(tokenOf(context)),
        this.budget,
      );

      return await operation(new GithubRepoDocs(client, pushTarget(settings)));
    } catch (error) {
      throw asTicketSourceWriteError(error);
    }
  }

  /**
   * Run one PR operation against the source's push target, classifying whatever it throws.
   *
   * @param context - The source, opened.
   * @param operation - The operation, given a PR client for this call alone.
   * @returns What the operation answered.
   * @throws {TicketSourceError} Every failure, through {@link asTicketSourceWriteError} — a merge or
   *   a comment is a write, and a `403` is a token without the scope to make it.
   */
  private async pulling<T>(
    context: TicketSyncContext,
    operation: (pulls: GithubPullRequests) => Promise<T>,
  ): Promise<T> {
    try {
      const settings = readGithubConfig(context.config);
      const client = new GithubClient(
        context.organizationId,
        this.octokit(tokenOf(context)),
        this.budget,
      );

      return await operation(new GithubPullRequests(client, pushTarget(settings)));
    } catch (error) {
      throw asTicketSourceWriteError(error);
    }
  }

  /**
   * Run one write against the source's push target, classifying whatever it throws.
   *
   * @param context - The source, opened.
   * @param write - The write, given a writer for this call alone.
   * @returns What the write answered.
   * @throws {TicketSourceError} Every failure, through {@link asTicketSourceWriteError}.
   */
  private async writing<T>(
    context: TicketSyncContext,
    write: (writer: GithubWriter) => Promise<T>,
  ): Promise<T> {
    try {
      const settings = readGithubConfig(context.config);
      const client = new GithubClient(
        context.organizationId,
        this.octokit(tokenOf(context)),
        this.budget,
      );

      return await write(new GithubWriter(client, pushTarget(settings)));
    } catch (error) {
      throw asTicketSourceWriteError(error);
    }
  }

  /**
   * Walk every enabled repository once and answer one page.
   *
   * @param context - The source, opened.
   * @param since - The watermark to resume from, or undefined for a full import.
   * @returns The page, ascending by `sourceUpdatedAt`, with the watermark {@link watermarkOf}
   *   computes and `hasMore` set from whether any repository was cut short.
   * @throws {TicketSourceError} When GitHub could not be asked or refused. A page is all or
   *   nothing: the loop writes one transaction, and half a page with a full watermark would be
   *   a mirror that had silently skipped the other half.
   */
  private async walk(context: TicketSyncContext, since: Date | undefined): Promise<TicketPage> {
    const settings = readGithubConfig(context.config);
    const client = new GithubClient(
      context.organizationId,
      this.octokit(tokenOf(context)),
      this.budget,
    );
    const share = budgetPerRepo(settings.repos.length);
    const walks: RepoWalk[] = [];

    for (const repo of settings.repos) {
      walks.push(await this.walkRepo(client, settings.login, repo, since, share));
    }

    const tickets = walks
      .flatMap((walk) => [...walk.tickets])
      .sort((left, right) => left.sourceUpdatedAt.getTime() - right.sourceUpdatedAt.getTime());

    return {
      tickets,
      nextCursor: watermarkOf(walks),
      hasMore: walks.some((walk) => walk.capped),
    };
  }

  /**
   * Walk one repository's issues until its share is spent or GitHub runs out of them.
   *
   * @param client - K.3's client, which owns the pagination, the rate budget and the
   *   classification of a refusal.
   * @param owner - The account from `config.login`.
   * @param repo - The repository from `config.repos`.
   * @param since - The watermark, or undefined for a full import.
   * @param share - The most tickets this repository may contribute to the page.
   * @returns What it collected, and whether it stopped early.
   * @throws {TicketSourceError} When GitHub could not be asked or refused.
   *
   * No ETag is sent, which `GithubClient` would happily carry. There is nowhere to keep one:
   * the SPI stores a single opaque cursor per *source*, and a conditional request needs one
   * per repository per route. `since` is the cheaper guard anyway — a `304` and an empty array
   * both cost one request, and only the array can also say *nothing changed here but something
   * did over there*.
   */
  private async walkRepo(
    client: GithubClient,
    owner: string,
    repo: string,
    since: Date | undefined,
    share: number,
  ): Promise<RepoWalk> {
    const tickets: CanonicalTicket[] = [];
    let capped = false;

    try {
      for await (const page of client.pages<unknown>(ISSUES_ROUTE, query(owner, repo, since))) {
        for (const raw of page.items) {
          // The endpoint answers issues *and* pull requests, and a PR in the backlog is a bug
          // users see immediately. Dropped before mapping rather than after, so it never
          // becomes a skip a person has to read a log line about.
          if (isPullRequest(raw)) {
            continue;
          }

          const ticket = this.read(raw, owner, repo);

          if (ticket === undefined) {
            continue;
          }

          if (tickets.length >= share) {
            capped = true;
            break;
          }

          tickets.push(ticket);
        }

        if (capped) {
          break;
        }
      }
    } catch (error) {
      throw asTicketSourceError(error);
    }

    return { tickets, capped, frontier: tickets.at(-1)?.sourceUpdatedAt ?? null };
  }

  /**
   * Map one payload, reporting rather than failing the page when it cannot be read.
   *
   * A single malformed issue must not cost a workspace its whole sync — the other ninety-nine
   * on the page are fine, and a mirror that refused all of them would be stuck until somebody
   * fixed a tracker they may not own. `mapTicket` still throws for the caller that asked about
   * one payload; this is the walk's policy, not the mapper's.
   *
   * @param raw - One element of a page.
   * @param owner - The account, for the log line.
   * @param repo - The repository, for the log line.
   * @returns The ticket, or undefined when it was skipped.
   */
  private read(raw: unknown, owner: string, repo: string): CanonicalTicket | undefined {
    try {
      return mapGithubIssue(raw);
    } catch (error) {
      this.logger.warn(
        `${owner}/${repo}: skipped one issue this mirror cannot store.`,
        describeForLog(error),
      );

      return undefined;
    }
  }
}

/**
 * How many tickets each repository may contribute to one page.
 *
 * The page budget is **divided** rather than being a running total, and that is what makes the
 * watermark below safe: every enabled repository is asked on every cycle, so no repository can
 * sit unvisited behind a cap that a busier one keeps filling. One repository gets the whole
 * budget; fifty get ten each.
 *
 * @param repos - How many repositories are enabled. Always at least one — `readGithubConfig`
 *   refuses an empty list.
 * @returns The per-repository share, never below one.
 */
export function budgetPerRepo(repos: number): number {
  return Math.max(1, Math.floor(MAX_TICKETS_PER_SYNC / Math.max(1, repos)));
}

/**
 * What the page's walks entitle this provider to store as the next cursor.
 *
 * **The rule is the weakest frontier, not the newest ticket**, and this is the part a
 * multi-repository source gets wrong if it is written the obvious way. Each repository is walked
 * from the same `since`, so a repository that was cut short has seen everything only up to its
 * own last ticket. Advancing to the newest instant across the page would put the watermark past
 * tickets in *that* repository that nobody has fetched — and `since` is how they would have been
 * found. So:
 *
 * * any repository cut short → the **earliest** frontier among those, which every repository is
 *   provably complete up to;
 * * none cut short → the newest instant on the page, because every repository is complete;
 * * nothing seen at all → `null`, which the loop reads as *"no watermark to record"* and which
 *   leaves the stored cursor alone. It is **not** a way to clear one.
 *
 * The cost is that a repository which finished may be re-walked from an earlier point next
 * cycle. That is re-reading, not re-writing: the loop compares field by field and issues no
 * statement when nothing differs.
 *
 * @param walks - One per enabled repository, in the order they were walked.
 * @returns The cursor to store, or null.
 */
export function watermarkOf(walks: readonly RepoWalk[]): string | null {
  const frontiers = walks
    .filter((walk) => walk.capped)
    .map((walk) => walk.frontier)
    .filter((frontier): frontier is Date => frontier !== null);

  if (frontiers.length > 0) {
    return cursorOf(new Date(Math.min(...frontiers.map((frontier) => frontier.getTime()))));
  }

  const seen = walks
    .flatMap((walk) => [...walk.tickets])
    .map((ticket) => ticket.sourceUpdatedAt.getTime());

  return seen.length === 0 ? null : cursorOf(new Date(Math.max(...seen)));
}

/**
 * The query one repository's walk sends.
 *
 * `sort=updated&direction=asc` is load-bearing rather than tidy: it is what makes a page's
 * tickets exactly the ones at or before the cursor it returns, which is what makes the next
 * page a continuation instead of a restart.
 *
 * @param owner - The account.
 * @param repo - The repository.
 * @param since - The watermark, or undefined for a full import.
 * @returns The parameters for `GET /repos/{owner}/{repo}/issues`.
 */
export function query(
  owner: string,
  repo: string,
  since: Date | undefined,
): Record<string, unknown> {
  return {
    owner,
    repo,
    // Open only on a cold import — a backlog is what is open. Everything once a cursor exists,
    // because a close is a change and `state=open` cannot express one.
    state: since === undefined ? "open" : "all",
    ...(since === undefined ? {} : { since: cursorOf(since) }),
    sort: "updated",
    direction: "asc",
  };
}

/**
 * The token for this sync, or a refusal.
 *
 * @param context - The source, opened.
 * @returns The credential, trimmed.
 * @throws {TicketSourceError} `auth`, when there is none. GitHub's issues endpoint will serve
 *   public repositories unauthenticated, and this provider still requires a token: an
 *   unauthenticated poller gets sixty requests an hour shared across the host, which is a source
 *   that fails unpredictably rather than one that says what is wrong.
 */
function tokenOf(context: TicketSyncContext): string {
  const token = context.credentials === null ? "" : context.credentials.trim();

  if (token === "") {
    throw new TicketSourceError("auth", "this source has no GitHub token");
  }

  return token;
}

/**
 * Ask GitHub whether a token can see one repository.
 *
 * @param octokit - A client built for the token being tested.
 * @param owner - The account.
 * @param repo - The repository.
 * @returns Null when the repository answered, or the class and the words for a form when it did
 *   not. Nothing GitHub said is echoed: a tracker's error body quotes request headers, and the
 *   shortest path to a leaked token is a provider that repeats one.
 */
async function probeRepo(
  octokit: OctokitLike,
  owner: string,
  repo: string,
): Promise<{ errorClass: TicketSourceReadErrorClass; detail: string } | null> {
  try {
    await octokit.request(REPO_ROUTE, { owner, repo });

    return null;
  } catch (error) {
    const errorClass = classifyRefusal(error);

    return {
      errorClass,
      detail: `${owner}/${repo}: ${VALIDATION_DETAIL[errorClass]}`,
    };
  }
}

/** What a failed probe says about each class, in words a form renders. */
const VALIDATION_DETAIL: Readonly<Record<TicketSourceReadErrorClass, string>> = Object.freeze({
  auth: "GitHub rejected this token, or it is missing the repository scope",
  rate_limit: "this token's GitHub rate limit is spent; try again once it resets",
  not_found: "no such repository, or this token cannot see it",
  upstream: "GitHub did not answer",
});

/**
 * Which class a refusal to a *single* request belongs to.
 *
 * {@link classifyHttpStatus} does the general mapping, and there is exactly one status GitHub
 * reads differently: a `403` is `auth` for a token missing a scope and `rate_limit` when the
 * budget is spent, and the `x-ratelimit-remaining` header is the only thing that tells them
 * apart. K.3's client draws the same distinction on the sync path; this is it for the one call
 * that does not go through a client.
 *
 * @param error - Whatever the request rejected with.
 * @returns The class.
 */
function classifyRefusal(error: unknown): TicketSourceReadErrorClass {
  const status = statusOf(error);

  if (status === undefined) {
    return "upstream";
  }

  if (status === 403 && headerOf(error, REMAINING_HEADER) === "0") {
    return "rate_limit";
  }

  return classifyHttpStatus(status);
}

/**
 * An HTTP status off an Octokit rejection, if it carried one.
 *
 * @param error - Whatever the request rejected with.
 * @returns The status, or undefined when the call failed before an answer.
 */
function statusOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return undefined;
  }

  const { status } = error;

  return typeof status === "number" && status >= 300 ? status : undefined;
}

/**
 * One response header off an Octokit rejection.
 *
 * @param error - Whatever the request rejected with.
 * @param name - The header, lower-cased.
 * @returns Its value as a string, or undefined.
 */
function headerOf(error: unknown, name: string): string | undefined {
  const headers = (
    error as { response?: { headers?: Record<string, string | number | undefined> } }
  ).response?.headers;
  const value = headers?.[name];

  return value === undefined ? undefined : String(value);
}

/** What a redacted credential reads as in a `detail`. */
export const REDACTED = "[redacted]";

/**
 * Anything shaped like a GitHub token, in the middle of a sentence.
 *
 * K.3's `TOKEN_PREFIXES` and `LEGACY_TOKEN` rather than a second list — the grammar that
 * decides what may be *stored* is the grammar that decides what has to be *hidden*, and two
 * copies would mean a new prefix protected in one place only. Anchoring is deliberately dropped:
 * `isWellFormedToken` asks whether a whole string is a token, and this asks whether one is
 * buried in a message.
 */
const TOKEN_ANYWHERE = new RegExp(
  `(?:${TOKEN_PREFIXES.join("|")})[A-Za-z0-9_]+|\\b${LEGACY_TOKEN.source.replace(/^\^|\$$/g, "")}\\b`,
  "g",
);

/**
 * Remove anything token-shaped from a message before it becomes a `detail`.
 *
 * Q.3's last acceptance criterion is that *"credentials never appear in a response or a log
 * line"*, and this is the one place a message this module did not compose can reach one:
 * `GithubClient` describes a call that failed before an answer by quoting the underlying
 * error, and what that error says is a library's business. Nothing this provider writes
 * contains a token, so on every ordinary path this function returns its argument unchanged —
 * it is a net under the one rope it does not hold.
 *
 * @param detail - The words, as they arrived.
 * @returns The same words with any token-shaped run replaced by {@link REDACTED}.
 */
export function redactTokens(detail: string): string {
  return detail.replace(TOKEN_ANYWHERE, REDACTED);
}

/**
 * K.3's failure vocabulary, as the SPI's.
 *
 * Two taxonomies meet here and only here. `GithubApiError.failure` has five members because it
 * also names *"this workspace has no token"*, which is a state rather than a refusal;
 * `TicketSourceErrorClass` has four because §4 of `docs/TICKET_SOURCES.md` argues a tracker's
 * reader cannot act on more.
 *
 * @param error - Whatever a walk threw.
 * @param now - The clock, injectable for the suite that asserts the resume time.
 * @returns The error the loop will record. `detail` reaches a log; what reaches the column a
 *   settings page renders is composed from the class by `statusReasonFor`, so a `detail` cannot
 *   put a tracker's words on a screen.
 */
export function asTicketSourceError(error: unknown, now: Date = new Date()): TicketSourceError {
  if (TicketSourceError.is(error)) {
    return error;
  }

  if (!(error instanceof GithubApiError)) {
    return new TicketSourceError(
      "upstream",
      "the GitHub walk failed in a way it does not describe: " +
        redactTokens(error instanceof Error ? error.message : String(error)),
    );
  }

  const detail = redactTokens(error.detail);

  switch (error.failure) {
    case GITHUB_FAILURES.rateLimited:
      // The one piece of provider knowledge that reaches a person unchanged, because there is
      // no neutral way to say *when*. `statusReasonFor` turns it into `rate limited until
      // 14:20 UTC`, which is the honest source status this ticket asks for.
      return new TicketSourceError("rate_limit", detail, resumeAt(error, now));
    case GITHUB_FAILURES.unauthorized:
    case GITHUB_FAILURES.notConfigured:
      return new TicketSourceError("auth", detail);
    case GITHUB_FAILURES.notFound:
      return new TicketSourceError("not_found", detail);
    default:
      return new TicketSourceError("upstream", detail);
  }
}

/**
 * K.3's failure vocabulary, as the SPI's — **for a write**.
 *
 * {@link asTicketSourceError}'s sibling, and the reason it exists is the status K.3's client now
 * carries: a `403` with budget remaining is a token that may read and not write (`permission`,
 * where a read says `auth`), and a `422` is GitHub refusing the payload (`validation`, where the
 * five reasons say `upstream_error`). A rate limit and a failure before any answer read exactly as
 * they do on the read path.
 *
 * @param error - Whatever a write threw.
 * @param now - The clock, for the resume time.
 * @returns The error the push service will record.
 */
export function asTicketSourceWriteError(
  error: unknown,
  now: Date = new Date(),
): TicketSourceError {
  if (
    !(error instanceof GithubApiError) ||
    error.httpStatus === undefined ||
    error.failure === GITHUB_FAILURES.rateLimited
  ) {
    const failure = asTicketSourceError(error, now);

    return error instanceof GithubApiError && error.httpStatus !== undefined
      ? new TicketSourceError(failure.errorClass, failure.detail, failure.retryAt, error.httpStatus)
      : failure;
  }

  return new TicketSourceError(
    classifyWriteHttpStatus(error.httpStatus),
    redactTokens(error.detail),
    null,
    error.httpStatus,
  );
}

/**
 * When a rate-limited source may be polled again.
 *
 * @param error - The rate-limit failure, which carries the guard's own wait.
 * @param now - The clock.
 * @returns The instant, or null when GitHub gave no wait to compute one from.
 */
function resumeAt(error: GithubApiError, now: Date): Date | null {
  return error.retryAfterSeconds === undefined
    ? null
    : new Date(now.getTime() + error.retryAfterSeconds * 1000);
}

/**
 * A thrown refusal, as the result `validateConfig` must answer with instead.
 *
 * @param error - What `readGithubConfig` threw.
 * @returns The failure, carrying the same class and the same words.
 */
function asValidationFailure(error: unknown): TicketSourceValidation {
  const failure = asTicketSourceError(error);

  return { status: "failed", errorClass: failure.errorClass, detail: failure.detail };
}
