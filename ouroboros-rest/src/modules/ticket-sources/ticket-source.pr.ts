/**
 * The PR half of the ticket-source SPI — what a git host says it can do with pull requests, and
 * the values that cross the interface when it does.
 *
 * AX.1 ([#357](https://github.com/NobuData/ouroboros/issues/357)): *the third capability family*.
 * WF-Q reads tickets through this SPI and AL.2 ([#278](https://github.com/NobuData/ouroboros/issues/278))
 * extended it to write them; PRs join the same discipline rather than getting a GitHub-only module
 * (the issue's option 1-A). `ticket-source.provider.ts` holds the members (`PrCapableProvider`);
 * this file holds everything those members take and answer, plus the pure rules every provider and
 * the conformance kit apply the same way.
 *
 * ```
 * capabilities().pr = {
 *   pullRequests     boolean                         — the gate for every member
 *   create           boolean                         — else createPR answers null
 *   mergeStrategies  ('merge' | 'squash' | 'rebase')[] — mergePR refuses anything else, before any call
 *   reviews          boolean                         — else requestReview answers null
 *   inlineReviews    boolean                         — else createReview answers null
 *   events           'poll' | 'webhook' | 'none'     — poll for the MVP; webhook reserved for #122
 * }
 * createPR(ctx, {branch, base, title, body, draft?}) → { number, url, draft } | null  idempotent by branch → base
 * getPR(ctx, n)                                 → PullRequestSnapshot
 * syncPR(ctx, n, knownHeadSha)                  → { pr, revision | null }     revision when the head sha moved
 * mergePR(ctx, n, {strategy, message, deleteBranch}) → { sha, branchDeleted, closures[] }
 * commentPR(ctx, n, {key, body})                → { commentId, url, mode }   edits, never re-posts
 * requestReview(ctx, n, user)                   → { requested } | null
 * createReview(ctx, n, {key, commitSha, body, comments[]}) → { reviewId, url, mode } | null   a COMMENT, once per key
 * listFeedback(ctx, n)                          → { entries[], truncated }   what people asked for, read only
 * prEvents(ctx, cursor)                         → { events[], nextCursor, hasMore }
 * ```
 *
 * ---------------------------------------------------------------------------
 * **Why merging goes through the host, never around it.** The issue's option 1-C — pushing our own
 * merge commits — is rejected explicitly: it would bypass branch protection, merge queues, required
 * checks and the host's audit trail. `mergePR` asks the host to merge, and a host that refuses
 * (checks red, protection unmet) answers a classified `validation` refusal rather than a merge.
 *
 * **Why comments are edited, not re-posted** — decision **V9**, the O.5 pattern. A PR carrying
 * fourteen near-identical evidence comments is worse than one carrying none. So a published
 * comment carries a marker line ({@link prCommentMarker}) keyed by the caller, and a second
 * publish under the same key edits the comment the marker finds. The conformance kit publishes
 * twice and counts.
 *
 * **Why issue closure is verified, not assumed.** `Closes #482` in a merge message closes the issue
 * only when the host decides it should — GitHub ignores the keyword on a merge into a non-default
 * branch and across repositories it cannot see. {@link MergePrResult.closures} is what the host
 * *actually* did to every referenced issue, read back after the merge, so the merge executor can
 * report a failure to close instead of claiming a close that never happened.
 *
 * **Why the flags are a total shape**, when the issue sketches two as optional: the write file's
 * argument, unchanged. {@link NO_PR_CAPABILITIES} is the one-line answer of a provider with no PRs
 * (every ticket tracker), so totality costs it nothing.
 *
 * **Why an absent sub-capability answers `null`.** `createPR` under `create: false` and
 * `requestReview` under `reviews: false` are configurations, not crashes — AL.2's rule for
 * `ensureMilestone`, kept. `mergePR` is the exception: a strategy the host does not advertise is a
 * caller's mistake, refused as `validation` **before any request is sent**.
 *
 * **Why a review has no event.** `createReview` (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)) posts what a model found, and a
 * model's findings are comments — never an approval and never a request for changes, which are a
 * person's or a gate's to give. So {@link PrReviewInput} carries no event at all: there is nothing
 * a caller could set to ask for one, and every provider posts {@link PR_REVIEW_EVENT}. A review is
 * also **posted once per key** — its body carries the key's marker, and a second call under the
 * same key finds it and posts nothing, because a host cannot edit a review's inline comments as it
 * can a conversation comment.
 *
 * PR semantics differ per host — GitLab approvals are not GitHub reviews, squash options differ —
 * and `docs/TICKET_SOURCES.md` § 7b keeps the per-host mapping table. No host's SDK and no provider
 * is imported here (decision **P5**).
 */

import { TicketSourceError } from "./ticket-source.errors";

/** How a host may merge a PR. The three every host in V030's git-host set names. */
export type MergeStrategy = "merge" | "squash" | "rebase";

/** The three as values, in the order the merge plan's selector draws them. */
export const MERGE_STRATEGIES = [
  "merge",
  "squash",
  "rebase",
] as const satisfies readonly MergeStrategy[];

/**
 * How a provider learns that a PR changed.
 *
 * `poll` is the MVP's — {@link PrCapableProvider.prEvents} walks a cursor, the established intake
 * pattern. `webhook` is the slot reserved for the GitHub App ([#122](https://github.com/NobuData/ouroboros/issues/122));
 * no delivery endpoint exists yet, so {@link prCapabilityViolations} refuses it until one does.
 * `none` is a provider without PRs.
 */
export type PrEventMode = "poll" | "webhook" | "none";

/** The three as values. */
export const PR_EVENT_MODES = ["poll", "webhook", "none"] as const satisfies readonly PrEventMode[];

/** What a provider can do with pull requests. See this file's header for why every flag is required. */
export interface TicketSourcePrCapabilities {
  /**
   * Whether this provider implements `PrCapableProvider`.
   *
   * **The gate for everything else** — every other flag is off when this is, and the registry
   * refuses a declaration that disagrees with the members at boot.
   */
  readonly pullRequests: boolean;
  /** Whether `createPR` opens anything. `false` makes it answer `null`. */
  readonly create: boolean;
  /**
   * The strategies `mergePR` accepts — the host's advertised list. Non-empty on a provider with
   * PRs, one entry per strategy.
   */
  readonly mergeStrategies: readonly MergeStrategy[];
  /** Whether `requestReview` asks anybody. `false` makes it answer `null`. */
  readonly reviews: boolean;
  /**
   * Whether `createReview` posts a review with comments on lines of the diff (FQ.2, #2115).
   * `false` makes it answer `null` — a host with pull requests and no line comments is a
   * configuration, not a crash.
   */
  readonly inlineReviews: boolean;
  /** How changes are learned. `none` exactly when {@link pullRequests} is false. */
  readonly events: PrEventMode;
}

/**
 * The declaration of a provider without pull requests — every ticket tracker's `pr`.
 *
 * Frozen, list included, so a provider returning it cannot have it edited under another's feet.
 */
export const NO_PR_CAPABILITIES: TicketSourcePrCapabilities = Object.freeze({
  pullRequests: false,
  create: false,
  mergeStrategies: Object.freeze([]),
  reviews: false,
  inlineReviews: false,
  events: "none",
});

/** Where a PR stands on its host. The verification plane's refinements (V052) are not the host's. */
export type HostPrState = "open" | "closed" | "merged";

/** One changed file — a row of the changed-files card, and one entry of `pr_revisions.files`. */
export interface PrFileChange {
  /** The path, repository-relative. Non-blank; one entry per path. */
  readonly path: string;
  /** Lines added. A whole number ≥ 0. */
  readonly additions: number;
  /** Lines deleted. A whole number ≥ 0. */
  readonly deletions: number;
}

/**
 * A PR as its host reports it right now — V052's sync-owned `pull_requests` columns and nothing the
 * verification plane owns.
 */
export interface PullRequestSnapshot {
  /** The host's number — `pull_requests.external_number`. A whole number ≥ 1. */
  readonly number: number;
  /** The PR's page — `external_url`. `https` with a host. */
  readonly url: string;
  /** The title. Non-blank. */
  readonly title: string;
  /** The description, or null. Where a host reads closing keywords from alongside the merge message. */
  readonly body: string | null;
  /** Open, closed or merged. */
  readonly state: HostPrState;
  /** The branch it merges from — `loop/482-canbus-flake`. */
  readonly headBranch: string;
  /** The branch it merges into — `main`. */
  readonly baseBranch: string;
  /** The head commit — 7 to 40 lowercase hex, `pr_revisions.head_sha`'s grammar. */
  readonly headSha: string;
  /** Lines added across the PR. */
  readonly additions: number;
  /** Lines deleted across the PR. */
  readonly deletions: number;
  /** Files changed across the PR. */
  readonly changedFiles: number;
  /** When it merged; set exactly when {@link state} is `merged`. */
  readonly mergedAt: Date | null;
  /** The host login that merged it, or null — only ever set on a merged PR. */
  readonly mergedBy: string | null;
  /**
   * Whether the host could merge it now without a conflict — `false` for a conflict, `null` while
   * the host has not worked it out yet (GitHub computes it in the background) and on a PR that is
   * not open. The merge executor's re-check (AX.4, [#360](https://github.com/NobuData/ouroboros/issues/360))
   * refuses on `false` rather than asking the host to merge a conflict.
   */
  readonly mergeable: boolean | null;
  /**
   * Whether the host holds it as a draft — one that cannot merge until someone marks it ready.
   * The mirror writes it on every sync (V152, DI.3
   * [#1311](https://github.com/NobuData/ouroboros/issues/1311)); a host without drafts answers
   * `false`.
   */
  readonly draft: boolean;
  /**
   * `owner/name` of the repository the head branch lives in — the PR's own repository for an
   * ordinary PR, another one for a PR from a fork, and `null` when the host no longer has it (a
   * deleted fork). The mirror writes it on every sync (V161, FQ.1
   * [#2114](https://github.com/NobuData/ouroboros/issues/2114)); a run may push to a PR's head
   * branch only when this names the repository the PR targets.
   */
  readonly headRepository: string | null;
  /** When the host last changed it. */
  readonly updatedAt: Date;
}

/** A push, as `syncPR` detected it — the sync-owned columns of one `pr_revisions` row. */
export interface PrRevisionSnapshot {
  /** The head after the push. Equal to the snapshot's {@link PullRequestSnapshot.headSha}. */
  readonly headSha: string;
  /**
   * When the host saw the push. A host that reports no push time (GitHub's PR API does not)
   * answers the PR's last-updated instant at the sync that detected it.
   */
  readonly pushedAt: Date;
  /** The changed-files card's rows — the PR's files at this head. */
  readonly files: readonly PrFileChange[];
  /** A bounded diff sample ({@link MAX_DIFF_EXCERPT}), or null when the host gave no patch text. */
  readonly diffExcerpt: string | null;
}

/** What `syncPR` answers. */
export interface PrSyncResult {
  /** The PR now. */
  readonly pr: PullRequestSnapshot;
  /**
   * The new revision — non-null exactly when the head sha differs from the one the caller already
   * holds (or the caller holds none). **Revision detection is by head-sha change**, never by time.
   */
  readonly revision: PrRevisionSnapshot | null;
}

/** A PR to open. */
export interface CreatePrInput {
  /** The branch to merge from. Must already exist on the host. */
  readonly branch: string;
  /** The branch to merge into. Different from {@link branch}. */
  readonly base: string;
  /** The title. Non-blank. */
  readonly title: string;
  /** The description, or null. */
  readonly body: string | null;
  /**
   * Open it as a draft — a PR that cannot merge until someone marks it ready. Absent means not.
   * While the workspace's dry-run policy is active (BA.3, #382) the PR plane's opener forces it on,
   * whatever the caller asked.
   */
  readonly draft?: boolean;
}

/** A PR that exists on a host. */
export interface PrRef {
  /** Its number. */
  readonly number: number;
  /** Its page. */
  readonly url: string;
  /**
   * Whether the host holds it as a draft. An existing open PR answered for the same branch and base
   * keeps whatever it already was — `createPR` never converts one.
   */
  readonly draft: boolean;
}

/** How to merge. */
export interface MergePrInput {
  /** One of the provider's advertised {@link TicketSourcePrCapabilities.mergeStrategies}. */
  readonly strategy: MergeStrategy;
  /**
   * The merge message — `fix(can): … Closes #482.` Its first line is the commit title and the
   * rest the commit body, on hosts that take the two apart. Non-blank.
   */
  readonly message: string;
  /** Whether to delete the head branch once merged — the merge plan's `delete branch`. */
  readonly deleteBranch: boolean;
}

/** What the host did to one issue a merge referenced with a closing keyword. */
export interface IssueClosure {
  /** The reference as written — `#482`, or `acme/other#7` across repositories. */
  readonly reference: string;
  /** Whether the issue is closed now, read back from the host after the merge. */
  readonly closed: boolean;
  /** Why it is not, in words fit for a report — or null when it is closed. */
  readonly detail: string | null;
}

/** What `mergePR` did. */
export interface MergePrResult {
  /** The merge commit, or null when the host did not say. */
  readonly sha: string | null;
  /** Whether the PR was already merged before this call — a retried merge is not a second merge. */
  readonly alreadyMerged: boolean;
  /** Whether the head branch is gone. `false` when not asked, or when the host refused to delete it. */
  readonly branchDeleted: boolean;
  /** One entry per issue the message or description closes by keyword — **verified**, not assumed. */
  readonly closures: readonly IssueClosure[];
}

/** A comment to publish, idempotently. */
export interface PrCommentInput {
  /**
   * The caller's key — the evidence comment's, a gate's. **The dedupe contract**: a second publish
   * with the same key edits the first comment. {@link PR_COMMENT_KEY}'s grammar.
   */
  readonly key: string;
  /** The Markdown to publish. Non-blank. */
  readonly body: string;
}

/** How a publish landed. */
export type PrCommentMode = "created" | "edited" | "unchanged";

/** What `commentPR` did. */
export interface PrCommentResult {
  /** The host's id for the comment — the same on every publish under one key. */
  readonly commentId: string;
  /**
   * The comment's page on the host — what a waiver's `waived · annotated on PR ↗` pill links to
   * (AX.3, [#359](https://github.com/NobuData/ouroboros/issues/359)). `null` when the host did not
   * say; never composed from a guess at the host's URL scheme.
   */
  readonly url: string | null;
  /** `created` the first time, `edited` when the body changed, `unchanged` when it did not. */
  readonly mode: PrCommentMode;
}

/** What `requestReview` did. */
export interface ReviewRequestResult {
  /** The logins now asked to review — including any already asked. */
  readonly requested: readonly string[];
}

/** One comment of a review, on one line of the PR's diff. */
export interface PrReviewComment {
  /** The changed file, repository-relative. Non-blank. */
  readonly path: string;
  /** The line in the file's new version the comment sits on. A whole number ≥ 1. */
  readonly line: number;
  /** The Markdown. Non-blank. */
  readonly body: string;
}

/**
 * A review to post, once (FQ.2, [#2115](https://github.com/NobuData/ouroboros/issues/2115)).
 *
 * **There is no event here on purpose** — see this file's header. Every review is a comment.
 */
export interface PrReviewInput {
  /**
   * The caller's key — one per thing reviewed, so it names the head commit. **The dedupe
   * contract**: a second post under the same key posts nothing. {@link PR_COMMENT_KEY}'s grammar.
   */
  readonly key: string;
  /** The head commit the comments' lines are read against. {@link HEAD_SHA}'s shape. */
  readonly commitSha: string;
  /** The review's own Markdown, above its comments. Non-blank. */
  readonly body: string;
  /** The inline comments, at most {@link MAX_REVIEW_COMMENTS}. May be empty. */
  readonly comments: readonly PrReviewComment[];
}

/** How a review landed: posted by this call, or already there under the key. */
export type PrReviewMode = "created" | "unchanged";

/** What `createReview` did. */
export interface PrReviewResult {
  /** The host's id for the review — the same on every call under one key. */
  readonly reviewId: string;
  /** The review's page on the host, or `null` when the host did not say. */
  readonly url: string | null;
  /** `created` the first time, `unchanged` on every call after it. */
  readonly mode: PrReviewMode;
}

/**
 * The one event a review is ever posted with. Not a parameter anywhere: a provider that could be
 * asked for another would be a provider that could approve.
 */
export const PR_REVIEW_EVENT = "COMMENT";

/** The most inline comments one review carries. */
export const MAX_REVIEW_COMMENTS = 50;

/**
 * Refuse a review no host should be sent — **before any request is**.
 *
 * Every provider calls this first thing in `createReview`, so the rules are one set rather than one
 * per host.
 *
 * @param review - What the caller asked to post.
 * @returns The review's body with its key's marker — what the provider posts and later looks for.
 * @throws {TicketSourceError} `validation`, for a bad key, a commit that is not a sha, a blank body,
 *   too many comments, or a comment with a blank path or body or a line that is not a whole number ≥ 1.
 */
export function reviewBodyOf(review: PrReviewInput): string {
  const body = withPrCommentMarker(review.body, review.key);

  if (!HEAD_SHA.test(review.commitSha)) {
    throw new TicketSourceError("validation", "a review names the head commit it is about");
  }

  if (review.comments.length > MAX_REVIEW_COMMENTS) {
    throw new TicketSourceError(
      "validation",
      `a review carries at most ${String(MAX_REVIEW_COMMENTS)} comments`,
    );
  }

  for (const comment of review.comments) {
    if (comment.path.trim() === "" || comment.body.trim() === "") {
      throw new TicketSourceError("validation", "a review comment needs a path and a body");
    }

    if (!Number.isInteger(comment.line) || comment.line < 1) {
      throw new TicketSourceError("validation", "a review comment sits on a line numbered from 1");
    }
  }

  return body;
}

/** Where on a PR a piece of feedback was written. */
export type PrFeedbackSource = "description" | "review" | "inline" | "conversation";

/** Every {@link PrFeedbackSource}, in the order a PR is read: what it says, then what was said. */
export const PR_FEEDBACK_SOURCES = [
  "description",
  "review",
  "inline",
  "conversation",
] as const satisfies readonly PrFeedbackSource[];

/**
 * How the host says an author stands to the repository — the host's own word, reduced to what a
 * trust rule needs. `other` is everyone the host knows and does not place among the three
 * (a first-time contributor, a stranger); `null` is a host that does not say.
 */
export type PrAuthorAssociation = "owner" | "member" | "collaborator" | "other";

/**
 * One thing somebody wrote on a PR (FQ.3, [#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * Read as written and **never interpreted here**: whether it asks for anything, and whether its
 * author may ask, are the caller's to decide.
 */
export interface PrFeedbackEntry {
  /** The host's id, prefixed by the source so the four id spaces cannot collide. */
  readonly id: string;
  /** Where it was written. */
  readonly source: PrFeedbackSource;
  /** The author's login, or `null` when the host names none (a deleted account). */
  readonly author: string | null;
  /** How the host places the author, or `null` when it does not say. */
  readonly association: PrAuthorAssociation | null;
  /** The Markdown, as written. Never blank — a blank entry is not listed. */
  readonly body: string;
  /** `inline` only: the file the comment sits in. `null` otherwise. */
  readonly path: string | null;
  /**
   * `inline` only: the line of the file's new version the comment sits on **at the PR's current
   * head**, or `null` when the host can no longer place it there ({@link outdated}).
   */
  readonly line: number | null;
  /** `inline` only: the first line of a multi-line comment, else `null`. */
  readonly startLine: number | null;
  /** `inline` only: the code the comment was written on has changed since. */
  readonly outdated: boolean;
  /** When it was written — or, for the description, when the PR last changed. */
  readonly writtenAt: Date;
  /** Its page on the host, or `null`. */
  readonly url: string | null;
}

/** What `listFeedback` answers. */
export interface PrFeedback {
  /** The description first, then everything else oldest first. */
  readonly entries: readonly PrFeedbackEntry[];
  /** Whether the host held more than {@link MAX_FEEDBACK_ENTRIES}, so the newest were left out. */
  readonly truncated: boolean;
}

/** The most entries one `listFeedback` answers — a PR with more is not one a run can work through. */
export const MAX_FEEDBACK_ENTRIES = 500;

/**
 * Order feedback and hold it to {@link MAX_FEEDBACK_ENTRIES} — every provider's last step.
 *
 * @param entries - What the host held, in any order, blank bodies included.
 * @returns The description first, then the rest oldest first — a review before the inline comments
 *   it was submitted with, and ties by id, so the order is the same on every read; blank entries
 *   dropped; cut to the limit.
 */
export function feedbackOf(entries: readonly PrFeedbackEntry[]): PrFeedback {
  const written = entries.filter((entry) => entry.body.trim() !== "");
  const first = (entry: PrFeedbackEntry): number => (entry.source === "description" ? 0 : 1);
  const place = (entry: PrFeedbackEntry): number => PR_FEEDBACK_SOURCES.indexOf(entry.source);
  const ordered = [...written].sort(
    (a, b) =>
      first(a) - first(b) ||
      a.writtenAt.getTime() - b.writtenAt.getTime() ||
      place(a) - place(b) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  return {
    entries: ordered.slice(0, MAX_FEEDBACK_ENTRIES),
    truncated: ordered.length > MAX_FEEDBACK_ENTRIES,
  };
}

/** One change to one PR — a hint to `syncPR` it, never the change itself. */
export interface PrEvent {
  /** The PR. */
  readonly number: number;
  /** Where it stands. */
  readonly state: HostPrState;
  /** When the host changed it. */
  readonly updatedAt: Date;
}

/** One poll of `prEvents`. */
export interface PrEventPage {
  /** The changes, oldest first. A PR may appear again on a later page; `syncPR` is idempotent. */
  readonly events: readonly PrEvent[];
  /** What to pass next time. Opaque — the loop never interprets it, as with ticket cursors. */
  readonly nextCursor: string;
  /** Whether more changes were waiting than this page carried. */
  readonly hasMore: boolean;
}

/** The longest diff sample a revision keeps — `pr_revisions_diff_excerpt_bounded`'s 16 KiB. */
export const MAX_DIFF_EXCERPT = 16_384;

/** The grammar a comment key is held to — one marker line that cannot close its HTML comment. */
export const PR_COMMENT_KEY = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$/;

/** `pr_revisions_head_sha_shape`, as a pattern. */
export const HEAD_SHA = /^[0-9a-f]{7,40}$/;

/**
 * Everything wrong with a `capabilities().pr` declaration, judged on its own.
 *
 * Shared by `TicketSourceRegistry` (refuses at boot) and the conformance kit (reports in a test run)
 * — one rule, two places it is enforced.
 *
 * @param pr - The declaration. `unknown`, for the write file's reason.
 * @returns The violations. Empty means a total, coherent declaration.
 */
export function prCapabilityViolations(pr: unknown): string[] {
  if (typeof pr !== "object" || pr === null || Array.isArray(pr)) {
    return ["capabilities().pr must be an object — NO_PR_CAPABILITIES says no"];
  }

  const declared = pr as Record<string, unknown>;
  const violations: string[] = [];

  for (const flag of ["pullRequests", "create", "reviews", "inlineReviews"] as const) {
    if (typeof declared[flag] !== "boolean") {
      violations.push(`capabilities().pr.${flag} must be a boolean — false is an answer`);
    }
  }

  const strategies = declared.mergeStrategies;

  if (
    !Array.isArray(strategies) ||
    strategies.some((strategy) => !(MERGE_STRATEGIES as readonly unknown[]).includes(strategy)) ||
    new Set(strategies).size !== strategies.length
  ) {
    violations.push(
      `capabilities().pr.mergeStrategies must list each of ${MERGE_STRATEGIES.join(", ")} at most once`,
    );
  }

  if (!(PR_EVENT_MODES as readonly unknown[]).includes(declared.events)) {
    violations.push(`capabilities().pr.events must be one of ${PR_EVENT_MODES.join(", ")}`);
  }

  if (violations.length > 0) {
    return violations;
  }

  const list = strategies as readonly MergeStrategy[];

  if (declared.pullRequests === true) {
    if (list.length === 0) {
      violations.push(
        "capabilities().pr.mergeStrategies is empty — a host with PRs merges somehow",
      );
    }

    if (declared.events === "none") {
      violations.push(
        "capabilities().pr.events is none but pullRequests is true — poll is the MVP's",
      );
    }

    if (declared.events === "webhook") {
      violations.push(
        "capabilities().pr.events is webhook, which is reserved for the GitHub App (#122) — no " +
          "delivery endpoint exists yet, so declare poll",
      );
    }

    return violations;
  }

  // Coherence: nothing can be created, merged, reviewed or watched without PRs.
  for (const flag of ["create", "reviews", "inlineReviews"] as const) {
    if (declared[flag] === true) {
      violations.push(`capabilities().pr.${flag} is true but pullRequests is false`);
    }
  }

  if (list.length > 0) {
    violations.push("capabilities().pr.mergeStrategies is non-empty but pullRequests is false");
  }

  if (declared.events !== "none") {
    violations.push(
      `capabilities().pr.events is ${String(declared.events)} but pullRequests is false — a ` +
        "provider without PRs watches none",
    );
  }

  return violations;
}

/**
 * Refuse a strategy the host does not advertise — **before any request is sent**.
 *
 * Every provider calls this first thing in `mergePR`, so the criterion *"a strategy the host does
 * not advertise is rejected before any API call"* is one rule rather than one per host.
 *
 * @param pr - The provider's `capabilities().pr`.
 * @param strategy - What the caller asked for. `unknown`, because a merge plan row is text.
 * @returns The strategy, narrowed.
 * @throws {TicketSourceError} `validation`, naming what the host does advertise.
 */
export function assertAdvertisedStrategy(
  pr: TicketSourcePrCapabilities,
  strategy: unknown,
): MergeStrategy {
  if (!(pr.mergeStrategies as readonly unknown[]).includes(strategy)) {
    throw new TicketSourceError(
      "validation",
      `the host does not advertise the ${String(strategy)} merge strategy — it offers ` +
        (pr.mergeStrategies.length === 0 ? "none" : pr.mergeStrategies.join(", ")),
    );
  }

  return strategy as MergeStrategy;
}

/**
 * The marker line a published comment carries — see this file's header on decision V9.
 *
 * @param key - The caller's key.
 * @returns `<!-- ouroboros:pr-comment <key> -->`.
 * @throws {TicketSourceError} `validation`, for a key {@link PR_COMMENT_KEY} refuses or one holding
 *   `--`, which would close the comment early.
 */
export function prCommentMarker(key: string): string {
  if (!PR_COMMENT_KEY.test(key) || key.includes("--")) {
    throw new TicketSourceError(
      "validation",
      `a comment key must match ${PR_COMMENT_KEY.source} and hold no "--"`,
    );
  }

  return `<!-- ouroboros:pr-comment ${key} -->`;
}

/**
 * The body a comment is published with: what the caller wrote, then its marker on its own line.
 *
 * @param body - The Markdown. Non-blank.
 * @param key - The caller's key.
 * @returns The body with the marker.
 * @throws {TicketSourceError} `validation`, for a blank body or a key {@link prCommentMarker} refuses.
 */
export function withPrCommentMarker(body: string, key: string): string {
  const marker = prCommentMarker(key);

  if (body.trim() === "") {
    throw new TicketSourceError("validation", "a comment needs a body");
  }

  return `${body.trimEnd()}\n\n${marker}`;
}

/**
 * Whether a comment carries a key's marker as a whole line.
 *
 * @param body - A comment's body, or null.
 * @param key - The key.
 * @returns `true` when one trimmed line is exactly the marker — a marker quoted mid-sentence is not one.
 */
export function hasPrCommentMarker(body: string | null | undefined, key: string): boolean {
  const marker = prCommentMarker(key);

  return (body ?? "").split("\n").some((line) => line.trim() === marker);
}

/** A marker line, whatever its key. */
const ANY_PR_COMMENT_MARKER = /^<!-- ouroboros:pr-comment ([A-Za-z0-9][A-Za-z0-9:._-]{0,127}) -->$/;

/**
 * The key of the marker a comment carries — which says the comment is one Ouroboros published.
 *
 * @param body - A comment's body, or null.
 * @returns The key of the first whole-line marker, or `null` when the body has none. A marker is
 *   text anybody can type, so this says what a comment *claims*; whether its author may claim it
 *   is the caller's to check.
 */
export function prCommentKeyOf(body: string | null | undefined): string | null {
  for (const line of (body ?? "").split("\n")) {
    const found = ANY_PR_COMMENT_MARKER.exec(line.trim());

    if (found !== null) {
      return found[1] ?? null;
    }
  }

  return null;
}

/** An issue a closing keyword names. */
export interface ClosingReference {
  /** The reference as written — `#482` or `acme/other#7`. */
  readonly reference: string;
  /** The repository's owner, or null for the PR's own repository. */
  readonly owner: string | null;
  /** The repository, or null for the PR's own. */
  readonly repo: string | null;
  /** The issue number. */
  readonly number: number;
}

/**
 * A closing keyword, then a same-repository or `owner/repo` reference. GitHub's and GitLab's
 * keyword sets agree on these nine words.
 */
const CLOSING_KEYWORD =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+((?:([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+))?#([1-9]\d{0,9}))\b/gi;

/**
 * Every issue some text closes by keyword — `Closes #482.`, `fixes acme/other#7`.
 *
 * @param texts - The merge message and the PR description; nulls are skipped.
 * @returns The references, in order of first appearance, each once.
 */
export function closingReferences(...texts: readonly (string | null)[]): ClosingReference[] {
  const found = new Map<string, ClosingReference>();

  for (const text of texts) {
    for (const match of (text ?? "").matchAll(CLOSING_KEYWORD)) {
      const [, reference, owner, repo, number] = match;
      const key = reference.toLowerCase();

      if (!found.has(key)) {
        found.set(key, {
          reference,
          owner: owner ?? null,
          repo: repo ?? null,
          number: Number(number),
        });
      }
    }
  }

  return [...found.values()];
}

/**
 * A revision's diff sample — patches in file order, cut at {@link MAX_DIFF_EXCERPT}.
 *
 * @param patches - Each file's path and patch text, or null where the host gave none (a binary).
 * @returns The sample, or null when there was no patch text at all.
 */
export function diffExcerptOf(
  patches: readonly { readonly path: string; readonly patch: string | null }[],
): string | null {
  const parts = patches
    .filter((file) => file.patch !== null && file.patch !== "")
    .map((file) => `--- ${file.path}\n${file.patch ?? ""}`);

  if (parts.length === 0) {
    return null;
  }

  const joined = parts.join("\n");

  return joined.length <= MAX_DIFF_EXCERPT ? joined : joined.slice(0, MAX_DIFF_EXCERPT);
}

/**
 * Everything wrong with a files snapshot — `ouroboros.pr_revision_files_valid()`'s rule, in
 * TypeScript, so a provider's answer is refused in a test run rather than by a CHECK in production.
 *
 * @param files - What a provider answered. `unknown`, for the kit.
 * @param at - What to prefix every sentence with.
 * @returns The violations.
 */
export function prFileViolations(files: unknown, at: string): string[] {
  if (!Array.isArray(files)) {
    return [`${at}: files must be an array`];
  }

  const violations: string[] = [];
  const paths = new Set<string>();

  for (const file of files as unknown[]) {
    const { path, additions, deletions } = (file ?? {}) as Record<string, unknown>;

    if (typeof path !== "string" || path.trim() === "") {
      violations.push(`${at}: every file needs a non-blank path`);
      continue;
    }

    for (const [name, count] of [
      ["additions", additions],
      ["deletions", deletions],
    ] as const) {
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        violations.push(`${at}: ${path}'s ${name} must be a whole number ≥ 0`);
      }
    }

    if (paths.has(path)) {
      violations.push(`${at}: ${path} is listed twice — one entry per path`);
    }

    paths.add(path);
  }

  return violations;
}
