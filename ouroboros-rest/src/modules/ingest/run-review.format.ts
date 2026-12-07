/**
 * What a review run's findings look like on the host — FQ.2
 * ([#2115](https://github.com/NobuData/ouroboros/issues/2115)).
 *
 * Pure text, composed here once: the engine sends findings as data (`path`, `line`, `severity`,
 * `body`, optional `replacement`) and never Markdown, so what reaches a pull request has one
 * author and one shape.
 *
 * ```
 * the review       "Ouroboros code review of `abc1234` — 1 critical, 2 suggestions, 0 nits."
 *   inline × N     **🔴 Critical** — what is wrong and why
 *                  ```suggestion
 *                  the corrected line
 *                  ```
 * the summary      counts by severity · dropped · workflow version · model · head commit
 * ```
 *
 * **Attribution comes from the run, not from the model's prose.** The workflow tag and version
 * are the run row's pin, and the model is the id the run's own transcript recorded — neither is
 * something a prompt, or a pull request's text, can change.
 */

/** How bad a finding is. */
export const REVIEW_SEVERITIES = ["critical", "suggestion", "nit"] as const;

/** One of {@link REVIEW_SEVERITIES}. */
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number];

/** The severities that make a review one with something to fix — what the chain reads. */
export const ACTIONABLE_SEVERITIES: readonly ReviewSeverity[] = ["critical", "suggestion"];

/** The tag each severity's comment opens with — the `code-review` skill's own three. */
export const SEVERITY_TAGS: Readonly<Record<ReviewSeverity, string>> = {
  critical: "🔴 Critical",
  suggestion: "🟡 Suggestion",
  nit: "🟢 Nit",
};

/** One finding, as the engine reports it. */
export interface ReviewFinding {
  /** The changed file, repository-relative. */
  readonly path: string;
  /** The line in the file's new version. */
  readonly line: number;
  /** How bad it is. */
  readonly severity: ReviewSeverity;
  /** What is wrong and why. */
  readonly body: string;
  /** The line's corrected text, when a concrete fix fits on it. */
  readonly replacement?: string;
}

/** How many findings a review kept, by severity. */
export type ReviewCounts = Readonly<Record<ReviewSeverity, number>>;

/** What a review's texts are composed from. */
export interface ReviewFacts {
  /** The head commit reviewed, 40-hex. */
  readonly headSha: string;
  /** The findings kept. */
  readonly findings: readonly ReviewFinding[];
  /** How many findings were left out because their line is not in the diff. */
  readonly dropped: number;
  /** `runs.workflow_tag`. */
  readonly workflowTag: string;
  /** `runs.workflow_version_pin`, or null for a run with no pin. */
  readonly workflowVersion: number | null;
  /** The model that produced the findings, as the run recorded it. */
  readonly model: string;
}

/**
 * Count findings by severity.
 *
 * @param findings - The findings.
 * @returns Every severity with its count, zero included.
 */
export function countFindings(findings: readonly Pick<ReviewFinding, "severity">[]): ReviewCounts {
  const counts: Record<ReviewSeverity, number> = { critical: 0, suggestion: 0, nit: 0 };

  for (const finding of findings) {
    counts[finding.severity] += 1;
  }

  return counts;
}

/**
 * How many of a review's findings are worth a fix round.
 *
 * @param counts - The findings by severity.
 * @returns The `critical` and `suggestion` findings; nits are not counted.
 */
export function actionableFindings(counts: ReviewCounts): number {
  return ACTIONABLE_SEVERITIES.reduce((total, severity) => total + counts[severity], 0);
}

/**
 * The counts as a phrase — `1 critical, 2 suggestions, 0 nits`.
 *
 * @param counts - The findings by severity.
 * @returns The phrase.
 */
export function countsPhrase(counts: ReviewCounts): string {
  return [
    `${String(counts.critical)} critical`,
    `${String(counts.suggestion)} suggestion${counts.suggestion === 1 ? "" : "s"}`,
    `${String(counts.nit)} nit${counts.nit === 1 ? "" : "s"}`,
  ].join(", ");
}

/**
 * A fence long enough that the text inside cannot close it.
 *
 * @param text - What the fence will hold.
 * @returns Three backticks, or one more than the longest run of them in `text`.
 */
function fenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));

  return "`".repeat(Math.max(3, longest + 1));
}

/**
 * One inline comment: the severity tag, what and why, and the suggested change when there is one.
 *
 * @param finding - The finding.
 * @returns The comment's Markdown. A `replacement` becomes a `suggestion` block the author can
 *   apply with one click — fenced so that code holding backticks cannot close it early.
 */
export function inlineCommentBody(finding: ReviewFinding): string {
  const said = `**${SEVERITY_TAGS[finding.severity]}** — ${finding.body.trim()}`;

  if (finding.replacement === undefined) {
    return said;
  }

  const fence = fenceFor(finding.replacement);

  return `${said}\n\n${fence}suggestion\n${finding.replacement}\n${fence}`;
}

/**
 * How a run names its workflow — `code-review@v3`, or the bare tag without a pin.
 *
 * @param facts - The run's tag and pin.
 * @returns The name.
 */
function workflowName(facts: Pick<ReviewFacts, "workflowTag" | "workflowVersion">): string {
  return facts.workflowVersion === null
    ? facts.workflowTag
    : `${facts.workflowTag}@v${String(facts.workflowVersion)}`;
}

/**
 * The review's own body, above its inline comments.
 *
 * @param facts - The head commit and the findings.
 * @returns One line: what was reviewed and how much was found.
 */
export function reviewBody(facts: Pick<ReviewFacts, "headSha" | "findings">): string {
  return (
    `Ouroboros code review of \`${facts.headSha.slice(0, 7)}\` — ` +
    `${countsPhrase(countFindings(facts.findings))}. ` +
    "This review only comments; it does not approve or request changes."
  );
}

/**
 * The summary comment: the counts, what was dropped, and who reviewed.
 *
 * @param facts - The findings and the run's attribution.
 * @returns The Markdown. The same facts always compose the same text, so a re-run on an unchanged
 *   head leaves the comment unchanged.
 */
export function summaryBody(facts: ReviewFacts): string {
  const counts = countFindings(facts.findings);
  const lines = [
    "### Ouroboros code review",
    "",
    "| Severity | Findings |",
    "| --- | --- |",
    ...REVIEW_SEVERITIES.map(
      (severity) => `| ${SEVERITY_TAGS[severity]} | ${String(counts[severity])} |`,
    ),
    "",
  ];

  if (facts.findings.length === 0) {
    lines.push("No findings on the lines this pull request changes.", "");
  }

  if (facts.dropped > 0) {
    lines.push(
      `${String(facts.dropped)} more finding${facts.dropped === 1 ? " was" : "s were"} left out: ` +
        "a finding is posted only on a line the diff shows, and a review has a size limit.",
      "",
    );
  }

  lines.push(
    `Reviewed commit \`${facts.headSha.slice(0, 7)}\` with workflow \`${workflowName(facts)}\` ` +
      `and model \`${facts.model.replaceAll("`", "")}\`. Comment-only: this review never ` +
      "approves, requests changes or merges.",
  );

  return lines.join("\n");
}

/** The key a head commit's review is posted under — once per commit. */
export const REVIEW_KEY_PREFIX = "code-review";

/** The key the one summary comment is published under — edited in place by every later run. */
export const REVIEW_SUMMARY_KEY = "code-review.summary";

/**
 * The key one head commit's review carries.
 *
 * @param headSha - The head commit, 40-hex.
 * @returns `code-review:<sha>`.
 */
export function reviewKey(headSha: string): string {
  return `${REVIEW_KEY_PREFIX}:${headSha}`;
}
